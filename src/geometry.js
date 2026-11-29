import Module from "manifold-3d";
import { validate } from "./model.js";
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
  const { Manifold: M, CrossSection: C } = engine,
    owned = [];
  const take = (o) => (owned.push(o), o);
  const on = (id) => !model.suppressed.includes(id);
  let solid = null;
  const join = (s) => {
    solid = solid ? take(solid.add(s)) : s;
  };
  const cut = (s) => {
    if (solid) solid = take(solid.subtract(s));
  };
  const move = (s, x, y, z) => take(s.translate([x, y, z]));
  const rotate = (s, v) => take(s.rotate(v));
  const cyl = (h, r, r2 = r) => take(M.cylinder(h, r, r2, 96));
  const p = model.parameters,
    W = p.width,
    D = p.depth,
    T = p.thickness,
    H = p.height;
  try {
    if (model.template !== "blank") {
      if (on("base")) {
        const rad = on("fillets") ? p.radius : 0,
          bevel = on("fillets") ? Math.min(0.85, T / 5) : 0;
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
          join(take(M.hull([b1, b2])));
          join(move(take(section.extrude(T - 2 * bevel)), 0, 0, bevel));
          join(
            take(
              M.hull([
                move(take(section.extrude(0.02)), 0, 0, T - bevel - 0.02),
                move(take(tight.extrude(0.02)), 0, 0, T - 0.02),
              ]),
            ),
          );
        } else join(take(section.extrude(T)));
      }
      if (model.template === "bracket" && on("upright")) {
        const r = Math.min(W * 0.33, (H - T) * 0.51),
          z = H - r,
          wide = Math.min(W * 0.445, r * 1.49),
          thick = D * 0.3;
        const path = [
          [-wide, T - 0.3],
          [wide, T - 0.3],
          [wide, T + 2],
          [r * 1.04, z - r * 0.4],
        ];
        for (let i = 0; i <= 72; i++) {
          const a = (Math.PI * i) / 72;
          path.push([r * Math.cos(a), z + r * Math.sin(a)]);
        }
        path.push([-r * 1.04, z - r * 0.4], [-wide, T + 2]);
        const prof = take(new C(path)),
          body = move(
            rotate(take(prof.extrude(thick)), [90, 0, 0]),
            0,
            thick / 2,
            0,
          );
        join(body);
        const axial = (s, y) => move(rotate(s, [90, 0, 0]), 0, y, z);
        const boss = r * 0.865,
          collar = thick + 6;
        join(axial(cyl(collar, boss), collar / 2));
        join(axial(cyl(1, boss, boss - 1), -collar / 2 + 0.03));
        join(axial(cyl(1, boss - 1, boss), collar / 2 + 0.97));
        for (const side of [-1, 1])
          for (const end of [-1, 1]) {
            const y0 = end * (thick / 2 - 0.5),
              y1 = end * (D * 0.4),
              x = side * (wide * 0.72);
            const rib = take(
              new C(
                [
                  [Math.min(y0, y1), T - 0.15],
                  [Math.max(y0, y1), T - 0.15],
                  [y0, T + (H - T) * 0.39],
                ],
                "EvenOdd",
              ),
            );
            join(
              move(
                rotate(
                  take(rib.extrude(Math.max(3.5, W * 0.049))),
                  [90, 0, 90],
                ),
                x - W * 0.0245,
                0,
                0,
              ),
            );
          }
        if (on("bore")) {
          cut(axial(cyl(D + 5, p.bore / 2), (D + 5) / 2));
          cut(
            axial(
              cyl(1.35, p.bore / 2 - 0.05, p.bore / 2 + 1.25),
              -collar / 2 + 0.3,
            ),
          );
          cut(
            axial(
              cyl(1.35, p.bore / 2 + 1.25, p.bore / 2 - 0.05),
              collar / 2 + 1.05,
            ),
          );
        }
      }
      if (on("mounts"))
        for (const x of [-W * 0.386, W * 0.386])
          for (const y of [-D * 0.323, D * 0.323]) {
            cut(move(cyl(T + 2, p.mounting / 2), x, y, -1));
            cut(
              move(
                cyl(1.2, p.mounting / 2, p.mounting / 2 + 1.2),
                x,
                y,
                T - 1.1,
              ),
            );
          }
    }
    for (const f of model.features) {
      if (!on(f.id)) continue;
      let shape;
      if (f.kind === "box")
        shape = move(
          take(M.cube([f.width, f.depth, f.height])),
          -f.width / 2,
          -f.depth / 2,
          0,
        );
      else if (f.kind === "extrude")
        shape = take(take(new C(f.points, "EvenOdd")).extrude(f.height));
      else shape = cyl(f.height, f.diameter / 2);
      shape = move(shape, ...f.position);
      if (f.kind === "hole") cut(shape);
      else join(shape);
    }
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
