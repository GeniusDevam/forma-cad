import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

export function nodeGeometry({ timeoutMs = 60_000 } = {}) {
  let worker;
  let tail = Promise.resolve();
  const start = () => {
    const bundled =
      typeof FORMA_BUNDLED_GEOMETRY === "undefined"
        ? null
        : FORMA_BUNDLED_GEOMETRY;
    const child = bundled
      ? new Worker(bundled.source, {
          eval: true,
          workerData: bundled.wasm,
          stdout: true,
        })
      : new Worker(
          new URL("../dist/server/geometry-thread.cjs", import.meta.url),
          {
            workerData: {
              manifold: fileURLToPath(
                new URL("../web/manifold.wasm", import.meta.url),
              ),
              step: fileURLToPath(new URL("../web/step.wasm", import.meta.url)),
            },
            stdout: true,
          },
        );
    child.stdout.pipe(process.stderr, { end: false });
    return child;
  };
  const request = (operation, doc) => {
    const job = tail.then(
      () =>
        new Promise((resolve, reject) => {
          const child = (worker ??= start());
          child.ref();
          const finish = (error, result, discard = false) => {
            clearTimeout(timer);
            child.off("message", onMessage);
            child.off("error", onError);
            child.off("exit", onExit);
            if (discard) {
              worker = undefined;
              child.terminate();
            } else child.unref();
            if (error) reject(error);
            else resolve(result);
          };
          const onMessage = ({ result, message }) =>
            finish(message && Error(message), result);
          const onError = () =>
            finish(
              Error("The geometry worker failed. Retry the operation."),
              null,
              true,
            );
          const onExit = () =>
            finish(
              Error("The geometry worker stopped. Retry the operation."),
              null,
              true,
            );
          const timer = setTimeout(
            () =>
              finish(
                Error("The geometry operation exceeded its time limit."),
                null,
                true,
              ),
            timeoutMs,
          );
          child.once("message", onMessage);
          child.once("error", onError);
          child.once("exit", onExit);
          try {
            child.postMessage({ operation, doc });
          } catch (error) {
            finish(error, null, true);
          }
        }),
    );
    tail = job.catch(() => {});
    return job;
  };
  request.close = async () => {
    await tail;
    await worker?.terminate();
    worker = undefined;
  };
  return request;
}
