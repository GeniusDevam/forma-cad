# Agent integration

Forma exposes one versioned part document through several interfaces. The studio uses a right-handed, Z-up coordinate system in millimeters. Read the model revision before editing. Submit an entire change as one atomic batch. A stale revision produces a conflict and requires a fresh read.

A part opened from STEP includes an optional `step` field containing the source STEP text. Its base body has the feature ID `imported`. Use the usual commands to add geometry or suppress and restore the base. Preserve `step` when replacing a part document.

## Live model in the local editor

Run `npm start`. Point an HTTP-capable MCP client at `http://127.0.0.1:3000/mcp`. It can list and call the following tools.

| Tool | Input | Result |
| --- | --- | --- |
| get_schema | Empty object | Version, coordinate system, parameter ranges, feature types, command schema |
| inspect_model | Empty object | Revision, feature tree, solid count, bounds, dimensions, volume, and area |
| get_model | Empty object | Complete Forma document, including any source STEP text |
| new_part | `expected_revision`, optional `template` and `name` | New active part, blank by default |
| import_step | `expected_revision` and either `path` or inline `step` with optional `filename` | Validated STEP solid saved as the active part |
| apply_commands | `expected_revision`, `commands`, optional `checks` and `return_model` | Rebuilt and saved part. A failed check leaves the previous revision intact. |
| validate_model | `expected_revision`, optional `commands` and `checks` | Solid validation and measured results. Commands are evaluated without saving. |
| export_step | `expected_revision`, optional `path` | STEP verified by reopening it and comparing solid count, volume, and bounds |

The editor polls for successful external writes. The HTTP API reads and updates the same active part. GET /api/v1/model reads it, GET /api/v1/schema discovers its contract, and POST /api/v1/commands applies a revision-checked batch. PUT /api/v1/model accepts a replacement model and expected_revision. A concurrent write returns HTTP 409.

To change a fresh sample using curl, read the current document, then send the example batch. Make a working copy of the batch and update expected_revision if the document has changed.

```sh
curl http://127.0.0.1:3000/api/v1/model
curl -H "Content-Type: application/json" --data-binary @examples/reduce-bore.json http://127.0.0.1:3000/api/v1/commands
```

## Run a complete STEP workflow

1. Call `inspect_model` to get the active revision. Use `new_part` to start from scratch or `import_step` to start from an existing closed solid. Both replace the active part and return its new revision.
2. Test a proposed edit with `validate_model`. Include `commands` to run a dry run. For example, add `"checks": [{"metric":"width_mm","min":19.99,"max":20.01}]` to check a nominal 20 mm width with a ±0.01 mm tolerance. The other metrics are `depth_mm`, `height_mm`, `volume_mm3`, `surface_area_mm2`, `solid_count`, and `ineffective_hole_count`. Each check takes at least one inclusive limit. Use realistic tolerances for floating-point measurements.
3. Use `apply_commands` with the same commands, checks, and expected revision to commit the edit. Specify `"return_model": false` for the measured summary without the embedded STEP source. Geometry errors and failed checks leave the revision and saved part intact. An empty part can be saved while building it. Validation and STEP export require a solid.
4. Call `export_step` with the saved revision. On a local server, supply a new `.step` path to get a small receipt with the filepath, byte count, and read-back measurements. Omit `path` to receive `filename` and `step` text in the result.

For the loopback server, relative STEP paths resolve from the studio's working directory. For stdio, they resolve from the directory containing the working part. Set `FORMA_CAD_FILES` before launching either server to use a different existing directory. Both accept absolute paths within that directory. Use a new filename for each export. Browser and hosted HTTP connections use inline STEP text. The import limit is 4 MB.

Each tool reports the revision it inspected or saved. If a write or export returns a revision conflict, inspect the active part before retrying. Measurements use millimeters, square millimeters, and cubic millimeters. The validation tools check solid geometry and the requested measurement limits. Stress, load, and other physical simulations require a separate tool.

`inspect_model` and `validate_model` report `measurements.ineffective_hole_ids` for active custom hole features that removed no measurable material at their position in the tree. Use `{"metric":"ineffective_hole_count","max":0}` on both the dry run and the save to reject these cuts. Without a limit, a valid unchanged solid can pass. The detection threshold is the greater of 10⁻⁹ mm³ and 10⁻¹² of the volume before that cut. This test cannot establish the correct location or distinguish a blind hole from a through hole. Add dimensional and volume limits as appropriate.

Keep the default loopback address. Local access is intended for trusted clients on your computer. To restrict file access, set `FORMA_CAD_FILES` to a dedicated job directory. Only the local loopback server and stdio expose path operations. The editor's copy-context action and `get_model` can include the complete source STEP and its metadata. Check sharing permissions before sending those results to an external assistant.

## File-based MCP client

Run `npm run build`, then use `web/forma-agent.mjs` or the single packaged `forma-agent.mjs` in the portable edition. The packaged adapter embeds the geometry kernel and runs without a browser, server, or internet connection. It requires Node.js 20 or later and an absolute path to a writable part. A new file path starts from the bracket template. The source adapter at `agent/stdio.mjs` also works after building the project.

```json
{
  "mcpServers": {
    "forma": {
      "command": "node",
      "args": ["/absolute/path/to/forma-agent.mjs", "/absolute/path/to/my-part.forma.json"]
    }
  }
}
```

For a quick protocol check, use a new disposable filename. On macOS or Linux:

```sh
node web/forma-agent.mjs ./demo.forma.json < examples/mcp-session.jsonl
```

In PowerShell:

```powershell
Get-Content examples/mcp-session.jsonl | node web/forma-agent.mjs ./demo.forma.json
```

The session initializes MCP, reads the default part, changes the bore to 36 mm, and reads the result. Expect revision 1. Replaying the same edit against the same file returns a revision conflict. Use **Workspace → Open CAD file** to bring a file edit into the studio.

## Replay a drilled block job

After `npm run build`, run the [STEP session](../examples/step-session.jsonl) with a fresh directory. These examples assume `FORMA_CAD_FILES` is unset. Use a new directory for each run because exports refuse to overwrite files. The fixed session assumes an empty workspace and known revisions. A real agent should inspect each response and stop on `isError` or a failed check.

PowerShell

```powershell
$job = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString()))
Get-Content examples/step-session.jsonl | node web/forma-agent.mjs (Join-Path $job.FullName "drilled.forma.json")
Get-ChildItem $job.FullName
```

macOS or Linux

```sh
job=$(mktemp -d)
node web/forma-agent.mjs "$job/drilled.forma.json" < examples/step-session.jsonl
ls "$job"
```

The job creates a 20 × 10 × 12 mm block, exports `block.step`, imports that solid, then tests and cuts a centered 4 mm through hole. The expected result is one solid of approximately 2,249.20355 mm³, a revision-4 `drilled.forma.json`, and `drilled.step`. The export receipt describes the geometry reopened from the generated STEP. Only the JSON retains the custom hole as an editable feature.

## Browser and text-only assistants

The open editor registers the same tools in environments that support WebMCP and exposes them on `window.formaCAD` for JavaScript clients. A text-only assistant can use the model and schema from **AI Connect → Copy model context**, then return a command batch for the console.

## Feature operations

Discover supported fields at runtime with `get_schema`. Use `inspect_model.parameters` or `get_schema.template_parameters` to find the active template controls. The full v1 document retains the default fields even on blank and imported parts. Calling `set_parameter` on an inactive field fails. Edit a custom feature with `update_feature` by supplying its complete definition and stable ID. Use `add_feature`, `remove_feature` and `suppress` to change the tree. Box and cylinder XY coordinates specify centers, and Z specifies their bottom. Sketch points are local XY coordinates. Surface finish uses `set_finish` and `rename` changes the part name.

The stdio adapter reserves stdout for line-delimited JSON-RPC. The HTTP server uses JSON-RPC over POST. An MCP tool-level error is returned as an MCP result with isError set to true. Treat an error as a failed edit before reading or writing again.
