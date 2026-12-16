import {
  Sketcher,
  Vector,
  basicFaceExtrusion,
  cast,
  drawCircle,
  drawRoundedRectangle,
  loft,
  makeBox,
  makeCylinder,
  measureArea,
  measureVolume,
  rotate,
  setOC,
  translate,
} from "replicad";
import { sketchRegions } from "./geometry.js";
import { buildPart } from "./solid-recipe.js";
import { validate } from "./model.js";

export function createStepEngine(oc) {
  setOC(oc);
  const done = oc.IFSelect_ReturnStatus.IFSelect_RetDone;
  let cachedSource;
  let cachedBody;

  function readSTEP(source, take, cache = true) {
    if (cache && source === cachedSource) return take(cachedBody.clone());
    const path = "/input.step";
    oc.FS.writeFile(path, new TextEncoder().encode(source));
    try {
      const reader = take(new oc.STEPControl_Reader_1());
      const progress = take(new oc.Message_ProgressRange_1());
      if (reader.ReadFile(path) !== done || !reader.TransferRoots(progress))
        throw Error("Could not read this STEP file.");
      const raw = take(reader.OneShape());
      const body = take(cast(raw));
      const types = oc.TopAbs_ShapeEnum;
      const solids = take(
        new oc.TopExp_Explorer_2(raw, types.TopAbs_SOLID, types.TopAbs_SHAPE),
      );
      if (!solids.More())
        throw Error("Choose a STEP file containing closed solids.");
      const looseFaces = take(
        new oc.TopExp_Explorer_2(raw, types.TopAbs_FACE, types.TopAbs_SOLID),
      );
      if (looseFaces.More())
        throw Error(
          "Export closed solids without loose surfaces from your CAD app.",
        );
      checkShape(body, take);
      if (cache) {
        const cachedCopy = body.clone();
        cachedBody?.delete();
        cachedBody = cachedCopy;
        cachedSource = source;
      }
      return body;
    } finally {
      oc.FS.unlink(path);
    }
  }

  function checkShape(shape, take) {
    const analyzer = take(
      new oc.BRepCheck_Analyzer(shape.wrapped, true, false),
    );
    if (!analyzer.IsValid_2())
      throw Error("The CAD solid has invalid geometry.");
  }

  function measurements(shape, volume, take) {
    if (!shape)
      return {
        solid_count: 0,
        volume_mm3: 0,
        surface_area_mm2: 0,
        bounds_mm: null,
        size_mm: null,
      };
    const bounds = take(new oc.Bnd_Box_1());
    oc.BRepBndLib.AddOptimal(shape.wrapped, bounds, false, false);
    const coords = (point) => [point.X(), point.Y(), point.Z()];
    const min = coords(take(bounds.CornerMin()));
    const max = coords(take(bounds.CornerMax()));
    const types = oc.TopAbs_ShapeEnum;
    const solids = take(
      new oc.TopExp_Explorer_2(
        shape.wrapped,
        types.TopAbs_SOLID,
        types.TopAbs_SHAPE,
      ),
    );
    let count = 0;
    for (; solids.More(); solids.Next()) count++;
    if (!count) throw Error("The CAD shape contains no closed solids.");
    return {
      solid_count: count,
      volume_mm3: volume,
      surface_area_mm2: measureArea(shape),
      bounds_mm: { min, max },
      size_mm: {
        width: max[0] - min[0],
        depth: max[1] - min[1],
        height: max[2] - min[2],
      },
    };
  }

  function withPart(model, getResult, onHole) {
    validate(model);
    const owned = [];
    const take = (item) => (owned.push(item), item);
    const extrude = (sketch, height) =>
      take(
        basicFaceExtrusion(
          take(sketch.face()),
          take(new Vector([0, 0, height])),
        ),
      );
    const loftProfiles = (sketches) =>
      take(
        loft(
          sketches.map((s) => s.wire),
          { ruled: true },
        ),
      );
    const polygon = (points, height) => {
      const sketcher = take(new Sketcher().movePointerTo(points[0]));
      for (const point of points.slice(1)) sketcher.lineTo(point);
      return extrude(take(sketcher.close()), height);
    };
    const prism = (points, height) => {
      const bodies = sketchRegions(points).map(([outer, ...holes]) => {
        let body = polygon(outer, height);
        for (const hole of holes) body = take(body.cut(polygon(hole, height)));
        return body;
      });
      return bodies.reduce(
        (combined, body) => (combined ? take(combined.fuse(body)) : body),
        null,
      );
    };
    const cyl = (height, r, r2 = r) => {
      if (r === r2) return take(makeCylinder(r, height));
      const start = take(drawCircle(r).sketchOnPlane("XY", 0));
      const end = take(drawCircle(r2).sketchOnPlane("XY", height));
      return loftProfiles([start, end]);
    };
    const plate = (w, d, h, radius, bevel) => {
      // Keep corresponding corner edges on both sections when a bevel
      // reaches the full corner radius.
      const minimumRadius = Math.min(radius, 0.001);
      const profile = (inset, z) =>
        take(
          drawRoundedRectangle(
            w - 2 * inset,
            d - 2 * inset,
            Math.max(minimumRadius, radius - inset),
          ).sketchOnPlane("XY", z),
        );
      if (!bevel) return extrude(profile(0, 0), h);
      return loftProfiles([
        profile(bevel, 0),
        profile(bevel, 0.02),
        profile(0, bevel),
        profile(0, h - bevel),
        profile(bevel, h - 0.02),
        profile(bevel, h),
      ]);
    };
    const arch = (start, radius, z, end, height) => {
      const sketcher = take(new Sketcher().movePointerTo(start[0]));
      for (const point of start.slice(1)) sketcher.lineTo(point);
      sketcher
        .lineTo([radius, z])
        .threePointsArcTo([-radius, z], [0, z + radius]);
      for (const point of end) sketcher.lineTo(point);
      return extrude(take(sketcher.close()), height);
    };
    try {
      const imported =
        model.step && !model.suppressed.includes("imported")
          ? readSTEP(model.step, take)
          : null;
      const shape = buildPart(
        model,
        {
          box: (w, d, h) =>
            take(makeBox([-w / 2, -d / 2, 0], [w / 2, d / 2, h])),
          cyl,
          prism,
          plate,
          arch,
          move: (shape, x, y, z) =>
            take(cast(take(translate(shape.wrapped, [x, y, z])))),
          rotate: (shape, angles) => {
            const axes = [
              [1, 0, 0],
              [0, 1, 0],
              [0, 0, 1],
            ];
            angles.forEach((angle, i) => {
              if (angle)
                shape = take(
                  cast(take(rotate(shape.wrapped, angle, [0, 0, 0], axes[i]))),
                );
            });
            return shape;
          },
          add: (a, b) => take(a.fuse(b)),
          subtract: (a, b) => take(a.cut(b)),
          onHole,
        },
        imported,
      );
      const volume = shape ? measureVolume(shape) : 0;
      if (
        !Number.isFinite(volume) ||
        volume < 0 ||
        (imported && shape === imported && volume === 0)
      )
        throw Error("The CAD solid has an invalid volume.");
      if (!volume) return getResult(null, 0, take);
      if (shape !== imported) checkShape(shape, take);
      return getResult(shape, volume, take);
    } catch (error) {
      if (error instanceof Error) throw error;
      throw Error("The STEP engine could not process this solid.");
    } finally {
      for (let i = owned.length - 1; i >= 0; i--) owned[i].delete();
    }
  }

  return {
    inspect(model) {
      const ineffective = [];
      const result = withPart(model, measurements, (id, before, after) => {
        const volume = before ? measureVolume(before) : 0;
        const removed = volume - (after ? measureVolume(after) : 0);
        if (removed <= Math.max(1e-9, Math.abs(volume) * 1e-12))
          ineffective.push(id);
      });
      return {
        ...result,
        ineffective_hole_count: ineffective.length,
        ineffective_hole_ids: ineffective,
      };
    },
    mesh(model) {
      return withPart(model, (shape, volume, take) => {
        if (!shape) return null;
        const { vertices, normals, triangles } = shape.mesh({
          tolerance: 0.06,
          angularTolerance: 0.18,
        });
        const { bounds_mm, surface_area_mm2 } = measurements(
          shape,
          volume,
          take,
        );
        return {
          positions: new Float32Array(vertices),
          normals: new Float32Array(normals),
          indices: new Uint32Array(triangles),
          bounds: bounds_mm,
          volume,
          area: surface_area_mm2,
        };
      });
    },
    export(model) {
      return withPart(model, (shape) => {
        if (!shape) throw Error("The part contains no solid geometry.");
        return shape.blobSTEP();
      });
    },
    exportChecked(model) {
      const { blob, before } = withPart(model, (shape, volume, take) => {
        if (!shape) throw Error("The part contains no solid geometry.");
        return {
          blob: shape.blobSTEP(),
          before: measurements(shape, volume, take),
        };
      });
      return blob.text().then((step) => {
        const owned = [];
        const take = (item) => (owned.push(item), item);
        try {
          const readback = readSTEP(step, take, false);
          const after = measurements(readback, measureVolume(readback), take);
          const close = (a, b, tolerance) => Math.abs(a - b) <= tolerance;
          if (
            before.solid_count !== after.solid_count ||
            !close(
              before.volume_mm3,
              after.volume_mm3,
              Math.max(1e-6, before.volume_mm3 * 1e-6),
            ) ||
            ["min", "max"].some((key) =>
              before.bounds_mm[key].some(
                (value, i) => !close(value, after.bounds_mm[key][i], 1e-4),
              ),
            )
          )
            throw Error(
              "The exported STEP did not preserve the solid count, volume, or bounds.",
            );
          return { step, measurements: after };
        } catch (error) {
          if (error instanceof Error) throw error;
          throw Error(
            "The exported STEP could not be read back by the geometry engine.",
          );
        } finally {
          for (let i = owned.length - 1; i >= 0; i--) owned[i].delete();
        }
      });
    },
  };
}
