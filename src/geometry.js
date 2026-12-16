import Module from "manifold-3d";
import { validate } from "./model.js";
import { buildPart } from "./solid-recipe.js";
let engine;
export async function initGeometry(options = {}) {
  if (!engine) {
    engine = await Module(options);
    engine.setup();
  }
  return engine;
}
export function makeSolid(model) {
  validate(model);
  if (model.step && !model.suppressed.includes("imported"))
    throw Error("This part requires the STEP geometry engine.");
  const { Manifold: M, CrossSection: C } = engine,
    owned = [];
  const take = (o) => (owned.push(o), o);
  const move = (shape, x, y, z) => take(shape.translate([x, y, z]));
  const plate = (W, D, T, rad, bevel) => {
    const profile = (inset) => {
      const rr = Math.max(0, rad - inset);
      const rect = take(
        C.square([W - 2 * inset - 2 * rr, D - 2 * inset - 2 * rr], true),
      );
      return rr ? take(rect.offset(rr, "Round", 2, 64)) : rect;
    };
    const section = profile(0);
    if (bevel) {
      const tight = profile(bevel),
        b1 = take(tight.extrude(0.02)),
        b2 = move(take(section.extrude(0.02)), 0, 0, bevel);
      const bottom = take(M.hull([b1, b2]));
      const mid = move(take(section.extrude(T - 2 * bevel)), 0, 0, bevel);
      const top = take(
        M.hull([
          move(take(section.extrude(0.02)), 0, 0, T - bevel - 0.02),
          move(take(tight.extrude(0.02)), 0, 0, T - 0.02),
        ]),
      );
      return take(take(bottom.add(mid)).add(top));
    }
    return take(section.extrude(T));
  };
  const prism = (points, height) =>
    take(take(new C(points, "EvenOdd")).extrude(height));
  const arch = (start, radius, z, end, height) => {
    const points = start.slice();
    for (let i = 0; i <= 72; i++) {
      const angle = (Math.PI * i) / 72;
      points.push([radius * Math.cos(angle), z + radius * Math.sin(angle)]);
    }
    return take(take(new C(points.concat(end))).extrude(height));
  };
  try {
    const solid = buildPart(model, {
      box: (w, d, h) => move(take(M.cube([w, d, h])), -w / 2, -d / 2, 0),
      cyl: (h, r, r2 = r) => take(M.cylinder(h, r, r2, 96)),
      prism,
      plate,
      arch,
      move,
      rotate: (shape, angles) => take(shape.rotate(angles)),
      add: (a, b) => take(a.add(b)),
      subtract: (a, b) => take(a.subtract(b)),
    });
    if (!solid) return null;
    if (solid.status() !== "NoError")
      throw Error("The geometry engine could not construct this solid.");
    if (solid.isEmpty()) return null;
    const normals = take(solid.calculateNormals(0, 35)),
      mesh = normals.getMesh(0);
    const positions = [],
      directions = [];
    for (let i = 0; i < mesh.vertProperties.length; i += mesh.numProp) {
      positions.push(...mesh.vertProperties.subarray(i, i + 3));
      directions.push(...mesh.vertProperties.subarray(i + 3, i + 6));
    }
    return {
      positions: new Float32Array(positions),
      normals: new Float32Array(directions),
      indices: new Uint32Array(mesh.triVerts),
      bounds: solid.boundingBox(),
      volume: solid.volume(),
      area: solid.surfaceArea(),
    };
  } finally {
    for (let i = owned.length - 1; i >= 0; i--) owned[i].delete();
  }
}
export function sketchRegions(points) {
  const profile = new engine.CrossSection(points, "EvenOdd");
  const regions = profile.decompose();
  try {
    return regions.map((region) => region.toPolygons());
  } finally {
    regions.forEach((region) => region.delete());
    profile.delete();
  }
}

export function stl(mesh) {
  if (!mesh) throw Error("The part contains no solid geometry.");
  const n = mesh.indices.length / 3,
    out = new ArrayBuffer(84 + n * 50),
    v = new DataView(out),
    p = mesh.positions;
  v.setUint32(80, n, true);
  for (let i = 0; i < n; i++) {
    const [a, b, c] = mesh.indices.slice(i * 3, i * 3 + 3).map((j) => j * 3);
    const u = [0, 1, 2].map((k) => p[b + k] - p[a + k]),
      w = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
    const normal = [
        u[1] * w[2] - u[2] * w[1],
        u[2] * w[0] - u[0] * w[2],
        u[0] * w[1] - u[1] * w[0],
      ],
      len = Math.hypot(...normal) || 1;
    const values = [
      ...normal.map((x) => x / len),
      ...p.subarray(a, a + 3),
      ...p.subarray(b, b + 3),
      ...p.subarray(c, c + 3),
    ];
    values.forEach((num, j) => v.setFloat32(84 + i * 50 + j * 4, num, true));
  }
  return out;
}
