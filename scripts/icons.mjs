import fs from "node:fs";
const path = "node_modules/lucide/dist/esm/lucide/src/icons/";
const names =
  "chevron-right chevron-down cloud-check unplug download mouse-pointer-2 square-dashed-mouse-pointer box circle-dot radius ruler undo-2 redo-2 circle-help panels-top-left panel-left-close panel-left-open layers plus sliders-horizontal orbit hand minus scan layers-3 terminal history corner-down-left move-3d x grip eye eye-off check copy file-plus folder-open file-json pencil image cylinder paint-bucket grid-3x3".split(
    " ",
  );
const aliases = {
  "file-json": "file-braces",
  "circle-help": "circle-question-mark",
  "panels-top-left": "panels-top-left",
  "layers-3": "layers",
};
const generated = {};
for (const name of names) {
  let file = name;
  if (!fs.existsSync(path + file + ".js")) file = aliases[name] || name;
  if (!fs.existsSync(path + file + ".js")) throw Error("Missing icon " + file);
  const { default: elements } = await import("../" + path + file + ".js");
  generated[name] = elements
    .map(
      ([tag, attrs]) =>
        "<" +
        tag +
        " " +
        Object.entries(attrs)
          .map(([k, v]) => k + '="' + v + '"')
          .join(" ") +
        "/>",
    )
    .join("");
}
fs.writeFileSync(
  "src/icons.generated.js",
  "export default " + JSON.stringify(generated) + ";\n",
);
