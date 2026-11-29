import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { newModel, validate, applyBatch } from "../src/model.js";
import { initGeometry, makeSolid, stl } from "../src/geometry.js";
import worker from "../dist/server/index.js";
await initGeometry();
const doc = newModel(),
  geom = makeSolid(doc);
assert.deepEqual(geom.bounds, { min: [-60, -40, 0], max: [60, 40, 76] });
const reduceBore = { op: "set_parameter", key: "bore", value: 36 },
  edited = applyBatch(doc, [reduceBore], 0);
assert.equal(edited.revision, 1);
assert.equal(doc.parameters.bore, 40);
assert(makeSolid(edited).volume > geom.volume);
assert.throws(() => applyBatch(edited, [reduceBore], 0), /Revision conflict/);
assert.throws(() =>
  applyBatch(
    doc,
    [reduceBore, { op: "set_parameter", key: "width", value: -2 }],
    0,
  ),
);
assert.equal(doc.parameters.bore, 40);
assert.equal(makeSolid(newModel("blank")), null);
const f = {
  id: "block",
  kind: "box",
  name: "Block",
  position: [0, 0, 0],
  width: 20,
  depth: 10,
  height: 12,
};
const add = (feature) => ({ op: "add_feature", feature });
const block = applyBatch(newModel("blank"), [add(f)]);
assert.equal(makeSolid(block).volume, 2400);
const hole = {
  id: "cut",
  kind: "hole",
  name: "Hole",
  position: [0, 0, -1],
  diameter: 4,
  height: 14,
};
const cutPart = applyBatch(block, [add(hole)]);
const cutMesh = makeSolid(cutPart);
assert(Math.abs(cutMesh.volume - (2400 - Math.PI * 4 * 12)) < 0.2);
assert.equal(
  makeSolid(applyBatch(cutPart, [{ op: "suppress", id: "cut", hidden: true }]))
    .volume,
  2400,
);
assert.equal(
  makeSolid(applyBatch(cutPart, [{ op: "remove_feature", id: "cut" }])).volume,
  2400,
);
const update = applyBatch(cutPart, [
  { op: "update_feature", feature: { ...f, height: 14 } },
]);
assert.deepEqual(
  update.features.map((x) => x.id),
  ["block", "cut"],
);
assert.throws(() => applyBatch(block, [add(f)]), /unique/);
const sketch = makeSolid(
  applyBatch(newModel("blank"), [
    add({
      id: "sketch",
      kind: "extrude",
      height: 7,
      name: "Triangular prism",
      position: [0, 0, 0],
      points: [
        [0, 0],
        [8, 0],
        [0, 6],
      ],
    }),
  ]),
);
assert.equal(sketch.volume, 168);
const cyl = makeSolid(
  applyBatch(newModel("blank"), [
    add({ ...hole, id: "cyl", kind: "cylinder" }),
  ]),
);
assert(cyl.volume > 175 && cyl.volume < 177);
const meshFile = stl(geom);
assert.equal(meshFile.byteLength, 84 + (50 * geom.indices.length) / 3);
assert.equal(
  new DataView(meshFile).getUint32(80, true),
  geom.indices.length / 3,
);
for (const id of doc.suppressed.concat([
  "base",
  "upright",
  "bore",
  "mounts",
  "fillets",
]))
  assert.notEqual(
    makeSolid(applyBatch(doc, [{ op: "suppress", id, hidden: true }]))?.volume,
    geom.volume,
  );
console.log(
  "Solid geometry, suppression, sketch extrusion, custom features, STL and atomic edits passed.",
);
const data = new Map();
let n = 0;
const BUCKET = {
  get: async (k) => data.get(k),
  put: async (k, s, { onlyIf }) => {
    const old = data.get(k);
    if (onlyIf.etagMatches ? old?.etag !== onlyIf.etagMatches : !!old)
      return null;
    const obj = { etag: String(++n), json: async () => JSON.parse(s) };
    data.set(k, obj);
    return obj;
  },
};
const fetcher = (path, method = "GET", body, user = "tester") =>
  worker.fetch(
    new Request("https://forma.test" + path, {
      method,
      headers: user ? { "oai-authenticated-user-id": user } : {},
      body: body ? JSON.stringify(body) : undefined,
    }),
    { BUCKET },
  );
assert.equal((await fetcher("/api/v1/model", "GET", null, null)).status, 401);
assert.deepEqual(await (await fetcher("/api/v1/model")).json(), doc);
const commands = { expected_revision: 0, commands: [reduceBore] };
const writes = await Promise.all([
  fetcher("/api/v1/commands", "POST", commands),
  fetcher("/api/v1/commands", "POST", commands),
]);
assert.deepEqual(writes.map((r) => r.status).sort(), [200, 409]);
const call = (method, params) =>
  fetcher("/mcp", "POST", { jsonrpc: "2.0", id: 1, method, params }).then((r) =>
    r.json(),
  );
assert(
  (await call("initialize", { protocolVersion: "2025-11-25" })).result
    .capabilities.tools,
);
assert(
  (await call("server/discover")).result.supportedVersions.includes(
    "2026-07-28",
  ),
);
assert.equal((await call("tools/list")).result.tools.length, 3);
assert.deepEqual(
  JSON.parse(
    (await call("tools/call", { name: "get_model" })).result.content[0].text,
  ),
  edited,
);
assert.equal(
  (await call("tools/call", { name: "apply_commands", arguments: commands }))
    .result.isError,
  true,
);
const args = {
  expected_revision: 1,
  commands: [{ op: "rename", name: "API edited part" }],
};
assert.equal(
  JSON.parse(
    (await call("tools/call", { name: "apply_commands", arguments: args }))
      .result.content[0].text,
  ).name,
  "API edited part",
);
assert.equal((await (await fetcher("/api/v1/model")).json()).revision, 2);
assert.equal(
  (await (await fetcher("/api/v1/model", "GET", null, "second-user")).json())
    .revision,
  0,
);
for (const asset of [
  "/",
  "/app.css",
  "/app.js",
  "/inter.woff2",
  "/manifold.wasm",
  "/forma-agent.mjs",
  "/api/v1/schema",
])
  assert.equal((await fetcher(asset)).status, 200);
console.log(
  "HTTP/JSON, MCP discovery and editing, user separation, simultaneous writes and asset delivery passed.",
);
const dir = await mkdtemp(join(tmpdir(), "forma-"));
try {
  const file = join(dir, "part.json"),
    rpc = (method, params, id) =>
      JSON.stringify({ jsonrpc: "2.0", id, method, params });
  const rows =
    [
      rpc("initialize", {}, 1),
      rpc("tools/call", { name: "get_model" }, 2),
      rpc("tools/call", { name: "apply_commands", arguments: commands }, 3),
      rpc("tools/call", { name: "apply_commands", arguments: commands }, 4),
    ].join("\n") + "\n";
  await writeFile(join(dir, "requests"), rows);
  const req = await open(join(dir, "requests"), "r"),
    out = await open(join(dir, "responses"), "w");
  try {
    const p = spawnSync(process.execPath, ["web/forma-agent.mjs", file], {
      stdio: [req.fd, out.fd, 2],
    });
    assert.ifError(p.error);
    assert.equal(p.status, 0);
  } finally {
    await req.close();
    await out.close();
  }
  const replies = (await readFile(join(dir, "responses"), "utf8"))
    .trim()
    .split("\n")
    .map((x) => JSON.parse(x));
  assert.equal(replies.length, 4);
  assert.equal(replies[3].result.isError, true);
  assert.deepEqual(validate(JSON.parse(await readFile(file, "utf8"))), edited);
  console.log(
    "Standalone MCP adapter read, edit, persistence and revision conflict passed.",
  );
} finally {
  await rm(dir, { recursive: true, force: true });
}
