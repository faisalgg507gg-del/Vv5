(() => {
  const $ = (id) => document.getElementById(id);
  const buttons = [...document.querySelectorAll("[data-play]")];
  const modes = [...document.querySelectorAll("[data-mode]")];
  let ctx,
    node,
    source,
    clip,
    running = false,
    mode = "orbit",
    phase = 0,
    epoch = 0,
    period = 6,
    offset = 0,
    started = 0,
    peaks = [];
  let frame = 0;
  const time = () => ctx?.currentTime || 0;
  const position = () => (running ? (offset + time() - started) % 12 : offset);
  const currentPhase = () =>
    phase + (running ? ((time() - epoch) * 360) / period : 0);
  const angle = () => {
    let p = currentPhase();
    if (mode === "reverse") p = -p;
    if (mode.endsWith("_arc"))
      p =
        (mode === "right_arc" ? 1 : -1) *
        (90 + 80 * Math.sin((p * Math.PI) / 180));
    if (mode === "fixed") p = phase;
    return ((p % 360) + 360) % 360;
  };
  async function bytes(url) {
    const r = await fetch(url);
    if (!r.ok) throw Error(url);
    return r.arrayBuffer();
  }
  const wave = $("wave").querySelector("canvas");
  const renderWave = () => {
    const ratio = devicePixelRatio || 1,
      w = wave.clientWidth,
      h = wave.clientHeight;
    if (!w || !peaks.length) return;
    if (
      wave.width !== Math.round(w * ratio) ||
      wave.height !== Math.round(h * ratio)
    ) {
      wave.width = w * ratio;
      wave.height = h * ratio;
    }
    const c = wave.getContext("2d");
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, w, h);
    for (let i = 0; i < w; i += 4) {
      const v = Math.max(3, h * peaks[Math.floor((i / w) * peaks.length)]);
      c.fillStyle = i / w <= position() / 12 ? "#c0fc50" : "#82887b";
      c.fillRect(i, (h - v) / 2, 2, v);
    }
  };
  fetch("peaks.json")
    .then((r) => r.json())
    .then((x) => {
      peaks = x;
      renderWave();
    })
    .catch(() => {});
  window.addEventListener("resize", renderWave);
  function show() {
    const a = angle(),
      at = position();
    $("angle").textContent = (Math.round(a) % 360) + "°";
    $("dial").setAttribute("aria-valuenow", Math.round(a) % 360);
    $("dial").style.setProperty("--angle", a + "deg");
    $("clock").textContent =
      "0:" + String(Math.floor(at)).padStart(2, "0") + " / 0:12";
    $("seek").value = at;
    $("speed").disabled = mode === "fixed";
    $("seconds").textContent = period + " ث";
    $("strength").textContent = $("mix").value + "%";
    modes.forEach((b) =>
      b.setAttribute("aria-pressed", b.dataset.mode === mode),
    );
    node?.port.postMessage({ degrees: a, mix: $("mix").value / 100 });
    renderWave();
  }
  function animate() {
    show();
    if (running) frame = requestAnimationFrame(animate);
  }
  function sync() {
    buttons.forEach((b, i) => {
      const label = running
        ? "إيقاف مؤقت"
        : i === 0
          ? "جرّب الصوت"
          : "شغّل المقطع";
      b.setAttribute("aria-label", label);
      b.setAttribute("aria-pressed", running);
      if (b.querySelector("span")) b.querySelector("span").textContent = label;
      b.querySelector("use").setAttribute(
        "href",
        running ? "#pause" : i === 0 ? "#headset" : "#play",
      );
    });
    cancelAnimationFrame(frame);
    animate();
  }
  function playFrom(t) {
    if (source) {
      source.stop();
      source.disconnect();
    }
    offset = t;
    started = time();
    if (!running) return;
    source = ctx.createBufferSource();
    source.buffer = clip;
    source.loop = true;
    source.connect(node);
    source.start(0, t);
  }
  async function toggle() {
    if (running) {
      phase = mode === "fixed" ? phase : currentPhase();
      offset = position();
      running = false;
      source.stop();
      source.disconnect();
      source = null;
      sync();
      await ctx.suspend();
      return;
    }
    $("audioError").textContent = "";
    buttons.forEach((b) => (b.disabled = true));
    try {
      if (!ctx) ctx = new AudioContext({ sampleRate: 48000 });
      await ctx.resume();
      if (!node) {
        const [data, weights] = await Promise.all([
          bytes("tones.wav"),
          bytes("ears.bin"),
          ctx.audioWorklet.addModule("ears.js"),
        ]);
        const sha = Array.from(
          new Uint8Array(await crypto.subtle.digest("SHA-256", weights)),
          (v) => v.toString(16).padStart(2, "0"),
        ).join("");
        if (
          sha !==
          "f38d77a4bd57b054794b9b4d37952aaaec948369bf54ef608b65ae13fd5afc02"
        )
          throw Error();
        clip = await ctx.decodeAudioData(data);
        node = new AudioWorkletNode(ctx, "frame-ears", {
          outputChannelCount: [2],
          processorOptions: { weights },
        });
        node.connect(ctx.destination);
      }
      epoch = time();
      running = true;
      playFrom(offset);
      sync();
    } catch {
      running = false;
      sync();
      $("audioError").textContent =
        "تعذّر تشغيل العينة. افتح الموقع باتصال آمن في متصفح يدعم AudioWorklet.";
      $("audioError").scrollIntoView({ block: "center" });
    } finally {
      buttons.forEach((b) => (b.disabled = false));
    }
  }
  buttons.forEach((b) => (b.onclick = toggle));
  function setMode(next, fixed = angle()) {
    phase = next === "fixed" ? fixed : 0;
    mode = next;
    epoch = time();
    show();
  }
  modes.forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
  document
    .querySelectorAll("[data-place]")
    .forEach((b) => (b.onclick = () => setMode("fixed", +b.dataset.place)));
  const dial = $("dial");
  function drag(e) {
    const r = dial.getBoundingClientRect();
    setMode(
      "fixed",
      (Math.atan2(
        e.clientX - r.x - r.width / 2,
        r.y + r.height / 2 - e.clientY,
      ) *
        180) /
        Math.PI,
    );
  }
  dial.onpointerdown = (e) => {
    dial.setPointerCapture(e.pointerId);
    drag(e);
  };
  dial.onpointermove = (e) => {
    if (dial.hasPointerCapture(e.pointerId)) drag(e);
  };
  dial.onkeydown = (e) => {
    if (
      ![
        "ArrowUp",
        "ArrowRight",
        "ArrowDown",
        "ArrowLeft",
        "Home",
        "End",
      ].includes(e.key)
    )
      return;
    e.preventDefault();
    setMode(
      "fixed",
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? 359
          : angle() + (["ArrowUp", "ArrowRight"].includes(e.key) ? 5 : -5),
    );
  };
  $("speed").oninput = () => {
    if (mode !== "fixed") phase = currentPhase();
    epoch = time();
    period = +$("speed").value;
    show();
  };
  $("mix").oninput = show;
  $("seek").oninput = (e) => {
    playFrom(+e.target.value);
    show();
  };
  $("replay").onclick = () => {
    playFrom(0);
    if (mode !== "fixed") phase = 0;
    epoch = time();
    show();
  };
  $("defaults").onclick = () => {
    $("speed").value = period = 6;
    $("mix").value = 100;
    setMode("orbit");
    $("replay").click();
  };
  $("compare").oninput = (e) =>
    e.target.parentNode.style.setProperty("--p", e.target.value + "%");
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && running) toggle();
  });
  show();
})();
