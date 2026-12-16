import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { parentPort, workerData } from "node:worker_threads";
import { geometryRuntime } from "../src/geometry-runtime.js";

const geometry = geometryRuntime(async () => {
  const load = (key) =>
    workerData.embedded
      ? gunzipSync(Buffer.from(workerData[key], "base64"))
      : readFile(workerData[key]);
  const [manifoldWasm, stepWasm] = await Promise.all([
    load("manifold"),
    load("step"),
  ]);
  return { manifoldWasm, stepWasm };
});

parentPort.on("message", async ({ operation, doc }) => {
  try {
    parentPort.postMessage({ result: await geometry(operation, doc) });
  } catch (error) {
    parentPort.postMessage({
      message: error?.message || "The geometry engine failed.",
    });
  }
});
