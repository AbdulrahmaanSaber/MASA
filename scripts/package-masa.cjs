const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const JSZip = require("jszip");

const root = path.resolve(__dirname, "..");
const build = path.join(root, "build");
const run = (script, args = []) => {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`Command failed: ${path.basename(script)}`);
};

async function main() {
  if (!process.argv.includes("--from-build")) {
    if (!process.env.npm_execpath)
      throw new Error(
        "Run npm run package:masa, or use --from-build with an existing release build."
      );
    run(process.env.npm_execpath, ["run", "build:release"]);
  }
  run(path.join(root, "scripts/verify-no-secrets.mjs"));
  run(path.join(root, "scripts/assert-no-dev-env.mjs"));
  const manifest = JSON.parse(
    fs.readFileSync(path.join(build, "manifest.json"), "utf8")
  );
  const en = JSON.parse(
    fs.readFileSync(path.join(build, "_locales/en/messages.json"), "utf8")
  );
  if (en.extName.message !== "MASA" || manifest.short_name !== "MASA")
    throw new Error("Expected a MASA release build.");
  for (const file of [
    "LICENSE",
    "LOCAL_BUILD.md",
    "README.md",
    "about.html",
    "miccheck.html",
    "micLevelWorklet.js",
    "rnnoise/LICENSES.txt",
  ]) {
    if (!fs.statSync(path.join(build, file)).isFile())
      throw new Error(`Required build file missing: ${file}`);
  }
  const zip = new JSZip();
  const folder = zip.folder("MASA");
  const add = (dir, prefix = "") => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const relative = prefix + entry.name;
      if (entry.isDirectory()) add(path.join(dir, entry.name), relative + "/");
      else if (entry.isFile())
        folder.file(relative, fs.readFileSync(path.join(dir, entry.name)));
      else throw new Error(`Unexpected non-file build entry: ${relative}`);
    }
  };
  add(build);
  const data = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
  await JSZip.loadAsync(data, { checkCRC32: true });
  fs.mkdirSync(path.join(root, "dist"), { recursive: true });
  fs.writeFileSync(path.join(root, "dist/MASA.zip"), data);
  console.log(
    `Created dist/MASA.zip (${(data.length / 1024 / 1024).toFixed(1)} MiB).`
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
