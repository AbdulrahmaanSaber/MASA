// Reproducible vector identity and its Chrome PNG sizes. No external assets.
const { chromium } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const assets = path.join(root, "src/assets");
const shape =
  '<rect width="128" height="128" rx="30" fill="#6754D5"/><path d="M32 91V38L64 71L96 38V91" stroke="white" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" fill="none"/>';
const mark = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128" role="img" aria-label="MASA"><title>MASA</title>${shape}</svg>`;
const wordmark = `<svg xmlns="http://www.w3.org/2000/svg" width="147" height="31" viewBox="0 0 147 31" role="img" aria-label="MASA"><title>MASA</title><g transform="translate(0 1) scale(.2265625)">${shape}</g><text x="40" y="24" fill="#20233C" font-family="Arial,sans-serif" font-size="25" font-weight="700" letter-spacing="2">MASA</text></svg>`;
for (const file of ["masa-mark.svg", "new-logo.svg", "img/logo.svg"])
  fs.writeFileSync(path.join(assets, file), mark);
for (const file of [
  "masa-wordmark.svg",
  "logo-text.svg",
  "editor/logo.svg",
  "editor/logo-text.svg",
])
  fs.writeFileSync(path.join(assets, file), wordmark);
const targets = [...new Set([16, 32, 34, 48, 128])].flatMap((size) => [
  { file: `img/icon-${size}.png`, width: size, height: size, svg: mark },
  ...([34, 128].includes(size)
    ? [{ file: `icon-${size}.png`, width: size, height: size, svg: mark }]
    : []),
]);
targets.push(
  ...[
    ["favicon.png", 192, 192, mark],
    ["temp-logo.png", 66, 66, mark],
    ["recording-logo.png", 34, 34, mark.replace("#6754D5", "#D94A64")],
    ["helper/mini-screenity.png", 34, 34, mark],
    ["logo.png", 120, 26, wordmark],
    ["editor/logo.png", 161, 74, wordmark],
  ].map(([file, width, height, svg]) => ({ file, width, height, svg }))
);
(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.SCREENITY_TEST_CHROME || "/opt/google/chrome/chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-gpu"],
  });
  try {
    const page = await browser.newPage();
    for (const target of targets) {
      const data = await page.evaluate(async ({ svg, width, height }) => {
        const image = new Image();
        image.src = "data:image/svg+xml;base64," + btoa(svg);
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const scale = Math.min(
          width / image.naturalWidth,
          height / image.naturalHeight
        );
        const w = image.naturalWidth * scale,
          h = image.naturalHeight * scale;
        canvas
          .getContext("2d")
          .drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
        return canvas.toDataURL("image/png").split(",")[1];
      }, target);
      fs.writeFileSync(
        path.join(assets, target.file),
        Buffer.from(data, "base64")
      );
    }
    console.log(
      "MASA vector logos and",
      targets.length,
      "PNG variants generated."
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
