# Forma CAD

Forma CAD is a **source-available** browser-based parametric solid modeler for people and AI agents. Model a part visually or change it with a revision-checked JSON command. Both paths use the same feature tree. Exchange solids through STEP, export STL for 3D printing, or save the editable part as JSON.

[Agent setup](docs/agent-api.md) · [Offline guide](docs/offline.md) · [Application audit and test results](docs/audit.md) · [CAD and MCP research](docs/cad-mcp-research.md)

![Two renders of the included bearing bracket showing its 40 mm bore and the result of a command reducing it to 36 mm](docs/bearing-bracket.png)

## Run it locally

Requires Node.js 20 or later and npm. From the project folder, run:

```sh
npm ci
npm start
```

Open **http://127.0.0.1:3000**. The first launch builds the editor, geometry engine, and agent adapter. The local studio saves the active part in `.local-data/part.json`. Export individual JSON files to keep a collection of designs.

**Try one edit.** The opening part is a bearing bracket with a 40 mm bore. Click **Set bore to 36 mm** in the command console and watch the dimension change. **Measure** reports the new solid volume. **Undo** restores the original bore.

**Prefer an offline file?** Run `npm run portable` and open `portable/Forma CAD.html`. The HTML includes the geometry engines, font, and local agent adapter. Build this folder after cloning or downloading the source from GitHub. [Offline guide](docs/offline.md)

## Model a part

- Sketch a closed XY polygon, extrude a box or cylinder, and cut holes. Start from a blank part, bearing bracket, or mounting plate.
- Change dimensions, suppress features, change surface finishes, and undo or redo edits. Orbit the model or switch to an orthographic view to inspect a feature.
- Export a binary STL in millimeters, an editable part document, or a PNG image.

## Exchange parts with other CAD tools

1. In SolidWorks, use **File → Save As** and choose **STEP**. Autodesk Fusion and Onshape also support STEP exchange.
2. In Forma, choose **Workspace → Open CAD file** and select the `.step`, `.stp`, or `.ste` file. Choose a file of up to 4 MB containing closed solid bodies. Forma brings the geometry in as an imported base and converts source length units to millimeters.
3. Add extrusions, sketches, or hole cuts. Save **Editable part (.json)** to keep the imported base and Forma feature history together. Choose **Export → STEP solid (.step)** to open the edited solid in your other CAD tool.

STEP exchange carries solid geometry, including curved surfaces. Native files such as `.sldprt` and `.sldasm` need conversion to STEP in the source CAD tool. Original sketches, dimensions, feature history, assembly hierarchy, and mates remain in the source CAD document. Forma treats multibody geometry as a single imported feature.

Both editor and MCP exports reopen the generated STEP in Open CASCADE and compare body count, volume, and bounding coordinates. A four-body [SolidWorks AP214 sample](docs/audit.md#exchange-evidence) passed this test. Check critical dimensions in the receiving application before manufacturing.

## Let an agent edit the same part

An MCP client can connect to the local studio at `http://127.0.0.1:3000/mcp` or launch the standalone adapter with a working JSON file. The local build exposes eight tools. Check for `import_step`, `validate_model` and `export_step` in the client's tool list. A separately hosted connector can run an older version. The editor picks up edits made through its own HTTP service automatically.

For an unattended job, start with a disposable part. Inspect its revision, test commands and measurement limits with `validate_model`, then submit the same batch and limits with `apply_commands`. Set `ineffective_hole_count` to a maximum of zero to catch holes that miss the body. Export the saved revision with `export_step`. [Run the complete example](docs/agent-api.md#replay-a-drilled-block-job)

For example, this batch changes the bore on the sample part at revision zero:

```json
{
  "expected_revision": 0,
  "commands": [
    {"op": "set_parameter", "key": "bore", "value": 36}
  ]
}
```

Browser agents can use WebMCP where supported or the JavaScript interface. An assistant that can return only text can supply JSON to paste into the command console. [Agent integration guide](docs/agent-api.md) · [Sample input files](examples/)

## Contribute

Run `npm test` to build and exercise geometry, export, HTTP and MCP edits, and conflict handling. To check the editor with Chrome installed, run `npm run portable` then `npm run test:browser`. [Contributing](CONTRIBUTING.md) · [Instructions for coding agents](AGENTS.md)

## License

**Free for individual noncommercial use. Commercial use requires a paid written license from GeniusDevam and credit to GeniusDevam.** Contact the maintainer to arrange terms before using Forma for paid client work, business operations, or products for sale. Third-party components retain their own licenses. [License](LICENSE) · [Maintainer](https://github.com/GeniusDevam) · [Third-party notices](THIRD-PARTY-LICENSES.txt)
