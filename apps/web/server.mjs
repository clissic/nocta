import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_DIST_DIR = resolve(
  fileURLToPath(new URL(".", import.meta.url)),
  "dist"
);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

const BLOCKED_PROBE_SEGMENTS = new Set([
  "wp-admin",
  "wp-login",
  "wp-login.php",
  "wp-content",
  "wp-includes",
  "xmlrpc.php",
  "phpmyadmin",
  "cgi-bin",
]);

const BLOCKED_PROBE_EXTENSIONS = new Set([
  ".php",
  ".asp",
  ".aspx",
  ".jsp",
  ".cgi",
  ".env",
  ".sql",
  ".bak",
  ".ini",
  ".git",
]);

function applySecurityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "DENY");
}

function sendPlainText(res, status, message, method) {
  const body = Buffer.from(message, "utf8");
  res.statusCode = status;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Content-Length", String(body.length));
  if (method === "HEAD") {
    res.end();
    return;
  }
  res.end(body);
}

function extractClientIp(req) {
  const cfIp = req.headers["cf-connecting-ip"];
  if (typeof cfIp === "string" && cfIp.trim()) {
    return cfIp.trim();
  }
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    const first = forwarded.split(",")[0];
    if (first && first.trim()) {
      return first.trim();
    }
  }
  return req.socket?.remoteAddress || "unknown";
}

function isBlockedProbePath(pathname) {
  if (pathname.includes("\0") || pathname.includes("\\") || pathname.includes("..")) {
    return true;
  }
  const segments = pathname.split("/").filter(Boolean);
  for (const segment of segments) {
    const lower = segment.toLowerCase();
    if (lower.startsWith(".")) {
      return true;
    }
    if (BLOCKED_PROBE_SEGMENTS.has(lower)) {
      return true;
    }
  }
  const extension = extname(pathname).toLowerCase();
  if (extension && BLOCKED_PROBE_EXTENSIONS.has(extension)) {
    return true;
  }
  return false;
}

function resolveFileInDist(distDir, pathname) {
  const relative = pathname.replace(/^\/+/, "");
  const normalized = normalize(relative);
  if (normalized.startsWith("..")) {
    return null;
  }
  const fullPath = resolve(distDir, normalized);
  if (fullPath !== distDir && !fullPath.startsWith(distDir + "/") && !fullPath.startsWith(distDir + "\\")) {
    return null;
  }
  return fullPath;
}

function createRateLimiter(limitPerMinute) {
  const windowMs = 60_000;
  const buckets = new Map();
  let lastCleanup = Date.now();

  function cleanup(now) {
    if (now - lastCleanup < windowMs) {
      return;
    }
    lastCleanup = now;
    for (const [ip, entry] of buckets.entries()) {
      if (now >= entry.resetAt) {
        buckets.delete(ip);
      }
    }
  }

  return function checkRateLimit(ip) {
    const now = Date.now();
    cleanup(now);
    const current = buckets.get(ip);
    if (!current || now >= current.resetAt) {
      buckets.set(ip, { count: 1, resetAt: now + windowMs });
      return { allowed: true, retryAfterSeconds: 0 };
    }
    if (current.count >= limitPerMinute) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((current.resetAt - now) / 1000)
      );
      return { allowed: false, retryAfterSeconds };
    }
    current.count += 1;
    return { allowed: true, retryAfterSeconds: 0 };
  };
}

export function createWebServer(options = {}) {
  const distDir = resolve(options.distDir || DEFAULT_DIST_DIR);
  const limitPerMinute = options.limitPerMinute ?? 300;
  const checkRateLimit = createRateLimiter(limitPerMinute);
  const indexPath = join(distDir, "index.html");

  return createServer((req, res) => {
    applySecurityHeaders(res);

    const method = req.method || "GET";
    const ip = extractClientIp(req);
    const rate = checkRateLimit(ip);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSeconds));
      sendPlainText(res, 429, "Too Many Requests", method);
      return;
    }

    if (method !== "GET" && method !== "HEAD") {
      res.setHeader("Allow", "GET, HEAD");
      sendPlainText(res, 405, "Method Not Allowed", method);
      return;
    }

    let pathname;
    try {
      const parsed = new URL(req.url || "/", "http://localhost");
      pathname = decodeURIComponent(parsed.pathname);
    } catch {
      sendPlainText(res, 404, "Not Found", method);
      return;
    }

    if (isBlockedProbePath(pathname)) {
      sendPlainText(res, 404, "Not Found", method);
      return;
    }

    const extension = extname(pathname).toLowerCase();
    if (extension) {
      const target = resolveFileInDist(distDir, pathname);
      if (!target || !existsSync(target)) {
        sendPlainText(res, 404, "Not Found", method);
        return;
      }
      let stats;
      try {
        stats = statSync(target);
      } catch {
        sendPlainText(res, 404, "Not Found", method);
        return;
      }
      if (!stats.isFile()) {
        sendPlainText(res, 404, "Not Found", method);
        return;
      }
      const content = readFileSync(target);
      const contentType = MIME_TYPES[extension] || "application/octet-stream";
      const cacheControl = pathname.startsWith("/assets/")
        ? "public, max-age=31536000, immutable"
        : "public, max-age=3600";
      res.statusCode = 200;
      res.setHeader("Content-Type", contentType);
      res.setHeader("Cache-Control", cacheControl);
      res.setHeader("Content-Length", String(content.length));
      if (method === "HEAD") {
        res.end();
        return;
      }
      res.end(content);
      return;
    }

    if (!existsSync(indexPath)) {
      sendPlainText(res, 404, "Not Found", method);
      return;
    }
    const html = readFileSync(indexPath);
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Content-Length", String(html.length));
    if (method === "HEAD") {
      res.end();
      return;
    }
    res.end(html);
  });
}

const isEntryPoint =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntryPoint) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || "0.0.0.0";
  const server = createWebServer();
  server.listen(port, host, () => {
    console.log("Nocta web listening on http://" + host + ":" + port);
  });
}
