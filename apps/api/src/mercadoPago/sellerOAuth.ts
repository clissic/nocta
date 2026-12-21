import { createHash, randomBytes } from "node:crypto";
import { config } from "../config.js";

export type MpSellerTokens = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  userId: string;
  liveMode: boolean;
  publicKey?: string;
};

export function isMpSellerOAuthConfigured(): boolean {
  return Boolean(
    config.mercadoPago.clientId && config.mercadoPago.clientSecret
  );
}

export function createPkcePair() {
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");
  return { codeVerifier, codeChallenge };
}

export function buildMpSellerAuthorizeUrl(
  state: string,
  codeChallenge: string
): string {
  const params = new URLSearchParams({
    client_id: config.mercadoPago.clientId,
    response_type: "code",
    platform_id: "mp",
    state,
    redirect_uri: config.mercadoPago.oauthRedirectUri,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
  return `https://auth.mercadopago.com/authorization?${params}`;
}

async function parseTokenResponse(
  res: Response
): Promise<MpSellerTokens> {
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = {};
  }
  if (!res.ok) {
    const message =
      typeof data.message === "string"
        ? data.message
        : typeof data.error_description === "string"
          ? data.error_description
          : text || `HTTP ${res.status}`;
    throw new Error(`Mercado Pago OAuth falló: ${message}`);
  }
  const accessToken =
    typeof data.access_token === "string" ? data.access_token : "";
  const refreshToken =
    typeof data.refresh_token === "string" ? data.refresh_token : "";
  const userId =
    data.user_id != null ? String(data.user_id) : "";
  if (!accessToken || !refreshToken || !userId) {
    throw new Error("Respuesta OAuth de Mercado Pago incompleta");
  }
  const expiresIn =
    typeof data.expires_in === "number" && Number.isFinite(data.expires_in)
      ? data.expires_in
      : 15552000;
  return {
    accessToken,
    refreshToken,
    expiresIn,
    userId,
    liveMode: data.live_mode !== false,
    publicKey:
      typeof data.public_key === "string" ? data.public_key : undefined,
  };
}

export async function exchangeMpSellerCode(
  code: string,
  codeVerifier: string
): Promise<MpSellerTokens> {
  const res = await fetch("https://api.mercadopago.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: config.mercadoPago.clientId,
      client_secret: config.mercadoPago.clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: config.mercadoPago.oauthRedirectUri,
      code_verifier: codeVerifier,
    }),
  });
  return parseTokenResponse(res);
}

export async function refreshMpSellerToken(
  refreshToken: string
): Promise<MpSellerTokens> {
  const res = await fetch("https://api.mercadopago.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: config.mercadoPago.clientId,
      client_secret: config.mercadoPago.clientSecret,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
  });
  return parseTokenResponse(res);
}

export async function fetchMpSellerProfile(
  accessToken: string
): Promise<{ nickname?: string }> {
  try {
    const res = await fetch("https://api.mercadopago.com/users/me", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return {};
    const data = (await res.json()) as { nickname?: string };
    return {
      nickname:
        typeof data.nickname === "string" && data.nickname.trim()
          ? data.nickname.trim()
          : undefined,
    };
  } catch {
    return {};
  }
}
