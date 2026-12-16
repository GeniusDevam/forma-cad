import StepModule from "replicad-opencascadejs";
import { initGeometry } from "./geometry.js";
import { createStepEngine } from "./step.js";

export function geometryRuntime(loadAssets, log = () => {}) {
  let engine;
  return async (operation, doc) => {
    engine ??= Promise.resolve()
      .then(loadAssets)
      .then(async (assets) => {
        const [, oc] = await Promise.all([
          initGeometry({
            locateFile: () => assets.manifoldURL,
            wasmBinary: assets.manifoldWasm,
          }),
          StepModule({
            locateFile: () => assets.stepURL,
            wasmBinary: assets.stepWasm,
            print: log,
            printErr: log,
          }),
        ]);
        return createStepEngine(oc);
      });
    return (await engine)[operation](doc);
  };
}
