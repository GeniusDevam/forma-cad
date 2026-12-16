# Use the offline studio

Open **Forma CAD.html** in a current desktop browser. Its scripts, geometry engines, and font are included. Start with the bearing bracket and try **Set bore to 36 mm**. Choose **Export → Editable part (.json)** to save a file that can be reopened through **Workspace → Open CAD file**. The same menu opens STEP solids. Use **Export → STEP solid (.step)** to send the result to another CAD tool.

The release includes a revision-zero example named `bearing-bracket.forma.json`, the versioned command schema, and the self-contained Node.js MCP adapter `forma-agent.mjs`. To configure a desktop MCP client, launch `node` with the absolute paths to the adapter and a working copy of the part as its two arguments. The adapter imports, builds, validates, and exports STEP without launching the editor. It saves changes into the working copy. Open that copy in the offline editor to see them.

Local browser storage depends on the browser's file-handling policy. Save important parts as JSON. The local HTTP edition supports a live shared part between the editor and an agent.

Personal noncommercial use is free for individuals. Commercial use requires payment and credit to GeniusDevam under a written agreement. See LICENSE and THIRD-PARTY-LICENSES.txt in this folder.
