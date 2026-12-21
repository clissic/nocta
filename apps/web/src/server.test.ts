import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { createWebServer } from "../server.mjs";

describe("web static server", () => {
  let distDir: string;
  let server: ReturnType<typeof createWebServer>;
  let baseUrl: string;

  before(async () => {
    distDir = mkdtempSync(join(tmpdir(), "nocta-web-test-"));
    mkdirSync(join(distDir, "assets"), { recursive: true });
    writeFileSync(join(distDir, "index.html"), "<!doctype html><html><body>Nocta</body></html>");
    writeFileSync(join(distDir, "assets", "app.js"), "console.log(1);");

    server = createWebServer({ distDir, limitPerMinute: 20 });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const port = (server.address() as AddressInfo).port;
        baseUrl = "http://127.0.0.1:" + port;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    rmSync(distDir, { recursive: true, force: true });
  });

  it("serves index.html with security headers on / and SPA routes", async () => {
    const res = await fetch(baseUrl + "/", {
      headers: { "CF-Connecting-IP": "198.51.100.1" },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    assert.equal(res.headers.get("x-frame-options"), "DENY");
    assert.equal(res.headers.get("x-powered-by"), null);
    const body = await res.text();
    assert.match(body, /Nocta/);

    const spaRes = await fetch(baseUrl + "/venues/abc", {
      headers: { "CF-Connecting-IP": "198.51.100.1" },
    });
    assert.equal(spaRes.status, 200);
    assert.match(await spaRes.text(), /Nocta/);
  });

  it("serves existing static assets with immutable cache header", async () => {
    const res = await fetch(baseUrl + "/assets/app.js", {
      headers: { "CF-Connecting-IP": "198.51.100.2" },
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("cache-control") ?? "", /immutable/);
    assert.match(await res.text(), /console\.log/);
  });

  it("returns plain-text 404 for probes and missing assets", async () => {
    const probePaths = ["/.env", "/.git/config", "/wp-admin", "/wp-login.php", "/shell.php", "/missing.js"];
    for (const probePath of probePaths) {
      const res = await fetch(baseUrl + probePath, {
        headers: { "CF-Connecting-IP": "198.51.100.3" },
      });
      assert.equal(res.status, 404, "expected 404 for " + probePath);
      assert.match(res.headers.get("content-type") ?? "", /text\/plain/);
      assert.equal(await res.text(), "Not Found");
    }
  });

  it("enforces per-IP rate limit with 429 and Retry-After", async () => {
    const ip = "198.51.100.4";
    let lastStatus = 0;
    let retryAfter: string | null = null;
    for (let i = 0; i < 21; i += 1) {
      const res = await fetch(baseUrl + "/", {
        headers: { "CF-Connecting-IP": ip },
      });
      lastStatus = res.status;
      retryAfter = res.headers.get("retry-after");
    }
    assert.equal(lastStatus, 429);
    assert.ok(retryAfter && Number(retryAfter) >= 1);
  });
});
