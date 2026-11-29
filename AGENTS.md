# Working on Forma CAD

This repository is a standalone JavaScript project. Use Node.js 20 or later and npm from the repository root. The editor, local HTTP service, and stdio adapter can run without cloud credentials.

## Commands

| Task | Command | Result |
| --- | --- | --- |
| Install the pinned dependencies | `npm ci` | Reproduces package-lock.json |
| Build and serve the studio | `npm start` | Opens a listener on 127.0.0.1:3000 |
| Build all runtime assets | `npm run build` | Writes web/ and dist/server/ |
| Run the verification suite | `npm test` | Rebuilds and checks geometry, files, APIs and adapters |
| Package the offline edition | `npm run portable` | Writes portable/Forma CAD.html and adjacent files |
| Inspect the current protocol | `npm run --silent schema` | Prints the versioned command and tool schemas to stdout |

## Where changes belong

| Area | Source of truth |
| --- | --- |
| Part document, defaults, validation, command schema, atomic updates | src/model.js |
| Solid construction, suppression, mesh normals, STL serialization | src/geometry.js |
| Camera, grid, dimensions, rendering | src/viewport.js |
| UI, browser persistence, undo/redo, browser-agent tools | src/app.js |
| HTML and styles | src/index.html and src/app.css |
| HTTP model service, authorization, conditional saves | src/worker.js |
| MCP dispatch and error responses | agent/protocol.js |
| File-based MCP server and file locking | agent/stdio.mjs |
| Loopback server and local persistence | scripts/dev.mjs |
| Build, release, and checks | scripts/build.mjs, scripts/portable.mjs, scripts/verify.mjs |

## Model invariants

1. Preserve compatibility with existing `forma.part/v1` documents and stable feature IDs. The sample in examples/ is a revision-zero input fixture.
2. Use millimeters, a right-handed frame, and Z up. XY coordinates center boxes and cylinders. Z is the feature bottom. A hole cuts the material accumulated at its position in feature order.
3. Route edits through the shared model validation and batch logic. Failed batches must preserve the previous state. A successful batch increments its revision once. A stale writer must read the current part before retrying.
4. When extending a command, update runtime validation, the discovery schema, each affected consumer, and a focused verification case. Keep MCP results JSON-serializable and stdio diagnostics on stderr.
5. Edit source modules. The build generates web/, dist/, portable/, src/assets.generated.js, and src/icons.generated.js. Local designs in .local-data/ are user data.

## Verify a change

Run `npm test`. For a UI change, use `npm start`, open the bracket, change a dimension and undo it. For an agent-interface change, also replay the example MCP session against a temporary part and inspect its saved JSON. [Agent integration guide](docs/agent-api.md)

Package the offline edition when changing the browser bundle or asset paths. Its complete payload must open without a server. Include the project license and component notices in distributed copies.
