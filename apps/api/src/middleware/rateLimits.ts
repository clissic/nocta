import type { Request, RequestHandler } from "express";
import rateLimit from "express-rate-limit";
import jwt from "jsonwebtoken";
import { config } from "../config.js";

const TOO_MANY = "Demasiadas solicitudes. Probá de nuevo en un momento.";

function limitsOff() {
  return (
    process.env.NOCTA_E2E === "1" || process.env.RATE_LIMIT_DISABLED === "1"
  );
}

export function getClientIp(req: Request): string {
  const cfIp = req.headers["cf-connecting-ip"];
  if (typeof cfIp === "string" && cfIp.trim()) {
    return cfIp.trim();
  }
  if (typeof req.ip === "string" && req.ip.trim()) {
    return req.ip.trim();
  }
  return req.socket?.remoteAddress || "unknown";
}

function userIdFromAuth(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return null;
  try {
    const payload = jwt.verify(header.slice(7), config.jwtSecret) as {
      sub?: unknown;
    };
    return typeof payload.sub === "string" && payload.sub ? payload.sub : null;
  } catch {
    return null;
  }
}

function isPremiumWebhook(req: Request) {
  const path = (req.originalUrl || req.url || "").split("?")[0];
  return req.method === "POST" && path.endsWith("/premium/webhook");
}

function isHealthCheck(req: Request) {
  const path = (req.originalUrl || req.url || "").split("?")[0];
  return req.method === "GET" && (path === "/health" || path === "/api/health");
}

function createLimiter(options: {
  windowMs: number;
  limit: number;
  skip?: (req: Request) => boolean;
  keyGenerator?: (req: Request) => string;
}): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ error: TOO_MANY });
    },
    skip: (req) => limitsOff() || Boolean(options.skip?.(req)),
    keyGenerator: options.keyGenerator ?? ((req) => `ip:${getClientIp(req)}`),
  });
}

const MIN = 60_000;

export const globalApiIpLimiter = createLimiter({
  windowMs: MIN,
  limit: 100,
  skip: (req) => isHealthCheck(req) || isPremiumWebhook(req),
});

export const loginIpLimiter = createLimiter({
  windowMs: 15 * MIN,
  limit: 10,
});

export const registerIpLimiter = createLimiter({
  windowMs: 60 * MIN,
  limit: 5,
});

export const authEmailIpLimiter = createLimiter({
  windowMs: 15 * MIN,
  limit: 5,
});

export const oauthStartIpLimiter = createLimiter({
  windowMs: 15 * MIN,
  limit: 20,
});

export const publicReadLimiter = createLimiter({
  windowMs: MIN,
  limit: 300,
  skip: (req) => req.method !== "GET" && req.method !== "HEAD",
});

export const authedUserLimiter = createLimiter({
  windowMs: MIN,
  limit: 120,
  skip: (req) => isPremiumWebhook(req) || !userIdFromAuth(req),
  keyGenerator: (req) => `user:${userIdFromAuth(req)}`,
});

export const swipeLimiter = createLimiter({
  windowMs: MIN,
  limit: 40,
  keyGenerator: (req) => `user:${userIdFromAuth(req) ?? "anon"}`,
});

export const messageLimiter = createLimiter({
  windowMs: MIN,
  limit: 30,
  keyGenerator: (req) => `user:${userIdFromAuth(req) ?? "anon"}`,
});

export const checkoutLimiter = createLimiter({
  windowMs: 10 * MIN,
  limit: 5,
  keyGenerator: (req) => `user:${userIdFromAuth(req) ?? "anon"}`,
});

export const pushTokenLimiter = createLimiter({
  windowMs: MIN,
  limit: 10,
  keyGenerator: (req) => `user:${userIdFromAuth(req) ?? "anon"}`,
});

export const notableBadgeCodeLimiter = createLimiter({
  windowMs: 60 * MIN,
  limit: 5,
  keyGenerator: (req) => `user:${userIdFromAuth(req) ?? "anon"}`,
});
