const { chromium } = require("@playwright/test");
const fs = require("node:fs");
const http = require("node:http");
const assert = require("node:assert/strict");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const tempDir = fs.mkdtempSync(
  path.join(require("node:os").tmpdir(), "screenity-rnnoise-")
);
const speechFile = path.join(tempDir, "speech.f32");
execFileSync("ffmpeg", [
  "-hide_banner",
  "-loglevel",
  "error",
  "-f",
  "lavfi",
  "-i",
  "flite=text='This is a microphone recording. The voice should remain clear while steady background fan noise is reduced. We are checking the screen recorder audio filter.':voice=slt",
  "-ar",
  "48000",
  "-ac",
  "1",
  "-f",
  "f32le",
  speechFile,
]);
const modules = {
  "/micFilter.js": () =>
    fs
      .readFileSync(root + "/src/pages/utils/micFilter.js", "utf8")
      .replace('"@sapphi-red/web-noise-suppressor"', '"/vendor.js"')
      .replace('"./micGain"', '"/micGain.js"')
      .replace('"./micFilterSettings"', '"/micFilterSettings.js"')
      .replace('"./micLevel"', '"/micLevel.js"'),
  "/micLevel.js": () =>
    fs.readFileSync(root + "/src/pages/utils/micLevel.js", "utf8"),
  "/micGain.js": () =>
    fs.readFileSync(root + "/src/pages/utils/micGain.js", "utf8"),
  "/micFilterSettings.js": () =>
    fs.readFileSync(root + "/src/pages/utils/micFilterSettings.js", "utf8"),
  "/vendor.js": () =>
    fs.readFileSync(
      root + "/node_modules/@sapphi-red/web-noise-suppressor/dist/index.js",
      "utf8"
    ),
};
const server = http.createServer((req, res) => {
  try {
    if (req.url === "/") {
      res.setHeader("Content-Type", "text/html");
      res.end("<!doctype html><title>Local audio filter check</title>");
      return;
    }
    if (modules[req.url]) {
      res.setHeader("Content-Type", "text/javascript");
      res.end(modules[req.url]());
      return;
    }
    if (req.url === "/speech.f32") {
      res.end(fs.readFileSync(speechFile));
      return;
    }
    if (req.url.startsWith("/broken/")) {
      res.end(Buffer.from([0, 97, 115, 109]));
      return;
    }
    if (
      [
        "/micLevelWorklet.js",
        "/rnnoise/workletProcessor.js",
        "/rnnoise/rnnoise.wasm",
        "/rnnoise/rnnoise_simd.wasm",
      ].includes(req.url)
    ) {
      res.setHeader(
        "Content-Type",
        req.url.endsWith(".wasm") ? "application/wasm" : "text/javascript"
      );
      res.end(fs.readFileSync(root + "/build" + req.url));
      return;
    }
    res.writeHead(404);
    res.end();
  } catch (e) {
    res.writeHead(500);
    res.end(String(e));
  }
});
(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const browser = await chromium.launch({
    executablePath:
      process.env.SCREENITY_TEST_CHROME || "/opt/google/chrome/chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-gpu"],
  });
  try {
    const page = await browser.newPage();
    page.on("pageerror", (error) => console.error("PAGE", error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    const result = await page.evaluate(async () => {
      let status;
      const notices = [];
      window.chrome = {
        runtime: {
          getURL: (path) => "/" + path,
          sendMessage: async (msg) => notices.push(msg),
        },
        storage: {
          local: {
            set: async (data) => {
              status = data.lastMicFilterStatus;
            },
          },
        },
        i18n: { getMessage: (key) => key },
      };
      const { createMicProcessingChain } = await import("/micFilter.js");
      const speech = new Float32Array(
        await (await fetch("/speech.f32")).arrayBuffer()
      );
      const rate = 48000,
        lead = rate * 5,
        length = speech.length + lead + rate * 2;
      const signal = new Float32Array(length);
      let seed = 17;
      for (let i = 0; i < length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const time = i / rate;
        signal[i] =
          0.001 * Math.sin(2 * Math.PI * 110 * time) +
          0.001 * Math.sin(2 * Math.PI * 220 * time) +
          0.04 * ((seed / 4294967296) * 2 - 1);
        if (i >= lead && i - lead < speech.length)
          signal[i] += speech[i - lead] * 0.7;
      }
      const render = async (
        settings,
        muted = false,
        system = false,
        sampleRate = 48000
      ) => {
        const ctx = new OfflineAudioContext(1, length, sampleRate);
        const chain = await createMicProcessingChain(ctx, 1.5, {
          ...settings,
          micAutoLevel: false,
        });
        const selected = status;
        chain.processedOutput.connect(ctx.destination);
        if (muted) chain.output.gain.value = 0;
        const src = ctx.createBufferSource();
        src.buffer = ctx.createBuffer(1, length, sampleRate);
        src.buffer.getChannelData(0).set(signal);
        src.connect(chain.input);
        src.start();
        if (system) {
          const shared = ctx.createConstantSource();
          shared.offset.value = 0.05;
          shared.connect(ctx.destination);
          shared.start();
        }
        const audio = (await ctx.startRendering()).getChannelData(0);
        return { audio, selected };
      };
      const rms = (audio, start, end) => {
        let sum = 0;
        for (let i = start; i < end; i++) sum += audio[i] * audio[i];
        return Math.sqrt(sum / (end - start));
      };
      const raw = await render({ micFilter: "browser" });
      const filtered = await render({ micFilter: "rnnoise" });
      const muted = await render({ micFilter: "rnnoise" }, true, true);
      const off = await render({ micNoiseSuppression: false });
      const badRate = await render(
        { micFilter: "rnnoise" },
        false,
        false,
        44100
      );
      const fanStart = rate * 4,
        fanEnd = rate * 4.8;
      const noiseIn = rms(raw.audio, fanStart, fanEnd),
        noiseOut = rms(filtered.audio, fanStart, fanEnd);
      const noiseTailIn = rms(
          raw.audio,
          length - rate * 1.5,
          length - rate * 0.5
        ),
        noiseTailOut = rms(
          filtered.audio,
          length - rate * 1.5,
          length - rate * 0.5
        );
      const speechOut = rms(
        filtered.audio,
        lead + rate * 0.5,
        Math.min(length - rate * 2, lead + rate * 5)
      );
      return {
        noiseTailIn,
        noiseTailOut,
        noiseIn,
        noiseOut,
        reductionDb: 20 * Math.log10(noiseIn / noiseOut),
        tailReductionDb: 20 * Math.log10(noiseTailIn / noiseTailOut),
        speechOut,
        selected: filtered.selected,
        offMode: off.selected.mode,
        browserMode: raw.selected.mode,
        fallbackMode: badRate.selected.mode,
        fallbackReason: badRate.selected.reason,
        mutedSystem: rms(muted.audio, rate, rate * 2),
        offDelta: Math.max(
          ...off.audio
            .slice(rate, rate * 2)
            .map((v, i) => Math.abs(v - raw.audio[rate + i]))
        ),
        noticeCount: notices.length,
      };
    });
    assert.equal(result.selected.mode, "rnnoise");
    assert.ok(
      result.tailReductionDb > 20,
      `insufficient residual-noise reduction after speech: ${result.tailReductionDb}`
    );
    assert.ok(result.speechOut > 0.005, `speech missing: ${result.speechOut}`);
    assert.ok(
      Math.abs(result.mutedSystem - 0.05) < 1e-6,
      "mic mute/system audio changed"
    );
    assert.ok(result.offDelta < 1e-6, "master off changed raw audio");
    assert.equal(result.offMode, "off");
    assert.equal(result.browserMode, "browser");
    assert.equal(result.fallbackMode, "browser");
    assert.ok(result.noticeCount >= 1, "fallback notification missing");
    const dynamics = await page.evaluate(async () => {
      const { createMicProcessingChain } = await import("/micFilter.js");
      const rate = 48000,
        length = rate * 10;
      const fixture = new Float32Array(length);
      for (let i = 0; i < length; i++) {
        const t = i / rate;
        const amplitude = t < 3 ? 0.02 : t < 6 ? 0.3 : t < 8 ? 0 : 1.1;
        fixture[i] = amplitude * Math.sin(2 * Math.PI * 440 * t);
      }
      const run = async (enabled) => {
        const ctx = new OfflineAudioContext(1, length, rate);
        const chain = await createMicProcessingChain(ctx, 1.5, {
          micNoiseSuppression: false,
          micAutoLevel: enabled,
        });
        chain.processedOutput.connect(ctx.destination);
        const src = ctx.createBufferSource();
        src.buffer = ctx.createBuffer(1, length, rate);
        src.buffer.getChannelData(0).set(fixture);
        src.connect(chain.input);
        src.start();
        const data = (await ctx.startRendering()).getChannelData(0);
        const rms = (start, end) => {
          let sum = 0;
          for (let i = start * rate; i < end * rate; i++)
            sum += data[i] * data[i];
          return Math.sqrt(sum / ((end - start) * rate));
        };
        let peak = 0;
        for (const value of data) peak = Math.max(peak, Math.abs(value));
        return {
          quiet: rms(2, 3),
          loud: rms(5, 6),
          silence: rms(6.5, 7.5),
          peak,
        };
      };
      return { automatic: await run(true), manual: await run(false) };
    });
    assert.ok(
      dynamics.automatic.quiet > dynamics.manual.quiet * 2,
      "quiet speech was not raised"
    );
    assert.ok(
      dynamics.automatic.loud < dynamics.manual.loud * 0.6,
      "loud speech was not balanced"
    );
    assert.ok(
      dynamics.automatic.peak <= 0.92001 && dynamics.manual.peak <= 0.92001,
      "peak protection failed"
    );
    assert.equal(
      dynamics.automatic.silence,
      0,
      "silence was amplified into noise"
    );
    console.log(
      "PASS: automatic quiet/loud voice balancing, silent pauses, and peak protection with auto volume on/off.",
      JSON.stringify(dynamics)
    );
    // Exercise actual WASM initialization failure in a fresh page/module cache.
    await page.reload();
    const broken = await page.evaluate(async () => {
      let status;
      let notified = false;
      window.chrome = {
        runtime: {
          getURL: (p) => (p.endsWith(".wasm") ? "/broken/" + p : "/" + p),
          sendMessage: async () => {
            notified = true;
          },
        },
        storage: {
          local: {
            set: async (d) => {
              status = d.lastMicFilterStatus;
            },
          },
        },
        i18n: { getMessage: (k) => k },
      };
      const { createMicProcessingChain } = await import("/micFilter.js");
      const ctx = new OfflineAudioContext(1, 48000, 48000);
      const chain = await createMicProcessingChain(ctx, 1.5, {
        micFilter: "rnnoise",
        micAutoLevel: false,
      });
      chain.processedOutput.connect(ctx.destination);
      const source = ctx.createConstantSource();
      source.offset.value = 0.1;
      source.connect(chain.input);
      source.start();
      const audio = (await ctx.startRendering()).getChannelData(0);
      return { status, notified, sample: audio[24000] };
    });
    assert.equal(broken.status.mode, "browser");
    assert.equal(broken.notified, true);
    assert.ok(
      Math.abs(broken.sample - 0.15) < 1e-6,
      "WASM failure silenced microphone"
    );
    console.log(
      "PASS: corrupt WASM falls back to browser processing, keeps microphone audible and notifies the user."
    );
    console.log(
      "PASS: real Chrome RNNoise/WASM, residual-noise suppression after speech, synthesized speech retained, gain/mute/system audio, master off, browser mode, and unsupported-rate fallback."
    );
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error.stack);
  server.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
  process.exitCode = 1;
});
