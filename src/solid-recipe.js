export function buildPart(
  model,
  { box, cyl, prism, plate, arch, move, rotate, add, subtract, onHole },
  solid = null,
) {
  const on = (id) => !model.suppressed.includes(id);
  const join = (shape) => {
    solid = solid ? add(solid, shape) : shape;
  };
  const cut = (shape) => {
    if (solid) solid = subtract(solid, shape);
  };
  const p = model.parameters,
    W = p.width,
    D = p.depth,
    T = p.thickness,
    H = p.height;
  if (model.template !== "blank") {
    if (on("base")) {
      const radius = on("fillets") ? p.radius : 0;
      const bevel = on("fillets") ? Math.min(0.85, T / 5) : 0;
      join(plate(W, D, T, radius, bevel));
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
      const tail = [
        [-r * 1.04, z - r * 0.4],
        [-wide, T + 2],
      ];
      const profile = arch(path, r, z, tail, thick);
      join(move(rotate(profile, [90, 0, 0]), 0, thick / 2, 0));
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
          const rib = prism(
            [
              [Math.min(y0, y1), T - 0.15],
              [Math.max(y0, y1), T - 0.15],
              [y0, T + (H - T) * 0.39],
            ],
            Math.max(3.5, W * 0.049),
          );
          join(move(rotate(rib, [90, 0, 90]), x - W * 0.0245, 0, 0));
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
            move(cyl(1.2, p.mounting / 2, p.mounting / 2 + 1.2), x, y, T - 1.1),
          );
        }
  }
  for (const f of model.features) {
    if (!on(f.id)) continue;
    let shape;
    if (f.kind === "box") shape = box(f.width, f.depth, f.height);
    else if (f.kind === "extrude") shape = prism(f.points, f.height);
    else shape = cyl(f.height, f.diameter / 2);
    if (!shape) continue;
    shape = move(shape, ...f.position);
    if (f.kind === "hole") {
      const before = solid;
      cut(shape);
      onHole?.(f.id, before, solid);
    } else join(shape);
  }
  return solid;
}
