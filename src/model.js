export const FORMAT = "forma.part/v1";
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
  if (!Object.hasOwn(templates, template))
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
      : [];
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
    Object.hasOwn(templates, m.template) && m.units === "mm",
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
        check(Object.hasOwn(fields, c.key), "Unknown parameter.");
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
export const featureSchema = {
  oneOf: ["box", "cylinder", "hole", "extrude"].map((kind) =>
    obj({
      id: { type: "string", pattern: "^[a-zA-Z][a-zA-Z0-9_-]{0,39}$" },
      name: str,
      kind: { const: kind },
      height: num,
      position: { type: "array", items: num, minItems: 3, maxItems: 3 },
      ...(kind === "box"
        ? { width: num, depth: num }
        : kind === "extrude"
          ? {
              points: {
                type: "array",
                minItems: 3,
                maxItems: 128,
                items: { type: "array", items: num, minItems: 2, maxItems: 2 },
              },
            }
          : { diameter: num }),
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
      "Apply an atomic batch to the current part using its last read revision. Returns the complete edited part.",
    inputSchema: obj({
      expected_revision: { type: "integer", minimum: 0 },
      commands: {
        type: "array",
        minItems: 1,
        maxItems: 100,
        items: commandSchema,
      },
    }),
  },
  {
    name: "get_schema",
    description:
      "Discover the versioned command format, dimensions, materials and coordinate system.",
    inputSchema: obj({}),
    annotations: { readOnlyHint: true },
  },
];
export function schema() {
  return {
    version: 1,
    format: FORMAT,
    units: "mm",
    axes: "Right-handed, Z up. Custom feature XY is centered for boxes and cylinders. Z is the bottom. Polygon points are local XY.",
    parameters: fields,
    finishes: MATERIALS,
    template_features: features,
    tools: toolsList,
    example: {
      expected_revision: 0,
      commands: [{ op: "set_parameter", key: "bore", value: 36 }],
    },
  };
}
