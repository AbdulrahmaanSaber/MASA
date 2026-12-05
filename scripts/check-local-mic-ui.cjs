const { chromium } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const messages = JSON.parse(
  fs.readFileSync(path.join(root, "build/_locales/en/messages.json"), "utf8")
);
const server = http.createServer((req, res) => {
  const relative = new URL(req.url, "http://local").pathname.slice(1);
  const file = path.resolve(root, "build", relative);
  if (
    !file.startsWith(path.join(root, "build") + path.sep) ||
    !fs.existsSync(file) ||
    !fs.statSync(file).isFile()
  ) {
    res.writeHead(404);
    res.end();
    return;
  }
  const types = {
    ".js": "text/javascript",
    ".html": "text/html",
    ".wasm": "application/wasm",
    ".css": "text/css",
    ".png": "image/png",
  };
  res.setHeader(
    "Content-Type",
    types[path.extname(file)] || "application/octet-stream"
  );
  res.end(fs.readFileSync(file));
});
(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const browser = await chromium.launch({
    executablePath:
      process.env.SCREENITY_TEST_CHROME || "/opt/google/chrome/chrome",
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-gpu",
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 660, height: 780 },
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript((messages) => {
      window.__tracks = [];
      window.__contexts = [];
      window.__storageListeners = [];
      window.__settings = {
        defaultAudioInput: "default",
        micGain: 1.5,
        micAutoLevel: true,
        micNoiseSuppression: true,
        micFilter: "rnnoise",
        recording: false,
        pendingRecording: false,
      };
      const realGetUserMedia = navigator.mediaDevices.getUserMedia.bind(
        navigator.mediaDevices
      );
      navigator.mediaDevices.getUserMedia = async (options) => {
        if (window.__deny) {
          const error = new Error("Denied");
          error.name = "NotAllowedError";
          throw error;
        }
        if (window.__delay)
          await new Promise((resolve) => {
            window.__releasePermission = resolve;
          });
        const stream = await realGetUserMedia(options);
        window.__tracks.push(...stream.getTracks());
        return stream;
      };
      const NativeAudioContext = window.AudioContext;
      window.AudioContext = class extends NativeAudioContext {
        constructor(...args) {
          super(...args);
          window.__contexts.push(this);
        }
      };
      window.chrome = {
        runtime: {
          getURL: (p) => "/" + p,
          sendMessage: async () => ({ ok: true }),
        },
        i18n: { getMessage: (k) => messages[k]?.message || k },
        storage: {
          local: {
            get: async (keys) =>
              Object.fromEntries(keys.map((k) => [k, window.__settings[k]])),
            set: async (values) => Object.assign(window.__settings, values),
          },
          onChanged: {
            addListener: (f) => window.__storageListeners.push(f),
            removeListener: (f) => {
              window.__storageListeners = window.__storageListeners.filter(
                (x) => x !== f
              );
            },
          },
        },
      };
    }, messages);
    await page.goto(`http://127.0.0.1:${server.address().port}/miccheck.html`);
    await page
      .getByRole("heading", { name: "Check your voice before recording" })
      .waitFor();
    assert.equal(
      await page.evaluate(() => window.__tracks.length),
      0,
      "microphone opened before explicit check"
    );
    await page
      .getByRole("button", { name: "Start microphone check", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Stop check", exact: true })
      .waitFor();
    await page.waitForFunction(() =>
      document.body.textContent.includes("dBFS")
    );
    assert.ok(
      await page.evaluate(() =>
        window.__tracks.some((t) => t.readyState === "live")
      ),
      "no live test microphone"
    );
    assert.ok(
      (await page.getByRole("meter").getAttribute("aria-valuenow")) !== null
    );
    await page.screenshot({ path: "/tmp/screenity-mic-check.png" });
    await page.getByRole("button", { name: "Stop check", exact: true }).click();
    await page.waitForFunction(
      () =>
        window.__tracks.every((t) => t.readyState === "ended") &&
        window.__contexts.every((c) => c.state === "closed")
    );
    // A recording in another tab must release the preview microphone immediately.
    await page
      .getByRole("button", { name: "Start microphone check", exact: true })
      .click();
    await page.waitForFunction(() =>
      document.body.textContent.includes("dBFS")
    );
    await page.evaluate(() => {
      window.__settings.pendingRecording = true;
      for (const f of window.__storageListeners)
        f({ pendingRecording: { newValue: true } }, "local");
    });
    await page.waitForFunction(
      () =>
        window.__tracks.every((t) => t.readyState === "ended") &&
        window.__contexts.every((c) => c.state === "closed")
    );
    assert.equal(
      await page
        .getByRole("button", { name: "Start microphone check", exact: true })
        .isDisabled(),
      true
    );
    await page.evaluate(() => {
      window.__settings.pendingRecording = false;
      for (const f of window.__storageListeners)
        f({ pendingRecording: { newValue: false } }, "local");
    });
    await page
      .getByRole("button", { name: "Start microphone check", exact: true })
      .click();
    await page.waitForFunction(() =>
      document.body.textContent.includes("dBFS")
    );
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await page.waitForFunction(
      () =>
        window.__tracks.every((t) => t.readyState === "ended") &&
        window.__contexts.every((c) => c.state === "closed")
    );
    await page.reload();
    // Cancelling while permissions are pending must stop the late stream too.
    await page.evaluate(() => {
      window.__delay = true;
    });
    await page
      .getByRole("button", { name: "Start microphone check", exact: true })
      .click();
    await page.waitForFunction(
      () => typeof window.__releasePermission === "function"
    );
    await page.getByRole("button", { name: "Stop check", exact: true }).click();
    await page.evaluate(() => {
      window.__delay = false;
      window.__releasePermission();
    });
    await page.waitForFunction(
      () =>
        window.__tracks.length > 0 &&
        window.__tracks.every((t) => t.readyState === "ended")
    );
    assert.equal(
      await page.evaluate(() => window.__contexts.length),
      0,
      "cancelled request opened an audio context"
    );
    await page.evaluate(() => {
      window.__deny = true;
    });
    await page
      .getByRole("button", { name: "Start microphone check", exact: true })
      .click();
    await page.getByRole("alert").waitFor();
    assert.match(
      await page.getByRole("alert").textContent(),
      /Could not open the microphone/
    );
    assert.deepEqual(errors, [], "uncaught UI errors");
    console.log(
      "PASS: built microphone check UI, explicit capture, live meter, Stop/pagehide release, recording handoff, pending-permission cancellation, and denied-permission feedback."
    );
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
})().catch((error) => {
  console.error(error.stack);
  server.close();
  process.exitCode = 1;
});
