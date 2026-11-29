# Use the offline studio

Open **Forma CAD.html** in a current desktop browser. Its scripts, geometry engine, and font are included. Start with the bearing bracket and try **Set bore to 36 mm**. Choose **Export → Editable part (.json)** to save a file that can be reopened through **Workspace → Import editable part**.

The release includes a revision-zero example named `bearing-bracket.forma.json`, the versioned command schema, and the dependency-free Node.js MCP adapter `forma-agent.mjs`. To configure a desktop MCP client, launch `node` with the absolute paths to the adapter and a working copy of the part as its two arguments. The adapter saves into that file. Import the file into the offline editor to see those changes.

Local browser storage depends on the browser's file-handling policy. Save important parts as JSON. The local HTTP edition supports a live shared part between the editor and an agent.

Personal noncommercial use is free for individuals. Commercial use requires payment and credit to GeniusDevam under a written agreement. See LICENSE and THIRD-PARTY-LICENSES.txt in this folder.
