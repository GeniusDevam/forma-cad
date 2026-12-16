import {
  newModel,
  validate,
  applyBatch,
  baseFeatures,
  fields,
  MATERIALS,
  templates,
  schema,
  toolsList,
  MAX_STEP_BYTES,
  MAX_PART_BYTES,
  stepPart,
} from "./model.js";
import { initGeometry, makeSolid, stl } from "./geometry.js";
import { requireRevision, toolHandlers } from "../agent/tools.js";
import { Viewport } from "./viewport.js";
import iconSet from "./icons.generated.js";
const $ = (s) => document.querySelector(s),
  all = (s) => [...document.querySelectorAll(s)],
  esc = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
function icon(name, cl = "") {
  return (
    '<svg aria-hidden="true" class="lucide ' +
    cl +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">' +
    (iconSet[name] || iconSet.box) +
    "</svg>"
  );
}
function icons() {
  for (const el of all("[data-i]")) {
    const tmp = document.createElement("template");
    tmp.innerHTML = icon(el.dataset.i, el.className);
    if (el.id) tmp.content.firstChild.id = el.id;
    el.replaceWith(tmp.content.firstChild);
  }
}
icons();
const cacheKey = "forma.active.v1";
let model = newModel(),
  mesh = null,
  remote = false,
  loading = true,
  busy = false,
  cachedRevision,
  cacheFailed = false,
  stepWorker,
  treeOpen = true,
  undo = [],
  redo = [],
  history = [],
  lastFocus = null,
  toastTimer;
try {
  const saved = localStorage.getItem(cacheKey);
  if (saved) {
    model = validate(JSON.parse(saved));
    cachedRevision = model.revision;
  }
} catch {}
function offlineWasm(key) {
  return Uint8Array.from(atob(window.FORMA_OFFLINE[key]), (c) =>
    c.charCodeAt(0),
  );
}
const stepRequests = new Map();
let nextStepRequest = 0;
function requestStep(operation, doc) {
  let assets;
  const transfer = [];
  if (!stepWorker) {
    const offline = window.FORMA_OFFLINE;
    const url = offline
      ? URL.createObjectURL(
          new Blob([offline.stepWorker], { type: "text/javascript" }),
        )
      : new URL("./step-worker.js", document.baseURI);
    stepWorker = new Worker(url);
    assets = {
      manifoldURL: new URL("./manifold.wasm", document.baseURI).href,
      stepURL: new URL("./step.wasm", document.baseURI).href,
    };
    if (offline) {
      assets.manifoldWasm = offlineWasm("wasm");
      assets.stepWasm = offlineWasm("stepWasm");
      transfer.push(assets.manifoldWasm.buffer, assets.stepWasm.buffer);
    }
    stepWorker.onmessage = ({ data: { id, result, message } }) => {
      if (offline) URL.revokeObjectURL(url);
      const request = stepRequests.get(id);
      stepRequests.delete(id);
      if (message) request.reject(Error(message));
      else request.resolve(result);
    };
    stepWorker.onerror = () => {
      if (offline) URL.revokeObjectURL(url);
      for (const { reject } of stepRequests.values())
        reject(
          Error(
            "Could not start the STEP engine. Reload Forma CAD and try again.",
          ),
        );
      stepRequests.clear();
      stepWorker.terminate();
      stepWorker = undefined;
    };
  }
  return new Promise((resolve, reject) => {
    const id = ++nextStepRequest;
    stepWorker.postMessage({ id, operation, doc, assets }, transfer);
    stepRequests.set(id, { resolve, reject });
  });
}
async function geometryFor(doc) {
  return doc.step ? requestStep("mesh", doc) : makeSolid(doc);
}
const view = new Viewport(
  $("#model-canvas"),
  $("#dimensions"),
  () => ($("#view-name").textContent = view.view),
);
if (matchMedia("(max-width:760px)").matches)
  document.body.classList.add("closed-side");
function toast(message) {
  $("#toast").textContent = message;
  $("#toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("#toast").hidden = true), 3500);
}
function record(message, result) {
  history.unshift({
    message,
    result,
    time: new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    }),
  });
  history = history.slice(0, 35);
}
function redraw() {
  $("#part-name").textContent = model.name;
  $("#root-name").textContent = model.name;
  document.title = model.name + " · Forma";
  const features = [
    ...baseFeatures(model),
    ...model.features.map((f) => ({
      ...f,
      icon: f.kind === "hole" ? "circle-dot" : "box",
      type: f.kind,
    })),
  ];
  $("#feat-count").textContent = features.length;
  $("#footer-count").textContent =
    features.length + " feature" + (features.length === 1 ? "" : "s");
  $("#feature-list").hidden = !treeOpen;
  $("#tree-chevron").style.transform = treeOpen ? "" : "rotate(-90deg)";
  $("#feature-list").innerHTML = features
    .map(
      (f) =>
        '<div class="treeitem ' +
        (model.suppressed.includes(f.id) ? "hidden-feature" : "") +
        '"><button class="feature-btn" data-feature="' +
        esc(f.id) +
        '" title="' +
        (f.id === "imported" && model.step ? "About " : "Edit ") +
        esc(f.name) +
        '">' +
        icon(f.icon) +
        "<span>" +
        esc(f.name) +
        '</span></button><button class="eye" data-hide="' +
        esc(f.id) +
        '" aria-label="Toggle ' +
        esc(f.name) +
        '" title="Suppress or restore">' +
        icon(model.suppressed.includes(f.id) ? "eye-off" : "eye") +
        "</button></div>",
    )
    .join("");
  const params =
    model.template === "bracket"
      ? ["width", "depth", "height", "bore"]
      : model.template === "plate"
        ? ["width", "depth", "thickness", "mounting"]
        : [];
  $("#param-list").innerHTML = params.length
    ? params
        .map(
          (key) =>
            '<div class="paramrow">' +
            fields[key][0] +
            '<button class="paramval" aria-label="Edit ' +
            fields[key][0] +
            '" data-param="' +
            key +
            '">' +
            model.parameters[key] +
            "<small>mm</small></button></div>",
        )
        .join("")
    : model.step
      ? '<p class="smallnote">Add features to edit the imported solid.</p>'
      : '<p class="smallnote">Select a feature to edit its dimensions.</p>';
  $("#finish-name").textContent = model.finish;
  $("#swatch").style.background = [
    "linear-gradient(135deg,#b9c4f6,#6979bb)",
    "linear-gradient(135deg,#e3e6ed,#a6a9ae)",
    "linear-gradient(135deg,#999ca9,#444958)",
    "linear-gradient(135deg,#dfb396,#a46b55)",
  ][MATERIALS.indexOf(model.finish)];
  $("#body-state").textContent = mesh ? "Solid model" : "Empty part";
  $("#empty-note").hidden = !!mesh || loading;
  $("#empty-note").textContent = "Add an extrusion to start modeling.";
  $("[data-action=undo]").disabled = !undo.length || busy;
  $("[data-action=redo]").disabled = !redo.length || busy;
  $("#save-state").innerHTML =
    icon("cloud-check") +
    " " +
    (remote
      ? "All changes saved"
      : cacheFailed
        ? "Export to save"
        : "Saved locally");
  $("#footer-state").textContent = loading
    ? "Loading geometry"
    : busy
      ? "Saving"
      : "Ready";
}
function cache() {
  try {
    localStorage.setItem(cacheKey, JSON.stringify(model));
    cachedRevision = model.revision;
    cacheFailed = false;
  } catch {
    cacheFailed = true;
  }
}
function show(newDoc, newMesh) {
  model = newDoc;
  mesh = newMesh;
  cache();
  view.setModel(model, mesh);
  redraw();
}
async function api(path, method = "GET", body) {
  const response = await fetch("/api/v1/" + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw Error("The model service is unavailable.");
  const data = await response.json();
  if (!response.ok) {
    const error = Error(data.error || "Could not save the model.");
    error.status = response.status;
    throw error;
  }
  return data;
}
async function sync() {
  if (!remote || busy || document.hidden) return;
  const previous = model;
  try {
    const next = validate(await api("model"));
    if (!busy && model === previous && next.revision !== previous.revision) {
      const geometry = await geometryFor(next);
      if (busy || model !== previous) return;
      undo = [];
      redo = [];
      show(next, geometry);
      record("External edit", "Revision " + next.revision);
    }
  } catch {}
}
async function commit(
  next,
  { commands, track = true, revision = model.revision } = {},
) {
  if (loading) throw Error("The model engine is starting.");
  if (busy) throw Error("A save is in progress. Retry in a moment.");
  if (revision !== model.revision)
    throw Error("Revision conflict. Read the current model and retry.");
  busy = true;
  redraw();
  try {
    next = validate({ ...structuredClone(next), revision: revision + 1 });
    const geometry = await geometryFor(next);
    const save = async () => {
      if (remote)
        next = validate(
          await api(
            commands ? "commands" : "model",
            commands ? "POST" : "PUT",
            commands
              ? { commands, expected_revision: revision }
              : { model: next, expected_revision: revision },
          ),
        );
      else {
        let existing;
        try {
          existing = JSON.parse(localStorage.getItem(cacheKey));
        } catch {}
        if (existing?.revision !== cachedRevision)
          throw Error("The part changed in another tab. Reload and retry.");
      }
      if (track) {
        undo.push(structuredClone(model));
        undo = undo.slice(-32);
        redo = [];
      }
      show(next, geometry);
    };
    if (!remote && navigator.locks)
      await navigator.locks.request(cacheKey, save);
    else await save();
    return structuredClone(next);
  } catch (err) {
    if (err.status === 409) setTimeout(sync, 0);
    throw err;
  } finally {
    busy = false;
    redraw();
  }
}
function batch(commands, revision = model.revision) {
  return commit(applyBatch(model, commands, revision), { commands, revision });
}
async function undoStep(back) {
  const from = back ? undo : redo,
    to = back ? redo : undo;
  if (!from.length) return;
  const next = from.at(-1),
    before = structuredClone(model);
  await commit(next, { track: false });
  from.pop();
  to.push(before);
  redraw();
  record(back ? "Undo" : "Redo", model.name);
}
function menu(anchor, items) {
  const pop = $("#popover");
  pop.innerHTML = items
    .map((it, i) =>
      it
        ? '<button class="menurow ' +
          (it[3] ? "checked" : "") +
          '" data-choice="' +
          i +
          '">' +
          icon(it[1]) +
          "<span>" +
          esc(it[0]) +
          '</span><span class="grow"></span>' +
          (it[3] ? icon("check", "check") : "") +
          "</button>"
        : '<div class="menu-divider"></div>',
    )
    .join("");
  pop.hidden = false;
  const r = anchor.getBoundingClientRect(),
    p = pop.getBoundingClientRect();
  pop.style.left =
    Math.max(6, Math.min(innerWidth - p.width - 6, r.left)) + "px";
  pop.style.top =
    (r.bottom + p.height + 8 < innerHeight
      ? r.bottom + 5
      : Math.max(6, r.top - p.height - 5)) + "px";
  pop.onclick = (e) => {
    const b = e.target.closest("[data-choice]");
    if (b) {
      pop.hidden = true;
      Promise.resolve(items[Number(b.dataset.choice)][2]()).catch((err) =>
        toast(err.message),
      );
    }
  };
}
function modal(title, html, setup) {
  $("#popover").hidden = true;
  if ($("#modal-back").hidden) lastFocus = document.activeElement;
  $("#modal-title").textContent = title;
  $("#modal-content").innerHTML = html;
  $("#modal-back").hidden = false;
  icons();
  setup?.();
  const focus =
    $("#modal-content input") ||
    $("#modal-content select") ||
    $("#modal-content button") ||
    $("[data-close]");
  focus.focus();
  if (focus.tagName === "INPUT" && focus.type !== "checkbox") focus.select();
}
function close() {
  if ($("#modal-back").hidden) return;
  $("#modal-back").hidden = true;
  lastFocus?.focus?.();
}
function form(title, body, submit, callback) {
  const revision = model.revision;
  modal(
    title,
    '<form id="edit-form">' +
      body +
      '<div class="formerr" aria-live="polite"></div><div class="form-actions"><button type="button" class="secondary" data-close>Cancel</button><button class="filled-btn primary" type="submit">' +
      esc(submit) +
      "</button></div></form>",
    () => {
      $("#edit-form").onsubmit = async (e) => {
        e.preventDefault();
        const btn = e.submitter;
        btn.disabled = true;
        try {
          requireRevision(model, revision);
          await callback(new FormData(e.target));
          close();
        } catch (err) {
          $(".formerr").textContent = err.message;
        } finally {
          btn.disabled = false;
        }
      };
    },
  );
}
const input = (key, label, value, type = "number") =>
  "<label>" +
  esc(label) +
  '<input required name="' +
  key +
  '" type="' +
  type +
  '" ' +
  (type === "number" ? 'step="any"' : 'maxlength="60"') +
  ' value="' +
  esc(value) +
  '"></label>';
const select = (key, label, opts, current) =>
  "<label>" +
  esc(label) +
  '<select name="' +
  key +
  '">' +
  opts
    .map(
      (v) =>
        "<option " +
        (v === current ? "selected" : "") +
        ">" +
        esc(v) +
        "</option>",
    )
    .join("") +
  "</select></label>";
function editParams(keys, title) {
  if (model.template === "blank")
    return toast("Add an extrusion to define the blank part.");
  form(
    title,
    keys
      .map((k) => input(k, fields[k][0] + " (mm)", model.parameters[k]))
      .join(""),
    "Apply changes",
    async (fd) => {
      await batch(
        keys.map((k) => ({
          op: "set_parameter",
          key: k,
          value: Number(fd.get(k)),
        })),
      );
      record(title, "Parameters updated");
    },
  );
}
function featureEditor(id) {
  if (id === "imported" && model.step) {
    return modal(
      "Imported STEP body",
      '<p>Add holes or extrusions to this solid. The source CAD feature history stays in the original CAD document.</p><div class="form-actions"><button class="secondary" data-close>Done</button></div>',
    );
  }
  const feat = model.features.find((f) => f.id === id);
  if (feat) return custom(feat.kind, feat);
  const map = {
    base: ["width", "depth", "thickness"],
    upright: ["height"],
    bore: ["bore"],
    mounts: ["mounting"],
    fillets: ["radius"],
  };
  editParams(map[id], baseFeatures(model).find((f) => f.id === id).name);
}
function custom(kind = "box", old) {
  const revision = model.revision;
  const name =
    old?.name ||
    {
      box: "Box extrusion",
      cylinder: "Cylinder extrusion",
      hole: "Hole",
      extrude: "Sketch extrusion",
    }[kind];
  const bounds = model.step ? mesh?.bounds : null;
  const at =
    old?.position ||
    (bounds
      ? [
          (bounds.min[0] + bounds.max[0]) / 2,
          (bounds.min[1] + bounds.max[1]) / 2,
          kind === "hole" ? bounds.min[2] - 1 : bounds.max[2],
        ]
      : [
          0,
          kind === "hole" ? -model.parameters.depth * 0.31 : 0,
          kind === "hole"
            ? -1
            : model.template === "blank"
              ? 0
              : model.parameters.thickness,
        ]);
  let body = input("name", "Feature name", name, "text");
  if (kind === "extrude")
    body +=
      '<div class="sketch-toolbar"><span>XY sketch · 5 mm grid</span><button type="button" id="clear-sketch">Clear profile</button></div><canvas id="sketchpad" aria-label="XY sketch. Click to add vertices or drag a vertex."></canvas><p class="smallnote">Click to add a vertex. Drag a point to move it.</p><label>Closed profile · XY points in mm<textarea name="points" required>' +
      esc(
        JSON.stringify(
          old?.points || [
            [-15, -10],
            [15, -10],
            [10, 10],
            [-10, 10],
          ],
        ),
      ) +
      "</textarea></label>";
  if (kind === "box")
    body +=
      '<div class="form-grid two">' +
      input("width", "Width (mm)", old?.width || 24) +
      input("depth", "Depth (mm)", old?.depth || 18) +
      "</div>";
  if (["cylinder", "hole"].includes(kind))
    body += input("diameter", "Diameter (mm)", old?.diameter || 10);
  body += input(
    "height",
    kind === "hole" ? "Cut depth (mm)" : "Extrusion height (mm)",
    old?.height ||
      (kind === "hole"
        ? (bounds
            ? +(bounds.max[2] - bounds.min[2]).toFixed(2)
            : model.parameters.thickness) + 2
        : 18),
  );
  body +=
    '<div class="form-grid">' +
    at
      .map((v, i) =>
        input("p" + i, ["X", "Y", "Z"][i] + " (mm)", old ? v : +v.toFixed(6)),
      )
      .join("") +
    "</div>";
  if (old)
    body +=
      '<button type="button" class="secondary" id="remove-feature">Remove feature</button>';
  form(
    old
      ? "Edit " + name
      : kind === "extrude"
        ? "Extrude a sketch"
        : kind === "hole"
          ? "Create hole"
          : "Create extrusion",
    body,
    old ? "Save feature" : "Add feature",
    async (fd) => {
      const f = {
        id: old?.id || "f_" + crypto.randomUUID().slice(0, 8),
        name: fd.get("name"),
        kind,
        position: [0, 1, 2].map((i) => Number(fd.get("p" + i))),
        height: Number(fd.get("height")),
      };
      for (const k of ["width", "depth", "diameter"])
        if (fd.has(k)) f[k] = Number(fd.get(k));
      if (kind === "extrude") f.points = JSON.parse(fd.get("points"));
      await batch([{ op: old ? "update_feature" : "add_feature", feature: f }]);
      record(old ? "Edit feature" : "Add feature", f.name);
    },
  );
  if (kind === "extrude") attachSketch();
  if (old)
    $("#remove-feature").onclick = async () => {
      try {
        await batch([{ op: "remove_feature", id: old.id }], revision);
        close();
      } catch (e) {
        toast(e.message);
      }
    };
}
function attachSketch() {
  const cv = $("#sketchpad"),
    field = $("[name=points]"),
    ctx = cv.getContext("2d");
  let points = JSON.parse(field.value),
    drag = -1,
    extent = Math.max(30, ...points.flat().map(Math.abs)) * 1.15;
  const W = 370,
    H = 146;
  cv.width = W * 2;
  cv.height = H * 2;
  ctx.scale(2, 2);
  const scale = H / (2 * extent),
    xy = (p) => [W / 2 + p[0] * scale, H / 2 - p[1] * scale];
  function paint() {
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = "#e4e2ec";
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (let i = -200; i <= 200; i += 5) {
      const [x, y] = xy([i, i]);
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
    }
    ctx.stroke();
    ctx.strokeStyle = "#b7aed1";
    ctx.beginPath();
    ctx.moveTo(0, H / 2);
    ctx.lineTo(W, H / 2);
    ctx.moveTo(W / 2, 0);
    ctx.lineTo(W / 2, H);
    ctx.stroke();
    if (!points.length) return;
    ctx.beginPath();
    points.forEach((p, i) => {
      const [x, y] = xy(p);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.closePath();
    ctx.fillStyle = "#ac97df44";
    ctx.fill();
    ctx.strokeStyle = "#8269bc";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    for (const p of points) {
      ctx.beginPath();
      ctx.arc(...xy(p), 3.4, 0, 2 * Math.PI);
      ctx.fillStyle = "#fff";
      ctx.fill();
      ctx.stroke();
    }
  }
  function cursor(e) {
    const r = cv.getBoundingClientRect(),
      x = ((e.clientX - r.left) / r.width) * W,
      y = ((e.clientY - r.top) / r.height) * H;
    return [Math.round((x - W / 2) / scale), Math.round((H / 2 - y) / scale)];
  }
  const update = () => {
    field.value = JSON.stringify(points);
    paint();
  };
  cv.onpointerdown = (e) => {
    const p = cursor(e);
    drag = points.findIndex(
      (q) => Math.hypot(p[0] - q[0], p[1] - q[1]) * scale <= 7,
    );
    if (drag < 0) {
      if (points.length >= 128) return;
      points.push(p);
      drag = points.length - 1;
    }
    cv.setPointerCapture(e.pointerId);
    update();
  };
  cv.onpointermove = (e) => {
    if (drag >= 0) {
      points[drag] = cursor(e);
      update();
    }
  };
  cv.onpointerup = cv.onpointercancel = () => {
    drag = -1;
  };
  $("#clear-sketch").onclick = () => {
    points = [];
    update();
  };
  field.oninput = () => {
    try {
      const v = JSON.parse(field.value);
      if (
        Array.isArray(v) &&
        v.length <= 128 &&
        v.every(
          (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite),
        )
      ) {
        points = v;
        paint();
      }
    } catch {}
  };
  paint();
}
async function measure() {
  const snapshot = model;
  const exact = await requestStep("inspect", snapshot);
  requireRevision(model, snapshot.revision);
  const b = exact.bounds_mm;
  const info = b
    ? Object.fromEntries(
        ["Width", "Depth", "Height"].map((n, i) => [
          n,
          (b.max[i] - b.min[i]).toFixed(2) + " mm",
        ]),
      )
    : { Geometry: "Empty" };
  if (b) {
    info["Solid bodies"] = exact.solid_count;
    info["Solid volume"] = (exact.volume_mm3 / 1000).toFixed(2) + " cm³";
    info["Surface area"] = (exact.surface_area_mm2 / 100).toFixed(2) + " cm²";
  }
  if (exact.ineffective_hole_count)
    info["Holes removing no material"] = exact.ineffective_hole_count;
  if (mesh) {
    info["Mesh triangles"] = (mesh.indices.length / 3).toLocaleString();
  }
  modal(
    "Model measurements",
    Object.entries(info)
      .map(
        ([k, v]) =>
          '<div class="details-row"><span>' +
          k +
          "</span><b>" +
          v +
          "</b></div>",
      )
      .join("") +
      '<div class="form-actions"><button class="secondary" data-close>Done</button></div>',
  );
}
function saveFile(data, type, name) {
  const url = URL.createObjectURL(new Blob([data], { type })),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
async function exportFile(format) {
  const file = model.name.replace(/[^a-zA-Z0-9._-]+/g, "-").toLowerCase();
  if (format === "step") {
    const snapshot = model;
    toast("Preparing STEP export…");
    const { step } = await requestStep("exportChecked", snapshot);
    saveFile(step, "model/step", file + ".step");
    toast("STEP solid exported in millimeters.");
    return;
  }
  if (format === "stl") saveFile(stl(mesh), "model/stl", file + ".stl");
  else
    saveFile(
      JSON.stringify(model, null, 2),
      "application/json",
      file + ".forma.json",
    );
  toast(
    format === "stl"
      ? "STL exported in millimeters."
      : "Editable part exported.",
  );
}
function connect() {
  const origin = location.origin,
    html =
      "<p>Give an AI access to your part through a versioned modeling interface.</p>" +
      '<div class="interface-block"><h3>Browser tools</h3><p>Agents can import STEP, edit the active part, check solid geometry, and export STEP through WebMCP or JavaScript.</p><div class="codebox">await window.formaCAD.inspect_model()</div></div>' +
      (remote
        ? '<div class="interface-block"><h3>Live studio MCP server</h3><p>Connect an HTTP-capable MCP client to this endpoint to read and edit the part displayed in the studio.</p><div class="codebox">' +
          esc(origin) +
          "/mcp</div></div>"
        : "") +
      '<div class="interface-block"><h3>Local MCP server</h3><p>Export an editable part and download the adapter for a desktop MCP client. It runs with Node.js 20 or later.</p><div class="codebox">node forma-agent.mjs /path/to/part.forma.json</div><a class="docs-link" href="./forma-agent.mjs" download>Download MCP adapter</a></div>' +
      '<div class="form-actions"><a class="docs-link" href="./api/v1/schema" target="_blank" rel="noopener">Command schema</a><button class="secondary" id="copy-context">' +
      icon("copy") +
      "Copy model context</button></div>";
  modal("AI Connect", html, () => {
    if (window.FORMA_OFFLINE) {
      const links = all("#modal-content a");
      links[0].onclick = (e) => {
        e.preventDefault();
        saveFile(
          window.FORMA_OFFLINE.adapter,
          "text/javascript",
          "forma-agent.mjs",
        );
      };
      links[1].onclick = (e) => {
        e.preventDefault();
        saveFile(
          JSON.stringify(schema(), null, 2),
          "application/json",
          "forma-schema-v1.json",
        );
      };
    }
    $("#copy-context").onclick = async () => {
      const s = JSON.stringify({ model, schema: schema() }, null, 2);
      try {
        await navigator.clipboard.writeText(s);
        toast("Model and command schema copied.");
      } catch {
        saveFile(s, "application/json", "forma-context.json");
        toast("Model context downloaded.");
      }
    };
  });
}
function startPart() {
  const options = Object.values(templates);
  form(
    "New part",
    select("template", "Starting geometry", options, options[2]) +
      input("name", "Part name", "Untitled part", "text") +
      '<p class="smallnote">The new part will open in this studio. Undo restores the current part.</p>',
    "Create part",
    async (fd) => {
      const key = Object.keys(templates).find(
        (k) => templates[k] === fd.get("template"),
      );
      await commit(newModel(key, fd.get("name")));
      view.orient("Isometric");
      record("New part", fd.get("name"));
    },
  );
}
async function runCommand(raw) {
  const q = raw.trim();
  if (!q) return;
  const text = q.toLowerCase().replace(/[.!?]$/, "");
  let result = "Applied";
  if (q.startsWith("{") || q.startsWith("[")) {
    const val = JSON.parse(q),
      cmds = Array.isArray(val) ? val : val.commands || [val];
    await batch(cmds, val.expected_revision ?? model.revision);
  } else if (/^(inspect|measure|inspect model|measure model)$/.test(text)) {
    await measure();
    result = "Measurements opened";
  } else if (/^(show|hide) dimensions$/.test(text)) {
    view.dims = text.startsWith("show");
    view.schedule();
    result = view.dims ? "Dimensions shown" : "Dimensions hidden";
  } else if (/^(show|hide) grid$/.test(text)) {
    view.grid = text.startsWith("show");
    view.schedule();
    result = "Grid updated";
  } else if (/^(front|right|top|isometric)( view)?$/.test(text)) {
    view.orient(
      text.split(" ")[0][0].toUpperCase() + text.split(" ")[0].slice(1),
    );
    result = "View updated";
  } else if (/^(fit|fit model)$/.test(text)) {
    view.fit();
    result = "Part fitted";
  } else if (text === "undo" || text === "redo") {
    await undoStep(text === "undo");
    result = "History updated";
  } else if (text === "help") {
    help();
    return;
  } else {
    const m = text.match(
      /^(?:set |change )?(?:the )?(width|depth|height|bore(?: diameter)?|base thickness|mounting hole|corner radius)(?: (?:to|at)|\s*=)?\s+(-?\d+(?:\.\d+)?)\s*(mm)?$/,
    );
    if (!m)
      throw Error(
        "Try “set width to 140 mm”, “front view”, “inspect model”, or a JSON command.",
      );
    const key =
      {
        "bore diameter": "bore",
        "base thickness": "thickness",
        "mounting hole": "mounting",
        "corner radius": "radius",
      }[m[1]] || m[1];
    await batch([{ op: "set_parameter", key, value: Number(m[2]) }]);
    result = fields[key][0] + " set to " + Number(m[2]) + " mm";
  }
  record(q, result);
  toast(result);
  $("#command").value = "";
}
function help() {
  modal(
    "Studio shortcuts",
    [
      ["Orbit", "Drag"],
      ["Pan", "Shift + drag"],
      ["Zoom", "Scroll"],
      ["Fit part", "F"],
      ["Focus command console", "/"],
      ["Undo", "Ctrl / ⌘ + Z"],
      ["Redo", "Ctrl / ⌘ + Shift + Z"],
    ]
      .map(
        ([n, k]) =>
          '<div class="details-row">' +
          n +
          '<kbd class="shortkey">' +
          k +
          "</kbd></div>",
      )
      .join("") +
      '<p class="smallnote" style="margin-top:15px">The console accepts dimension changes, view names, show/hide grid or dimensions, and versioned JSON commands.</p><p class="smallnote">Forma CAD by GeniusDevam. Free for individual noncommercial use. Commercial use requires a paid license and credit.</p>',
  );
}
function featureMenu(b) {
  menu(b, [
    ["Box extrusion", "box", () => custom("box")],
    ["Cylinder extrusion", "cylinder", () => custom("cylinder")],
    [
      "Sketch extrusion",
      "square-dashed-mouse-pointer",
      () => custom("extrude"),
    ],
    ["Hole cut", "circle-dot", () => custom("hole")],
  ]);
}
const actions = {
  workspace: (b) =>
    menu(b, [
      ["New part", "file-plus", startPart],
      ["Open CAD file", "folder-open", () => $("#import-file").click()],
      ["Export editable part", "file-json", () => exportFile("json")],
    ]),
  select: (b) =>
    menu(b, [
      ["Orbit model", "orbit", () => actions.orbit(), view.tool === "orbit"],
      ["Pan model", "hand", () => actions.pan(), view.tool === "pan"],
      ["Fit model", "scan", () => view.fit()],
    ]),
  rename: (b) =>
    menu(b, [
      [
        "Rename part",
        "pencil",
        () =>
          form(
            "Rename part",
            input("name", "Name", model.name, "text"),
            "Save name",
            async (fd) => batch([{ op: "rename", name: fd.get("name") }]),
          ),
      ],
      ["New part", "file-plus", startPart],
      ["Open CAD file", "folder-open", () => $("#import-file").click()],
    ]),
  connect,
  export: (b) =>
    menu(b, [
      ["STEP solid (.step)", "box", () => exportFile("step")],
      ["STL mesh (.stl)", "box", () => exportFile("stl")],
      ["Editable part (.json)", "file-json", () => exportFile("json")],
      [
        "Part image (.png)",
        "image",
        () => {
          const cv = document.createElement("canvas");
          cv.width = view.canvas.width;
          cv.height = view.canvas.height;
          const g = cv.getContext("2d");
          g.fillStyle = "#f7f8fc";
          g.fillRect(0, 0, cv.width, cv.height);
          g.drawImage(view.canvas, 0, 0);
          cv.toBlob((blob) => saveFile(blob, "image/png", "forma-part.png"));
        },
      ],
    ]),
  sketch: () => custom("extrude"),
  extrude: (b) =>
    menu(b, [
      ["Box extrusion", "box", () => custom("box")],
      ["Cylinder extrusion", "cylinder", () => custom("cylinder")],
      [
        "Sketch extrusion",
        "square-dashed-mouse-pointer",
        () => custom("extrude"),
      ],
    ]),
  hole: () => custom("hole"),
  fillet: () => editParams(["radius"], "Base corner fillet"),
  measure,
  help,
  undo: () => undoStep(true),
  redo: () => undoStep(false),
  sidebar: () => document.body.classList.toggle("closed-side"),
  tree: () => {
    treeOpen = !treeOpen;
    redraw();
  },
  add: featureMenu,
  finish: (b) =>
    menu(
      b,
      MATERIALS.map((f) => [
        f,
        "paint-bucket",
        () => batch([{ op: "set_finish", finish: f }]),
        f === model.finish,
      ]),
    ),
  views: (b) =>
    menu(
      b,
      ["Isometric", "Front", "Top", "Right"].map((v) => [
        v,
        "box",
        () => view.orient(v),
        v === view.view,
      ]),
    ),
  "next-view": () => {
    const vs = ["Isometric", "Front", "Right", "Top"];
    view.orient(vs[(vs.indexOf(view.view) + 1) % vs.length]);
  },
  orbit: () => {
    view.tool = "orbit";
    $("[data-action=orbit]").classList.add("active");
    $("[data-action=pan]").classList.remove("active");
  },
  pan: () => {
    view.tool = "pan";
    $("[data-action=pan]").classList.add("active");
    $("[data-action=orbit]").classList.remove("active");
  },
  "zoom-in": () => view.scale(1.2),
  "zoom-out": () => view.scale(1 / 1.2),
  fit: () => view.fit(),
  display: (b) =>
    menu(b, [
      [
        "Construction grid",
        "grid-3x3",
        () => {
          view.grid = !view.grid;
          view.schedule();
        },
        view.grid,
      ],
      [
        "Dimension labels",
        "ruler",
        () => {
          view.dims = !view.dims;
          view.schedule();
        },
        view.dims,
      ],
      null,
      ...["Shaded", "Wireframe"].map((m) => [
        m,
        "box",
        () => {
          view.mode = m;
          view.schedule();
        },
        view.mode === m,
      ]),
    ]),
  console: () => $("#console").classList.toggle("collapsed"),
  history: () =>
    modal(
      "Command history",
      history.length
        ? history
            .map(
              (h) =>
                '<div class="history-entry">' +
                esc(h.message) +
                "<small>" +
                esc(h.time) +
                " · " +
                esc(h.result) +
                "</small></div>",
            )
            .join("")
        : "<p>Commands and modeling edits will appear here.</p>",
    ),
};
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!e.target.closest("#popover") && !e.target.closest("[data-action]"))
    $("#popover").hidden = true;
  if (e.target === $("#modal-back") || b?.hasAttribute("data-close"))
    return close();
  if (!b) return;
  try {
    if (b.dataset.action) {
      $("#popover").hidden = true;
      await actions[b.dataset.action]?.(b);
    }
    if (b.dataset.param)
      editParams(
        [b.dataset.param],
        "Edit " + fields[b.dataset.param][0].toLowerCase(),
      );
    if (b.dataset.feature) featureEditor(b.dataset.feature);
    if (b.dataset.hide)
      await batch([
        {
          op: "suppress",
          id: b.dataset.hide,
          hidden: !model.suppressed.includes(b.dataset.hide),
        },
      ]);
    if (b.dataset.sample) {
      $("#command").value = b.dataset.sample;
      $("#command").focus();
      await runCommand(b.dataset.sample);
    }
  } catch (err) {
    toast(err.message);
  }
});
$("#command-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await runCommand($("#command").value);
  } catch (err) {
    toast(err.message);
    record($("#command").value, err.message);
  }
});
$("#import-file").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const revision = model.revision;
  try {
    let doc;
    if (/\.(step|stp|ste)$/i.test(f.name)) {
      if (f.size > MAX_STEP_BYTES)
        throw Error("Choose a STEP file up to 4 MB.");
      toast("Reading STEP solid…");
      doc = stepPart(f.name, await f.text());
    } else if (/\.(json|forma)$/i.test(f.name)) {
      if (f.size > MAX_PART_BYTES)
        throw Error("Choose a Forma part file up to 9 MB.");
      doc = validate(JSON.parse(await f.text()));
    } else {
      throw Error(
        "Choose a Forma document or export a STEP (.step or .stp) file from your CAD app.",
      );
    }
    await commit(doc, { revision });
    view.orient("Isometric");
    toast(
      "Opened " +
        doc.name +
        (!remote && cacheFailed ? ". Export the part to save a copy." : ""),
    );
    record("Open CAD file", doc.name);
  } catch (err) {
    toast(err.message);
  }
  e.target.value = "";
};
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    $("#popover").hidden = true;
    close();
    return;
  }
  if (!$("#modal-back").hidden) {
    if (e.key === "Tab") {
      const nodes = [
        ...$("#modal").querySelectorAll(
          "button:not(:disabled),input,textarea,select,a[href]",
        ),
      ];
      if (e.shiftKey && document.activeElement === nodes[0]) {
        e.preventDefault();
        nodes.at(-1)?.focus();
      } else if (!e.shiftKey && document.activeElement === nodes.at(-1)) {
        e.preventDefault();
        nodes[0]?.focus();
      }
    }
    return;
  }
  if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
    e.preventDefault();
    undoStep(!e.shiftKey).catch((err) => toast(err.message));
  }
  if (e.key === "f") view.fit();
  if (e.key === "/") {
    e.preventDefault();
    $("#console").classList.remove("collapsed");
    $("#command").focus();
  }
});
async function init() {
  try {
    await initGeometry({
      ...(window.FORMA_OFFLINE
        ? {
            wasmBinary: offlineWasm("wasm"),
          }
        : {}),
      locateFile: (p) =>
        p.endsWith(".wasm")
          ? new URL("./manifold.wasm", document.baseURI).href
          : p,
    });
    if (!window.FORMA_OFFLINE)
      try {
        const doc = await api("model");
        model = validate(doc);
        remote = true;
      } catch {}
    const geometry = await geometryFor(model);
    loading = false;
    show(model, geometry);
    const handlers = toolHandlers({
      get: () => structuredClone(model),
      geometry: requestStep,
      mutate: async (revision, change) => {
        const current = model;
        requireRevision(current, revision);
        const next = await commit(await change(current), { revision });
        record("Agent edit", "Revision " + next.revision);
        return next;
      },
    });
    window.formaCAD = Object.freeze({ version: 1, ...handlers });
    const registry = document.modelContext || navigator.modelContext;
    if (registry?.registerTool)
      for (const t of toolsList) {
        try {
          await registry.registerTool({
            ...t,
            execute: async (args) => ({
              content: [
                {
                  type: "text",
                  text: JSON.stringify(await handlers[t.name](args)),
                },
              ],
            }),
          });
        } catch (e) {
          console.warn("Browser tool registration:", e.message);
        }
      }
    if (remote) setInterval(sync, 4500);
    else
      window.addEventListener("storage", async (e) => {
        if (e.key === cacheKey && !busy && e.newValue) {
          const previous = model;
          try {
            const next = validate(JSON.parse(e.newValue));
            const geometry = await geometryFor(next);
            if (
              busy ||
              model !== previous ||
              localStorage.getItem(cacheKey) !== e.newValue
            )
              return;
            undo = [];
            redo = [];
            show(next, geometry);
          } catch {}
        }
      });
  } catch (err) {
    $("#footer-state").textContent = "Engine unavailable";
    toast("Model engine: " + err.message);
  }
}
init();
