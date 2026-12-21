const enc = new TextEncoder();
const hex = (a) =>
  Array.from(new Uint8Array(a), (i) => i.toString(16).padStart(2, "0")).join(
    "",
  );
const secret = (n = 32) => hex(crypto.getRandomValues(new Uint8Array(n)));
const digest = async (x) =>
  hex(await crypto.subtle.digest("SHA-256", enc.encode(x)));
const apiHeaders = {
  "cache-control": "private, no-store",
  "content-type": "application/json; charset=utf-8",
  "x-content-type-options": "nosniff",
};
const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...apiHeaders, ...extra },
  });
const fail = (status, message) => {
  throw json({ error: message }, status);
};
const now = () => Math.floor(Date.now() / 1000);
const norm = (v) =>
  String(v || "")
    .trim()
    .toLowerCase();
const compact = (v) => norm(v).replace(/[- ]/g, "");
const cookie = (name, token, age) =>
  "__Host-" +
  name +
  "=" +
  token +
  "; Path=/; Secure; SameSite=Lax; HttpOnly; Max-Age=" +
  age;
const readCookie = (r, k) =>
  r.headers
    .get("cookie")
    ?.split(/; */)
    .find((x) => x.startsWith("__Host-" + k + "="))
    ?.split("=")[1];
const urls = {
  "/get/android": [
    "FRAME-Orbit.apk",
    "application/vnd.android.package-archive",
  ],
  "/get/windows": ["FRAME-Orbit-Windows.zip", "application/zip"],
};
const otpHash = async (env, email, code) => {
  const k = await crypto.subtle.importKey(
    "raw",
    enc.encode(env.AUTH_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(
    await crypto.subtle.sign("HMAC", k, enc.encode(email + "|" + code)),
  );
};
const binary = async (r, env, path) => {
  const [key, type] = urls[path],
    f = await env.BUCKET.get(key);
  if (!f) return new Response("ملف الإصدار غير مرفوع بعد", { status: 503 });
  const headers = {
    "content-type": type,
    "content-disposition": 'attachment; filename="' + key + '"',
    "content-length": String(f.size),
    etag: f.httpEtag,
    "x-content-type-options": "nosniff",
  };
  return new Response(r.method === "HEAD" ? null : f.body, { headers });
};
const policy =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'";
export async function route(r, env) {
  const u = new URL(r.url),
    p = u.pathname;
  const origin = env.ORIGIN || "https://7lm.online",
    owner = norm(env.OWNER_EMAIL);
  if (u.origin !== origin) fail(403, "استخدم عنوان الموقع الرسمي");
  if (Object.hasOwn(urls, p)) return binary(r, env, p);
  if (!p.startsWith("/api/")) {
    const dest = ["/account", "/owner", "/activate", "/download"].includes(p)
      ? new URL("/", origin)
      : u;
    const res = await env.ASSETS.fetch(new Request(dest, r));
    const headers = new Headers(res.headers);
    headers.set("Content-Security-Policy", policy);
    headers.set("Referrer-Policy", "no-referrer");
    headers.set("X-Content-Type-Options", "nosniff");
    return new Response(res.body, { status: res.status, headers });
  }
  if (!env.AUTH_SECRET || env.AUTH_SECRET.length < 32 || !owner)
    fail(503, "تسجيل الدخول ينتظر إعداد المفاتيح");
  const db = env.DB,
    query = (s, ...params) =>
      params.length ? db.prepare(s).bind(...params) : db.prepare(s);
  const event = (uid, what) =>
    query("INSERT INTO events(uid,kind,at) VALUES(?,?,?)", uid, what, now());
  const limit = async (key, max, span) => {
    let id = await digest(key + ":" + Math.floor(now() / span));
    let { n } = await query(
      "INSERT INTO limits(id,n,until_at) VALUES(?,1,?) ON CONFLICT(id) DO UPDATE SET n=n+1 RETURNING n",
      id,
      now() + span,
    ).first();
    if (n > max) fail(429, "محاولات كثيرة. حاول لاحقًا.");
  };
  const ip = r.headers.get("cf-connecting-ip") || "local";
  const post = r.method === "POST";
  if (!post && r.method !== "GET") fail(405, "طلب غير مدعوم");
  if (
    post &&
    ((r.headers.get("origin") && r.headers.get("origin") !== origin) ||
      !r.headers.get("content-type")?.startsWith("application/json"))
  )
    fail(403, "طلب غير صالح");
  if (Number(r.headers.get("content-length")) > 4096) fail(413, "طلب كبير");
  const body = post ? await r.json().catch(() => null) : {};
  if (!body || typeof body !== "object") fail(400, "تحقّق من البيانات");
  const login = async (email, viaGoogle = false) => {
    if (viaGoogle && (email === owner || !email.endsWith("@gmail.com")))
      return new Response(null, {
        status: 303,
        headers: {
          location: "/account?verify=mail",
          "set-cookie": cookie("oauth", "", 0),
        },
      });
    await query(
      "INSERT INTO users(id,email,created) VALUES(?,?,?) ON CONFLICT(email) DO NOTHING",
      secret(16),
      email,
      now(),
    ).run();
    const user = await query(
      "SELECT * FROM users WHERE email=?",
      email,
    ).first();
    if (user.blocked) fail(403, "الحساب موقوف");
    const sid = secret(),
      ttl = email === owner ? 3600 * 4 : 86400 * 7;
    await query(
      "INSERT INTO sessions VALUES(?,?,?,?)",
      await digest(sid),
      user.id,
      "web",
      now() + ttl,
    ).run();
    const h = new Headers(apiHeaders);
    h.append("Set-Cookie", cookie("session", sid, ttl));
    if (viaGoogle) {
      h.append("Set-Cookie", cookie("oauth", "", 0));
      h.set("Location", "/account");
      return new Response(null, { status: 303, headers: h });
    }
    return json({ ok: true }, 200, Object.fromEntries(h));
  };
  if (p === "/api/email" && post) {
    if (!env.RESEND_API_KEY || !env.MAIL_FROM)
      fail(503, "خدمة البريد لم تُربط بعد");
    const email = norm(body.email);
    if (
      email.length > 254 ||
      !/^[^\s<>@,;]+@[^\s<>@,;]+\.[a-z]{2,}$/i.test(email)
    )
      fail(400, "تحقق من البريد");
    await limit("mail:" + ip, 15, 600);
    await limit("to:" + email, 1, 60);
    await limit("hour:" + email, 7, 3600);
    const code = (crypto.getRandomValues(new Uint32Array(1))[0] % 100000000)
      .toString()
      .padStart(8, "0");
    await query(
      "INSERT OR REPLACE INTO otp VALUES(?,?,?,0)",
      email,
      await otpHash(env, email, code),
      now() + 600,
    ).run();
    const sent = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + env.RESEND_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.MAIL_FROM,
        to: [email],
        subject: "رمز الدخول إلى FRAME",
        text:
          "رمز تسجيل الدخول إلى FRAME هو " +
          code +
          "\nصالح لعشر دقائق. لا تشاركه مع أي شخص.",
      }),
    });
    if (!sent.ok) fail(502, "تعذّر إرسال الرمز");
    return json({ ok: true });
  }
  if (p === "/api/verify" && post) {
    await limit("verify:" + ip, 25, 600);
    const email = norm(body.email);
    const otp = await query(
      "UPDATE otp SET tries=tries+1 WHERE email=? AND expires>? AND tries<5 RETURNING hash",
      email,
      now(),
    ).first();
    if (
      !otp ||
      !(await query(
        "DELETE FROM otp WHERE email=? AND hash=? AND expires>? RETURNING email",
        email,
        await otpHash(env, email, compact(body.code)),
        now(),
      ).first())
    )
      fail(400, "الرمز غير صحيح أو منتهي");
    return login(email);
  }
  if (p === "/api/google" && !post) {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET)
      return Response.redirect(origin + "/account?verify=google", 303);
    const state = secret();
    const q = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      redirect_uri: origin + "/api/google/callback",
      response_type: "code",
      scope: "openid email",
      state,
      prompt: "select_account",
    });
    return new Response(null, {
      status: 303,
      headers: {
        location: "https://accounts.google.com/o/oauth2/v2/auth?" + q,
        "set-cookie": cookie("oauth", state, 600),
        "cache-control": "no-store",
      },
    });
  }
  if (p === "/api/google/callback" && !post) {
    const state = readCookie(r, "oauth");
    if (
      !state ||
      state !== u.searchParams.get("state") ||
      !u.searchParams.get("code")
    )
      fail(403, "أعد بدء تسجيل الدخول");
    const token = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        code: u.searchParams.get("code"),
        grant_type: "authorization_code",
        redirect_uri: origin + "/api/google/callback",
      }),
    });
    if (!token.ok) fail(401, "تعذر التحقق من Google");
    const { access_token } = await token.json();
    const res = await fetch(
      "https://openidconnect.googleapis.com/v1/userinfo",
      { headers: { Authorization: "Bearer " + access_token } },
    );
    const info = await res.json();
    if (!res.ok || info.email_verified !== true || !info.email)
      fail(401, "البريد غير مؤكد");
    return login(norm(info.email), true);
  }
  if (p === "/api/pair" && post) {
    await limit("pair:" + ip, 30, 300);
    const row = await query(
      "DELETE FROM sessions WHERE kind='pair' AND token=? AND expires>? RETURNING uid",
      await digest(compact(body.code)),
      now(),
    ).first();
    if (!row) fail(401, "رمز الربط غير صحيح أو منتهي");
    const key = secret();
    const ok = await query(
      "INSERT INTO sessions SELECT ?,id,'device',? FROM users WHERE id=? AND blocked=0 RETURNING uid",
      await digest(key),
      now() + 86400 * 60,
      row.uid,
    ).first();
    if (!ok) fail(403, "الحساب متوقف");
    return json({ token: key });
  }
  const bearer = r.headers
    .get("authorization")
    ?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  const key = await digest(bearer || readCookie(r, "session") || "");
  const kind = bearer ? "device" : "web";
  const user = await query(
    "SELECT u.* FROM sessions s JOIN users u ON u.id=s.uid WHERE s.token=? AND s.kind=? AND s.expires>?",
    key,
    kind,
    now(),
  ).first();
  if (!user) fail(401, "سجّل الدخول واربط جهازك من 7lm.online");
  if (user.blocked) fail(403, "الحساب موقوف");
  const admin = user.email === owner,
    paid = !!user.paid || admin;
  if (kind === "web" && post && r.headers.get("origin") !== origin)
    fail(403, "تعذّر التحقق من الطلب");
  if (p === "/api/me")
    return json({
      email: user.email,
      owner: admin && kind === "web",
      paid,
      used: !!user.used,
      payment:
        (await query("SELECT value FROM settings WHERE key='payment'").first())
          ?.value || "",
    });
  if (!post) fail(405, "طريقة غير متاحة");
  if (p === "/api/logout") {
    await query("DELETE FROM sessions WHERE token=?", key).run();
    return json({ ok: true }, 200, { "set-cookie": cookie("session", "", 0) });
  }
  if (kind === "device") {
    if (p === "/api/begin") {
      if (!paid && user.used)
        fail(402, "انتهى الاستخدام المجاني. أدخل كود التفعيل في 7lm.online");
      if (!paid && body.preview)
        fail(
          402,
          "المعاينة القصيرة للمفعّلين. استخدم التصدير الكامل لمرة مجانية.",
        );
      const job = secret(16);
      const ok = await query(
        "UPDATE users SET job=?,job_until=? WHERE id=? AND blocked=0 AND (job IS NULL OR job_until<?) AND (used=0 OR paid=1 OR email=?) RETURNING id",
        job,
        now() + 86400,
        user.id,
        now(),
        owner,
      ).first();
      if (!ok) fail(409, "توجد معالجة جارية على حسابك");
      return json({ job });
    }
    if (p === "/api/finish" || p === "/api/cancel") {
      if (!/^[0-9a-f]{32}$/.test(body.job)) fail(400, "بيانات غير صالحة");
      const done = p === "/api/finish";
      if (done && user.completed === body.job) return json({ ok: true });
      const ok = await query(
        "UPDATE users SET job=NULL,job_until=NULL,used=CASE WHEN ? AND paid=0 AND email<>? THEN 1 ELSE used END,completed=CASE WHEN ? THEN job ELSE completed END WHERE id=? AND blocked=0 AND job=? AND job_until>=? RETURNING id",
        +done,
        owner,
        +done,
        user.id,
        body.job,
        now(),
      ).first();
      if (!ok) fail(409, "انتهى التفويض");
      return json({ ok: true });
    }
    fail(403, "هذا الإجراء من الموقع فقط");
  }
  if (p === "/api/link") {
    await limit("link:" + user.id, 15, 300);
    const code = secret(8);
    await db.batch([
      query("DELETE FROM sessions WHERE uid=? AND kind='pair'", user.id),
      query(
        "INSERT INTO sessions VALUES(?,?,'pair',?)",
        await digest(code),
        user.id,
        now() + 300,
      ),
    ]);
    return json({ code });
  }
  if (p === "/api/unlink") {
    await db.batch([
      query("DELETE FROM sessions WHERE uid=? AND kind!='web'", user.id),
      query("UPDATE users SET job=NULL,job_until=NULL WHERE id=?", user.id),
    ]);
    return json({ ok: true });
  }
  if (p === "/api/activate") {
    await limit("redeem:" + user.id, 12, 600);
    const hash = await digest(compact(body.code));
    const [a] = await db.batch([
      query(
        "UPDATE users SET paid=1 WHERE id=? AND blocked=0 AND EXISTS(SELECT 1 FROM codes WHERE uid=? AND hash=? AND expires>?) RETURNING id",
        user.id,
        user.id,
        hash,
        now(),
      ),
      query("DELETE FROM codes WHERE hash=? AND uid=?", hash, user.id),
    ]);
    if (!a.results.length)
      fail(400, "الكود غير صالح لهذا البريد أو سبق استخدامه");
    await event(user.id, "activate").run();
    return json({ ok: true });
  }
  if (!admin) fail(403, "للمالك فقط");
  if (p === "/api/payment") {
    const value = String(body.text || "").trim();
    if (value.length > 500) fail(400, "الحد الأقصى 500 حرف");
    await query(
      "INSERT OR REPLACE INTO settings VALUES('payment',?)",
      value,
    ).run();
    return json({ ok: true });
  }
  if (p === "/api/users") {
    const search = norm(body.search).slice(0, 254),
      offset = Math.max(0, Math.floor(Number(body.page) || 0)) * 40;
    const rows = await query(
      "SELECT id,email,blocked,used,paid,created,(SELECT expires FROM codes WHERE uid=users.id) code_until FROM users WHERE email<>? AND instr(email,?)>0 ORDER BY created DESC,id LIMIT 41 OFFSET ?",
      owner,
      search,
      offset,
    ).all();
    return json({
      rows: rows.results.slice(0, 40),
      more: rows.results.length > 40,
    });
  }
  if (p === "/api/manage") {
    const uid = body.id,
      action = body.action;
    const target = await query(
      "SELECT * FROM users WHERE id=? AND email<>?",
      uid,
      owner,
    ).first();
    if (!target) fail(404, "الحساب غير متاح");
    let commands = [],
      code;
    if (action === "issue") {
      if (target.blocked || target.paid) fail(409, "الحساب موقوف أو مفعّل");
      code = secret(16);
      commands.push(
        query(
          "INSERT OR REPLACE INTO codes VALUES(?,?,?)",
          await digest(code),
          uid,
          now() + 7 * 86400,
        ),
      );
    } else if (
      ["block", "resume", "revoke", "reset", "disconnect", "void"].includes(
        action,
      )
    ) {
      const sql = {
        block: "blocked=1",
        resume: "blocked=0",
        revoke: "paid=0,used=1",
        reset: "used=0",
        disconnect: "job=NULL",
        void: "id=id",
      };
      if (action !== "void")
        commands.push(
          query(
            "UPDATE users SET " +
              sql[action] +
              ",job=NULL,job_until=NULL WHERE id=?",
            uid,
          ),
        );
      if (["block", "disconnect", "revoke"].includes(action))
        commands.push(query("DELETE FROM sessions WHERE uid=?", uid));
      if (["block", "revoke", "void"].includes(action))
        commands.push(query("DELETE FROM codes WHERE uid=?", uid));
    } else fail(400, "إجراء غير متاح");
    await db.batch([...commands, event(uid, action)]);
    return json({ ok: true, code });
  }
  fail(404, "غير موجود");
}
export default {
  async fetch(r, env) {
    try {
      return await route(r, env);
    } catch (e) {
      return e instanceof Response
        ? e
        : json({ error: "تعذر الاتصال بالخدمة" }, 503);
    }
  },
  async scheduled(_, env) {
    await env.DB.batch(
      [
        "DELETE FROM sessions WHERE expires<?",
        "DELETE FROM otp WHERE expires<?",
        "DELETE FROM codes WHERE expires<?",
        "DELETE FROM limits WHERE until_at<?",
      ].map((s) => env.DB.prepare(s).bind(now())),
    );
  },
};
