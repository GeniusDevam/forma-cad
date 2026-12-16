import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import {
  newModel,
  validate,
  applyBatch,
  stepPart,
  MAX_STEP_BYTES,
  schema,
  toolsList,
} from "../src/model.js";
import { initGeometry, makeSolid, stl } from "../src/geometry.js";
import { createStepEngine } from "../src/step.js";
import worker from "../dist/server/index.js";
import { stepFiles } from "../agent/step-files.mjs";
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
assert.throws(
  () => applyBatch(newModel("blank"), [reduceBore]),
  /active template/,
);
assert.throws(
  () => applyBatch(newModel("plate"), [reduceBore]),
  /active template/,
);
assert.deepEqual(schema().template_parameters.blank, []);
assert.throws(() => validate({ ...doc, template: ["bracket"] }), /template/);
assert.throws(
  () =>
    stepPart(
      "too-big.step",
      "ISO-10303-21;" + " ".repeat(MAX_STEP_BYTES) + "END-ISO-10303-21;",
    ),
  /4 MB/,
);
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
const fetcher = (path, method = "GET", body, user = "tester", bindings = {}) =>
  worker.fetch(
    new Request("https://forma.test" + path, {
      method,
      headers: user ? { "oai-authenticated-user-id": user } : {},
      body: body ? JSON.stringify(body) : undefined,
    }),
    { BUCKET, ...bindings },
  );
assert.equal((await fetcher("/api/v1/model", "GET", null, null)).status, 401);
const getMcp = await fetcher("/mcp");
assert.equal(getMcp.status, 405);
assert.equal(getMcp.headers.get("Allow"), "POST");
const unsafeWrite = {
  jsonrpc: "2.0",
  method: "tools/call",
  params: { name: "new_part", arguments: { expected_revision: 0 } },
};
assert.equal((await fetcher("/mcp", "POST", unsafeWrite)).status, 202);
assert.equal(
  (await fetcher("/mcp", "POST", { ...unsafeWrite, id: null })).status,
  400,
);
const version = "2026-07-28";
const postMcp = (body, extra) =>
  worker.fetch(
    new Request("https://forma.test/mcp", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "oai-authenticated-user-id": "tester", ...extra },
    }),
    { BUCKET },
  );
assert.equal(
  (await postMcp({ ...unsafeWrite, id: 1 }, { origin: "https://other.test" }))
    .status,
  403,
);
const meta = { "io.modelcontextprotocol/protocolVersion": version };
const headers = {
  "MCP-Protocol-Version": version,
  "Mcp-Method": "tools/call",
  "Mcp-Name": "get_model",
};
const mismatch = await postMcp(
  { ...unsafeWrite, id: 1, params: { ...unsafeWrite.params, _meta: meta } },
  headers,
);
assert.equal(mismatch.status, 400);
assert.equal((await mismatch.json()).error.code, -32020);
const unsupported = await postMcp(
  { ...unsafeWrite, id: 1 },
  { "MCP-Protocol-Version": "1900-01-01" },
);
assert.equal(unsupported.status, 400);
assert.equal((await unsupported.json()).error.code, -32022);
for (const name of ["get_model", "=?base64?Z2V0X21vZGVs?="]) {
  const read = await postMcp(
    {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "get_model", _meta: meta },
    },
    { ...headers, "Mcp-Name": name },
  );
  assert.equal(read.status, 200);
  assert.deepEqual(JSON.parse((await read.json()).result.content[0].text), doc);
}
const malformed = stepPart("bad.step", "ISO-10303-21;\nEND-ISO-10303-21;");
for (const suppressed of [[], ["imported"]]) {
  const failed = await fetcher("/api/v1/model", "PUT", {
    expected_revision: 0,
    model: { ...malformed, suppressed },
  });
  assert.equal(failed.status, 400);
  assert.match((await failed.json()).error, /STEP file/);
}
assert.deepEqual(await (await fetcher("/api/v1/model")).json(), doc);
const commands = { expected_revision: 0, commands: [reduceBore] };
const typo = await fetcher("/mcp", "POST", {
  ...unsafeWrite,
  id: 3,
  params: { name: "apply_commands", arguments: { ...commands, check: [] } },
});
assert.match((await typo.json()).result.content[0].text, /Unknown argument/);
assert.deepEqual(await (await fetcher("/api/v1/model")).json(), doc);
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
assert.deepEqual((await call("tools/list")).result.tools, toolsList);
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
  "/step.wasm",
  "/step-worker.js",
  "/forma-agent.mjs",
  "/api/v1/schema",
])
  assert.equal((await fetcher(asset)).status, 200);
console.log(
  "HTTP/JSON, MCP discovery and editing, user separation, simultaneous writes and asset delivery passed.",
);
const dir = await mkdtemp(join(tmpdir(), "forma-"));
try {
  const stepGlue = join(dir, "step.cjs");
  await build({
    entryPoints: ["node_modules/replicad-opencascadejs/src/replicad_single.js"],
    platform: "node",
    format: "cjs",
    outfile: stepGlue,
  });
  const { default: glue } = await import(pathToFileURL(stepGlue));
  const oc = await glue.default({
    wasmBinary: await readFile("web/step.wasm"),
    print: () => {},
    printErr: () => {},
  });
  const step = createStepEngine(oc);
  const originalSTEP = await step.export(block).text();
  const imported = stepPart("machined-block.STP", originalSTEP);
  assert.equal(imported.name, "machined-block");
  const twoBodies = applyBatch(imported, [add({ ...f, position: [30, 0, 0] })]);
  const pair = await step.exportChecked(twoBodies);
  assert.equal(pair.measurements.solid_count, 2);
  assert(Math.abs(pair.measurements.volume_mm3 - 4800) < 1e-6);
  assert(Math.abs(pair.measurements.size_mm.width - 50) < 1e-6);
  assert(Math.abs(step.mesh(imported).volume - 2400) < 1e-8);
  assert(oc.Interface_Static.SetCVal("write.step.unit", "INCH"));
  const inchSTEP = await step.export(block).text();
  assert.match(inchSTEP, /CONVERSION_BASED_UNIT\('INCH'/i);
  assert(oc.Interface_Static.SetCVal("write.step.unit", "MM"));
  const inchBody = step.mesh(stepPart("inch.ste", inchSTEP));
  assert(Math.abs(inchBody.volume - 2400) < 1e-8);
  const importedCut = applyBatch(imported, [add(hole)]);
  const miss = { ...hole, id: "miss", position: [120, 0, -1] };
  const missed = applyBatch(imported, [add(miss)]);
  assert.deepEqual(step.inspect(missed).ineffective_hole_ids, ["miss"]);
  assert.equal(step.inspect(importedCut).ineffective_hole_count, 0);
  assert.equal(
    step.inspect(
      applyBatch(missed, [{ op: "suppress", id: "miss", hidden: true }]),
    ).ineffective_hole_count,
    0,
  );
  assert.equal(
    step.inspect(applyBatch(newModel("blank"), [add(hole), add(f)]))
      .ineffective_hole_count,
    1,
  );
  const volume = 2400 - Math.PI * 4 * 12;
  assert(Math.abs(step.mesh(importedCut).volume - volume) < 1e-8);
  assert.equal(
    step.mesh(
      applyBatch(importedCut, [
        { op: "suppress", id: "imported", hidden: true },
      ]),
    ),
    null,
  );
  const cutSTEP = await step.export(importedCut).text();
  assert.match(cutSTEP, /CYLINDRICAL_SURFACE/);
  assert(
    Math.abs(step.mesh(stepPart("round trip.step", cutSTEP)).volume - volume) <
      1e-8,
  );
  assert.throws(
    () =>
      step.mesh(stepPart("broken.step", "ISO-10303-21;\nEND-ISO-10303-21;")),
    /STEP file/,
  );
  for (const template of [
    doc,
    edited,
    newModel("plate"),
    {
      ...newModel("plate"),
      parameters: { ...newModel("plate").parameters, radius: 0.5 },
    },
  ]) {
    const exact = step.mesh(template);
    const display = makeSolid(template);
    assert(Math.abs(exact.volume / display.volume - 1) < 0.002, template.name);
    assert(
      Math.abs(
        step.mesh(stepPart("template.step", await step.export(template).text()))
          .volume /
          exact.volume -
          1,
      ) < 1e-5,
    );
  }
  const put = await fetcher("/api/v1/model", "PUT", {
    model: importedCut,
    expected_revision: 2,
  });
  assert.equal(put.status, 200);
  assert.equal((await put.json()).step, originalSTEP);
  assert.equal(
    (await (await fetcher("/api/v1/model")).json()).features[0].id,
    hole.id,
  );
  console.log(
    "STEP import, exact edits, suppression, export, and document persistence passed.",
  );
  await writeFile(join(dir, "input.step"), originalSTEP);
  const scoped = stepFiles(dir);
  await assert.rejects(scoped.read("../outside.step"), /inside/);
  await assert.rejects(scoped.write("../outside.step", originalSTEP), /inside/);
  await assert.rejects(scoped.write("bad.json", originalSTEP), /file path/);
  assert.equal(await scoped.read(join(dir, "input.step")), originalSTEP);
  const toolCall = (name, args, id = 1) => ({
    jsonrpc: "2.0",
    id,
    method: "tools/call",
    params: { name, arguments: args },
  });
  const unwrap = ({ result }) => {
    assert.equal(result.isError, undefined, result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  const failed = { metric: "volume_mm3", min: 2500 };
  const correct = {
    metric: "volume_mm3",
    min: volume - 1e-6,
    max: volume + 1e-6,
  };
  const importArgs = { expected_revision: 0, path: "input.step" };
  const editArgs = { expected_revision: 1, commands: [add(hole)] };
  const cases = [
    ["import_step", importArgs],
    ["validate_model", { ...editArgs, checks: [failed] }],
    ["apply_commands", { ...editArgs, checks: [failed] }],
    ["inspect_model", {}],
    ["validate_model", { ...editArgs, checks: [correct] }],
    ["apply_commands", { ...editArgs, checks: [correct], return_model: false }],
    ["export_step", { expected_revision: 1, path: "stale.step" }],
    ["export_step", { expected_revision: 2, path: "input.step" }],
    ["export_step", { expected_revision: 2, path: "edited.step" }],
    ["new_part", { expected_revision: 2 }],
    ["apply_commands", { expected_revision: 3, commands: [add(f)] }],
    ["export_step", { expected_revision: 4 }],
  ];
  const verifyFlow = async ([
    imported,
    dryFail,
    rejected,
    unchanged,
    dryPass,
    saved,
    stale,
    exists,
    exported,
    blank,
    built,
    inline,
  ]) => {
    assert.equal(unwrap(imported).revision, 1);
    assert.deepEqual(unwrap(imported).parameters, {});
    assert.equal(unwrap(dryFail).passed, false);
    assert.match(
      rejected.result.content[0].text,
      /outside the requested limits/,
    );
    assert.equal(unwrap(unchanged).revision, 1);
    assert.equal(unwrap(unchanged).features.length, 1);
    assert.equal(unwrap(dryPass).passed, true);
    assert.equal(unwrap(saved).revision, 2);
    assert.equal(unwrap(saved).step, undefined);
    assert.match(stale.result.content[0].text, /Revision conflict/);
    assert.match(exists.result.content[0].text, /already exists/);
    assert.equal(unwrap(exported).measurements.solid_count, 1);
    assert(Math.abs(unwrap(exported).measurements.volume_mm3 - volume) < 1e-6);
    assert.match(
      await readFile(unwrap(exported).path, "utf8"),
      /CYLINDRICAL_SURFACE/,
    );
    assert.equal(await readFile(join(dir, "input.step"), "utf8"), originalSTEP);
    assert.equal(unwrap(blank).measurements.solid_count, 0);
    assert.equal(unwrap(built).features[0].id, f.id);
    assert.match(unwrap(inline).step, /MANIFOLD_SOLID_BREP/);
  };
  const httpReplies = [];
  for (const [name, args] of cases) {
    const response = await fetcher(
      "/mcp",
      "POST",
      toolCall(name, args),
      "headless",
      { FORMA_STEP_FILES: stepFiles(dir) },
    );
    httpReplies.push(await response.json());
  }
  await verifyFlow(httpReplies);
  const rejectMiss = {
    expected_revision: 4,
    commands: [add(miss)],
    checks: [{ metric: "ineffective_hole_count", max: 0 }],
  };
  for (const name of ["validate_model", "apply_commands"]) {
    const response = await fetcher(
      "/mcp",
      "POST",
      toolCall(name, rejectMiss),
      "headless",
    );
    const report = await response.json();
    if (name === "validate_model") {
      assert.equal(unwrap(report).passed, false);
      assert.deepEqual(unwrap(report).measurements.ineffective_hole_ids, [
        "miss",
      ]);
    } else {
      assert.equal(report.result.isError, true);
      assert.match(report.result.content[0].text, /ineffective_hole_count/);
    }
  }
  await rm(join(dir, "edited.step"));
  const badImport = await fetcher(
    "/mcp",
    "POST",
    toolCall("import_step", {
      expected_revision: 4,
      step: "ISO-10303-21;\nEND-ISO-10303-21;",
    }),
    "headless",
  );
  assert.equal((await badImport.json()).result.isError, true);
  assert.equal(
    (
      await (
        await fetcher("/api/v1/model", "GET", undefined, "headless")
      ).json()
    ).revision,
    4,
  );
  const standalone = join(dir, "standalone.mjs");
  await writeFile(standalone, await readFile("web/forma-agent.mjs"));
  const run = spawnSync(
    process.execPath,
    [standalone, join(dir, "headless.forma.json")],
    {
      env: { ...process.env, FORMA_CAD_FILES: dir },
      input:
        cases
          .map(([name, args], index) =>
            JSON.stringify(toolCall(name, args, index + 1)),
          )
          .join("\n") + "\n",
      encoding: "utf8",
      timeout: 120_000,
    },
  );
  assert.ifError(run.error);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, "");
  await verifyFlow(run.stdout.trim().split(/\r?\n/).map(JSON.parse));
  const example = spawnSync(
    process.execPath,
    [standalone, join(dir, "drilled.forma.json")],
    {
      input: await readFile("examples/step-session.jsonl"),
      encoding: "utf8",
      env: { ...process.env, FORMA_CAD_FILES: dir },
      timeout: 120_000,
    },
  );
  assert.ifError(example.error);
  assert.equal(example.status, 0, example.stderr);
  const repliesStep = example.stdout.trim().split(/\r?\n/).map(JSON.parse);
  assert.equal(repliesStep.length, 9);
  assert(unwrap(repliesStep[5]).passed);
  assert.equal(unwrap(repliesStep[7]).measurements.ineffective_hole_count, 0);
  assert.equal(unwrap(repliesStep[8]).revision, 4);
  assert(
    Math.abs(unwrap(repliesStep[8]).measurements.volume_mm3 - volume) < 1e-6,
  );
  assert.match(
    await readFile(join(dir, "drilled.step"), "utf8"),
    /CYLINDRICAL_SURFACE/,
  );
  console.log(
    "HTTP and standalone MCP imported, built, dry-ran, tested, and exported STEP without a browser.",
  );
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
