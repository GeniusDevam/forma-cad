import fs from "node:fs/promises";
import { newModel, schema } from "../src/model.js";
const dest = process.argv[2];
if (!dest) throw Error("Provide a portable release directory.");
await fs.mkdir(dest, { recursive: true });
const get = (n) => fs.readFile("web/" + n);
const css = (await get("app.css"))
  .toString()
  .replace(
    "./inter.woff2",
    "data:font/woff2;base64," + (await get("inter.woff2")).toString("base64"),
  );
const js = (await get("app.js"))
  .toString()
  .replace(/<\/script/gi, "<\\/script");
const offline = JSON.stringify({
  wasm: (await get("manifold.wasm")).toString("base64"),
  stepWasm: (await get("step.wasm")).toString("base64"),
  stepWorker: (await get("step-worker.js")).toString(),
  adapter: (await get("forma-agent.mjs")).toString(),
}).replace(/</g, "\\u003c");
const html = (await get("index.html"))
  .toString()
  .replace(
    /<link\s+rel="stylesheet"\s+href="\.\/app\.css"\s*\/?\s*>/,
    () => "<style>" + css + "</style>",
  )
  .replace(
    '<script type="module" src="./app.js"></script>',
    () =>
      "<script>window.FORMA_OFFLINE=" +
      offline +
      '</script><script type="module">' +
      js +
      "</script>",
  );
if (
  !html.includes("<style>") ||
  !html.includes("<script>window.FORMA_OFFLINE=") ||
  !html.includes("data:font/woff2;base64,")
) {
  throw Error(
    "Expected inline CSS, font, and studio runtime in the offline HTML.",
  );
}
await fs.writeFile(dest + "/Forma CAD.html", html);
await fs.copyFile("web/forma-agent.mjs", dest + "/forma-agent.mjs");
await fs.copyFile("docs/offline.md", dest + "/README.md");
await fs.writeFile(
  dest + "/bearing-bracket.forma.json",
  JSON.stringify(newModel(), null, 2) + "\n",
);
await fs.writeFile(
  dest + "/schema-v1.json",
  JSON.stringify(schema(), null, 2) + "\n",
);
await fs.copyFile(
  "THIRD-PARTY-LICENSES.txt",
  dest + "/THIRD-PARTY-LICENSES.txt",
);
await fs.copyFile("LICENSE", dest + "/LICENSE");
