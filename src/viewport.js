const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => {
  const l = Math.hypot(...a) || 1;
  return a.map((v) => v / l);
};
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const colors = {
  "Indigo anodized": [116, 130, 205],
  "Brushed aluminum": [172, 178, 189],
  Graphite: [80, 87, 103],
  Copper: [177, 117, 87],
};
function plane(a, b, c, p) {
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (Math.abs(area) < 0.00001) return;
  const dx1 = (b[1] - c[1]) / area,
    dy1 = (c[0] - b[0]) / area,
    dx2 = (c[1] - a[1]) / area,
    dy2 = (a[0] - c[0]) / area;
  const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))),
    maxX = Math.min(p.w - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
  const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))),
    maxY = Math.min(p.h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
  for (let y = minY; y <= maxY; y++) {
    let u = (minX + 0.5 - c[0]) * dx1 + (y + 0.5 - c[1]) * dy1,
      v = (minX + 0.5 - c[0]) * dx2 + (y + 0.5 - c[1]) * dy2;
    for (let x = minX; x <= maxX; x++, u += dx1, v += dx2) {
      const w = 1 - u - v;
      if (u < -0.00001 || v < -0.00001 || w < -0.00001) continue;
      const idx = y * p.w + x,
        depth = u * a[2] + v * b[2] + w * c[2];
      if (depth <= p.depth[idx]) continue;
      p.depth[idx] = depth;
      if (p.data) {
        const j = idx * 4;
        for (let i = 0; i < 3; i++)
          p.data[j + i] = u * a[i + 3] + v * b[i + 3] + w * c[i + 3];
        p.data[j + 3] = 255;
      }
    }
  }
}
function prepare(mesh) {
  if (!mesh) return null;
  const points = [],
    normals = [];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    points.push([...mesh.positions.subarray(i, i + 3)]);
    normals.push([...mesh.normals.subarray(i, i + 3)]);
  }
  const ao = new Float32Array(points.length),
    weight = new Float32Array(points.length),
    faces = mesh.indices;
  const span =
      Math.hypot(...mesh.bounds.max.map((v, i) => v - mesh.bounds.min[i])) || 1,
    mid = mesh.bounds.max.map((v, i) => (v + mesh.bounds.min[i]) / 2);
  for (let s = 0; s < 22; s++) {
    const z = (s + 0.5) / 22,
      t = s * 2.39996323,
      dir = [
        Math.cos(t) * Math.sqrt(1 - z * z),
        Math.sin(t) * Math.sqrt(1 - z * z),
        z,
      ],
      right = unit(cross([0, 0, 1], dir)),
      up = cross(dir, right);
    const size = 112,
      scale = (size - 4) / span;
    const pts = points.map((v) => {
      const q = v.map((x, i) => x - mid[i]);
      return [
        size / 2 + dot(q, right) * scale,
        size / 2 + dot(q, up) * scale,
        dot(q, dir),
      ];
    });
    const depth = new Float32Array(size * size).fill(-Infinity),
      buf = { w: size, h: size, depth };
    for (let i = 0; i < faces.length; i += 3)
      plane(pts[faces[i]], pts[faces[i + 1]], pts[faces[i + 2]], buf);
    pts.forEach((p, i) => {
      const w = Math.max(0, dot(normals[i], dir));
      if (w <= 0) return;
      weight[i] += w;
      if (
        depth[Math.floor(p[1]) * size + Math.floor(p[0])] >
        p[2] + span * 0.022
      )
        ao[i] += w;
    });
  }
  for (let i = 0; i < ao.length; i++)
    ao[i] = weight[i] ? ao[i] / weight[i] : 0.25;
  const edges = new Map();
  const vertexKey = (p) => p.map((n) => Math.round(n * 1000)).join(",");
  const keys = points.map(vertexKey);
  for (let i = 0; i < faces.length; i += 3) {
    const [a, b, c] = faces.subarray(i, i + 3);
    const face = unit(
      cross(
        points[b].map((v, k) => v - points[a][k]),
        points[c].map((v, k) => v - points[a][k]),
      ),
    );
    for (const [l, r] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      const key =
        keys[l] < keys[r] ? keys[l] + "|" + keys[r] : keys[r] + "|" + keys[l];
      if (edges.has(key)) {
        const e = edges.get(key);
        e.hard = dot(e.n, face) < 0.91;
      } else edges.set(key, { l, r, n: face, hard: false });
    }
  }
  return {
    points,
    normals,
    ao,
    faces,
    edges: [...edges.values()].filter((e) => e.hard),
    mid,
    span,
  };
}
export class Viewport {
  constructor(canvas, overlay, onCamera) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.overlay = overlay;
    this.onCamera = onCamera;
    this.angle = 0.56;
    this.elev = 0.47;
    this.zoom = 1;
    this.shift = [0, 0];
    this.grid = true;
    this.dims = true;
    this.mode = "Shaded";
    this.view = "Isometric";
    this.tool = "orbit";
    this.buffer = document.createElement("canvas");
    this.shadow = document.createElement("canvas");
    this.resize = new ResizeObserver(() => this.schedule());
    this.resize.observe(canvas);
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId);
      this.drag = {
        x: e.clientX,
        y: e.clientY,
        pan:
          this.tool === "pan" || e.shiftKey || e.button === 1 || e.button === 2,
      };
      canvas.classList.add("dragging");
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!this.drag) return;
      const dx = e.clientX - this.drag.x,
        dy = e.clientY - this.drag.y;
      if (this.drag.pan) {
        this.shift[0] += dx;
        this.shift[1] += dy;
      } else {
        this.angle -= dx * 0.008;
        this.elev = Math.min(1.56, Math.max(-1.4, this.elev + dy * 0.008));
        this.view = "Custom";
      }
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
      this.schedule();
      this.onCamera?.();
    });
    const end = () => {
      this.drag = null;
      canvas.classList.remove("dragging");
      this.schedule();
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.scale(Math.exp(-e.deltaY * 0.0012));
      },
      { passive: false },
    );
    canvas.addEventListener("dblclick", () => this.fit());
  }
  setModel(model, mesh) {
    this.model = model;
    this.mesh = mesh;
    this.prep = prepare(mesh);
    this.schedule();
  }
  scale(v) {
    this.zoom = Math.max(0.25, Math.min(4, this.zoom * v));
    this.schedule();
    this.onCamera?.();
  }
  fit() {
    this.shift = [0, 0];
    this.zoom = 1;
    this.schedule();
    this.onCamera?.();
  }
  orient(view) {
    const settings = {
      Isometric: [0.56, 0.47],
      Front: [0, 0],
      Top: [0, Math.PI / 2 - 0.00001],
      Right: [Math.PI / 2, 0],
    };
    if (!settings[view]) return;
    [this.angle, this.elev] = settings[view];
    this.view = view;
    this.fit();
  }
  schedule() {
    if (!this.frame)
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.paint();
      });
  }
  paint() {
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(devicePixelRatio || 1, this.drag ? 1 : 1.65),
      W = Math.round(w * dpr),
      H = Math.round(h * dpr);
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const s = Math.sin(this.angle),
      c = Math.cos(this.angle),
      u = Math.sin(this.elev),
      v = Math.cos(this.elev),
      right = [c, s, 0],
      eye = [s * v, -c * v, u],
      up = [-s * u, c * u, v];
    const b = this.mesh?.bounds || { min: [-60, -40, 0], max: [60, 40, 76] },
      mid = b.max.map((v, i) => (v + b.min[i]) / 2);
    const spanX =
        b.max.reduce(
          (a, val, i) => a + Math.abs(right[i]) * (val - b.min[i]),
          0,
        ) || 1,
      spanY =
        b.max.reduce(
          (a, val, i) => a + Math.abs(up[i]) * (val - b.min[i]),
          0,
        ) || 1;
    const sc = Math.min((w * 0.735) / spanX, (h * 0.81) / spanY) * this.zoom,
      cx = w * 0.5 + this.shift[0],
      cy = h * 0.55 + this.shift[1];
    const project = (p) => {
      const q = p.map((n, i) => n - mid[i]);
      return [cx + sc * dot(q, right), cy - sc * dot(q, up), dot(q, eye)];
    };
    this.proj = project;
    if (this.grid) {
      const grid = document.createElement("canvas");
      grid.width = W;
      grid.height = H;
      const g = grid.getContext("2d");
      g.scale(dpr, dpr);
      const space = 10 ** Math.floor(Math.log10(Math.max(1, 30 / sc))) * 2,
        extent = space * 65;
      for (let i = -65; i <= 65; i++) {
        g.strokeStyle =
          i % 5 === 0 ? "rgba(142,153,173,.26)" : "rgba(142,153,173,.14)";
        g.lineWidth = 0.7;
        g.beginPath();
        for (const pair of [
          [
            [i * space, -extent, -0.45],
            [i * space, extent, -0.45],
          ],
          [
            [-extent, i * space, -0.45],
            [extent, i * space, -0.45],
          ],
        ]) {
          const a = project(pair[0]),
            b = project(pair[1]);
          g.moveTo(a[0], a[1]);
          g.lineTo(b[0], b[1]);
        }
        g.stroke();
      }
      g.globalCompositeOperation = "destination-in";
      const fade = g.createRadialGradient(
        w * 0.5,
        h * 0.62,
        0,
        w * 0.5,
        h * 0.62,
        Math.max(w * 0.66, h * 0.78),
      );
      fade.addColorStop(0, "#000");
      fade.addColorStop(0.55, "rgba(0,0,0,.75)");
      fade.addColorStop(1, "transparent");
      g.fillStyle = fade;
      g.fillRect(0, 0, w, h);
      ctx.drawImage(grid, 0, 0, w, h);
    }
    if (!this.prep) {
      this.overlay.innerHTML = "";
      return;
    }
    const { points, normals, ao, faces, edges } = this.prep,
      base = colors[this.model.finish] || colors["Indigo anodized"];
    const pts = points.map((p, i) => {
      const t = project(p),
        n = normals[i],
        light = dot(n, [-0.32, -0.56, 0.76]),
        ambient = 0.69 + 0.27 * n[2] - 0.09 * n[0];
      const refl = n.map((v, k) => 2 * dot(n, eye) * v - eye[k]);
      const gloss =
        Math.pow(Math.max(0, dot(refl, [-0.38, -0.24, 0.89])), 4) * 0.21 +
        Math.pow(Math.max(0, dot(refl, [0.65, 0.7, 0.3])), 8) * 0.21;
      const factor =
        (ambient + 0.28 * Math.max(-0.6, light)) * (1 - ao[i] * 0.4);
      return [
        t[0] * dpr,
        t[1] * dpr,
        t[2],
        ...base.map((v, k) =>
          Math.min(252, v * factor + gloss * (k === 2 ? 130 : 165)),
        ),
      ];
    });
    const shadow = this.shadow;
    shadow.width = Math.round(w);
    shadow.height = Math.round(h);
    const sh = shadow.getContext("2d");
    sh.fillStyle = "#31354d";
    const floor = points.map((p) =>
      project([p[0] + p[2] * 0.16, p[1] + p[2] * 0.14, b.min[2] - 0.14]),
    );
    sh.beginPath();
    for (let i = 0; i < faces.length; i += 3) {
      const [a, b, c] = [
        floor[faces[i]],
        floor[faces[i + 1]],
        floor[faces[i + 2]],
      ];
      sh.moveTo(a[0], a[1]);
      if ((b[0] - a[0]) * (c[1] - a[1]) > (b[1] - a[1]) * (c[0] - a[0])) {
        sh.lineTo(b[0], b[1]);
        sh.lineTo(c[0], c[1]);
      } else {
        sh.lineTo(c[0], c[1]);
        sh.lineTo(b[0], b[1]);
      }
      sh.closePath();
    }
    sh.fill();
    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.filter = "blur(8px)";
    ctx.drawImage(shadow, 0, 2, w, h);
    ctx.restore();
    const buff = this.buffer;
    buff.width = W;
    buff.height = H;
    const bc = buff.getContext("2d"),
      img = bc.createImageData(W, H),
      depth = new Float32Array(W * H).fill(-Infinity),
      buf = { w: W, h: H, data: img.data, depth };
    for (let i = 0; i < faces.length; i += 3)
      plane(pts[faces[i]], pts[faces[i + 1]], pts[faces[i + 2]], buf);
    if (this.mode === "Wireframe") {
      for (let i = 0; i < img.data.length; i += 4) {
        if (img.data[i + 3]) {
          img.data[i] = 236;
          img.data[i + 1] = 238;
          img.data[i + 2] = 248;
          img.data[i + 3] = 190;
        }
      }
    }
    bc.putImageData(img, 0, 0);
    bc.strokeStyle =
      this.mode === "Wireframe" ? "rgba(65,63,117,.85)" : "rgba(51,57,103,.32)";
    bc.lineWidth = (this.mode === "Wireframe" ? 1 : 0.72) * dpr;
    bc.beginPath();
    for (const e of edges) {
      const a = pts[e.l],
        b = pts[e.r],
        n =
          Math.ceil(
            Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) / 3,
          ) || 1;
      let active = false;
      for (let i = 0; i <= n; i++) {
        const t = i / n,
          x = a[0] + (b[0] - a[0]) * t,
          y = a[1] + (b[1] - a[1]) * t,
          z = a[2] + (b[2] - a[2]) * t;
        if (
          x < 0 ||
          x >= W ||
          y < 0 ||
          y >= H ||
          z < depth[Math.floor(y) * W + Math.floor(x)] - 1.15
        ) {
          active = false;
          continue;
        }
        if (active) bc.lineTo(x, y);
        else bc.moveTo(x, y);
        active = true;
      }
    }
    bc.stroke();
    ctx.drawImage(buff, 0, 0, w, h);
    this.overlay.setAttribute("viewBox", "0 0 " + w + " " + h);
    this.overlay.innerHTML = this.dims ? this.dimensions(project, b, w, h) : "";
    const axis = document.querySelector("#axes");
    if (axis) {
      const parts = [
        [0, "#d97986", "X"],
        [1, "#64a883", "Y"],
        [2, "#7289c7", "Z"],
      ].map(([i, col, letter]) => {
        const dx = right[i] * 22,
          dy = -up[i] * 22;
        return (
          '<path d="M35 36l' +
          dx +
          " " +
          dy +
          '" stroke="' +
          col +
          '"/><circle cx="' +
          (35 + dx) +
          '" cy="' +
          (36 + dy) +
          '" r="2" fill="' +
          col +
          '"/><text x="' +
          (35 + dx * 1.4) +
          '" y="' +
          (39 + dy * 1.4) +
          '" fill="' +
          col +
          '">' +
          letter +
          "</text>"
        );
      });
      axis.innerHTML = parts.join("");
    }
  }
  dimensions(project, b, w, h) {
    const [x0, y0, z0] = b.min,
      [x1, y1, z1] = b.max,
      parts = [],
      line = (a, b) =>
        '<path d="M' +
        a[0].toFixed(1) +
        " " +
        a[1].toFixed(1) +
        " L" +
        b[0].toFixed(1) +
        " " +
        b[1].toFixed(1) +
        '"/>';
    const metric = (a, b, offset, label) => {
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        len = Math.hypot(dx, dy);
      if (len < 20) return;
      const nx = -dy / len,
        ny = dx / len,
        d = offset;
      const at = (p, t) => [p[0] + nx * t, p[1] + ny * t],
        p = at(a, d),
        q = at(b, d),
        mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      parts.push(
        line(at(a, d * 0.16), at(a, d + 5 * Math.sign(d))),
        line(at(b, d * 0.16), at(b, d + 5 * Math.sign(d))),
        line(p, q),
      );
      for (const [k, sign] of [
        [p, 1],
        [q, -1],
      ])
        parts.push(
          '<path class="tip" d="M' +
            k[0] +
            " " +
            k[1] +
            "l" +
            ((dx / len) * 6 * sign + nx * 1.8) +
            " " +
            ((dy / len) * 6 * sign + ny * 1.8) +
            "l" +
            -nx * 3.6 +
            " " +
            -ny * 3.6 +
            'z"/>',
        );
      const width = label.length * 6.45 + 12;
      parts.push(
        '<g transform="translate(' +
          mid[0] +
          " " +
          mid[1] +
          ')"><rect x="' +
          -width / 2 +
          '" y="-10" width="' +
          width +
          '" height="20" rx="4"/><text y="4">' +
          label +
          "</text></g>",
      );
    };
    metric(
      project([x0, y0, z0]),
      project([x1, y0, z0]),
      24,
      Number((x1 - x0).toFixed(3)) + " mm",
    );
    if (this.view !== "Top")
      metric(
        project([x1, y1, z0]),
        project([x1, y1, z1]),
        24,
        Number((z1 - z0).toFixed(3)) + " mm",
      );
    if (
      this.model.template === "bracket" &&
      !this.model.suppressed.includes("bore") &&
      !this.model.suppressed.includes("upright") &&
      this.view !== "Top"
    ) {
      const p = this.model.parameters,
        r = Math.min(p.width * 0.33, (p.height - p.thickness) * 0.51),
        a = project([
          -p.bore * 0.35,
          -p.depth * 0.15 - 3,
          p.height - r + p.bore * 0.35,
        ]),
        q = [a[0] - 46, a[1] - 45],
        end = [q[0] - 57, q[1]];
      parts.push(
        line(a, q),
        line(q, end),
        '<circle cx="' +
          a[0] +
          '" cy="' +
          a[1] +
          '" r="2.5" class="tip"/><text x="' +
          (q[0] - 28) +
          '" y="' +
          (q[1] - 7) +
          '">Ø ' +
          p.bore +
          " mm</text>",
      );
    }
    return parts.join("");
  }
}
