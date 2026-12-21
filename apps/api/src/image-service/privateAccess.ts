import { ImageAsset } from "../models/ImageAsset.js";
import { createImageService } from "./imageService.js";
import { getStorage, StorageObjectNotFoundError } from "../storage/index.js";
import type { ImageType } from "./types.js";
import { parseMediaImageId } from "./refs.js";

export type PrivateViewer = {
  id: string;
  role: string;
};

type AuthorizedPrivateDoc =
  | {
      ok: true;
      storageKey: string;
      contentType?: string;
      imageType: ImageType;
    }
  | { ok: false; status: number; error: string };

async function authorizePrivateAsset(opts: {
  imageIdOrRef: string;
  viewer: PrivateViewer;
}): Promise<AuthorizedPrivateDoc> {
  const imageId =
    parseMediaImageId(opts.imageIdOrRef) ?? opts.imageIdOrRef.trim();
  if (!/^[a-zA-Z0-9_-]{8,128}$/.test(imageId)) {
    return { ok: false, status: 400, error: "Id inválido" };
  }

  const doc = await ImageAsset.findOne({ imageId }).lean();
  if (!doc || doc.visibility !== "private" || !doc.storageKey) {
    return { ok: false, status: 404, error: "Archivo no encontrado" };
  }

  const imageType = doc.imageType as ImageType;
  const isAdmin = opts.viewer.role === "admin";
  const isOwner = doc.ownerId === opts.viewer.id;

  if (imageType === "identity_verification") {
    if (!isAdmin) {
      return { ok: false, status: 403, error: "Sin permiso" };
    }
  } else if (imageType === "claim_evidence" || imageType === "report_evidence") {
    if (!isAdmin && !isOwner) {
      return { ok: false, status: 403, error: "Sin permiso" };
    }
  } else {
    return { ok: false, status: 404, error: "Archivo no encontrado" };
  }

  return {
    ok: true,
    storageKey: doc.storageKey,
    contentType: doc.contentType ?? undefined,
    imageType,
  };
}

export async function resolveAuthorizedPrivateRead(opts: {
  imageIdOrRef: string;
  viewer: PrivateViewer;
}): Promise<
  | {
      ok: true;
      url: string;
      storageKey: string;
      contentType?: string;
      imageType: ImageType;
    }
  | { ok: false; status: number; error: string }
> {
  const authorized = await authorizePrivateAsset(opts);
  if (!authorized.ok) {
    return authorized;
  }

  try {
    const images = createImageService(getStorage());
    const resolved = await images.resolveReadUrl(
      authorized.imageType,
      authorized.storageKey,
      { preferPublicUrl: false }
    );
    return {
      ok: true,
      url: resolved.url,
      storageKey: authorized.storageKey,
      contentType: authorized.contentType,
      imageType: authorized.imageType,
    };
  } catch {
    return { ok: false, status: 502, error: "No se pudo resolver el archivo" };
  }
}

export async function loadAuthorizedPrivateFile(opts: {
  imageIdOrRef: string;
  viewer: PrivateViewer;
}): Promise<
  | { ok: true; body: Buffer; contentType: string; imageType: ImageType }
  | { ok: false; status: number; error: string }
> {
  const authorized = await authorizePrivateAsset(opts);
  if (!authorized.ok) {
    return authorized;
  }

  try {
    const obj = await getStorage().getObject(authorized.storageKey);
    return {
      ok: true,
      body: obj.body,
      contentType:
        obj.contentType || authorized.contentType || "application/octet-stream",
      imageType: authorized.imageType,
    };
  } catch (err) {
    if (err instanceof StorageObjectNotFoundError) {
      return { ok: false, status: 404, error: "Archivo no disponible" };
    }
    return { ok: false, status: 502, error: "No se pudo leer el archivo" };
  }
}

export function looksLikeManagedImageId(value: string | null | undefined): boolean {
  if (!value) return false;
  if (parseMediaImageId(value)) return true;
  return /^[a-f0-9]{32}$/i.test(value.trim());
}
