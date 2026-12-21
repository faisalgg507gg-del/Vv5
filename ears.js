// Browser inference uses the same 16-64-64-224 model as the native apps.
class Binaural extends AudioWorkletProcessor {
  constructor({ processorOptions: { weights } }) {
    super();
    this.w = new Float32Array(weights);
    this.input = new Float32Array(16);
    this.a = new Float32Array(64);
    this.b = new Float32Array(64);
    this.h = new Float32Array(224);
    this.next = new Float32Array(224);
    this.buf = new Float32Array(224);
    this.at = 0;
    this.pos = 0;
    this.degrees = 0;
    this.mix = 1;
    this.port.onmessage = ({ data }) => Object.assign(this, data);
    this.predict(this.h);
  }
  dense(x, y, k, bias, linear = false) {
    for (let i = 0; i < y.length; i++) {
      let v = this.w[bias + i];
      for (let j = 0; j < x.length; j++) v += x[j] * this.w[k++];
      y[i] = linear ? v / 4 : Math.tanh(v);
    }
  }
  predict(h) {
    const t = (this.degrees * Math.PI) / 180;
    for (let i = 0; i < 8; i++) {
      this.input[i] = Math.sin((i + 1) * t);
      this.input[i + 8] = Math.cos((i + 1) * t);
    }
    this.dense(this.input, this.a, 0, 1024);
    this.dense(this.a, this.b, 1088, 5184);
    this.dense(this.b, h, 5248, 19584, true);
  }
  process(inputs, outputs) {
    const x = inputs[0][0];
    if (!x) return true;
    const [left, right] = outputs[0];
    for (let i = 0; i < x.length; i++) {
      if (!this.pos) this.predict(this.next);
      this.buf[this.at] = this.buf[this.at + 112] = x[i];
      let l = 0,
        r = 0,
        f = this.pos / 480;
      for (let j = 0; j < 112; j++) {
        const s = this.buf[this.at + j],
          k = j + 112;
        l += s * (this.h[j] + (this.next[j] - this.h[j]) * f);
        r += s * (this.h[k] + (this.next[k] - this.h[k]) * f);
      }
      left[i] = Math.max(
        -0.999,
        Math.min(0.999, (1 - this.mix) * x[i] + 0.74 * this.mix * l),
      );
      right[i] = Math.max(
        -0.999,
        Math.min(0.999, (1 - this.mix) * x[i] + 0.74 * this.mix * r),
      );
      if (--this.at < 0) this.at = 111;
      if (++this.pos === 480) {
        const temp = this.next;
        this.next = this.h;
        this.h = temp;
        this.pos = 0;
      }
    }
    return true;
  }
}
registerProcessor("frame-ears", Binaural);
