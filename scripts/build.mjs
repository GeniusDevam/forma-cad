import fs from "node:fs/promises";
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
  minify: false,
  entryPoints: ["agent/stdio.mjs"],
  outfile: "web/forma-agent.mjs",
  platform: "node",
  target: "node20",
});
const sources = {
  "index.html": "src/index.html",
  "app.css": "src/app.css",
  "inter.woff2":
    "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  "manifold.wasm": "node_modules/manifold-3d/manifold.wasm",
};
for (const [to, from] of Object.entries(sources))
  await fs.copyFile(from, "web/" + to);
const types = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  wasm: "application/wasm",
  woff2: "font/woff2",
};
const assets = {};
for (const name of Object.keys(sources).concat(["app.js", "forma-agent.mjs"]))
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
});
