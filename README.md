# Forma CAD

A browser-based parametric CAD studio for people and AI agents. Model a part visually or change it with a revision-checked JSON command. Both paths use the same feature tree. Export the result as STL for 3D printing or save the editable part as JSON.

![Two renders of the included bearing bracket showing its 40 mm bore and the result of a command reducing it to 36 mm](docs/bearing-bracket.png)

## Run it locally

Requires Node.js 20 or later and npm. From the project folder, run:

```sh
npm ci
npm start
```

Open **http://127.0.0.1:3000**. The first launch builds the editor, geometry engine, and agent adapter. The local studio saves the active part in `.local-data/part.json`. Export individual JSON files to keep a collection of designs.

**Try one edit.** The opening part is a bearing bracket with a 40 mm bore. Click **Set bore to 36 mm** in the command console and watch the dimension change. **Measure** reports the new solid volume. **Undo** restores the original bore.

**Prefer an offline file?** Run `npm run portable` and open `portable/Forma CAD.html`. The HTML includes the geometry engine and font. A prepared project ZIP also includes this folder. [Offline guide](docs/offline.md)

## Model a part

- Sketch a closed XY polygon, extrude a box or cylinder, and cut holes. Start from a blank part, bearing bracket, or mounting plate.
- Change dimensions, suppress features, change surface finishes, and undo or redo edits. Orbit the model or switch to an orthographic view to inspect a feature.
- Export a binary STL in millimeters, an editable part document, or a PNG image.

Forma currently focuses on individual parts. Assembly constraints, simulation, STEP exchange, and native SolidWorks file support are outside this release.

## Let an agent edit the same part

An MCP client can connect to the local studio at `http://127.0.0.1:3000/mcp`. Its three tools are `get_schema`, `get_model`, and `apply_commands`. Read the revision before sending a batch. The editor picks up external edits automatically.

For example, this batch changes the bore on the sample part at revision zero:

```json
{
  "expected_revision": 0,
  "commands": [
    {"op": "set_parameter", "key": "bore", "value": 36}
  ]
}
```

A file-based MCP adapter works independently of the server. Browser agents can also use WebMCP where supported or the JavaScript interface. An assistant that can return only text can supply JSON to paste into the command console. [Agent integration guide](docs/agent-api.md) · [Sample input files](examples/)

## Contribute

Run `npm test` to build and exercise geometry, export, HTTP and MCP edits, and conflict handling. The contributor guide explains how to reproduce an issue with an editable part. The agent instructions map the repository and its invariants. [Contributing](CONTRIBUTING.md) · [Instructions for coding agents](AGENTS.md)

## License

**Free for individual noncommercial use. Commercial use requires a paid written license from GeniusDevam and credit to GeniusDevam.** Contact the maintainer to arrange terms before using Forma for paid client work, business operations, or products for sale. Third-party components retain their own licenses. [License](LICENSE) · [Maintainer](https://github.com/GeniusDevam) · [Third-party notices](THIRD-PARTY-LICENSES.txt)
