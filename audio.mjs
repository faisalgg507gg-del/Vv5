import { strict as assert } from "node:assert";
import fs from "node:fs";
import vm from "node:vm";
import crypto from "node:crypto";
let processor;
vm.runInNewContext(fs.readFileSync("dist/ears.js", "utf8"), {
  AudioWorkletProcessor: class {
    port = {};
  },
  registerProcessor(n, p) {
    processor = p;
  },
});
const weights = fs.readFileSync("dist/ears.bin");
const info = JSON.parse(fs.readFileSync("dist/ears.json", "utf8"));
assert.equal(
  crypto.createHash("sha256").update(weights).digest("hex"),
  info.sha256,
);
const h = new processor({
  processorOptions: {
    weights: weights.buffer.slice(
      weights.byteOffset,
      weights.byteOffset + weights.length,
    ),
  },
});
const ref = JSON.parse(fs.readFileSync("tests/response.json", "utf8"));
for (const [theta, expected] of Object.entries(ref)) {
  h.degrees = Number(theta);
  h.predict(h.h);
  const err = Math.max(...h.h.map((v, i) => Math.abs(v - expected[i])));
  assert(err < 0.00001);
  const x = new Float32Array(128),
    l = new Float32Array(128),
    r = new Float32Array(128);
  x[0] = 0.4;
  h.pos = 0;
  h.process([[x]], [[l, r]]);
  for (let i = 0; i < 112; i++) {
    assert(Math.abs(l[i] - 0.4 * 0.74 * expected[i]) < 0.00001);
    assert(Math.abs(r[i] - 0.4 * 0.74 * expected[i + 112]) < 0.00001);
  }
  console.log("PASS angle", theta, "max error", err);
}
