import { toolsList, schema } from "../src/model.js";
export async function rpc(msg, adapter) {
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
  if (msg.method.startsWith("notifications/")) return null;
  if (msg.method === "server/discover")
    return response({
      supportedVersions: ["2026-07-28"],
      capabilities: { tools: {} },
      serverInfo: info,
    });
  if (msg.method === "initialize") {
    const versions = [
      "2026-07-28",
      "2025-11-25",
      "2025-06-18",
      "2025-03-26",
      "2024-11-05",
    ];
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
      const result =
        name === "get_schema"
          ? schema()
          : name === "get_model"
            ? await adapter.get()
            : await adapter.apply(args);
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
