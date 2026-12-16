import {
  applyBatch,
  baseFeatures,
  measurementKeys,
  newModel,
  schema,
  stepPart,
  templateParameters,
  toolsList,
  validate,
} from "../src/model.js";

export function requireRevision(doc, expected) {
  if (!Number.isSafeInteger(expected) || expected < 0)
    throw Error("expected_revision must be a nonnegative integer.");
  if (doc.revision !== expected)
    throw Object.assign(
      Error("Revision conflict. Read the current part and retry."),
      { status: 409 },
    );
}

function summarize(doc, measurements) {
  return {
    name: doc.name,
    revision: doc.revision,
    units: doc.units,
    template: doc.template,
    finish: doc.finish,
    parameters: Object.fromEntries(
      templateParameters[doc.template].map((key) => [key, doc.parameters[key]]),
    ),
    features: [...baseFeatures(doc), ...doc.features],
    suppressed: doc.suppressed,
    measurements,
  };
}

function checkGeometry(measurements, checks = []) {
  const dimensions = measurements.size_mm;
  const metrics = {
    ...measurements,
    width_mm: dimensions?.width,
    depth_mm: dimensions?.depth,
    height_mm: dimensions?.height,
  };
  if (!Array.isArray(checks) || checks.length > 30)
    throw Error("Provide up to 30 measurement checks.");
  const results = checks.map((item) => {
    if (
      !item ||
      typeof item !== "object" ||
      Object.keys(item).some((key) => !["metric", "min", "max"].includes(key))
    )
      throw Error("Invalid measurement check.");
    const { metric, min, max } = item;
    if (
      !measurementKeys.includes(metric) ||
      (min === undefined && max === undefined) ||
      (min !== undefined && !Number.isFinite(min)) ||
      (max !== undefined && !Number.isFinite(max)) ||
      min > max
    )
      throw Error(
        "A measurement check needs a supported metric and valid min or max limits.",
      );
    const actual = metrics[metric] ?? null;
    return {
      metric,
      min,
      max,
      actual,
      passed:
        actual !== null &&
        (min === undefined || actual >= min) &&
        (max === undefined || actual <= max),
    };
  });
  const issues = results
    .filter((check) => !check.passed)
    .map(
      ({ metric, actual }) =>
        `${metric} (${actual ?? "unavailable"}) is outside the requested limits.`,
    );
  if (!measurements.solid_count)
    issues.unshift("The part contains no solid geometry.");
  return { passed: issues.length === 0, issues, checks: results };
}

export function toolHandlers({ get, mutate, geometry, files }) {
  const inspect = (doc) => geometry("inspect", doc);
  const snapshot = async (expected) => {
    const doc = await get();
    requireRevision(doc, expected);
    return doc;
  };
  const requireFiles = () => {
    if (!files)
      throw Error(
        "This connection uses inline STEP text. Local file paths require the terminal or loopback MCP server.",
      );
    return files;
  };
  const replace = async (expected, build) => {
    let measurements;
    const doc = await mutate(expected, async (current) => {
      const next = validate({
        ...(await build()),
        revision: current.revision + 1,
      });
      measurements = await inspect(next);
      return next;
    });
    return summarize(doc, measurements);
  };
  const handlers = {
    get_schema: schema,
    get_model: get,
    new_part: ({ expected_revision, template = "blank", name }) =>
      replace(expected_revision, () => newModel(template, name)),
    async import_step({ expected_revision, filename, step, path }) {
      if (filename !== undefined && typeof filename !== "string")
        throw Error("filename must be a string.");
      if ((path === undefined) === (step === undefined))
        throw Error("Provide one STEP path or inline STEP text.");
      return replace(expected_revision, async () => {
        const source =
          path === undefined ? step : await requireFiles().read(path);
        if (typeof source !== "string") throw Error("Provide STEP text.");
        return stepPart(
          filename ?? path?.split(/[\\/]/).at(-1) ?? "Imported part",
          source,
        );
      });
    },
    async inspect_model() {
      const doc = await get();
      return summarize(doc, await inspect(doc));
    },
    async validate_model({ expected_revision, commands, checks }) {
      const current = await snapshot(expected_revision);
      const doc =
        commands === undefined
          ? current
          : applyBatch(current, commands, expected_revision);
      const measurements = await inspect(doc);
      return {
        revision: current.revision,
        candidate: commands !== undefined,
        measurements,
        ...checkGeometry(measurements, checks),
      };
    },
    async apply_commands({
      expected_revision,
      commands,
      checks,
      return_model = true,
    }) {
      if (typeof return_model !== "boolean")
        throw Error("return_model must be a boolean.");
      let measurements;
      const doc = await mutate(expected_revision, async (current) => {
        const next = applyBatch(current, commands, expected_revision);
        measurements = await inspect(next);
        if (checks !== undefined) {
          const report = checkGeometry(measurements, checks);
          if (!report.passed) throw Error(report.issues.join(" "));
        }
        return next;
      });
      return return_model ? doc : summarize(doc, measurements);
    },
    async export_step({ expected_revision, path }) {
      const output = path === undefined ? null : requireFiles();
      const doc = await snapshot(expected_revision);
      const { step, measurements } = await geometry("exportChecked", doc);
      const result = {
        revision: doc.revision,
        format: "step",
        units: "mm",
        measurements,
        bytes: new TextEncoder().encode(step).length,
      };
      if (output) return { ...result, path: await output.write(path, step) };
      const filename =
        (doc.name.replace(/[^a-zA-Z0-9._-]+/g, "-").toLowerCase() || "part") +
        ".step";
      return { ...result, filename, step };
    },
  };
  // Apply the same strict argument names to RPC, WebMCP and browser calls.
  // A misspelled "checks" must never silently turn into an unchecked save.
  return Object.fromEntries(
    toolsList.map(({ name, inputSchema }) => [
      name,
      (args = {}) => {
        if (!args || typeof args !== "object" || Array.isArray(args))
          throw Error("Tool arguments must be an object.");
        for (const key of Object.keys(args)) {
          if (!Object.hasOwn(inputSchema.properties, key))
            throw Error(`Unknown argument for ${name}: ${key}.`);
        }
        return handlers[name](args);
      },
    ]),
  );
}
