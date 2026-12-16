#!/usr/bin/env node
import { readFile, writeFile, rename, open, unlink } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import { newModel, validate } from "../src/model.js";
import { rpc } from "./protocol.js";
import { requireRevision, toolHandlers } from "./tools.js";
import { nodeGeometry } from "./node-geometry.mjs";
import { stepFiles } from "./step-files.mjs";
if (!process.argv[2]) {
  console.error(
    "Usage: node forma-agent.mjs /absolute/path/to/part.forma.json",
  );
  process.exit(1);
}
const file = resolve(process.argv[2]);
async function get() {
  try {
    return validate(JSON.parse(await readFile(file, "utf8")));
  } catch (e) {
    if (e.code === "ENOENT") return newModel();
    throw e;
  }
}
async function mutate(expected, change) {
  const lock = file + ".lock";
  let handle;
  try {
    handle = await open(lock, "wx");
  } catch (e) {
    if (e.code === "EEXIST")
      throw Error(
        "The part is locked by another writer. Retry after it finishes.",
      );
    throw e;
  }
  const tmp = file + "." + randomUUID() + ".tmp";
  try {
    const current = await get();
    requireRevision(current, expected);
    const next = await change(current);
    await writeFile(tmp, JSON.stringify(next, null, 2) + "\n", { flag: "wx" });
    await rename(tmp, file);
    return next;
  } finally {
    await unlink(tmp).catch(() => {});
    await handle.close();
    await unlink(lock);
  }
}
const geometry = nodeGeometry();
const handlers = toolHandlers({
  get,
  mutate,
  geometry,
  files: stepFiles(process.env.FORMA_CAD_FILES || dirname(file)),
});
for await (const line of createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
})) {
  if (!line.trim()) continue;
  let reply;
  try {
    reply = await rpc(JSON.parse(line), handlers);
  } catch {
    reply = {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    };
  }
  if (reply) process.stdout.write(JSON.stringify(reply) + "\n");
}
await geometry.close();
