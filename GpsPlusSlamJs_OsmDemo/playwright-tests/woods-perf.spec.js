// @ts-check
/**
 * The woods governor's frame readout (`?perf=1`), perf log export, orbit and
 * ground-switch measurement knobs.
 *
 * `fixtures.js` carries the shared setup and the reasoning for why the whole
 * suite runs offline (never hitting the donated Overpass instances or the live
 * rule sheet).
 */
import { readFile } from "node:fs/promises";
import { test, expect } from "./e2e-test.js";
import {
  AT_FIXTURE,
  expectNoPanelOpen,
  REPAINT,
  stubNetwork,
  waitForRefresh,
} from "./fixtures.js";

test.describe("the woods governor's frame readout (?perf=1)", () => {
  // WHY THIS TEST MATTERS: the readout is what someone with a phone reads
  // to learn whether the forests cost frames, so it must appear for `perf=1`,
  // must show a measured frame time once frames are CHAINED (a drag's
  // damping), and must never appear without the knob: the default picture
  // and every pixel assertion stay as they were. On a desktop pointer the
  // governor is off, so the forests stay at rung 0. The "never without the
  // knob" half is asserted on the city-look test's boot in scene-3d.spec.js,
  // which has no knob.
  test("perf=1 shows the frame time after a drag, with the forests at rung 0 on a desktop", async ({
    page,
  }) => {
    await stubNetwork(page);
    await page.goto(`/?lat=${50.9231}&lng=${6.9445}&perf=1&treeform=trunk`);
    await waitForRefresh(page);
    const readout = page.getByTestId("perf-readout");
    await expect(readout).toBeVisible();
    await expect(readout).toContainText("forests rung 0 (off)");

    const box = await page.locator("#scene canvas").boundingBox();
    if (box === null) throw new Error("no canvas box");
    await expectNoPanelOpen(page);
    // At the left quarter, clear of a details panel over the right half.
    const x = box.x + box.width * 0.25;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x - 5 * i, y - 3 * i);
    await page.mouse.up();

    await expect(readout).toHaveText(
      /^frame \d+\.\d ms · p95 \d+\.\d ms · /,
      REPAINT,
    );
    await expect(readout).toContainText("forests rung 0 (off)");
  });

  // WHY THIS TEST MATTERS: the exported perf log file is how a device's
  // measurement reaches someone else, so the button must exist with `perf=1`,
  // its download must use the dated JSON file name and carry every section and
  // a JSON block that parses, and it must not carry the place the link opened
  // at. Its absence without the knob is asserted on the city-look test's boot
  // in scene-3d.spec.js, beside the readout's.
  test("perf=1 downloads a perf log with every section and no location", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      // The save picker is taken away so the download takes the <a download>
      // fallback that Playwright captures via waitForEvent("download").
      delete window.showSaveFilePicker;
    });
    await stubNetwork(page);
    await page.goto(`/?lat=${50.9231}&lng=${6.9445}&perf=1`);
    await waitForRefresh(page);
    const button = page.getByTestId("perf-log-export");
    await expect(button).toHaveText("Download perf log");
    const downloadPromise = page.waitForEvent("download");
    await button.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(
      /^\d{4}-\d{2}-\d{2}-\d{4}-osmdemo-perf-log-[a-z0-9-]+\.json$/,
    );
    const filePath = await download.path();
    if (filePath === null) throw new Error("download has no local path");
    const report = (await readFile(filePath, "utf8")).replace(/\r\n/g, "\n");
    // Kept with the run, so a desktop sample of the log is at hand.
    await test.info().attach(download.suggestedFilename(), {
      body: report,
      contentType: "application/json",
    });
    for (const heading of [
      "== Summary ==",
      "== Readout ==",
      "== forests ==",
      "== ground ==",
      "== load ==",
      "== workerTimes ==",
      "== Bursts ==",
      "== Sun steps ==",
      "== Device ==",
      "== Settings ==",
      "== JSON ==",
    ]) {
      expect(report).toContain(heading);
    }
    expect(report).toContain(
      "query woodsauto=(unset) treeform=(unset) perf=1 forestdensity=(unset) forestnear=(unset)",
    );
    expect(report).not.toContain("50.9231");
    expect(report).not.toContain("6.9445");
    const json = JSON.parse(
      report.split("\n== JSON ==\n")[1]?.split("\n")[0] ?? "",
    );
    expect(json.format).toBe("osmdemo-perf-log/3");
    // The ground the frames were drawn with: the suite's pinned mode (cpu-slope).
    expect(json.sections.ground.displacement).toBe("cpu");
    expect(json.sections.ground.appearance).toBe("slope");
    // The boot's own mode is not a switch: no frame ran another ground.
    expect(json.sections.ground.changes).toEqual([]);
    // The AO is on by default on the CPU ground, and the desktop browser's
    // fine pointer keeps the default cap: the log names both.
    expect(json.sections.ground.ao).toBe("on");
    expect(json.sections.ground.pixelRatioCap).toEqual({
      cap: 2,
      source: "default",
    });
    expect(report).toContain("ao on");
    // The suite boots the forests off: the block says so, with no tiles.
    expect(json.sections.forests.on).toBe(false);
    expect(json.sections.forests.state).toBe("off");
    // The load section is there with `perf=1` alone: the ring is on and
    // the centre's first draw has a time on the frames' clock.
    expect(json.sections.load.ring).toBe(true);
    expect(typeof json.sections.load.centreDrawnAtMs).toBe("number");
    // The worker's own times came over with the replies: the heights the
    // first cell waited for, that cell, and the paint.
    const { terrain, cells, paintMs } = json.sections.workerTimes;
    expect(terrain.sampleMs).toBeGreaterThan(0);
    expect(cells.ms.length).toBeGreaterThan(0);
    expect(Math.min(...cells.ms)).toBeGreaterThan(0);
    expect(paintMs).toBeGreaterThan(0);
    expect(json.now.mode).toBe("off");
    expect(json.device.devicePixelRatio).toBeGreaterThan(0);
    // Each burst carries what its first frame drew, read from the renderer.
    expect(
      json.timeline.bursts.some((burst) => burst.drawCost?.calls > 0),
    ).toBe(true);
  });

  // WHY THIS TEST MATTERS: the log's `ao` line is the state at export, while
  // its frames span the session. A sample where the light dialog's box
  // switched the AO off half way must list that switch with its time, or
  // every earlier frame reads as drawn without the pass; the boot's own
  // setting is not a switch (the test above).
  test("perf=1 lists a switch of the light dialog's ao box with its time", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      delete window.showSaveFilePicker;
    });
    await stubNetwork(page);
    await page.goto(`/?lat=${50.9231}&lng=${6.9445}&perf=1`);
    await waitForRefresh(page);
    await expect(page.locator("[data-ao]")).toHaveAttribute("data-ao", "on");
    const dialog = page.locator("#light-dialog");
    await page.locator("body").press("l");
    await expect(dialog).toBeVisible();
    await page.locator("#light-ao").evaluate((el) => {
      el.checked = false;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await expect(page.locator("[data-ao]")).toHaveAttribute("data-ao", "off");
    await page.locator("body").press("Escape");
    await expect(dialog).toBeHidden();

    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("perf-log-export").click();
    const download = await downloadPromise;
    const filePath = await download.path();
    if (filePath === null) throw new Error("download has no local path");
    const report = (await readFile(filePath, "utf8")).replace(/\r\n/g, "\n");
    const json = JSON.parse(
      report.split("\n== JSON ==\n")[1]?.split("\n")[0] ?? "",
    );
    expect(json.sections.ground.ao).toBe("off");
    expect(json.sections.ground.changes).toEqual([
      expect.objectContaining({
        displacement: "cpu",
        appearance: "slope",
        ao: "off",
      }),
    ]);
    expect(report).toMatch(
      /at \d+ ms: displacement cpu · appearance slope · ao off/,
    );
  });

  /**
   * Records each `data-orbit` value as the page sets it, with what the page
   * showed at that moment: the forests' state and tiles, and the status
   * line (it reads "N cells" once the first city build has landed).
   */
  async function recordOrbitStates(page) {
    await page.addInitScript(() => {
      const seen = [];
      window.__orbitStates = seen;
      new MutationObserver((records) => {
        for (const record of records) {
          const el = record.target;
          const orbit = el.dataset.orbit;
          if (orbit === undefined || seen.at(-1)?.orbit === orbit) continue;
          seen.push({
            orbit,
            forests: el.dataset.forests,
            tiles: Number(el.dataset.forestTiles ?? "0"),
            status: document.querySelector("#status")?.textContent ?? "",
          });
        }
      }).observe(document, {
        subtree: true,
        attributes: true,
        attributeFilter: ["data-orbit"],
      });
    });
  }
  const orbitStates = (page) => page.evaluate(() => window.__orbitStates);

  // WHY THIS TEST MATTERS: a phone measurement by link alone must hold frame
  // times, and an untouched page chains no frames, so its log's intervals
  // were empty. `orbit=5` turns the camera hands off and the log must then
  // carry timed intervals and say how long the orbit ran. The view keys must
  // also take effect: `cyaw=0&cpitch=45` opens looking north at 45 degrees
  // (the boot view is 315 at 29.1), the orbit ends on that same view, and no
  // writer drops the keys from the link.
  test("orbit=5 with a pinned heading and tilt fills the perf log's intervals hands off", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      delete window.showSaveFilePicker;
    });
    await stubNetwork(page);
    await recordOrbitStates(page);
    await page.goto(
      `/?lat=${50.9231}&lng=${6.9445}&perf=1&cyaw=0&cpitch=45&orbit=5`,
    );
    await waitForRefresh(page);
    const scene = page.locator("#scene");
    await expect(scene).toHaveAttribute("data-orbit", "done", {
      timeout: 30_000,
    });
    await expect(scene).toHaveAttribute("data-camera-angles", "0.0 45.0");
    // With the forests off (the suite's default) nothing else holds the
    // orbit: it must still wait for the first city build, or its frames
    // time the boot's load instead of the drawing.
    const states = await orbitStates(page);
    expect(states.map((state) => state.orbit)).toEqual([
      "waiting",
      "running",
      "done",
    ]);
    expect(states[1].status).toMatch(/\d+ cells/);
    const query = new URL(page.url()).searchParams;
    expect(query.get("cyaw")).toBe("0");
    expect(query.get("cpitch")).toBe("45");
    expect(query.get("orbit")).toBe("5");

    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("perf-log-export").click();
    const download = await downloadPromise;
    const filePath = await download.path();
    if (filePath === null) throw new Error("download has no local path");
    const report = (await readFile(filePath, "utf8")).replace(/\r\n/g, "\n");
    expect(report).toContain("orbit=5");
    expect(report).not.toContain("cyaw");
    expect(report).not.toContain("cpitch");
    const json = JSON.parse(
      report.split("\n== JSON ==\n")[1]?.split("\n")[0] ?? "",
    );
    // Not a count: the suite's software renderer draws a frame in close to a
    // second, so five seconds hold a handful; any is what the page lacked.
    expect(json.timeline.intervals.length).toBeGreaterThan(0);
  });

  // WHY THIS TEST MATTERS: a phone check must time the first switch to the
  // painted ground (its shader compile) without a touch, and a touch stops
  // the orbit; `groundswitch=3` switches it three seconds into the turn, so
  // the switch must reach the material while the orbit runs, and the perf
  // log must name the knob, the turn's window and the switch inside it.
  test("groundswitch=3 switches the ground to painted while the orbit runs, and the log marks it", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      delete window.showSaveFilePicker;
      const seen = [];
      window.__groundPrograms = seen;
      new MutationObserver((records) => {
        for (const record of records) {
          const el = record.target;
          const program = el.dataset.groundProgram;
          if (program === undefined || seen.at(-1)?.program === program) {
            continue;
          }
          seen.push({ program, orbit: el.dataset.orbit });
        }
      }).observe(document, {
        subtree: true,
        attributes: true,
        attributeFilter: ["data-ground-program"],
      });
    });
    await stubNetwork(page);
    await page.goto(
      `/?lat=${50.9231}&lng=${6.9445}&perf=1&ground=cpu-slope&orbit=10&groundswitch=3`,
    );
    await waitForRefresh(page);
    const scene = page.locator("#scene");
    await expect(scene).toHaveAttribute("data-orbit", "done", {
      timeout: 60_000,
    });
    const programs = await page.evaluate(() => window.__groundPrograms);
    const painted = programs.filter((p) => p.program.startsWith("painted"));
    expect(painted).toHaveLength(1);
    expect(painted[0].orbit).toBe("running");
    // The boot's mode was drawn before the switch, not skipped.
    expect(programs.some((p) => p.program.startsWith("slope"))).toBe(true);
    // Read-only: the link keeps the knob and the boot mode.
    const query = new URL(page.url()).searchParams;
    expect(query.get("groundswitch")).toBe("3");
    expect(query.get("ground")).toBe("cpu-slope");

    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("perf-log-export").click();
    const download = await downloadPromise;
    const filePath = await download.path();
    if (filePath === null) throw new Error("download has no local path");
    const report = (await readFile(filePath, "utf8")).replace(/\r\n/g, "\n");
    expect(report).toContain("groundswitch=3");
    const json = JSON.parse(
      report.split("\n== JSON ==\n")[1]?.split("\n")[0] ?? "",
    );
    const orbit = json.sections.orbit;
    expect(orbit.seconds).toBe(10);
    expect(orbit.end).toBe("done");
    expect(orbit.cueAtMs).toBeGreaterThanOrEqual(orbit.startedAtMs + 3_000);
    expect(orbit.cueAtMs).toBeLessThan(orbit.endedAtMs);
    // The ground section lists the switch inside the turn's window.
    const changes = json.sections.ground.changes;
    expect(changes).toHaveLength(1);
    expect(changes[0].appearance).toBe("painted");
    expect(changes[0].atMs).toBeGreaterThanOrEqual(orbit.startedAtMs);
    expect(changes[0].atMs).toBeLessThan(orbit.endedAtMs);
  });

  // WHY THIS TEST MATTERS: with the forests on, the orbit must start only
  // once the city is built and forest tiles are drawn, or a phone sample
  // times the tiles arriving rather than the drawing; the forest layer's
  // state changes are what release it, so a page that stopped passing them
  // on would leave the orbit waiting for good. And a drag must stop the
  // orbit at once: a turn that kept going under the user's finger would
  // fight them.
  test("orbit waits for the city and drawn forests, and a drag stops it", async ({
    page,
  }) => {
    await stubNetwork(page);
    await recordOrbitStates(page);
    await page.goto(`${AT_FIXTURE}&perf=1&forests=on&orbit=60`);
    const scene = page.locator("#scene");
    await expect(scene).toHaveAttribute("data-orbit", "running", {
      timeout: 60_000,
    });
    const [waiting, running] = await orbitStates(page);
    expect(waiting.orbit).toBe("waiting");
    expect(running.orbit).toBe("running");
    expect(running.status).toMatch(/\d+ cells/);
    expect(running.forests).toBe("ready");
    expect(running.tiles).toBeGreaterThan(0);

    const box = await page.locator("#scene canvas").boundingBox();
    if (box === null) throw new Error("no canvas box");
    await expectNoPanelOpen(page);
    const x = box.x + box.width * 0.25;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + box.width * 0.2, y, { steps: 2 });
    await page.mouse.up();
    await expect(scene).toHaveAttribute("data-orbit", "stopped");
  });
});
