import {
  newModel,
  schema,
  validate,
  applyBatch,
  MAX_PART_BYTES,
} from "./model.js";
import { rpc } from "../agent/protocol.js";
import { requireRevision, toolHandlers } from "../agent/tools.js";
import { geometryRuntime } from "./geometry-runtime.js";
import assets from "./assets.generated.js";
const decode = (base64) =>
  Uint8Array.fromBase64
    ? Uint8Array.fromBase64(base64)
    : Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
const geometry = geometryRuntime(() => ({
  manifoldWasm: decode(assets["/manifold.wasm"][1]),
  stepWasm: decode(assets["/step.wasm"][1]),
}));
const json = (data, status = 200) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
function error(status, message) {
  return Object.assign(new Error(message), { status });
}
const example = newModel();
function store(bucket, identity, engine) {
  if (!bucket) throw error(503, "Cloud storage is unavailable.");
  if (!identity) throw error(401, "Sign in to access your part.");
  const key = "parts/v1/" + encodeURIComponent(identity) + ".json";
  async function read() {
    const object = await bucket.get(key);
    return object
      ? { model: validate(await object.json()), etag: object.etag }
      : { model: structuredClone(example), etag: null };
  }
  async function mutate(expected, change) {
    const current = await read();
    requireRevision(current.model, expected);
    const next = await change(current.model);
    const result = await bucket.put(key, JSON.stringify(next), {
      onlyIf: current.etag
        ? { etagMatches: current.etag }
        : { etagDoesNotMatch: "*" },
      httpMetadata: { contentType: "application/json" },
    });
    if (!result)
      throw error(409, "Concurrent edit. Read the current part and retry.");
    return next;
  }
  const rebuild = (expected, build) =>
    mutate(expected, async (doc) => {
      const next = build(doc);
      if (
        next.step &&
        next.step !== doc.step &&
        next.suppressed.includes("imported")
      ) {
        await engine("inspect", { ...next, suppressed: [], features: [] });
      }
      await engine("inspect", next);
      return next;
    });
  return {
    get: async () => (await read()).model,
    mutate,
    apply: (args) =>
      rebuild(args?.expected_revision, (doc) =>
        applyBatch(doc, args.commands, args.expected_revision),
      ),
    replace: (args) =>
      rebuild(args?.expected_revision, (doc) =>
        validate({ ...args.model, revision: doc.revision + 1 }),
      ),
  };
}
async function input(request, limit = 1_000_000) {
  const tooLarge = () => error(413, `Request exceeds ${limit / 1_000_000} MB.`);
  if (Number(request.headers.get("content-length")) > limit) throw tooLarge();
  const text = await request.text();
  if (new TextEncoder().encode(text).length > limit) throw tooLarge();
  try {
    return JSON.parse(text);
  } catch {
    throw error(400, "Invalid JSON body.");
  }
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url),
      p = url.pathname,
      method = request.method;
    try {
      if (p === "/api/v1/schema" && method === "GET") return json(schema());
      if (p === "/api/v1/example" && method === "GET") return json(example);
      const engine = env.FORMA_GEOMETRY || geometry;
      const adapter = () =>
        store(
          env.BUCKET,
          request.headers.get("oai-authenticated-user-id"),
          engine,
        );
      if (p === "/mcp") {
        if (
          request.headers.get("origin") &&
          request.headers.get("origin") !== url.origin
        )
          throw error(403, "Cross-origin writes are disabled.");
        if (method !== "POST")
          return new Response(null, {
            status: 405,
            headers: { Allow: "POST" },
          });
        const message = await input(request, MAX_PART_BYTES);
        const out = await rpc(
          message,
          toolHandlers({
            get: () => adapter().get(),
            mutate: (expected, change) => adapter().mutate(expected, change),
            geometry: engine,
            files: env.FORMA_STEP_FILES,
          }),
          request.headers,
        );
        if (!out) return new Response(null, { status: 202 });
        if (out.error) return json(out, out.error.code === -32601 ? 404 : 400);
        return json(out);
      }
      if (p === "/api/v1/model" && method === "GET")
        return json(await adapter().get());
      if (
        (p === "/api/v1/commands" && method === "POST") ||
        (p === "/api/v1/model" && method === "PUT")
      ) {
        if (
          request.headers.get("origin") &&
          request.headers.get("origin") !== url.origin
        )
          throw error(403, "Cross-origin writes are disabled.");
        const body = await input(
            request,
            method === "PUT" ? MAX_PART_BYTES : undefined,
          ),
          a = adapter();
        return json(await (method === "PUT" ? a.replace(body) : a.apply(body)));
      }
      if (method !== "GET" && method !== "HEAD")
        return json({ error: "Unsupported method" }, 405);
      const asset = assets[p === "/" ? "/index.html" : p];
      if (!asset) return json({ error: "Resource not found" }, 404);
      const [type, base64] = asset,
        bytes = method === "HEAD" ? null : decode(base64);
      return new Response(method === "HEAD" ? null : bytes, {
        headers: {
          "Content-Type": type,
          "Cache-Control": "no-cache",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch (e) {
      return json({ error: e.message }, e.status || 400);
    }
  },
};
