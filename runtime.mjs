/** Local Cloudflare runtime test. No external email or DNS. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { Miniflare } from "miniflare";
const base = "https://7lm.online",
  owner = "test-owner@example.org";
let code;
const mf = new Miniflare({
  workers: [
    {
      name: "frame-test",
      modules: true,
      scriptPath: "worker.mjs",
      compatibilityDate: "2026-01-15",
      bindings: {
        ORIGIN: base,
        OWNER_EMAIL: owner,
        AUTH_SECRET: crypto.randomUUID(),
        MAIL_FROM: "test@example.org",
        RESEND_API_KEY: "offline-test",
      },
      d1Databases: ["DB"],
      r2Buckets: ["BUCKET"],
      serviceBindings: {
        ASSETS: async (r) => new Response(fs.readFileSync("dist/index.html")),
      },
      async outboundService(r) {
        assert.equal(r.url, "https://api.resend.com/emails");
        code = (await r.json()).text.match(/\d{8}/)[0];
        return Response.json({ ok: true });
      },
    },
  ],
});
try {
  const db = await mf.getD1Database("DB");
  await db.exec(fs.readFileSync("migrations/0001.sql", "utf8"));
  const bucket = await mf.getR2Bucket("BUCKET");
  await bucket.put("FRAME-Orbit.apk", "package transport test");
  const binary = await mf.dispatchFetch(base + "/get/android");
  assert.equal(binary.status, 200);
  assert.equal(await binary.text(), "package transport test");
  const index = await mf.dispatchFetch(base + "/owner");
  assert.equal(index.status, 200);
  assert.match(await index.text(), /FRAME Studio/);
  async function req(path, body = {}, auth = "") {
    const headers = { "Content-Type": "application/json", Origin: base };
    if (auth.startsWith("Bearer ")) headers.authorization = auth;
    else if (auth) headers.cookie = auth;
    const r = await mf.dispatchFetch(base + "/api/" + path, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    const data = await r.json();
    return {
      ...data,
      status: r.status,
      cookie: r.headers.get("set-cookie")?.split(";")[0],
    };
  }
  async function login(email) {
    assert.equal((await req("email", { email })).status, 200);
    const res = await req("verify", { email, code });
    assert.equal(res.status, 200);
    return res.cookie;
  }
  const a = await login(owner),
    u = await login("member@example.org");
  const id = (await req("users", {}, a)).rows[0].id;
  assert.equal((await req("users", {}, u)).status, 403);
  async function pair() {
    const { code } = await req("link", {}, u);
    return "Bearer " + (await req("pair", { code })).token;
  }
  const clients = [await pair(), await pair()];
  const both = await Promise.all(
    clients.map((token) => req("begin", {}, token)),
  );
  assert.deepEqual(both.map((x) => x.status).sort(), [200, 409]);
  const i = both.findIndex((x) => x.job);
  assert.equal(
    (await req("finish", { job: both[i].job }, clients[i])).status,
    200,
  );
  assert.equal((await req("begin", {}, clients[1 - i])).status, 402);
  const { code: key } = await req("manage", { id, action: "issue" }, a);
  const activations = await Promise.all(
    clients.map(() => req("activate", { code: key }, u)),
  );
  assert.deepEqual(activations.map((x) => x.status).sort(), [200, 400]);
  const active = await req("begin", {}, clients[0]);
  assert.equal(active.status, 200);
  assert.equal((await req("manage", { id, action: "block" }, a)).status, 200);
  assert.equal(
    (await req("finish", { job: active.job }, clients[0])).status,
    401,
  );
  console.log(
    "PASS workerd + local D1/R2, public response, verified roles, simultaneous reservations, atomic activation, block during export",
  );
} finally {
  await mf.dispose();
}
