import {
  constants,
  copyFile,
  link,
  open,
  realpath,
  unlink,
  writeFile,
} from "node:fs/promises";
import { randomUUID } from "node:crypto";
import {
  basename,
  dirname,
  isAbsolute,
  relative,
  resolve,
  sep,
} from "node:path";
import { MAX_STEP_BYTES } from "../src/model.js";

export function stepFiles(directory) {
  const inside = (root, target) => {
    const path = relative(root, target);
    if (path === ".." || path.startsWith(".." + sep) || isAbsolute(path))
      throw Error("Choose a STEP file inside the configured files directory.");
  };
  async function target(path) {
    if (
      typeof path !== "string" ||
      !/\.(step|stp|ste)$/i.test(path) ||
      path.includes("\0") ||
      (process.platform === "win32" &&
        (path.replace(/^[A-Za-z]:[\\/]/, "").includes(":") ||
          /^(con|aux|prn|nul|com[1-9]|lpt[1-9])\./i.test(basename(path))))
    )
      throw Error("Use a .step, .stp, or .ste file path.");
    const root = await realpath(directory);
    const requested = resolve(directory, path);
    inside(resolve(directory), requested);
    const parent = await realpath(dirname(requested));
    inside(root, parent);
    return { root, destination: resolve(parent, basename(requested)) };
  }
  return {
    async read(path) {
      const { root, destination } = await target(path);
      const input = await realpath(destination);
      inside(root, input);
      const file = await open(input, "r");
      try {
        const stat = await file.stat();
        if (!stat.isFile() || stat.size > MAX_STEP_BYTES)
          throw Error("Choose a regular STEP file up to 4 MB.");
        const buffer = Buffer.alloc(stat.size + 1);
        let length = 0;
        while (length < buffer.length) {
          const { bytesRead } = await file.read(
            buffer,
            length,
            buffer.length - length,
            length,
          );
          if (!bytesRead) break;
          length += bytesRead;
        }
        if (length !== stat.size)
          throw Error(
            "The STEP file changed while it was read. Retry the import.",
          );
        return buffer.toString("utf8", 0, length).replace(/^\uFEFF/, "");
      } finally {
        await file.close();
      }
    },
    async write(path, step) {
      const { destination } = await target(path);
      const temporary = resolve(
        dirname(destination),
        `.forma-${randomUUID()}.tmp`,
      );
      try {
        await writeFile(temporary, step, { flag: "wx" });
        try {
          await link(temporary, destination);
        } catch (error) {
          // Some Windows folders and removable drives disallow hard links.
          // Keep no-overwrite semantics even on those filesystems.
          if (
            !["EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS", "EXDEV"].includes(
              error.code,
            )
          )
            throw error;
          await copyFile(temporary, destination, constants.COPYFILE_EXCL);
        }
      } catch (error) {
        if (error.code === "EEXIST")
          throw Error(
            "The STEP destination already exists. Choose a new filename.",
          );
        throw error;
      } finally {
        await unlink(temporary).catch(() => {});
      }
      return destination;
    },
  };
}
