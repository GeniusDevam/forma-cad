import { toolsList } from "../src/model.js";
const current = "2026-07-28";
const versions = [
  current,
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
];

function nameMatches(header, name) {
  if (!header || typeof name !== "string") return false;
  if (header.startsWith("=?base64?") && header.endsWith("?=")) {
    try {
      const bytes = Uint8Array.from(atob(header.slice(9, -2)), (c) =>
        c.charCodeAt(0),
      );
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes) === name;
    } catch {
      return false;
    }
  }
  return header === name;
}

export async function rpc(msg, handlers, headers) {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string")
    return {
      jsonrpc: "2.0",
      id: msg?.id ?? null,
      error: { code: -32600, message: "Invalid Request" },
    };
  const id = msg.id,
    response = (result) => ({ jsonrpc: "2.0", id, result }),
    info = { name: "forma-cad", version: "1.0.0" };
  const fail = (code, message) => ({
    jsonrpc: "2.0",
    id,
    error: { code, message },
  });
  // A notification has no response channel. Never dispatch a tool as one.
  if (id === undefined) return null;
  if (typeof id !== "string" && !Number.isSafeInteger(id))
    return { ...fail(-32600, "Invalid request ID"), id: null };
  const version =
    msg.params?._meta?.["io.modelcontextprotocol/protocolVersion"];
  const header = headers?.get("mcp-protocol-version");
  if (headers && (version !== undefined || header === current)) {
    if (
      header !== version ||
      headers.get("mcp-method") !== msg.method ||
      (msg.method === "tools/call" &&
        !nameMatches(headers.get("mcp-name"), msg.params?.name))
    )
      return fail(-32020, "Missing or mismatched MCP request headers.");
  }
  const requested = version ?? header;
  if (requested != null && !versions.includes(requested)) {
    const result = fail(-32022, "Unsupported protocol version");
    result.error.data = { supported: versions, requested };
    return result;
  }
  if (msg.method === "server/discover")
    return response({
      supportedVersions: [current],
      capabilities: { tools: {} },
      serverInfo: info,
    });
  if (msg.method === "initialize") {
    return response({
      protocolVersion: versions.includes(msg.params?.protocolVersion)
        ? msg.params.protocolVersion
        : "2025-11-25",
      capabilities: { tools: {} },
      serverInfo: info,
    });
  }
  if (msg.method === "ping") return response({});
  if (msg.method === "tools/list") return response({ tools: toolsList });
  if (msg.method === "tools/call") {
    const { name, arguments: args = {} } = msg.params || {};
    if (!toolsList.some((t) => t.name === name))
      return fail(-32602, "Unknown tool");
    try {
      const result = await handlers[name](args);
      return response({
        content: [{ type: "text", text: JSON.stringify(result) }],
      });
    } catch (e) {
      return response({
        isError: true,
        content: [{ type: "text", text: e.message }],
      });
    }
  }
  return fail(-32601, "Method not found");
}
