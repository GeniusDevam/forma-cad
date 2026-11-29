import { newModel, schema, validate, applyBatch } from "./model.js";
import { rpc } from "../agent/protocol.js";
import assets from "./assets.generated.js";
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
function store(bucket, identity) {
  if (!bucket) throw error(503, "Cloud storage is unavailable.");
  if (!identity) throw error(401, "Sign in to access your part.");
  const key = "parts/v1/" + encodeURIComponent(identity) + ".json";
  async function read() {
    const object = await bucket.get(key);
    return object
      ? { model: validate(await object.json()), etag: object.etag }
      : { model: structuredClone(example), etag: null };
  }
  async function mutate(args, replace) {
    if (!Number.isSafeInteger(args?.expected_revision))
      throw error(400, "expected_revision is required.");
    const current = await read();
    if (current.model.revision !== args.expected_revision)
      throw error(409, "Revision conflict. Read the current part and retry.");
    const next = replace
      ? validate({ ...args.model, revision: current.model.revision + 1 })
      : applyBatch(current.model, args.commands, args.expected_revision);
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
  return {
    get: async () => (await read()).model,
    apply: (args) => mutate(args, false),
    replace: (args) => mutate(args, true),
  };
}
async function input(request) {
  if (Number(request.headers.get("content-length")) > 1000000)
    throw error(413, "Request exceeds 1 MB.");
  const text = await request.text();
  if (text.length > 1000000) throw error(413, "Request exceeds 1 MB.");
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
      const adapter = () =>
        store(env.BUCKET, request.headers.get("oai-authenticated-user-id"));
      if (p === "/mcp" && method === "POST") {
        const out = await rpc(await input(request), {
          get: () => adapter().get(),
          apply: (a) => adapter().apply(a),
        });
        return out ? json(out) : new Response(null, { status: 202 });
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
        const body = await input(request),
          a = adapter();
        return json(await (method === "PUT" ? a.replace(body) : a.apply(body)));
      }
      if (method !== "GET" && method !== "HEAD")
        return json({ error: "Unsupported method" }, 405);
      const asset = assets[p === "/" ? "/index.html" : p];
      if (!asset) return json({ error: "Resource not found" }, 404);
      const [type, base64] = asset,
        bytes = Uint8Array.fromBase64
          ? Uint8Array.fromBase64(base64)
          : Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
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
