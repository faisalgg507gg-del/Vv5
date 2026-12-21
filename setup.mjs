/** Run on the domain owner's computer. No keys are stored in source. */
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  readFileSync,
  createReadStream,
  existsSync,
  writeFileSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";
const binaries = resolve(process.argv[3] || ".");
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const task = process.argv[2] || "check";
const cli = "node_modules/wrangler/bin/wrangler.js";
if (!existsSync(cli)) throw Error("شغّل npm ci أولًا");
process.env.WRANGLER_SEND_METRICS = "false";
process.env.WRANGLER_HIDE_BANNER = "true";
function execute(args, { capture = false, input } = {}) {
  const r = spawnSync(process.execPath, args, {
    encoding: "utf8",
    input,
    stdio: [
      input ? "pipe" : "inherit",
      capture ? "pipe" : "inherit",
      "inherit",
    ],
  });
  if (r.status !== 0) throw Error("تعذر التنفيذ " + args.join(" "));
  return r.stdout;
}
const cf = (args, options) => execute([cli, ...args], options);
const files = [];
for (const line of readFileSync("RELEASES.sha256", "utf8")
  .trim()
  .split(/\r?\n/)) {
  const [sum, name] = line.split(/\s+/);
  if (!["FRAME-Orbit.apk", "FRAME-Orbit-Windows.zip"].includes(name))
    throw Error("اسم غير متوقع");
  const file = join(binaries, name);
  if (task === "upload" || task === "verify") {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    if (hash.digest("hex") !== sum) throw Error("البصمة غير مطابقة " + name);
    console.log("PASS", name);
    files.push({ file, name });
  }
}
const config = "wrangler.jsonc";
const raw = readFileSync(config, "utf8");
const bucket = "frame-releases-7lm";
switch (task) {
  case "check":
    for (const name of ["audio", "service", "runtime"])
      execute(["tests/" + name + ".mjs"]);
    cf(["deploy", "--dry-run"]);
    break;
  case "verify":
    break;
  case "create":
    if (!raw.includes("SET_D1_ID")) throw Error("قاعدة البيانات مرتبطة بالفعل");
    cf(["d1", "create", "frame-licenses", "--update-config=false"]);
    cf(["r2", "bucket", "create", bucket, "--update-config=false"]);
    break;
  case "bind": {
    const rows = JSON.parse(cf(["d1", "list", "--json"], { capture: true }));
    const id = rows.find((row) => row.name === "frame-licenses")?.uuid;
    if (!id || !/^[0-9a-f-]{36}$/i.test(id))
      throw Error("لم أجد قاعدة frame-licenses");
    if (!raw.includes("SET_D1_ID") && !raw.includes(id))
      throw Error("معرّف قاعدة البيانات مختلف");
    writeFileSync(config, raw.replace("SET_D1_ID", id));
    cf(["d1", "migrations", "apply", "frame-licenses", "--remote"]);
    break;
  }
  case "upload":
    for (const { name, file } of files)
      cf([
        "r2",
        "object",
        "put",
        bucket + "/" + name,
        "--file",
        file,
        "--remote",
      ]);
    break;
  case "deploy": {
    if (raw.includes("SET_D1_ID")) throw Error("اربط قاعدة البيانات أولًا");
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    const domain = await rl.question(
      "لتأكيد نشر الموقع على النطاق اكتب 7lm.online ثم اضغط Enter\n",
    );
    rl.close();
    if (domain !== "7lm.online") throw Error("لم يتم النشر");
    cf(["deploy"]);
    break;
  }
  case "secrets":
    for (const key of [
      "GOOGLE_CLIENT_ID",
      "GOOGLE_CLIENT_SECRET",
      "RESEND_API_KEY",
    ])
      cf(["secret", "put", key]);
    cf(["secret", "put", "AUTH_SECRET"], {
      input: randomBytes(48).toString("hex") + "\n",
    });
    break;
  default:
    throw Error("check | create | bind | verify | upload | deploy | secrets");
}
