import type { Request, Response, NextFunction } from "express";

const TEASER_PATH_RE = /^\/discover\/likes\/[a-f0-9]{24}\/teaser\/?$/i;
const MEDIA_PATH_RE = /^\/media\/[a-zA-Z0-9_-]{8,128}\/?$/;

function normalizeApiPath(req: Request): string {
  const raw = (req.path || "/").split("?")[0] ?? "/";
  return raw;
}

function isPublicApiRequest(req: Request): boolean {
  const path = normalizeApiPath(req);
  if (path === "/auth" || path.startsWith("/auth/")) {
    return true;
  }
  if (req.method === "POST" && (path === "/premium/webhook" || path === "/premium/webhook/")) {
    return true;
  }
  if (
    req.method === "GET" &&
    (path === "/venues/mp/oauth/callback" ||
      path === "/venues/mp/oauth/callback/")
  ) {
    return true;
  }
  if (req.method === "GET" && TEASER_PATH_RE.test(path)) {
    return true;
  }
  if ((req.method === "GET" || req.method === "HEAD") && MEDIA_PATH_RE.test(path)) {
    return true;
  }
  return false;
}

export function requireAuthenticatedApi(
  req: Request,
  res: Response,
  next: NextFunction
) {
  if (isPublicApiRequest(req)) {
    next();
    return;
  }
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    res.status(404).type("text/plain").send("Not Found");
    return;
  }
  next();
}
