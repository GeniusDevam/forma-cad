import fs from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import "../scripts/icons.mjs";
await fs.mkdir("dist/server", { recursive: true });
await fs.mkdir("web", { recursive: true });
const common = {
  bundle: true,
  minify: true,
  logLevel: "warning",
  format: "esm",
  legalComments: "eof",
};
await build({
  ...common,
  entryPoints: ["src/app.js"],
  outfile: "web/app.js",
  platform: "browser",
  external: ["module", "fs", "path", "url"],
});
await build({
  ...common,
  entryPoints: ["src/step-worker.js"],
  outfile: "web/step-worker.js",
  format: "iife",
  define: { "import.meta.url": "self.location.href" },
  platform: "browser",
  external: ["module", "fs", "path", "url"],
});
const sources = {
  "index.html": "src/index.html",
  "app.css": "src/app.css",
  "inter.woff2":
    "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  "manifold.wasm": "node_modules/manifold-3d/manifold.wasm",
  "step.wasm":
    process.env.FORMA_STEP_WASM ||
    "node_modules/replicad-opencascadejs/src/replicad_single.wasm",
};
for (const [to, from] of Object.entries(sources))
  await fs.copyFile(from, "web/" + to);
const thread = "dist/server/geometry-thread.cjs";
await build({
  ...common,
  entryPoints: ["agent/geometry-thread.mjs"],
  outfile: thread,
  format: "cjs",
  platform: "node",
  target: "node20",
  define: { "import.meta.url": "formaThreadURL" },
  banner: {
    js: 'const formaThreadURL = require("node:url").pathToFileURL(__filename).href;',
  },
});
const compressedWasm = async (filename) =>
  gzipSync(await fs.readFile(`web/${filename}`)).toString("base64");
const [threadSource, manifold, step] = await Promise.all([
  fs.readFile(thread, "utf8"),
  compressedWasm("manifold.wasm"),
  compressedWasm("step.wasm"),
]);
await build({
  ...common,
  minify: false,
  entryPoints: ["agent/stdio.mjs"],
  outfile: "web/forma-agent.mjs",
  platform: "node",
  target: "node20",
  define: { FORMA_BUNDLED_GEOMETRY: "formaBundledGeometry" },
  banner: {
    js:
      "const formaBundledGeometry = " +
      JSON.stringify({
        source: threadSource,
        wasm: { embedded: true, manifold, step },
      }) +
      ";",
  },
});
const types = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  wasm: "application/wasm",
  woff2: "font/woff2",
};
const assets = {};
for (const name of Object.keys(sources).concat([
  "app.js",
  "step-worker.js",
  "forma-agent.mjs",
]))
  assets["/" + name] = [
    types[name.split(".").pop()],
    (await fs.readFile("web/" + name)).toString("base64"),
  ];
await fs.writeFile(
  "src/assets.generated.js",
  "export default " + JSON.stringify(assets),
);
await build({
  ...common,
  entryPoints: ["src/worker.js"],
  outfile: "dist/server/index.js",
  platform: "neutral",
  define: { "process.versions.node": "undefined" },
  mainFields: ["module", "main"],
  external: ["module", "fs", "path", "url"],
});
