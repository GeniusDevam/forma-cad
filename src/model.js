export const FORMAT = "forma.part/v1";
export const MAX_STEP_BYTES = 4_000_000;
export const MAX_PART_BYTES = 9_000_000;
export const importedBody = {
  id: "imported",
  name: "Imported STEP body",
  icon: "box",
  type: "STEP solid",
};
export const MATERIALS = [
  "Indigo anodized",
  "Brushed aluminum",
  "Graphite",
  "Copper",
];
export const fields = {
  width: ["Width", 120, 20, 500],
  depth: ["Depth", 80, 20, 500],
  height: ["Height", 76, 12, 500],
  bore: ["Bore diameter", 40, 2, 300],
  thickness: ["Base thickness", 10, 2, 80],
  mounting: ["Mounting hole", 10, 1, 60],
  radius: ["Corner radius", 8, 0, 50],
};
export const templates = {
  bracket: "Bearing bracket",
  plate: "Mounting plate",
  blank: "Blank part",
};
export const templateParameters = {
  bracket: Object.keys(fields),
  plate: ["width", "depth", "thickness", "mounting", "radius"],
  blank: [],
};
export const features = [
  { id: "base", name: "Base plate", icon: "layers", type: "Extrusion" },
  {
    id: "upright",
    name: "Upright support",
    icon: "box",
    type: "Boss extrusion",
  },
  { id: "bore", name: "Bearing bore", icon: "circle-dot", type: "Through cut" },
  { id: "mounts", name: "Mounting holes", icon: "grip", type: "Hole pattern" },
  {
    id: "fillets",
    name: "Edge fillets",
    icon: "radius",
    type: "Profile fillet",
  },
];
export function newModel(template = "bracket", name = templates[template]) {
  if (typeof template !== "string" || !Object.hasOwn(templates, template))
    throw Error("Unknown part template.");
  return {
    format: FORMAT,
    name,
    template,
    revision: 0,
    units: "mm",
    finish: MATERIALS[0],
    parameters: Object.fromEntries(
      Object.entries(fields).map(([k, v]) => [k, v[1]]),
    ),
    suppressed: [],
    features: [],
  };
}
export function baseFeatures(m) {
  return m.template === "bracket"
    ? features
    : m.template === "plate"
      ? features.filter((f) => ["base", "mounts", "fillets"].includes(f.id))
      : m.step === undefined
        ? []
        : [importedBody];
}
export function stepPart(filename, step) {
  const title = filename
    .replace(/\.(step|stp|ste)$/i, "")
    .trim()
    .slice(0, 60);
  return validate({ ...newModel("blank", title || "Imported part"), step });
}
const finite = (n, min, max) =>
  typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;
function check(ok, msg) {
  if (!ok) throw Error(msg);
}
export function validateFeature(f) {
  check(
    f && ["box", "cylinder", "hole", "extrude"].includes(f.kind),
    "Choose box, cylinder, hole or extrude.",
  );
  check(
    typeof f.id === "string" && /^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/.test(f.id),
    "Invalid feature ID.",
  );
  check(
    typeof f.name === "string" &&
      f.name.trim().length > 0 &&
      f.name.length <= 60,
    "Use a feature name of 1–60 characters.",
  );
  check(
    Array.isArray(f.position) &&
      f.position.length === 3 &&
      f.position.every((x) => finite(x, -1000, 1000)),
    "Position must have three coordinates in millimeters.",
  );
  check(finite(f.height, 0.1, 1000), "Feature height must be 0.1–1000 mm.");
  if (f.kind === "box")
    check(
      finite(f.width, 0.1, 1000) && finite(f.depth, 0.1, 1000),
      "Provide a width and depth of 0.1–1000 mm.",
    );
  if (["cylinder", "hole"].includes(f.kind))
    check(finite(f.diameter, 0.1, 1000), "Diameter must be 0.1–1000 mm.");
  if (f.kind === "extrude") {
    check(
      Array.isArray(f.points) &&
        f.points.length >= 3 &&
        f.points.length <= 128 &&
        f.points.every(
          (p) =>
            Array.isArray(p) &&
            p.length === 2 &&
            p.every((v) => finite(v, -1000, 1000)),
        ),
      "A sketch needs 3–128 XY points.",
    );
    const area = f.points.reduce((a, p, i) => {
      const q = f.points[(i + 1) % f.points.length];
      return a + p[0] * q[1] - p[1] * q[0];
    }, 0);
    check(
      Math.abs(area) > 0.001,
      "The sketch needs a closed profile with area.",
    );
  }
}
export function validate(m) {
  check(m && m.format === FORMAT, "Expected a forma.part/v1 document.");
  check(
    typeof m.template === "string" &&
      Object.hasOwn(templates, m.template) &&
      m.units === "mm",
    "Unsupported template or units.",
  );
  check(
    typeof m.name === "string" && m.name.trim().length && m.name.length <= 60,
    "Use a part name of 1–60 characters.",
  );
  check(
    Number.isSafeInteger(m.revision) && m.revision >= 0,
    "Invalid revision.",
  );
  check(MATERIALS.includes(m.finish), "Unknown surface finish.");
  if (m.step !== undefined) {
    check(
      m.template === "blank",
      "A STEP body requires a blank part template.",
    );
    check(
      typeof m.step === "string" &&
        m.step.length <= MAX_STEP_BYTES &&
        new TextEncoder().encode(m.step).length <= MAX_STEP_BYTES &&
        m.step.trimStart().startsWith("ISO-10303-21;") &&
        m.step.trimEnd().endsWith("END-ISO-10303-21;"),
      "Expected a STEP exchange file of up to 4 MB.",
    );
  }
  const p = m.parameters;
  for (const [k, [label, , min, max]] of Object.entries(fields))
    check(
      finite(p?.[k], min, max),
      label + " must be " + min + "–" + max + " mm.",
    );
  if (m.template !== "blank") {
    check(
      p.radius < Math.min(p.width, p.depth) / 2,
      "Corner radius must fit inside the base.",
    );
    check(
      p.mounting < Math.min(p.width, p.depth) * 0.23,
      "Mounting holes are too large for the base.",
    );
    if (m.template === "bracket") {
      check(
        p.height > p.thickness + 12,
        "The upright must extend above the base.",
      );
      check(
        p.bore < Math.min(p.width * 0.55, (p.height - p.thickness) * 0.87),
        "The bearing bore needs a wall around it. Increase width or height, or reduce the bore.",
      );
    }
  }
  check(
    Array.isArray(m.features) && m.features.length <= 80,
    "A part supports up to 80 custom features.",
  );
  const ids = new Set(baseFeatures(m).map((x) => x.id));
  for (const f of m.features) {
    validateFeature(f);
    check(!ids.has(f.id), "Feature IDs must be unique.");
    ids.add(f.id);
  }
  check(
    Array.isArray(m.suppressed) && m.suppressed.every((id) => ids.has(id)),
    "Unknown suppressed feature.",
  );
  return m;
}
export function applyBatch(old, commands, revision = old.revision) {
  check(
    revision === old.revision,
    "Revision conflict. Read the current model and retry.",
  );
  check(
    Array.isArray(commands) && commands.length > 0 && commands.length <= 100,
    "Use a batch of 1–100 commands.",
  );
  const m = structuredClone(old);
  for (const c of commands) {
    check(c && typeof c === "object", "Expected a command object.");
    switch (c.op) {
      case "set_parameter":
        check(
          templateParameters[m.template].includes(c.key),
          "This parameter does not control the active template. Edit a custom feature or add geometry instead.",
        );
        m.parameters[c.key] = c.value;
        break;
      case "set_finish":
        m.finish = c.finish;
        break;
      case "rename":
        m.name = c.name;
        break;
      case "add_feature":
        validateFeature(c.feature);
        m.features.push(structuredClone(c.feature));
        break;
      case "update_feature": {
        validateFeature(c.feature);
        const index = m.features.findIndex((f) => f.id === c.feature.id);
        check(index >= 0, "Unknown custom feature.");
        m.features[index] = structuredClone(c.feature);
        break;
      }
      case "remove_feature":
        check(
          m.features.some((f) => f.id === c.id),
          "Only custom features can be removed.",
        );
        m.features = m.features.filter((f) => f.id !== c.id);
        m.suppressed = m.suppressed.filter((i) => i !== c.id);
        break;
      case "suppress":
        check(
          typeof c.hidden === "boolean" &&
            [...baseFeatures(m), ...m.features].some((f) => f.id === c.id),
          "Choose an existing feature and a boolean hidden value.",
        );
        m.suppressed = m.suppressed.filter((i) => i !== c.id);
        if (c.hidden) m.suppressed.push(c.id);
        break;
      default:
        throw Error("Unknown command operation.");
    }
  }
  m.revision++;
  return validate(m);
}
const str = { type: "string" },
  num = { type: "number" };
const obj = (properties, required = Object.keys(properties)) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const op = (name, fields) => obj({ op: { const: name }, ...fields });
const revisionSchema = { type: "integer", minimum: 0 };
const lengthSchema = { type: "number", minimum: 0.1, maximum: 1000 };
const coordinateSchema = { type: "number", minimum: -1000, maximum: 1000 };
export const measurementKeys = [
  "width_mm",
  "depth_mm",
  "height_mm",
  "volume_mm3",
  "surface_area_mm2",
  "solid_count",
  "ineffective_hole_count",
];
const checksSchema = {
  type: "array",
  maxItems: 30,
  items: {
    ...obj({ metric: { enum: measurementKeys }, min: num, max: num }, [
      "metric",
    ]),
    anyOf: [{ required: ["min"] }, { required: ["max"] }],
  },
};
export const featureSchema = {
  oneOf: ["box", "cylinder", "hole", "extrude"].map((kind) =>
    obj({
      id: { type: "string", pattern: "^[a-zA-Z][a-zA-Z0-9_-]{0,39}$" },
      name: { type: "string", minLength: 1, maxLength: 60 },
      kind: { const: kind },
      height: lengthSchema,
      position: {
        type: "array",
        items: coordinateSchema,
        minItems: 3,
        maxItems: 3,
      },
      ...(kind === "box"
        ? { width: lengthSchema, depth: lengthSchema }
        : kind === "extrude"
          ? {
              points: {
                type: "array",
                minItems: 3,
                maxItems: 128,
                items: {
                  type: "array",
                  items: coordinateSchema,
                  minItems: 2,
                  maxItems: 2,
                },
              },
            }
          : { diameter: lengthSchema }),
    }),
  ),
};
export const commandSchema = {
  oneOf: [
    op("set_parameter", { key: { enum: Object.keys(fields) }, value: num }),
    op("set_finish", { finish: { enum: MATERIALS } }),
    op("rename", { name: str }),
    op("add_feature", { feature: featureSchema }),
    op("update_feature", { feature: featureSchema }),
    op("remove_feature", { id: str }),
    op("suppress", { id: str, hidden: { type: "boolean" } }),
  ],
};
const commandsSchema = {
  type: "array",
  minItems: 1,
  maxItems: 100,
  items: commandSchema,
};
export const toolsList = [
  {
    name: "get_model",
    description:
      "Read the current parametric part, dimensions, stable feature IDs and revision. Units are millimeters.",
    inputSchema: obj({}),
    annotations: { readOnlyHint: true },
  },
  {
    name: "apply_commands",
    description:
      "Rebuild and apply an atomic batch at the expected revision. Only set parameters listed by inspect_model for the active template. Optional measurements must pass before saving. Set return_model to false for a compact summary.",
    inputSchema: obj(
      {
        expected_revision: revisionSchema,
        commands: commandsSchema,
        checks: checksSchema,
        return_model: { type: "boolean" },
      },
      ["expected_revision", "commands"],
    ),
  },
  {
    name: "get_schema",
    description:
      "Discover the versioned command format, dimensions, materials and coordinate system.",
    inputSchema: obj({}),
    annotations: { readOnlyHint: true },
  },
  {
    name: "new_part",
    description:
      "Replace the active part at the expected revision with a blank part or a template. Use a blank part to build from scratch.",
    inputSchema: obj(
      {
        expected_revision: revisionSchema,
        name: str,
        template: { enum: Object.keys(templates) },
      },
      ["expected_revision"],
    ),
    annotations: { destructiveHint: true },
  },
  {
    name: "import_step",
    description:
      "Validate a closed STEP solid and replace the active part at the expected revision. Give a .step/.stp/.ste path on local MCP servers or inline STEP text. Up to 4 MB.",
    inputSchema: {
      ...obj(
        {
          expected_revision: revisionSchema,
          filename: str,
          step: { type: "string", maxLength: MAX_STEP_BYTES },
          path: str,
        },
        ["expected_revision"],
      ),
      oneOf: [
        { required: ["path"], not: { required: ["step"] } },
        { required: ["step"], not: { required: ["path"] } },
      ],
    },
    annotations: { destructiveHint: true },
  },
  {
    name: "inspect_model",
    description:
      "Get the active revision, feature IDs, solid count, bounds, dimensions, volume, and area from the solid kernel. Omits the source STEP text.",
    inputSchema: obj({}),
    annotations: { readOnlyHint: true },
  },
  {
    name: "validate_model",
    description:
      "Check for valid nonempty solid geometry and optional inclusive measurement limits. Supply commands to test a proposed edit without saving it. Set ineffective_hole_count max to 0 to require each active custom hole to remove material.",
    inputSchema: obj(
      {
        expected_revision: revisionSchema,
        commands: commandsSchema,
        checks: checksSchema,
      },
      ["expected_revision"],
    ),
    annotations: { readOnlyHint: true },
  },
  {
    name: "export_step",
    description:
      "Export the specified revision and verify the written STEP by reimporting it. Set path on a local server to create a new file, or omit it to receive STEP text.",
    inputSchema: obj({ expected_revision: revisionSchema, path: str }, [
      "expected_revision",
    ]),
    annotations: { destructiveHint: false },
  },
];
export function schema() {
  return {
    version: 1,
    format: FORMAT,
    units: "mm",
    axes: "Right-handed, Z up. Custom feature XY is centered for boxes and cylinders. Z is the bottom. Polygon points are local XY.",
    parameters: fields,
    template_parameters: templateParameters,
    max_custom_features: 80,
    finishes: MATERIALS,
    template_features: features,
    imported_body: {
      ...importedBody,
      document_field: "step",
      max_bytes: MAX_STEP_BYTES,
    },
    tools: toolsList,
    example: {
      expected_revision: 0,
      commands: [{ op: "set_parameter", key: "bore", value: 36 }],
    },
  };
}
