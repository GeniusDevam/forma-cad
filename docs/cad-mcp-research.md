# CAD and MCP competitor research

Reviewed 16 December 2026 · [Application audit](audit.md) · [Run the Forma workflow](agent-api.md#replay-a-drilled-block-job)

**Yes, other teams have already built agent-driven STEP workflows.** The closest documented overlap is build123d-mcp. It allows an agent to bring in a solid, edit it, check requirements and verify the serialized output. kernelCAD and Mei CAD also expose substantial parts of this workflow. A claim that Forma is the first AI CAD system, the first CAD MCP server or the first to reopen exported STEP files would be difficult to support.

For Forma, the most useful question is what an agent can verify before it saves a user's design. A solid can pass a geometry check while a requested hole is missing. A file can also open successfully after export while its volume or body count has changed. These are separate tests.

## How the comparison was made

The review used first-party product manuals, tool references, repository documentation and change logs. It looked for evidence that one job could bring in a STEP solid, change its geometry, inspect the result, check design requirements and export a file that another CAD tool can read. It also considered runtime requirements and whether a failed edit preserves prior work. The table describes documented capabilities. No competitor installation, price comparison, performance test or model-quality ranking was performed. A missing detail in a source remains unverified.

| Product and evidence | What the documented workflow covers | Implication for Forma |
| --- | --- | --- |
| [build123d-mcp](https://github.com/pzfreo/build123d-mcp) and [change log](https://github.com/pzfreo/build123d-mcp/blob/main/CHANGELOG.md) | Imports solid geometry for Python-based editing, inspects topology, checks specifications and validates the STEP after reimport. It documents preserving the last passing candidate. | Closest overlap. A useful next step is to keep the last successful design and its checks together so an agent can revert a later attempt. |
| [kernelCAD tool reference](https://kernelcad.com/docs/mcp-tools) and [measurement guide](https://kernelcad.com/docs/measure--verify) | Builds scripted models, examines STEP faces, hole axes and dimensions, runs checks and exports several formats. | Face-level queries could tell an agent where a cut belongs when the imported part has no parametric history. |
| [Mei CAD tool reference](https://cad.openie.dev/reference/mcp-tools/) | Imports and exports STEP, identifies manufacturing features and offers direct solid edits and feature rollback. | Moving a face or changing an existing bore is a distinct capability from adding a new cylinder cut. |
| [Headless FreeCAD MCP](https://github.com/pitbuild/freecad-mcp-headless) | Runs a persistent FreeCAD command-line process for FreeCAD documents and neutral formats, with inspection, measurements, parameter changes, rendering and export. | An installed CAD kernel can extend file support. Native document parameters and imported STEP geometry have different editing semantics. |
| [Autodesk Fusion Compute MCP](https://help.autodesk.com/cloudhelp/ENU/ADSKMCP-FusionComputeMcp/files/fusioncomputemcp_tools.html) | Autodesk's public beta lists Fusion scripting, session management and views with STL or STEP export. | An agent can work within a vendor CAD environment. Record required accounts, runtime and session assumptions in any comparison. |
| [Onshape FeatureScript MCP](https://www.onshape.com/en/features/featurescript-mcp) | Writes, tests and debugs custom parametric features for Onshape. | Useful precedent for testing feature behavior. This reference alone does not establish a complete imported STEP editing job. |
| [vcad workflow guide](https://docs.vcad.io/guides/ai/mcp-workflows) and [export reference](https://docs.vcad.io/reference/mcp/export-cad) | Composes model creation, inspection, iteration and export. The reference distinguishes the STEP tool from mesh export. | Inspect-before-export workflows are already common. Document the output type and verification explicitly. |

## What compatibility means

The [SOLIDWORKS STEP translator](https://help.solidworks.com/2026/english/SolidWorks/Sldworks/c_Step_Files.htm), [Autodesk Fusion format table](https://help.autodesk.com/cloudhelp/ENU/Fusion-Designs/files/TPD-SUPPORTED-FILE-FORMATS.htm) and [Onshape exchange formats](https://cad.onshape.com/help/Content/File/supported_file_formats.htm) establish a common STEP route. They describe each vendor's capabilities. They do not certify any particular Forma export.

For a SolidWorks user, export closed solid geometry to STEP, edit that imported base in Forma and send a new STEP back. Retain the native file for the original sketches, mates, configurations and feature history. Keep the Forma JSON alongside the STEP if further edits to Forma features are expected. The [exchange experiment](audit.md#exchange-evidence) covers one external AP214 file and generated test parts. Broader compatibility still needs trials inside receiving applications.

## A defensible product direction

Forma can offer a local workflow in which a person and an agent edit the same revisioned document, with a portable browser editor and a standalone Node adapter. The agent can use defined operations without supplying executable modeling code. This is a useful product choice, with a tradeoff in feature breadth. It is not a claim of exclusive capabilities.

1. **Check design intent.** Start with hole centers, diameters, depths and wall thickness. Use pairs of models with the same volume and bounds but different hole positions to expose false passes.
2. **Protect the last good part.** Allow agents to branch from a saved part, compare a candidate, and promote it only after checks and export succeed. Keep dimensions and tolerances in the job record.
3. **Test across kernels.** Reopen a fixture set in an independent CAD application. Track import rate, body count, dimensional deviations, time and memory by producer, format and size.
4. **Measure unattended success.** Keep generation and editing results separate, as in [CADGenBench](https://github.com/huggingface/cadgenbench). Track whether the agent finished without manual repair, whether the delivered STEP reopened and whether the requested features were correct. Forma has no published score from this review.
