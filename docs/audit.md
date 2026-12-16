# Forma CAD application audit

16 December 2026 · Scope covers the source, tools, tests and build published with this report. The previous public revision was [6fc6765](https://github.com/GeniusDevam/forma-cad/commit/6fc6765ed8b1c73317ed01fc46d93ea867f1afee).

**Forma meets the local automation goal for supported single-part designs.** An MCP client can build a part from scratch or start with a STEP solid, add geometry, test a change, save it and deliver a checked STEP without opening the editor. A person can continue in the browser using the same JSON model. Broader CAD interoperability, arbitrary feature editing and autonomous engineering approval remain partial or unsupported.

## Goals and evidence

| Goal | Finding | Evidence and limits |
| --- | --- | --- |
| People can model and revise a part | Met for the tested features | Exercised the bracket, plate and blank part, sketch extrusion, boxes, cylinders, ordered cuts, suppression, undo, redo, JSON save and reload. The editor supports predefined templates and an XY feature set. |
| Agents can operate without a browser | Met locally | The official TypeScript MCP SDK client 1.32.2 discovered and called all eight tools over both stdio and loopback HTTP. A standalone adapter copied away from the project passed the scripted workflow. |
| Any assistant can connect automatically | Partial | A client must support a compatible transport and be allowed to call tools. The separately hosted Forma connector inspected during this audit returned only `get_model`, `apply_commands` and `get_schema`. Its deployment is independent of GitHub. The tested Chrome exposed the JS interface but had no native WebMCP registry. |
| Exchange CAD solids with other systems | Partial | A SolidWorks-produced STEP and generated test models survived export and read-back. Native SolidWorks parts and assemblies require conversion. No vendor application was used to open our exports. |
| Verify design requirements before saving | Partial | The kernel evaluates solid validity and global measurements. Explicit checks can catch an ineffective hole or incorrect volume. They cannot prove the requested location, fit, load capacity or manufacturability. |
| Prevent stale edits and partial writes | Met in tested cases | One of two simultaneous HTTP changes won and one received a conflict. Stale tool calls, stale editor dialogs, invalid STEP and failed measurement checks preserved the previous revision. A second writer must read again. |
| Work offline and export usable artifacts | Met in tested environment | Opened the packaged HTML in a disconnected Chrome context. Checked editable JSON, STEP, binary STL and PNG downloads. Portable license and notices matched source file hashes. Node.js is needed for the external adapter. |

## Exchange evidence

The validation suite uses analytic dimensions and known volumes so a visually plausible render alone cannot pass. The additional vendor fixture was a [FreeCAD library cylinder](https://github.com/FreeCAD/FreeCAD-library/blob/master/Electro-pneumatic/Cylinders/PM-25-100-CYLINDER.STEP). Its file header identifies SwSTEP 2.0, SolidWorks 2010 and AP214. The original file was kept outside the repository. Its SHA-256 was `47479d968d6e857785df979a3810716473042b7c39e5368bd7aa8fe9d61d42ca`.

| Case | Expected | Observed |
| --- | --- | --- |
| 20 × 10 × 12 mm block | 2,400 mm³ | Passed, including a STEP export in inches read back as millimeters |
| Centered 4 mm through hole | 2,400 − π × 2² × 12 mm³ | One solid and 2,249.20355263 mm³ through both MCP transports |
| Same cut centered 120 mm away | Original body stays geometrically valid | A check for zero ineffective holes failed, identified the feature and prevented a checked save |
| Two separated blocks | Two bodies, 4,800 mm³, 50 mm overall width | All three measurements passed after export and read-back |
| External AP214 cylinder | Preserve body count and volume | Four bodies before and after. Total volume went from 69,728.239872626 to 69,728.239872635 mm³ on both transports |

The checked exporter reopens the serialized STEP in the same Open CASCADE engine, runs shape validity checks and compares body count, volume and the six bounding coordinates. The allowed volume difference is the larger of 10⁻⁶ mm³ and one part per million. The coordinate tolerance is 0.0001 mm. Two different shapes can have identical global measurements. The check covers the generated data before writing to disk. It gives no assurance about subsequent file damage or a different kernel's interpretation.

## Findings addressed in this update

| Risk observed | Change and regression coverage |
| --- | --- |
| A replacement document with valid STEP wrapper lines but no usable solid could be persisted, then fail to open. | The HTTP command and replacement routes rebuild geometry before the conditional write. Tests cover malformed visible and hidden imports and unchanged stored data. |
| An ID-less tool message could replace the active part silently. The HTTP listener also returned 404 to a client's event-stream probe. | Notification-only messages cannot run tools. Invalid request IDs and mismatched modern routing headers are rejected. The endpoint returns 405 with POST allowed for an unsupported GET. Tests exercise these responses and origin checks. See the [legacy transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) and [current HTTP binding](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http). |
| An open dialog could apply stale values after an agent edit. Editing another field rounded stored coordinates to two decimals. | The dialog retains its opening revision. Editing a feature preserves precise coordinates. The browser test checks both, including a position of 0.12345 mm. |
| The editor used mesh estimates for measurements and skipped the agent's export check. | The measurement panel uses solid properties and both export routes check the serialized STEP. Browser tests reopen a drilled solid and check its volume. |
| Inactive template fields or misspelled tool arguments could make an edit appear successful or omit intended checks. | Inspection lists active parameters, commands reject inactive parameters, and tools reject unknown argument names. The full v1 document remains compatible. |
| An off-part hole could leave a valid, unchanged body. | Inspect and dry-run results identify ineffective custom holes. Use the explicit maximum-zero check shown in the [drilled block example](../examples/step-session.jsonl). This limit is optional because suppressing an earlier feature can intentionally leave a cut inactive. |
| Some Windows folders disallowed hard links for STEP output. | The fallback uses exclusive copy. Both ordinary and restricted temporary folders passed new-file and collision tests. Local STEP paths are scoped to a configurable directory and disabled for non-loopback HTTP listeners. |
| [The first GitHub run](https://github.com/GeniusDevam/forma-cad/actions/runs/49819700566) passed both jobs and flagged deprecated runtimes for two workflow actions. | Pinned [checkout v7.0.1](https://github.com/actions/checkout/releases/tag/v7.0.1) and [setup-node v7.2.0](https://github.com/actions/setup-node/releases/tag/v7.2.0) to their release commits. Both actions run on Node 24. The application test matrix still includes Node 20 and 24. Checkout credentials are discarded before project commands run. |

## Improvements in priority order

1. **Make the hosted connector verifiably current.** Deploy separately with trusted identity handling and resource limits. Test tool discovery, isolation between two accounts, inline imports, checked edits and exports from a real client. Keep a visible server build identifier. Until then, use [local HTTP or stdio](agent-api.md).
2. **Test geometry where the design specifies it.** Add face and axis selection, hole diameter, center and depth checks, minimum walls and part-to-part clearance. Include two candidates with equal mass properties but holes in different places. Require a passing report on the delivered file before handing it to a downstream process.
3. **Build a receiving-application test matrix.** Exercise SolidWorks, Fusion, Onshape and FreeCAD using rights-cleared samples with AP203, AP214 and AP242, unit changes, curves, several bodies and imperfect imports. Record independent measurements after opening the result in each application. Treat native file support and assembly constraints as separate projects.
4. **Protect long-running jobs.** Add named checkpoints, recovery after a crashed writer, cancellation, per-operation time and memory measurements and clearer diagnostics for rejected files. The Node worker limits an operation to 60 seconds. Browser and hosted execution require separate testing. A terminated stdio writer can leave a lock file.
5. **Expand modeling and usability.** Add sketch constraints, non-XY workplanes, arbitrary cut profiles, patterns, direct face edits and imported-feature recognition. Test touch controls, keyboard-only navigation, screen readers and additional browsers. The narrow-screen smoke check covered the export menu only.

## Reproduction and scope

Local checks ran on Windows using Node 22.18.0, npm 10.9.3 and Chrome 159.0.8154.59. A clean copy of the staged sources installed from the lockfile and passed the suite. From a fresh checkout, with Chrome installed or `CHROME_PATH` set, run the following.

```sh
npm ci
npm test
npm run portable
npm run test:browser
npm run --silent schema
npm audit
```

- [Core tests](../scripts/verify.mjs) cover model validation, geometry, STEP, STL, persistence, HTTP and standalone MCP. The [browser tests](../scripts/verify-browser.mjs) launch an isolated service and exercise both the studio and packaged HTML with temporary designs. The [GitHub workflow](../.github/workflows/test.yml) runs core tests and packaging on Node 20 and 24, plus Chrome on Node 24.
- Additional local checks used `npm start` with a disposable working directory. A manual-form edit went from 40 to 36 mm and undo restored 40 mm. An HTTP agent changed it to 37 mm. The editor picked up the change and retained it after reload. At 390 × 844 the export menu opened without horizontal page overflow. The original [sample session](../examples/mcp-session.jsonl) saved revision 1 with a 36 mm bore.
- The external client and vendor-file trials are separate from CI. To repeat them, use the [agent guide](agent-api.md) with the SDK client on both transports. Run the block job, then import the referenced AP214 file in the configured directory and export to a fresh path. Compare the inspection result with the export receipt. The scripted example runs in the core suite.
- `npm audit` reported zero known dependency vulnerabilities for the lockfile at review time. This review covered source and functional behavior. It did not include penetration testing, a license opinion, complete MCP conformance testing, engineering certification or structural simulation.

### Operating boundaries

STEP input is limited to 4 MB. The editor accepts Forma JSON up to 9 MB. A part supports 80 custom features, 128 points per sketch, 100 commands per batch and 30 measurement checks. An imported base groups solids under one feature. It does not recover the original CAD feature tree. Keep the editable JSON, original CAD file and exported STEP together.

Use one writer interface per working file. Keep the local server on loopback and use a dedicated directory for job files. Large imports can exceed browser storage quotas. Save a JSON copy before replacing the active part. A model or copied agent context can contain the complete imported geometry and header metadata.

[Competitor research and proposed benchmarks](cad-mcp-research.md) · [Agent setup](agent-api.md) · [License](../LICENSE) · [Third-party notices](../THIRD-PARTY-LICENSES.txt)
