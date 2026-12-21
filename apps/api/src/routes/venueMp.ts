import { Router } from "express";
import { randomBytes } from "node:crypto";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { Venue } from "../models/Venue.js";
import { MpOAuthState } from "../models/MpOAuthState.js";
import { User } from "../models/User.js";
import { canManageVenue } from "../utils/venueAccess.js";
import { isObjectId, paramId } from "../utils/ids.js";
import {
  parseAppClient,
  clientPathUrl,
  type AppClient,
} from "../utils/clientOrigin.js";
import {
  appendQueryParams,
  parseOAuthReturnUrl,
} from "../utils/oauthReturnUrl.js";
import {
  encryptSecret,
  isTokenEncryptionConfigured,
} from "../utils/tokenCrypto.js";
import {
  buildMpSellerAuthorizeUrl,
  createPkcePair,
  exchangeMpSellerCode,
  fetchMpSellerProfile,
  isMpSellerOAuthConfigured,
} from "../mercadoPago/sellerOAuth.js";

const router = Router();

function wantsJson(req: { headers: { accept?: string } }) {
  const accept = req.headers.accept ?? "";
  return accept.includes("application/json");
}

function serializeMpStatus(venue: {
  mercadoPago?: {
    collectorId?: string | null;
    nickname?: string | null;
    accessTokenEnc?: string | null;
    linkedAt?: Date | null;
  } | null;
}) {
  const mp = venue.mercadoPago;
  const linked = Boolean(mp?.accessTokenEnc && mp?.collectorId);
  return {
    linked,
    collectorId: linked ? mp?.collectorId ?? null : null,
    nickname: linked ? mp?.nickname ?? null : null,
    linkedAt:
      linked && mp?.linkedAt ? new Date(mp.linkedAt).toISOString() : null,
  };
}

function frontendManageUrl(
  venueId: string,
  client: AppClient,
  returnUrl: string | undefined,
  params: Record<string, string | undefined>
) {
  if (returnUrl) {
    return appendQueryParams(returnUrl, params);
  }
  if (client === "mobile") {
    return appendQueryParams(
      clientPathUrl(`venues/${venueId}/manage`, "mobile"),
      params
    );
  }
  return appendQueryParams(
    clientPathUrl(`venues/${venueId}/manage`, "web"),
    params
  );
}

router.get("/mp/oauth/callback", async (req, res) => {
  const code =
    typeof req.query.code === "string" ? req.query.code.trim() : "";
  const state =
    typeof req.query.state === "string" ? req.query.state.trim() : "";
  const oauthError =
    typeof req.query.error === "string" ? req.query.error.trim() : "";

  const entry = state
    ? await MpOAuthState.findOneAndDelete({ state }).lean()
    : null;

  const client: AppClient =
    entry?.client === "mobile" ? "mobile" : "web";
  const venueId = entry?.venueId ? String(entry.venueId) : "";
  const returnUrl = entry?.returnUrl ?? undefined;

  function fail(message: string) {
    if (!venueId) {
      const url = new URL(clientPathUrl("venues", client));
      url.searchParams.set("mp", "error");
      url.searchParams.set("mpMessage", message);
      return res.redirect(url.toString());
    }
    return res.redirect(
      frontendManageUrl(venueId, client, returnUrl, {
        mp: "error",
        mpMessage: message,
      })
    );
  }

  if (oauthError) {
    return fail("Cancelaste la vinculación con Mercado Pago");
  }
  if (!code || !state || !entry) {
    return fail("Respuesta de Mercado Pago incompleta o expirada");
  }
  if (entry.expiresAt.getTime() < Date.now()) {
    return fail("La vinculación expiró. Probá de nuevo");
  }
  if (!isMpSellerOAuthConfigured()) {
    return fail("Mercado Pago OAuth no está configurado");
  }
  if (!isTokenEncryptionConfigured()) {
    return fail("Cifrado de tokens no configurado");
  }

  try {
    const tokens = await exchangeMpSellerCode(code, entry.codeVerifier);
    const profile = await fetchMpSellerProfile(tokens.accessToken);
    const venue = await Venue.findById(entry.venueId);
    if (!venue) {
      return fail("Espacio no encontrado");
    }
    const starterId = String(entry.userId);
    const isOwner =
      Boolean(venue.ownerId) && venue.ownerId!.toString() === starterId;
    if (!isOwner) {
      const starter = await User.findById(starterId).lean();
      if (starter?.role !== "admin") {
        return fail("Sin permiso para vincular este Espacio");
      }
    }

    venue.mercadoPago = {
      collectorId: tokens.userId,
      nickname: profile.nickname,
      liveMode: tokens.liveMode,
      accessTokenEnc: encryptSecret(tokens.accessToken),
      refreshTokenEnc: encryptSecret(tokens.refreshToken),
      tokenExpiresAt: new Date(Date.now() + tokens.expiresIn * 1000),
      linkedAt: new Date(),
      linkedByUserId: entry.userId,
    };
    await venue.save();

    return res.redirect(
      frontendManageUrl(String(venue._id), client, returnUrl, {
        mp: "linked",
      })
    );
  } catch (err) {
    console.error("[mp/seller-oauth]", err);
    return fail(
      err instanceof Error
        ? err.message
        : "No se pudo vincular Mercado Pago"
    );
  }
});

router.get("/:id/mp", requireAuth, async (req: AuthedRequest, res) => {
  const id = paramId(req.params.id);
  if (!isObjectId(id)) {
    return res.status(400).json({ error: "Id inválido" });
  }
  const venue = await Venue.findById(id);
  if (!venue) return res.status(404).json({ error: "Espacio no encontrado" });
  if (!canManageVenue(req, venue)) {
    return res.status(403).json({ error: "Sin permiso" });
  }
  return res.json(serializeMpStatus(venue));
});

router.get(
  "/:id/mp/oauth/start",
  requireAuth,
  async (req: AuthedRequest, res) => {
    const id = paramId(req.params.id);
    if (!isObjectId(id)) {
      return res.status(400).json({ error: "Id inválido" });
    }
    if (!isMpSellerOAuthConfigured()) {
      return res.status(503).json({
        error:
          "OAuth de Mercado Pago no configurado. Definí MP_CLIENT_ID y MP_CLIENT_SECRET.",
        code: "MP_OAUTH_NOT_CONFIGURED",
      });
    }
    if (!isTokenEncryptionConfigured()) {
      return res.status(503).json({
        error:
          "Cifrado de tokens no configurado. Definí TOKEN_ENCRYPTION_KEY (32 bytes en base64).",
        code: "TOKEN_ENCRYPTION_NOT_CONFIGURED",
      });
    }

    const venue = await Venue.findById(id);
    if (!venue) return res.status(404).json({ error: "Espacio no encontrado" });
    if (!canManageVenue(req, venue)) {
      return res.status(403).json({ error: "Sin permiso" });
    }

    const client = parseAppClient(req.query.client);
    const returnUrl =
      client === "mobile"
        ? parseOAuthReturnUrl(req.query.returnUrl)
        : undefined;

    const state = randomBytes(24).toString("hex");
    const { codeVerifier, codeChallenge } = createPkcePair();
    await MpOAuthState.create({
      state,
      venueId: venue._id,
      userId: req.user!._id,
      codeVerifier,
      client,
      returnUrl,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });

    const authorizeUrl = buildMpSellerAuthorizeUrl(state, codeChallenge);
    if (wantsJson(req) || client === "mobile") {
      return res.json({ authorizeUrl });
    }
    return res.redirect(authorizeUrl);
  }
);

router.delete("/:id/mp", requireAuth, async (req: AuthedRequest, res) => {
  const id = paramId(req.params.id);
  if (!isObjectId(id)) {
    return res.status(400).json({ error: "Id inválido" });
  }
  const venue = await Venue.findById(id);
  if (!venue) return res.status(404).json({ error: "Espacio no encontrado" });
  if (!canManageVenue(req, venue)) {
    return res.status(403).json({ error: "Sin permiso" });
  }
  await Venue.updateOne({ _id: venue._id }, { $unset: { mercadoPago: 1 } });
  return res.json({
    ok: true,
    linked: false,
    collectorId: null,
    nickname: null,
    linkedAt: null,
  });
});

export default router;
