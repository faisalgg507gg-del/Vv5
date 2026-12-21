import worker from "../worker.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(":memory:");
db.exec(fs.readFileSync("migrations/0001.sql", "utf8"));
class Stmt {
  constructor(sql) {
    this.s = db.prepare(sql);
    this.args = [];
  }
  bind(...args) {
    this.args = args;
    return this;
  }
  first() {
    return this.s.get(...this.args);
  }
  run() {
    return this.s.run(...this.args);
  }
  all() {
    return { results: this.s.all(...this.args) };
  }
}
const base = "https://7lm.online";
const env = {
  OWNER_EMAIL: "owner@example.org",
  ORIGIN: base,
  AUTH_SECRET: crypto.randomUUID(),
  RESEND_API_KEY: "unit-test",
  MAIL_FROM: "no-reply@example.org",
  DB: {
    prepare: (s) => new Stmt(s),
    batch(stmts) {
      db.exec("BEGIN");
      try {
        const z = stmts.map((s) => s.all());
        db.exec("COMMIT");
        return z;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  },
};
let code;
globalThis.fetch = async (url, r) => {
  assert.equal(url, "https://api.resend.com/emails");
  code = JSON.parse(r.body).text.match(/\d{8}/)[0];
  return Response.json({ ok: true });
};
async function call(action, body = {}, auth = "", expected = 200) {
  let headers = { origin: base, "content-type": "application/json" };
  if (auth.startsWith("Bearer ")) headers.authorization = auth;
  else if (auth) headers.cookie = auth;
  const r = await worker.fetch(
    new Request(base + "/api/" + action, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
    env,
  );
  let data = await r.json();
  assert.equal(r.status, expected, action + " " + JSON.stringify(data));
  return { ...data, cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
async function login(email) {
  await call("email", { email });
  await call("verify", { email, code: "wrong" }, "", 400);
  const session = await call("verify", { email, code });
  await call("verify", { email, code }, "", 400);
  return session.cookie;
}
const admin = await login(env.OWNER_EMAIL),
  u = await login("person@example.org"),
  v = await login("other@example.org");
await call("users", {}, u, 403);
const users = await call("users", {}, admin);
assert.equal(users.rows.length, 2);
const id = users.rows.find((z) => z.email.startsWith("person")).id;
async function pair(cookie) {
  const link = await call("link", {}, cookie);
  const ticket = await call("pair", { code: link.code });
  await call("pair", { code: link.code }, "", 401);
  return "Bearer " + ticket.token;
}
const mobile = await pair(u),
  desktop = await pair(u);
await call("users", {}, await pair(admin), 403);
const first = await call("begin", {}, mobile);
await call("begin", {}, desktop, 409);
await call("cancel", first, mobile);
const next = await call("begin", {}, desktop);
await call("finish", next, desktop);
await call("finish", next, desktop);
await call("begin", {}, mobile, 402);
const grant = await call("manage", { action: "issue", id }, admin);
await call("activate", grant, v, 400);
await call("activate", grant, u);
await call("activate", grant, u, 400);
const paid = await call("begin", {}, desktop);
await call("finish", paid, desktop);
await call("begin", {}, mobile);
await call("manage", { action: "block", id }, admin);
await call("begin", {}, desktop, 401);
await call("me", {}, u, 401);
await call("manage", { action: "resume", id }, admin);
await call("manage", { action: "revoke", id }, admin);
assert.equal(db.prepare("SELECT paid FROM users WHERE id=?").get(id).paid, 0);
await worker.scheduled({}, env);
console.log(
  "PASS SQLite, mailbox verification with test transport, OTP replay, account roles, device vs web, pairing expiry semantics, shared trial, concurrent denial, cancellation, activation scope, code reuse, blocking, revocation, scheduled cleanup",
);
await call("payment", { text: "manual" }, v, 403);
await call("payment", { text: "manual" }, admin);
assert.equal((await call("me", {}, v)).payment, "manual");
const device2 = await pair(v);
await call("begin", { preview: true }, device2, 402);
const reserved = await call("begin", {}, device2);
await call("cancel", reserved, device2);
assert.equal((await call("me", {}, v)).used, false);
const link = await call("link", {}, v);
db.exec("UPDATE sessions SET expires=1 WHERE kind='pair'");
await call("pair", { code: link.code }, "", 401);
env.BUCKET = {
  get: async (key) => ({
    size: key.length,
    body: key,
    httpEtag: '"test-only"',
  }),
};
env.ASSETS = { fetch: (r) => new Response(new URL(r.url).pathname) };
for (const [p, asset] of Object.entries({
  android: "FRAME-Orbit.apk",
  windows: "FRAME-Orbit-Windows.zip",
})) {
  const r = await worker.fetch(new Request(base + "/get/" + p), {
    BUCKET: env.BUCKET,
  });
  assert.equal(r.status, 200);
  assert.equal(await r.text(), asset);
}
const dashboard = await worker.fetch(new Request(base + "/owner"), env);
assert.equal(await dashboard.text(), "/");
assert.match(
  dashboard.headers.get("content-security-policy"),
  /frame-ancestors 'none'/,
);
env.GOOGLE_CLIENT_ID = "test";
env.GOOGLE_CLIENT_SECRET = "test";
const google = await worker.fetch(new Request(base + "/api/google"), env);
const state = new URL(google.headers.get("location")).searchParams.get("state");
const oauth = google.headers.get("set-cookie").split(";")[0];
const back = () =>
  worker.fetch(
    new Request(base + "/api/google/callback?state=" + state + "&code=test", {
      headers: { cookie: oauth },
    }),
    env,
  );
let email = env.OWNER_EMAIL;
globalThis.fetch = async (url) =>
  Response.json(
    url.includes("userinfo")
      ? { email, email_verified: true }
      : { access_token: "test-only" },
  );
let entry = await back();
assert.equal(entry.headers.get("location"), "/account?verify=mail");
assert(!entry.headers.get("set-cookie").includes("__Host-session"));
email = "person@gmail.com";
entry = await back();
assert.equal(entry.headers.get("location"), "/account");
const acct = await call(
  "me",
  {},
  entry.headers.get("set-cookie").split(";")[0],
);
assert.equal(acct.owner, false);
console.log(
  "PASS public R2 downloads before setup, CSP, device pairing expiry, one trial per account, payment instructions and OAuth routes with local test transport",
);
