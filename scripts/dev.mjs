import http from "node:http";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import worker from "../dist/server/index.js";
import { MAX_PART_BYTES } from "../src/model.js";
import { nodeGeometry } from "../agent/node-geometry.mjs";
import { stepFiles } from "../agent/step-files.mjs";

const portArg = process.argv.indexOf("--port");
const port = Number(
  portArg < 0 ? process.env.PORT || 3000 : process.argv[portArg + 1],
);
const hostArg = process.argv.indexOf("--host");
const host = hostArg < 0 ? "127.0.0.1" : process.argv[hostArg + 1];
const folder = ".local-data";
await mkdir(folder, { recursive: true });
const file = folder + "/part.json";
const etag = (content) => createHash("sha256").update(content).digest("hex");

async function get() {
  try {
    const content = await readFile(file, "utf8");
    return { etag: etag(content), json: async () => JSON.parse(content) };
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

let pending = Promise.resolve();
const BUCKET = {
  get,
  put(_key, content, { onlyIf }) {
    const task = pending.then(async () => {
      const previous = await get();
      if (
        onlyIf.etagMatches ? previous?.etag !== onlyIf.etagMatches : !!previous
      )
        return null;
      await writeFile(file + ".tmp", content);
      await rename(file + ".tmp", file);
      return { etag: etag(content) };
    });
    pending = task.catch(() => {});
    return task;
  },
};
const loopback = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const env = {
  BUCKET,
  FORMA_GEOMETRY: nodeGeometry(),
  FORMA_STEP_FILES: loopback.has(host)
    ? stepFiles(process.env.FORMA_CAD_FILES || process.cwd())
    : undefined,
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://" + req.headers.host);
    if (loopback.has(host) && !loopback.has(url.hostname)) {
      res
        .writeHead(403)
        .end("Use a loopback address to open the local studio.");
      return;
    }
    if (req.headers.origin && req.headers.origin !== url.origin) {
      res.writeHead(403).end("Use the studio origin to access the local part.");
      return;
    }
    const chunks = [];
    const limit =
      (req.method === "PUT" && url.pathname === "/api/v1/model") ||
      (req.method === "POST" && url.pathname === "/mcp")
        ? MAX_PART_BYTES
        : 1_000_000;
    let received = 0;
    for await (const chunk of req) {
      received += chunk.length;
      if (received > limit) {
        res.writeHead(413).end(`Request exceeds ${limit / 1_000_000} MB.`);
        return;
      }
      chunks.push(chunk);
    }
    const headers = {
      ...req.headers,
      "oai-authenticated-user-id": "local-workspace",
    };
    const request = new Request(url, {
      method: req.method,
      headers,
      body: received ? Buffer.concat(chunks) : undefined,
    });
    const out = await worker.fetch(request, env);
    res.writeHead(out.status, Object.fromEntries(out.headers));
    res.end(Buffer.from(await out.arrayBuffer()));
  } catch {
    res.writeHead(500).end("The local studio could not complete the request.");
  }
});
server.listen(port, host, () => {
  console.log(
    "Forma CAD is ready at http://" + host + ":" + server.address().port,
  );
});
