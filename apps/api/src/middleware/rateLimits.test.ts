import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import express from "express";
import { globalApiIpLimiter, loginIpLimiter } from "./rateLimits.js";
import { requireAuthenticatedApi } from "./requireAuthenticatedApi.js";

function listen(app: express.Express) {
  const server = createServer(app);
  return new Promise<{ port: number; close: () => Promise<void> }>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as AddressInfo).port;
      resolve({
        port,
        close: () =>
          new Promise((done, reject) => {
            server.close((err) => (err ? reject(err) : done()));
          }),
      });
    });
  });
}

test("login por IP responde 429 al undécimo intento", async () => {
  const app = express();
  app.set("trust proxy", 1);
  app.post("/login", loginIpLimiter, (_req, res) => {
    res.json({ ok: true });
  });
  const server = await listen(app);
  try {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      const response = await fetch(`http://127.0.0.1:${server.port}/login`, {
        method: "POST",
      });
      statuses.push(response.status);
      if (response.status === 429) {
        const body = (await response.json()) as { error?: string };
        assert.match(body.error ?? "", /Demasiadas solicitudes/);
      }
    }
    assert.deepEqual(statuses.slice(0, 10), Array(10).fill(200));
    assert.equal(statuses[10], 429);
  } finally {
    await server.close();
  }
});

test("globalApiIpLimiter limita 100/min por CF-Connecting-IP y saltea webhook", async () => {
  const app = express();
  app.set("trust proxy", 1);
  app.use("/api", globalApiIpLimiter);
  app.get("/api/ping", (_req, res) => res.json({ ok: true }));
  app.post("/api/premium/webhook", (_req, res) => res.json({ ok: true }));
  const server = await listen(app);
  try {
    let lastStatus = 0;
    for (let i = 0; i < 101; i += 1) {
      const response = await fetch(`http://127.0.0.1:${server.port}/api/ping`, {
        headers: { "CF-Connecting-IP": "203.0.113.10" },
      });
      lastStatus = response.status;
    }
    assert.equal(lastStatus, 429);

    const otherIp = await fetch(`http://127.0.0.1:${server.port}/api/ping`, {
      headers: { "CF-Connecting-IP": "203.0.113.11" },
    });
    assert.equal(otherIp.status, 200);

    const webhook = await fetch(
      `http://127.0.0.1:${server.port}/api/premium/webhook`,
      {
        method: "POST",
        headers: { "CF-Connecting-IP": "203.0.113.10" },
      }
    );
    assert.equal(webhook.status, 200);
  } finally {
    await server.close();
  }
});

test("requireAuthenticatedApi cierra rutas sin Bearer con 404 plano", async () => {
  const app = express();
  app.use("/api", requireAuthenticatedApi);
  app.get("/api/venues", (_req, res) => res.json({ venues: [] }));
  app.post("/api/auth/login", (_req, res) => res.json({ ok: true }));
  app.get("/api/media/:id", (_req, res) => res.json({ ok: true }));
  const server = await listen(app);
  try {
    const anonVenues = await fetch(`http://127.0.0.1:${server.port}/api/venues`);
    assert.equal(anonVenues.status, 404);
    assert.match(anonVenues.headers.get("content-type") ?? "", /text\/plain/);
    assert.equal(await anonVenues.text(), "Not Found");

    const authedVenues = await fetch(`http://127.0.0.1:${server.port}/api/venues`, {
      headers: { Authorization: "Bearer demo-token" },
    });
    assert.equal(authedVenues.status, 200);

    const authLogin = await fetch(`http://127.0.0.1:${server.port}/api/auth/login`, {
      method: "POST",
    });
    assert.equal(authLogin.status, 200);

    const media = await fetch(
      `http://127.0.0.1:${server.port}/api/media/abcdef1234567890`
    );
    assert.equal(media.status, 200);
  } finally {
    await server.close();
  }
});
