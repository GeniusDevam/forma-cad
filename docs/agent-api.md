# Agent integration

Forma exposes one versioned part document through several interfaces. The studio uses a right-handed, Z-up coordinate system in millimeters. Read the model revision before editing. Submit an entire change as one atomic batch. A stale revision produces a conflict and requires a fresh read.

## Live model in the local editor

Run `npm start`. Point an HTTP-capable MCP client at `http://127.0.0.1:3000/mcp`. It can list and call the following tools.

| Tool | Input | Result |
| --- | --- | --- |
| get_schema | Empty object | Version, coordinate system, parameter ranges, feature types, command schema |
| get_model | Empty object | Complete part with its current revision |
| apply_commands | expected_revision and commands | Validated, saved part with the next revision |

The editor polls for successful external writes. The HTTP API reads and updates the same active part. GET /api/v1/model reads it, GET /api/v1/schema discovers its contract, and POST /api/v1/commands applies a revision-checked batch. PUT /api/v1/model accepts a replacement model and expected_revision. A concurrent write returns HTTP 409.

To change a fresh sample using curl, read the current document, then send the example batch. Make a working copy of the batch and update expected_revision if the document has changed.

```sh
curl http://127.0.0.1:3000/api/v1/model
curl -H "Content-Type: application/json" --data-binary @examples/reduce-bore.json http://127.0.0.1:3000/api/v1/commands
```

## File-based MCP client

Use the adapter in the source tree, or use the single packaged forma-agent.mjs in the portable edition. Both require Node.js 20 or later. Give the adapter one absolute path to a writable part. A new file path starts from the bracket template. Edits persist when a batch succeeds.

```json
{
  "mcpServers": {
    "forma": {
      "command": "node",
      "args": ["/absolute/path/to/forma-cad/agent/stdio.mjs", "/absolute/path/to/my-part.forma.json"]
    }
  }
}
```

For a quick protocol check, use a new disposable filename. On macOS or Linux:

```sh
node agent/stdio.mjs ./demo.forma.json < examples/mcp-session.jsonl
```

In PowerShell:

```powershell
Get-Content examples/mcp-session.jsonl | node agent/stdio.mjs ./demo.forma.json
```

The session initializes MCP, reads the default part, changes the bore to 36 mm, and reads the result. Expect revision 1. Replaying the same edit against the same file returns a revision conflict. Use Workspace → Import editable part to bring a file edit into the studio.

## Browser and text-only assistants

The open editor registers browser tools in environments that support WebMCP. Its JavaScript API exposes window.formaCAD.get_schema(), get_model(), and apply_commands({expected_revision, commands}). A text-only assistant can use the model and schema from **AI Connect → Copy model context**, then return a command batch for the console.

## Feature operations

Discover supported fields at runtime with get_schema. Custom features support add_feature, update_feature, remove_feature and suppress. Preserve feature order and IDs during updates. Box and cylinder XY coordinates specify centers, and Z specifies their bottom. Sketch points are local XY coordinates. Template dimensions use set_parameter, surface finish uses set_finish, and rename changes the part name.

The stdio adapter reserves stdout for line-delimited JSON-RPC. The HTTP server uses JSON-RPC over POST. An MCP tool-level error is returned as an MCP result with isError set to true. Treat an error as a failed edit before reading or writing again.
