// Rebuild the README artwork and capture the real MicCheck UI using synthetic
// speech. No physical microphone, user recording, network asset or API is used.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");
const { spawnSync } = require("node:child_process");
const { chromium } = require("@playwright/test");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "media/readme");
const messages = JSON.parse(
  fs.readFileSync(path.join(root, "build/_locales/en/messages.json"))
);
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "masa-readme-"));
const speech = path.join(temporary, "demo.wav");
const server = http.createServer((request, response) => {
  const pathname = new URL(request.url, "http://local").pathname;
  const relative =
    pathname.startsWith("/media/readme/") || pathname.startsWith("/src/assets/")
      ? pathname
      : "/build" + pathname;
  const file = path.resolve(root, "." + decodeURIComponent(relative));
  if (
    !file.startsWith(root + path.sep) ||
    !fs.existsSync(file) ||
    !fs.statSync(file).isFile()
  ) {
    response.writeHead(404).end();
    return;
  }
  const types = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript",
    ".css": "text/css",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".wasm": "application/wasm",
  };
  response.setHeader(
    "Content-Type",
    types[path.extname(file)] || "application/octet-stream"
  );
  response.end(fs.readFileSync(file));
});

async function main() {
  const generated = spawnSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "flite=text='Welcome to MASA. Check your microphone before recording. Your voice stays on your own computer. Record your screen and share your ideas clearly.':voice=slt",
      "-af",
      "volume=1.5",
      "-ar",
      "48000",
      "-ac",
      "1",
      "-y",
      speech,
    ],
    { encoding: "utf8" }
  );
  if (generated.error || generated.status !== 0)
    throw new Error(generated.error?.message || generated.stderr);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({
    executablePath:
      process.env.SCREENITY_TEST_CHROME || "/opt/google/chrome/chrome",
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-gpu",
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-audio-capture=${speech}`,
    ],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 660, height: 780 },
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript((messages) => {
      const settings = {
        defaultAudioInput: "default",
        micGain: 1.5,
        micAutoLevel: true,
        micNoiseSuppression: true,
        micFilter: "rnnoise",
        recording: false,
        pendingRecording: false,
      };
      window.chrome = {
        runtime: {
          getURL: (p) => "/" + p,
          sendMessage: async () => ({ ok: true }),
        },
        i18n: { getMessage: (key) => messages[key]?.message || key },
        storage: {
          local: {
            get: async (keys) =>
              Object.fromEntries(keys.map((key) => [key, settings[key]])),
            set: async (values) => Object.assign(settings, values),
          },
          onChanged: { addListener() {}, removeListener() {} },
        },
      };
    }, messages);
    await page.goto(base + "/miccheck.html");
    await page
      .getByRole("button", { name: "Start microphone check", exact: true })
      .click();
    // The label and meter must come from the real processing chain, never from
    // DOM replacement. This is demonstration input, not a quality benchmark.
    await page.waitForFunction(
      () => {
        const value = Number(
          document
            .querySelector('[role="meter"]')
            ?.getAttribute("aria-valuenow")
        );
        return (
          value > -33 &&
          value < -8 &&
          document.body.textContent.includes("Good recording level")
        );
      },
      null,
      { timeout: 30000 }
    );
    await page.screenshot({
      path: path.join(output, "microphone-check.png"),
      animations: "disabled",
    });
    await page.getByRole("button", { name: "Stop check", exact: true }).click();
    if (errors.length) throw new Error(errors.join("\n"));
    await page.close();

    const artwork = await browser.newPage({
      viewport: { width: 1600, height: 1120 },
    });
    await artwork.goto(base + "/media/readme/design.html");
    await artwork.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((image) => image.decode()));
    });
    for (const id of ["hero", "audio", "install"]) {
      await artwork.evaluate((id) => {
        for (const section of document.querySelectorAll(".art"))
          section.style.display = section.id === id ? "block" : "none";
        window.scrollTo(0, 0);
      }, id);
      const box = await artwork.locator("#" + id).boundingBox();
      await artwork.setViewportSize({
        width: 1600,
        height: Math.ceil(box.height),
      });
      await artwork
        .locator("#" + id)
        .screenshot({
          path: path.join(output, id + ".png"),
          animations: "disabled",
        });
    }
    console.log(
      "Created hero.png, audio.png, install.png and the actual microphone-check.png screenshot."
    );
  } finally {
    await browser.close();
  }
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => {
    server.close();
    fs.rmSync(temporary, { recursive: true, force: true });
  });
