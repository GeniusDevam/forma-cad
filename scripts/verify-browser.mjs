import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

// Use a private working directory. The test must never replace a user's part.
const dir = await mkdtemp(join(tmpdir(), "forma-browser-"));
const local = spawn(
  process.execPath,
  [resolve("scripts/dev.mjs"), "--port", "0"],
  {
    cwd: dir,
    stdio: ["ignore", "pipe", "inherit"],
    windowsHide: true,
  },
);
const stopped = once(local, "exit");
let browser;
try {
  const [line] = await Promise.race([
    once(local.stdout, "data"),
    stopped.then(() => {
      throw Error("Local studio stopped before startup.");
    }),
  ]);
  const site = line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert(site);
  browser = await chromium.launch(
    process.env.CHROME_PATH
      ? { executablePath: process.env.CHROME_PATH }
      : { channel: "chrome" },
  );
  for (const offline of [false, true]) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 920 },
      offline,
    });
    const errors = [];
    page.setDefaultTimeout(90_000);
    page.on("pageerror", (e) => errors.push(e.message));
    if (offline)
      page.on("request", (req) => {
        if (/^https?:/.test(req.url())) errors.push(req.url());
      });
    await page.goto(
      offline ? pathToFileURL(resolve("portable/Forma CAD.html")).href : site,
    );
    await page.waitForFunction(() => !!window.formaCAD);
    const action = (name) =>
      page.locator('[data-action="' + name + '"]').click();
    const bore = (value) =>
      page.waitForFunction(
        (n) => window.formaCAD.get_model().parameters.bore === n,
        value,
      );
    await bore(40);
    await page.locator('[data-sample="Set bore to 36 mm"]').click();
    await bore(36);
    await action("undo");
    await bore(40);
    await action("redo");
    await bore(36);
    await action("undo");
    await bore(40);

    // Simulate an agent editing the part while a dimension dialog is open.
    await page.locator("[data-param=bore]").click();
    await page.locator("#edit-form input").fill("28");
    await page.evaluate(async () => {
      const api = window.formaCAD;
      await api.apply_commands({
        expected_revision: api.get_model().revision,
        commands: [{ op: "set_parameter", key: "bore", value: 38 }],
      });
    });
    await page.locator("#edit-form [type=submit]").click();
    await page.getByText(/Revision conflict/).waitFor();
    await bore(38);
    await page.keyboard.press("Escape");
    await action("measure");
    await page.getByText("Solid bodies").waitFor();
    await page.keyboard.press("Escape");

    const apiResult = await page.evaluate(async () => {
      const api = window.formaCAD;
      const blank = await api.new_part({
        expected_revision: api.get_model().revision,
      });
      const args = {
        expected_revision: blank.revision,
        commands: [
          {
            op: "add_feature",
            feature: {
              id: "block",
              name: "Block",
              kind: "box",
              position: [0.12345, 0, 0],
              height: 12,
              width: 20.25,
              depth: 10,
            },
          },
        ],
      };
      const dry = await api.validate_model({
        ...args,
        checks: [{ metric: "width_mm", min: 21 }],
      });
      const built = await api.apply_commands({
        ...args,
        return_model: false,
        checks: [{ metric: "solid_count", min: 1, max: 1 }],
      });
      return { dry, built };
    });
    assert.equal(apiResult.dry.passed, false);
    assert(Math.abs(apiResult.built.measurements.volume_mm3 - 2430) < 1e-6);
    await page.locator("[data-feature=block]").click();
    assert.equal(await page.locator("[name=p0]").inputValue(), "0.12345");
    await page.keyboard.press("Escape");

    async function download(label) {
      await action("export");
      const ready = page.waitForEvent("download");
      await page.getByRole("button", { name: label, exact: true }).click();
      const file = await ready;
      return readFile(await file.path());
    }
    const step = await download("STEP solid (.step)");
    assert.match(step.toString(), /MANIFOLD_SOLID_BREP/);
    const open = (name, buffer) =>
      page.locator("#import-file").setInputFiles({
        name,
        buffer,
        mimeType: "application/octet-stream",
      });
    await open("block.stp", step);
    await page.locator("[data-feature=imported]").waitFor();
    await action("hole");
    await page.locator("#edit-form [type=submit]").click();
    await page.waitForFunction(
      () => window.formaCAD.get_model().features[0]?.kind === "hole",
    );
    const json = await download("Editable part (.json)");
    assert.equal(JSON.parse(json).step, step.toString());
    const cut = await download("STEP solid (.step)");
    assert.match(cut.toString(), /CYLINDRICAL_SURFACE/);
    await open("cut.step", cut);
    await page.waitForFunction(
      () => window.formaCAD.get_model().name === "cut",
    );
    const measured = await page.evaluate(() => window.formaCAD.inspect_model());
    assert(
      Math.abs(measured.measurements.volume_mm3 - (2430 - Math.PI * 25 * 12)) <
        1e-5,
    );
    await open("block.forma.json", json);
    await page.waitForFunction(
      () => window.formaCAD.get_model().features[0]?.kind === "hole",
    );
    const mesh = await download("STL mesh (.stl)");
    assert.equal(mesh.length, 84 + 50 * mesh.readUInt32LE(80));
    const image = await download("Part image (.png)");
    assert.equal(image.toString("ascii", 1, 4), "PNG");
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      (offline ? "Offline" : "Served") +
        " Chrome editor passed edits, undo, conflict handling, agent checks, STEP, JSON, STL and PNG.",
    );
  }
} finally {
  local.kill();
  await stopped;
  await browser?.close();
  await rm(dir, { recursive: true, force: true });
}
