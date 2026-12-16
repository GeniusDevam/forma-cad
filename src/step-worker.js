import { geometryRuntime } from "./geometry-runtime.js";

let geometry;

self.onmessage = async ({ data: { id, operation, doc, assets } }) => {
  try {
    geometry ??= geometryRuntime(() => assets);
    const result = await geometry(operation, doc);
    const transfer =
      operation === "mesh" && result
        ? [
            result.positions.buffer,
            result.normals.buffer,
            result.indices.buffer,
          ]
        : [];
    self.postMessage({ id, result }, transfer);
  } catch (error) {
    self.postMessage({
      id,
      message: error.message || "Could not process this STEP solid.",
    });
  }
};
