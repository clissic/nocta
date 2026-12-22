import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import {
  DRINKING,
  EDUCATION_LEVELS,
  FITNESS,
  INTERESTS,
  isStrongPassword,
  LANGUAGES,
  LOOKING_FOR,
  MAX_PHOTOS,
  MIN_AGE,
  MIN_PHOTOS,
  PASSWORD_HINT,
  PETS,
  SEXUAL_ORIENTATIONS,
  SOCIAL_NETWORKS,
  WORK_STATUS,
  ZODIAC_SIGNS,
} from "@nocta/shared";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import {
  requireImageDeleteRateLimit,
  requireImageUploadRateLimit,
} from "../middleware/requireImageRateLimit.js";
import { serializeUser, calcAge, resolvePublicAssetUrls } from "../utils/serialize.js";
import { config } from "../config.js";
import {
  assertUploadsAreImages,
  collectUploadedFiles,
  deleteCollectedUploads,
  handleMulterError,
  uploadPhotosFlexible,
} from "../uploads/index.js";
import {
  canonicalizePhotoRef,
  ingestCollectedPublicUpload,
  ingestErrorResponse,
  isAllowedPhotoRef,
  removePhotoRef,
} from "../image-service/index.js";
import { enforceNotableBadgeProfileIntegrity } from "../utils/notableBadge.js";
import { createNotification } from "../utils/notify.js";

async function notifyNotableBadgeRevoked(userId: string, reason: string) {
  await createNotification({
    userId,
    type: "notable_badge_revoked",
    title: "Badge notable revocado",
    body: reason,
    href: "/profile",
    data: { reason },
    dedupeKey: `notable_badge_revoked:${userId}:${Date.now()}`,
  });
}

const router = Router();

const photoUrlSchema = z
  .string()
  .min(1)
  .refine(isAllowedPhotoRef, "URL de foto inválida");

const livesInSchema = z.object({
  country: z.string().trim().min(2).max(60),
  city: z.string().trim().min(2).max(80),
});

const socialHandle = z.string().trim().max(80);

const socialsSchema = z
  .object({
    instagram: socialHandle.optional(),
    tiktok: socialHandle.optional(),
    x: socialHandle.optional(),
    facebook: socialHandle.optional(),
    linkedin: socialHandle.optional(),
  })
  .strict();

const profileSchema = z.object({
  name: z.string().min(2).max(60),
  birthDate: z.string(),
  heightCm: z.number().int().min(100).max(250).optional(),
  lookingFor: z.array(z.enum(LOOKING_FOR)).min(1).max(1),
  /** photos[0] = avatar. Vacío permitido hasta completar la subida. */
  photos: z.array(photoUrlSchema).max(MAX_PHOTOS).default([]),
  bio: z.string().max(500).optional(),
  interests: z.array(z.enum(INTERESTS)).default([]),
  workStatus: z.enum(WORK_STATUS).optional(),
  gender: z.string().optional(),
  interestedIn: z.array(z.string()).optional(),
  livesIn: livesInSchema.optional(),
  sexualOrientation: z.enum(SEXUAL_ORIENTATIONS).optional(),
  languages: z.array(z.enum(LANGUAGES)).max(LANGUAGES.length).default([]),
  zodiac: z.enum(ZODIAC_SIGNS).optional(),
  educationLevel: z.enum(EDUCATION_LEVELS).optional(),
  pets: z.enum(PETS).optional(),
  drinking: z.enum(DRINKING).optional(),
  fitness: z.enum(FITNESS).optional(),
  socials: socialsSchema.optional(),
  jobTitle: z.string().trim().max(80).optional(),
  company: z.string().trim().max(80).optional(),
  studiedAt: z.string().trim().max(120).optional(),
});

const passwordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z
    .string()
    .max(72)
    .refine(isStrongPassword, { message: PASSWORD_HINT }),
});

const reorderSchema = z.object({
  order: z.array(z.number().int().min(0)).min(MIN_PHOTOS).max(MAX_PHOTOS),
});

function cleanSocials(
  socials: z.infer<typeof socialsSchema> | undefined
): Record<string, string> | undefined {
  if (!socials) return undefined;
  const next: Record<string, string> = {};
  for (const key of SOCIAL_NETWORKS) {
    const value = socials[key]?.trim();
    if (value) next[key] = value.replace(/^@/, "");
  }
  return Object.keys(next).length ? next : undefined;
}

router.get("/", requireAuth, async (req: AuthedRequest, res) => {
  return res.json({ user: await serializeUser(req.user!) });
});

router.put("/", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: "Perfil inválido", details: parsed.error.flatten() });
  }

  const birthDate = new Date(parsed.data.birthDate);
  if (Number.isNaN(birthDate.getTime())) {
    return res.status(400).json({ error: "Fecha de nacimiento inválida" });
  }

  const age = calcAge(birthDate);
  if (age < MIN_AGE) {
    return res
      .status(400)
      .json({ error: `Debés tener al menos ${MIN_AGE} años` });
  }

  const user = req.user!;
  const prevPhotos = user.profile?.photos ?? [];
  const { canonicalizeIncomingPhotoRefs } = await import(
    "../image-service/resolveDelivery.js"
  );
  const { findForbiddenNewLegacyUploadRefs } = await import(
    "../image-service/uploadBridge.js"
  );
  const forbiddenLegacy = findForbiddenNewLegacyUploadRefs(
    parsed.data.photos,
    prevPhotos
  );
  if (forbiddenLegacy.length > 0) {
    return res.status(400).json({
      error: "No se admiten nuevas rutas /uploads (usá el Image Service)",
      code: "LEGACY_UPLOAD_REF_FORBIDDEN",
    });
  }
  const nextPhotos = await canonicalizeIncomingPhotoRefs(
    parsed.data.photos,
    prevPhotos
  );
  const socials = cleanSocials(parsed.data.socials);

  for (const old of prevPhotos) {
    if (!nextPhotos.includes(old)) {
      await removePhotoRef(old);
    }
  }

  user.profile = {
    name: parsed.data.name,
    birthDate,
    heightCm: parsed.data.heightCm,
    lookingFor: parsed.data.lookingFor.slice(0, 1),
    photos: nextPhotos,
    bio: parsed.data.bio,
    interests: parsed.data.interests,
    workStatus: parsed.data.workStatus,
    gender: parsed.data.gender,
    interestedIn: parsed.data.interestedIn ?? [],
    livesIn: parsed.data.livesIn,
    sexualOrientation: parsed.data.sexualOrientation,
    languages: parsed.data.languages ?? [],
    zodiac: parsed.data.zodiac,
    educationLevel: parsed.data.educationLevel,
    pets: parsed.data.pets,
    drinking: parsed.data.drinking,
    fitness: parsed.data.fitness,
    socials: socials ?? undefined,
    jobTitle: parsed.data.jobTitle || undefined,
    company: parsed.data.company || undefined,
    studiedAt: parsed.data.studiedAt || undefined,
  } as typeof user.profile;
  user.markModified("profile");
  user.profileComplete = nextPhotos.length >= MIN_PHOTOS;
  if (enforceNotableBadgeProfileIntegrity(user)) {
    await notifyNotableBadgeRevoked(
      user._id.toString(),
      "Se revocó el badge porque cambió el nombre o todas las fotos del perfil"
    );
  }
  await user.save();

  return res.json({ user: await serializeUser(user) });
});

/**
 * Subida desde PC o teléfono (multipart).
 * Campos: `photo` (1 archivo) y/o `photos` (varios).
 * `accept` sugerido en FE: image/* ; capture opcional para cámara.
 */
router.post(
  "/photos",
  requireAuth,
  requireImageUploadRateLimit,
  (req: AuthedRequest, res, next) => {
    uploadPhotosFlexible(req, res, (err) => {
      if (err) return handleMulterError(err, req, res, next);
      next();
    });
  },
  async (req: AuthedRequest, res) => {
    const user = req.user!;
    const collected = collectUploadedFiles(req);

    if (collected.length === 0) {
      return res.status(400).json({
        error: "Falta el archivo: enviá `photo` o `photos` (multipart)",
        code: "UPLOAD_MISSING",
      });
    }

    if (!user.profile) {
      deleteCollectedUploads(collected);
      return res.status(400).json({
        error: "Completá el perfil (nombre, fecha, etc.) antes de subir fotos",
        code: "PROFILE_INCOMPLETE",
      });
    }

    const checked = assertUploadsAreImages(collected);
    if (!checked.ok) {
      return res.status(400).json({
        error: checked.error,
        code: "UPLOAD_INVALID",
      });
    }

    const photos = [...(user.profile.photos ?? [])];
    const slots = MAX_PHOTOS - photos.length;
    if (slots <= 0) {
      deleteCollectedUploads(checked.uploads);
      return res.status(400).json({
        error: `Máximo ${MAX_PHOTOS} fotos`,
        code: "PHOTOS_LIMIT",
      });
    }

    const accepted = checked.uploads.slice(0, slots);
    const overflow = checked.uploads.slice(slots);
    deleteCollectedUploads(overflow);

    const newRefs: string[] = [];
    for (const upload of accepted) {
      try {
        const ingested = await ingestCollectedPublicUpload({
          upload,
          type: "user_profile",
          ownerId: user._id.toString(),
          entityType: "user",
          entityId: user._id.toString(),
          context: { userId: user._id.toString() },
        });
        newRefs.push(ingested.mediaRef);
      } catch (err) {
        // Limpia lo ya ingerido en este request si falla a mitad.
        for (const ref of newRefs) await removePhotoRef(ref);
        const mapped = ingestErrorResponse(err);
        return res.status(mapped.status).json(mapped.body);
      }
    }

    photos.push(...newRefs);
    user.profile.photos = photos;
    if (photos.length >= MIN_PHOTOS) {
      user.profileComplete = true;
    }
    await user.save();

    const delivered = await resolvePublicAssetUrls(newRefs);
    return res.status(201).json({
      user: await serializeUser(user),
      photos: delivered,
      photo: delivered[0],
      added: newRefs.length,
      skipped: overflow.length,
      apiBase: config.apiPublicUrl,
    });
  }
);
router.patch("/photos/reorder", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = reorderSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Orden inválido" });
  }

  const user = req.user!;
  const photos = user.profile?.photos ?? [];
  if (photos.length < MIN_PHOTOS) {
    return res.status(400).json({ error: "No hay fotos para reordenar" });
  }

  const { order } = parsed.data;
  if (
    order.length !== photos.length ||
    new Set(order).size !== order.length ||
    order.some((i) => i < 0 || i >= photos.length)
  ) {
    return res
      .status(400)
      .json({ error: "order debe permutar todos los índices" });
  }

  user.profile!.photos = order.map((i) => photos[i]!);
  await user.save();
  return res.json({ user: await serializeUser(user) });
});

router.delete(
  "/photos/:index",
  requireAuth,
  requireImageDeleteRateLimit,
  async (req: AuthedRequest, res) => {
    const index = Number(req.params.index);
    if (!Number.isInteger(index) || index < 0) {
      return res.status(400).json({ error: "Índice inválido" });
    }

    const user = req.user!;
    const photos = [...(user.profile?.photos ?? [])];
    if (index >= photos.length) {
      return res.status(404).json({ error: "Foto no encontrada" });
    }
    if (photos.length <= MIN_PHOTOS) {
      return res
        .status(400)
        .json({ error: `Debés conservar al menos ${MIN_PHOTOS} foto(s)` });
    }

    const [removed] = photos.splice(index, 1);
    if (removed) await removePhotoRef(removed);
    user.profile!.photos = photos;
    if (enforceNotableBadgeProfileIntegrity(user)) {
      await notifyNotableBadgeRevoked(
        user._id.toString(),
        "Se revocó el badge porque cambió el nombre o todas las fotos del perfil"
      );
    }
    await user.save();
    return res.json({ user: await serializeUser(user) });
  }
);

router.post("/password", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = passwordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: PASSWORD_HINT });
  }

  const user = req.user!;
  if (!user.passwordHash) {
    return res.status(400).json({
      error: "Esta cuenta usa login social; no tiene contraseña local",
      code: "NO_LOCAL_PASSWORD",
    });
  }

  const ok = await bcrypt.compare(
    parsed.data.currentPassword,
    user.passwordHash
  );
  if (!ok) {
    return res.status(401).json({ error: "Contraseña actual incorrecta" });
  }

  user.passwordHash = await bcrypt.hash(parsed.data.newPassword, 10);
  await user.save();
  return res.json({ ok: true });
});

export default router;
