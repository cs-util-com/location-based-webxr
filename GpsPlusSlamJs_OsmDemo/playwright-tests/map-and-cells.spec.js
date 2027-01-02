// @ts-check
/**
 * The 2D map and the affordance grid: the cells, the explanation panel, the
 * legend, region and cell selection, and the layer switch that gates the cell
 * data.
 *
 * Split out of the single 4 486-line `osm-demo.spec.js` so the suite's shape
 * and its growth are visible; `fixtures.js` carries the shared setup and the
 * reasoning for why the whole suite is offline.
 */

import {
  test,
  expect,
  attachOnFailure,
  createPageDiagnostics,
} from "./e2e-test.js";

import {
  AT_FIXTURE,
  captureUiBaseline,
  resetUi,
  stubNetwork,
  waitForRefresh,
  enableCellLayer,
  walkByMapClick,
  REPAINT,
  pinQuestClock,
  expectNoPanelOpen,
  setting,
  installFrameProbe,
  stashStableFrame,
  diffFromStash,
} from "./fixtures.js";

/**
 * ONE BOOT FOR THIS WHOLE FILE (DEC-S5), instead of one per test.
 *
 * The boot — `stubNetwork` → `goto` → `waitForRefresh` through three
 * progressive scoring rings — was measured at ~74% of the entire e2e suite's
 * work, and it was being paid once per test to assert things about a map that
 * had not changed. Six of this file's ten tests share this page; each is
 * returned to the baseline by `resetUi` rather than by a reload, because a
 * reload IS the boot.
 *
 * THE BASELINE IS WHATEVER THE BOOT PRODUCED — captured, never imposed. The
 * first version forced the cells ON, reasoning that five of the seven tests
 * enable them anyway and would then skip a refetch. It cost more than it saved:
 * the reset re-checked a layer the previous test had switched off, only for the
 * next test to switch it off again, and that off/on/off churn — which no
 * per-test boot ever performs — broke a 3D region pick that passed in isolation
 * and failed after its predecessor. Restoring to the captured default makes the
 * common case a genuine no-op.
 *
 * FOUR TESTS ARE NOT HERE and take Playwright's own `{ page }` fixture. Two
 * are known limitations `resetUi` cannot fix: a different network stub, and a
 * fetch that can only be watched from cells-OFF; `fixtures.js` records both
 * next to `resetUi`. The third is the geo-event test, whose quest clock is
 * pinned by an init script before its boot (a marker is no longer a reason:
 * the picker's Clear removes it, and `resetUi` presses it). The fourth is an
 * unexplained 3D-raycast interaction, documented at the test.
 *
 * @type {import('@playwright/test').Page}
 */
let shared;
/** @type {{category: string, cells: boolean, showBelow: boolean}} */
let baseline;

/**
 * THE SHARED PAGE'S OWN DIAGNOSTICS. `e2e-test.js` wraps the `page` fixture, and
 * this file does not use it — so without this wiring the largest spec file in the
 * suite would be the one place a browser-side failure stays invisible. Created
 * before the first navigation, because a boot failure is exactly what it is for.
 *
 * @type {ReturnType<typeof createPageDiagnostics>}
 */
let sharedDiagnostics;

test.beforeAll(async ({ browser }) => {
  shared = await browser.newPage();
  sharedDiagnostics = createPageDiagnostics(shared, {
    baseUrl: test.info().project.use.baseURL,
  });
  await stubNetwork(shared);
  // By hand: this page is not the suite's `page`, so it gets no pins.
  await shared.goto(`${AT_FIXTURE}&world=off`);
  await waitForRefresh(shared);
  baseline = await captureUiBaseline(shared);
});

test.afterAll(async () => {
  // GUARDED: if `beforeAll` throws -- a boot timeout is the likely one, since it
  // runs the whole fetch/score/widen chain -- `shared` is still undefined, and an
  // unguarded close reports a TypeError next to the real failure in a run that is
  // already hard to read.
  if (shared !== undefined) await shared.close();
});

// Runs for the isolated tests too, where it resets a page they do not use — a
// few cheap reads, and cheaper than the two ways of avoiding it (duplicating
// this hook into all five subject describes, or guarding on the test's name).
test.beforeEach(async () => {
  await resetUi(shared, baseline);
});

// Attach what the browser said, then clear it: one collector serves every test in
// this file, so without the reset each attachment would replay its predecessors'.
// TWO TOOLS DISAGREE HERE, and the disable is the resolution rather than a
// shortcut. Playwright REQUIRES a hook's first argument to be an object
// destructuring pattern — `async (_fixtures, testInfo)` fails at collection with
// "First argument must use the object destructuring pattern" — while eslint's
// `no-empty-pattern` rejects the `{}` that requirement forces. This hook needs no
// fixture at all, and naming one (`{ page }`) would instantiate a browser context
// for every test in the file, which is precisely what this file avoids.
// eslint-disable-next-line no-empty-pattern
test.afterEach(async ({}, testInfo) => {
  await attachOnFailure(sharedDiagnostics, testInfo);
  sharedDiagnostics.reset();
});

test.describe("the affordance map", () => {
  test("draws the cells, the extent, the outlines, the popup — and redraws on a category switch @pr", async () => {
    // FIVE BEHAVIOURS, ONE BOOT, and the plan for this budgeted two tests here.
    // One is enough: the first four are read-only, and the category switch is the
    // only mutation, so it simply goes last. The ordering rule does the work that
    // a second boot would have.
    // CELLS ON: they start OFF since DEC-R7b-6, and this test is about the
    // grid. Switching them on here rather than changing the default keeps the
    // default itself asserted in one place (the layer-toggle test).
    await enableCellLayer(shared); // async since round 10 stage B

    await test.step("draws res-13 cells over the basemap", async () => {
      // The class exists so this assertion cannot be satisfied by the region
      // outlines: Leaflet renders every polygon as an indistinguishable <path>,
      // and a test matching all of them would pass with an empty grid.
      const cells = shared.locator("#map path.affordance-cell");
      await expect(cells.first()).toBeVisible();
      expect(await cells.count()).toBeGreaterThan(10);
    });

    await test.step("draws the fetched extent as a box, and says how big it is", async () => {
      // WHY THIS MATTERS. "One res-7 tile" is the unit the whole plan is written
      // in, and it stays an abstraction until it is drawn over a city. The box is
      // also NOT the hexagon — Overpass has no hexagon primitive, so the query
      // covers the tile's bounding box and we pay ~39% over-fetch on every tile.
      // Both shapes are asserted because drawing only the box would confirm the
      // exact misreading the display exists to correct.
      await expect(
        shared.locator("#map path.fetch-extent").first(),
      ).toBeVisible();
      await expect(
        shared.locator("#map path.fetch-tile-hex").first(),
      ).toBeVisible();

      // The picture answers "how big" only roughly; the status line has to carry
      // the number, or the over-fetch stays invisible on a zoomed-out map.
      const status = await shared.locator("#status").textContent();
      expect(status).toMatch(/box per tile/);
      expect(status).toMatch(/hexagon/);
      expect(status).not.toMatch(/NaN|Infinity/);
    });

    await test.step("draws region outlines, and draws them OVER the cells", async () => {
      const outlines = shared.locator("#map path.region-outline");
      await expect(outlines.first()).toBeVisible();

      // Paint order is invisible to every unit test and decides whether the
      // boundary is legible: a 2 px dashed stroke under 55 %-opacity fills is
      // washed out exactly where it matters. Leaflet's default renderer puts all
      // vectors in one shared <svg>, so DOCUMENT ORDER is paint order — the
      // outlines must come last.
      //
      // This assertion earned its place immediately: the source comment claimed
      // regions were drawn underneath while the code drew them on top, and
      // nothing else in the suite could have noticed.
      const order = await shared.evaluate(() => {
        const paths = [...document.querySelectorAll("#map svg path")];
        return {
          lastCell: paths.findLastIndex((p) =>
            p.classList.contains("affordance-cell"),
          ),
          firstRegion: paths.findIndex((p) =>
            p.classList.contains("region-outline"),
          ),
        };
      });
      expect(order.firstRegion).toBeGreaterThanOrEqual(0);
      expect(order.firstRegion).toBeGreaterThan(order.lastCell);
    });

    await test.step("a cell popup names the OSM elements that produced its score, and they are clickable", async () => {
      // Any new tab must land on a fixture, never on openstreetmap.org: this
      // suite is offline by policy, and that is about not hammering donated
      // infrastructure before it is about determinism. Routed on the CONTEXT, not
      // the page, so it also covers the tab the link opens.
      await shared
        .context()
        .route("https://www.openstreetmap.org/**", (route) =>
          route.fulfill({ contentType: "text/html", body: "<html>osm</html>" }),
        );

      const cell = shared.locator("#map path.affordance-cell").first();
      await cell.hover();

      // HOVER gives the number. That is all it can give: Leaflet tooltips are
      // non-interactive by design.
      const tooltip = shared.locator(".leaflet-tooltip").first();
      await expect(tooltip).toBeVisible();
      await expect(tooltip).toContainText("battleArea =");

      // CLICK gives the evidence. Provenance is the whole reason the C# reference
      // kept a contributing-entries map: it turns "that cell looks wrong" into
      // "that cell is wrong BECAUSE of way/12345" in one click.
      await cell.click();
      const popup = shared.locator(".leaflet-popup");
      await expect(popup).toBeVisible();

      // It STAYS open when the pointer leaves — the whole difference from a
      // tooltip, and what makes the links reachable at all.
      await shared.mouse.move(0, 0);
      await expect(popup).toBeVisible();

      // THE ASSERTION THAT WAS MISSING, and the reason this shipped broken. The
      // old test asserted the link was PRESENT (`toHaveCount(1)`) — which a dead
      // link satisfies exactly as well as a live one. These links lived in a
      // tooltip, which Leaflet renders with `pointer-events: none`, so the demo's
      // advertised core debugging affordance had never once been clickable while
      // the suite stayed green. Presence is not reachability: click it.
      const link = popup.locator('a[href*="openstreetmap.org/"]').first();
      await expect(link).toHaveAttribute(
        "href",
        /openstreetmap\.org\/(node|way|relation)\/\d+/,
      );
      const opened = await Promise.all([
        shared.waitForEvent("popup"),
        link.click(),
      ]);
      expect(opened[0].url()).toMatch(/openstreetmap\.org\//);
      // CLOSED, like the Leaflet popup below. With a page per test this tab died
      // with the context; on the file's shared context it would outlive the test
      // and accumulate across the file.
      await opened[0].close();

      // CLOSED before the next step. A Leaflet popup is an overlay pane above the
      // cells, and the step below hovers one to read its tooltip — an open popup
      // left behind would swallow that hover and fail a step that is not about
      // popups at all.
      await shared.locator(".leaflet-popup-close-button").click();
      await expect(popup).toHaveCount(0);
    });

    await test.step("switching category redraws the grid", async () => {
      // AGAINST THE CURRENT VALUE, never against a hard-coded name. A literal
      // here can select the category that is ALREADY showing once the default
      // changes (DEC-G3 moved it to `battleArea`), and a "switch" to the value
      // already selected fires no `change` event — so this step would pass
      // while testing nothing, which is worse than failing.
      const other = await shared.evaluate(() => {
        const select = document.getElementById("category");
        const values = [...(select?.querySelectorAll("option") ?? [])].map(
          (o) => o.value,
        );
        return values.find((v) => v !== select?.value) ?? "";
      });
      test.skip(other === "", "rule table declares only one category");

      await shared.locator("#category").selectOption(other);

      // THROUGH THE HELPER, NOT A BARE `toContainText` — the second instance of
      // a flake this file has already diagnosed once (see the "my location"
      // test, fixed 2026-08-02 with the same reasoning). Choosing a category
      // kicks off a full rescore; the bare assertion allowed only Playwright's
      // default 5 s, which under the ROOT cascade's contention expires while the
      // status line still reads "Fetching and scoring around 50.92310,
      // 6.94450…" — the pipeline working correctly and slowly, not a defect.
      // Captured exactly that way on 2026-08-04, having passed the package's own
      // gate twice; the extra load of the other seven packages is the difference.
      // `waitForRefresh` allows 60 s and waits for the progressive widening to
      // settle, which nearly every other test here already relies on.
      await waitForRefresh(shared);
      await expect(shared.locator("#status")).toContainText(`${other} regions`);

      // A category switch that rescored but never repainted would leave the map
      // showing `walkable` under a `restingArea` label — the exact kind of stale
      // view a status-line-only assertion cannot see.
      //
      // ASSERTED VIA THE TOOLTIP, not the fill. The earlier version read the fill
      // before and after and then only checked both for non-nullness, so a cell
      // that kept its exact `walkable` colour passed — which is precisely the
      // failure the comment claims to catch. Comparing the fills instead would be
      // legitimately flaky, because two categories can land a given cell in the
      // same colour bucket. The tooltip cannot be stale: `map-view.ts` rebuilds it
      // per render with `tooltipFor(cell, category, score)`, so it NAMES the
      // category the paths were drawn for.
      const cell = shared.locator("#map path.affordance-cell").first();
      await expect(cell).toBeVisible();
      await cell.hover();
      await expect(shared.locator(".leaflet-tooltip").first()).toContainText(
        `${other} =`,
      );

      // W2, added 2026-07-29. Everything above proves the map REDREW; none of it
      // proves a person could tell. Until the legend landed, the only place the
      // app named the current category was inside a tooltip, so the reported
      // symptom — "switching category did not reset the map" — was reachable with
      // this test passing: every category scores nearly every rule, so the same
      // hexagons come back in similar colours whichever one is selected. The
      // legend is the fix, and this is the assertion that keeps it honest.
      //
      // (This used to cite `heatScale` re-normalising to each category's own
      // maximum. DEC-H5 deleted that mechanism and the reason outlived it: the
      // ambiguity is the OVERLAP between categories, which a fixed ramp does
      // nothing about.)
      await expect(shared.locator("#legend .legend-category")).toHaveText(
        other,
      );
    });
  });
});

test.describe("explaining one cell", () => {
  test("opens a panel, reveals the bands, explains a veto, and follows the selection", async () => {
    // FOUR BEHAVIOURS, ONE BOOT. The plan budgeted two tests here; one is enough
    // because the only genuinely irreversible act — MOVING the user, which drops
    // the selection — is the last thing the last step does. Everything before it
    // either reads or toggles a switch it puts back.
    // CELLS ON: they start OFF since DEC-R7b-6, and this test is about the
    // grid. Switching them on here rather than changing the default keeps the
    // default itself asserted in one place (the layer-toggle test).
    await enableCellLayer(shared); // async since round 10 stage B

    const panel = shared.locator("#details");

    await test.step("clicking a cell opens a details panel explaining its score", async () => {
      await expect(panel).toBeHidden();

      await shared.locator("#map path.affordance-cell").first().click();
      await expect(panel).toBeVisible();

      // The panel must carry what the popup cannot: every contributing feature,
      // expandable to its individual TAGS. "Which element made this 9?" was
      // already answerable; "which TAG made it 0?" is what this exists for.
      const feature = panel.locator("details.panel-feature").first();
      await expect(feature).toBeVisible();
      await feature.locator("summary").click();
      await expect(feature.locator("tr.panel-tag").first()).toBeVisible();

      // Dismissing it deselects, rather than merely hiding a still-selected cell
      // — otherwise re-clicking the same cell would appear to do nothing.
      await panel.locator(".panel-close").click();
      await expect(panel).toBeHidden();
      await shared.locator("#map path.affordance-cell").first().click();
      await expect(panel).toBeVisible();

      // Deselected again, so the next step starts where a fresh boot would.
      await panel.locator(".panel-close").click();
      await expect(panel).toBeHidden();
    });

    await test.step("the checkbox reveals sub-threshold cells in three distinct bands", async () => {
      const cells = shared.locator("#map path.affordance-cell");
      const before = await cells.count();

      await setting(shared, "#show-below", (c) => c.check());

      // More cells, and specifically the two the old single skip made
      // indistinguishable: a hard veto and "no rule said anything here". Being
      // able to tell those apart is the entire point of the checkbox — and the
      // vetoed cell was previously the one cell that could not be clicked to ask
      // why it was vetoed, because it was not drawn.
      await expect
        .poll(async () => cells.count(), REPAINT)
        .toBeGreaterThan(before);
      // BOTH of the two that were previously indistinguishable, not just one.
      // Asserting only the identity band would pass on a fixture with no vetoed
      // cells at all — and the vetoed cell is the one the checkbox exists for.
      // The park fixture carries 15 of them against the checked-in rule table.
      await expect(
        shared.locator("#map path.affordance-cell-identity").first(),
      ).toBeAttached();
      await expect(
        shared.locator("#map path.affordance-cell-veto").first(),
      ).toBeAttached();

      // The legend grows the three band swatches with it: colours on screen that
      // the legend does not explain are worse than no legend.
      await expect(shared.locator("#legend .legend-band")).toHaveCount(3);
    });

    await test.step("a vetoed cell explains WHY it is zero, which is the whole round", async () => {
      // THE HEADLINE CLAIM, asserted end to end for the first time. Everything
      // else in this round is scaffolding for one question the owner asked of a
      // cemetery tile: "why is this zero when it is also a park and a meadow?"
      //
      // Answering it needs four separate pieces to line up — the cell must be
      // DRAWN (W7), be CLICKABLE, open a panel (W6), and that panel must name the
      // vetoing element and mark the tag that did it (explainCell). Each of those
      // is unit-tested in isolation; nothing until now proved they connect.
      //
      // The reveal switch is already on from the step above, which is the state
      // this step needs — it is checked again rather than assumed, because a step
      // that silently depends on its predecessor is the coupling fusion has to
      // avoid.
      await setting(shared, "#show-below", (c) => c.check());
      const vetoed = shared.locator("#map path.affordance-cell-veto").first();
      await expect(vetoed).toBeVisible();
      await vetoed.click();

      await expect(panel).toBeVisible();

      // The sentence a table of numbers cannot say. "Nothing is mapped here",
      // "something vetoed it" and "it scored but under the bar" all render as
      // near-identical rows; the summary is what separates them.
      await expect(panel.locator(".panel-summary")).toContainText(/vetoed/i);

      // The vetoing FEATURE is marked, and open by default — the reader should
      // not have to guess which of several rows holds the answer.
      const vetoFeature = panel.locator("details.panel-feature-veto").first();
      await expect(vetoFeature).toBeVisible();
      await expect(vetoFeature).toHaveAttribute("open", "");

      // And the vetoing TAG inside it, which is the actual answer: not "some
      // element zeroed this" but "this key=value did".
      await expect(
        vetoFeature.locator("tr.panel-tag-veto").first(),
      ).toBeVisible();

      // THE OTHER HALF OF THE QUESTION, and the reason a tree was built rather
      // than a one-line "vetoed by X" banner. The owner asked to see that it
      // "was a meadow and a park and maybe even had a bench, but that the
      // cemetery reset it to zero regardless of how high the other ratings
      // were" — so the outvoted contributors must still be listed under the veto.
      expect(
        await panel.locator("details.panel-feature").count(),
      ).toBeGreaterThan(1);

      // And "what about the bench?" — the tags the veto short-circuit never
      // evaluated, rendered struck through. That row class exists for exactly
      // this sentence and had never been looked at outside a unit test. Every
      // vetoed cell in the park fixture carries between one and five of them.
      await expect(panel.locator("tr.panel-tag-skipped").first()).toBeVisible();

      // Back to the boot state: the reveal off, and nothing selected.
      await panel.locator(".panel-close").click();
      await setting(shared, "#show-below", (c) => c.uncheck());
    });

    await test.step("the selection follows a category switch and is dropped when the user moves", async () => {
      // The store's central promise: the panel can never describe a cell in a
      // category the map is no longer showing, and can never describe a cell
      // belonging to a place the user has left. Both rules live in one reducer,
      // one line apart, and both are invisible to every other test here.
      await shared.locator("#map path.affordance-cell").first().click();
      await expect(panel).toBeVisible();
      // THE CURRENT PICKER VALUE, read rather than named, so this states "the
      // panel describes the category the map is showing" instead of restating
      // whatever the default happens to be this month (DEC-G3 changed it).
      const showing = await shared.locator("#category").inputValue();
      await expect(panel.locator(".panel-header strong")).toContainText(
        showing,
      );

      // A category change KEEPS the selection — "what does this same cell score
      // for the other category?" is the obvious next click, and clearing it
      // would make that question impossible to ask.
      //
      // AGAINST THE CURRENT VALUE, not a literal: see the sibling step above —
      // a "switch" to the already-selected category fires no `change` event and
      // this step would silently test nothing.
      const other = await shared.evaluate(() => {
        const select = document.getElementById("category");
        const values = [...(select?.querySelectorAll("option") ?? [])].map(
          (o) => o.value,
        );
        return values.find((v) => v !== select?.value) ?? "";
      });
      test.skip(other === "", "rule table declares only one category");
      await shared.locator("#category").selectOption(other);
      // A category change starts its OWN progressive refresh (W16), and the panel
      // is re-explained on each ring. Capturing state before that settles races
      // three republishes — which is what made this test flaky in the suite while
      // passing standalone.
      await waitForRefresh(shared);

      await expect(panel).toBeVisible();
      // Re-explained in the NEW category, not left showing the old answer.
      await expect(panel.locator(".panel-header strong")).toContainText(other);

      // Moving the user DROPS it: the cell belongs to the place being left.
      //
      // The click has to land on BARE map, and that is not incidental. A click on
      // a cell selects without moving — Leaflet's `bindPopup` stops propagation,
      // so the map's own click handler never fires — while a click on empty map
      // moves without selecting.
      //
      // THE PRECONDITION IS NOW ENFORCED BY CONSTRUCTION rather than asserted
      // after the fact. This step used to pin `{x: 60, y: 60}` and check that
      // nothing was under it, with a comment predicting that "a fixture whose
      // grid grows to cover this point fails loudly here". What actually moved
      // was not the fixture but the MAP: Leaflet holds the centre, so the
      // header growing ~7 px (J2's blocks) re-framed the view and slid a cell
      // under that pixel. The prediction was right about the failure mode and
      // wrong about the cause, which is why the fix is to stop naming a pixel:
      // `walkByMapClick` hit-tests candidates and throws if the map is wholly
      // covered — the same loud failure, without the standing coin-flip.
      await walkByMapClick(shared);
      await expect(panel).toBeHidden();
      // THE WALK SETTLES before the next test, which shares this page and
      // which `resetUi` cannot move back (see its list). The click starts the
      // refresh synchronously, so the status line no longer reads a cell
      // count here and `waitForRefresh` waits for this walk's own last ring;
      // the busy mark also covers a refresh queued behind it.
      await waitForRefresh(shared);
      await expect(shared.locator("#status")).not.toHaveClass(
        /is-loading/,
        REPAINT,
      );
    });
  });
});

/**
 * W12 / finding R3-8 — one scale, and a legend that says when there is no ramp.
 */
test.describe("the legend", () => {
  // The sentence for an empty scale is held by src/legend-model.test.ts and src/legend-view.test.ts.
  test("keeps its scale when the cells layer is switched off", async () => {
    // THE DEFECT, and it is not in the notes: the scale was derived from the
    // cells the MAP was handed, and those are filtered by this switch. So
    // switching it off collapsed the ramp — the legend went to "1 to 1" and the
    // 2D region fills were coloured on an empty scale while the 3D slabs used a
    // different one. Two views, two scales, the same regions.
    const legend = shared.locator("#legend");
    const before = await legend.textContent();
    expect(before).not.toBeNull();

    await shared.locator("#layer-cells").uncheck();
    await expect(shared.locator("#map path.affordance-cell")).toHaveCount(0);

    // The cells are gone from the map; the scale describes the data, not the
    // drawing, so the legend must be unchanged.
    await expect(legend).toHaveText(before ?? "");

    // RESTORED for the tests that share this page.
    //
    // THROUGH THE HELPER, not a hand-rolled check-and-assert. Switching this
    // layer on is a REFETCH, not a redraw (cells are data-gated since round 10
    // stage B), so the whole progressive cycle runs and the default 5 s expect
    // timeout is racing it on a loaded machine. This site hand-rolled exactly
    // what `enableCellLayer` was given a `waitForRefresh` for in 518fd7d — the
    // FOURTH appearance of that same failure, and it duly failed in a full
    // gate run while passing in isolation.
    await enableCellLayer(shared);
  });
});

/**
 * W13 / finding R3-8 — "show cells below the threshold does nothing".
 *
 * The switch was wired correctly the whole time. What it revealed was
 * near-invisible: a 1 px 50 %-opacity dashed outline on the map, and in 3D every
 * sub-threshold cell painted at the ramp's darkest stop over dark ground.
 */
test.describe("revealing the sub-threshold cells", () => {
  test("changes BOTH views, and the cells it reveals are interrogable", async () => {
    // CELLS ON: they start OFF since DEC-R7b-6, and this test is about the
    // grid. Switching them on here rather than changing the default keeps the
    // default itself asserted in one place (the layer-toggle test).
    // Through the helper: the cells arrive asynchronously since round 10 stage
    // B, and `before2d` is captured immediately below. Without the wait it was
    // captured as ZERO -- so the "and back" assertion compared 1387 against 0
    // and the test failed for a reason that had nothing to do with show-below.
    await enableCellLayer(shared);

    // About 101 000 pixels change in 3D when show-below draws the
    // sub-threshold cells (measured 2026-11-14 on the shared page). 20 000 is
    // a floor with a wide margin; show-below drawing nothing gives zero.
    const SHOW_BELOW_3D_FLOOR = 20_000;
    await test.step("changes BOTH views, in both directions", async () => {
      await expect(shared.locator("#scene canvas")).toBeVisible();

      const cells = shared.locator("#map path.affordance-cell");
      const before2d = await cells.count();

      // 3D: THE REVEALED CELLS, counted as pixels that change against a
      // SETTLED frame and go back when the switch does. "The canvas is not the
      // frame it was" was the earlier form, and any residual motion of the
      // scene satisfies it with show-below drawing nothing. A settled baseline
      // rules that motion out before the switch, and the return below rules
      // it out after: a picture still moving would not come back.
      await installFrameProbe(shared);
      await stashStableFrame(shared);
      // The last count read, so the log prints the value the poll asserted
      // rather than reading the frame back once more.
      let lastChanged = 0;
      const changed = async () =>
        (lastChanged = (await diffFromStash(shared, 24)).differing);

      await setting(shared, "#show-below", (c) => c.check());

      // 2D: more cells on screen. 3D: the sub-threshold cells drawn. Both
      // halves, because the reported symptom was that nothing appeared to
      // happen at all.
      await expect.poll(() => cells.count()).toBeGreaterThan(before2d);
      await expect.poll(changed, REPAINT).toBeGreaterThan(SHOW_BELOW_3D_FLOOR);
      console.log(`show-below: ${lastChanged} pixels changed in 3D`);

      // AND BACK, which is the half that catches a redraw that only ever adds.
      await setting(shared, "#show-below", (c) => c.uncheck());
      await expect.poll(() => cells.count()).toBe(before2d);
      await expect.poll(changed, REPAINT).toBeLessThan(SHOW_BELOW_3D_FLOOR);
    });

    await test.step("an identity cell can still be clicked to ask why", async () => {
      // DEC-7's stated reason for revealing these cells at all: a hidden cell is
      // the one cell you cannot click to ask why. W13 changes the identity band's
      // TREATMENT — outline, not fill — and DEC-R3-21 keeps it interrogable.
      //
      // ASSERTED ON THE MAP, where a specific band can be addressed by class. The
      // 3D half of the same guarantee is the invisible pick face, which
      // `cell-mesh.test.ts` pins directly: a canvas click cannot be aimed at a
      // particular band without solving for the projection first.
      //
      // The switch is checked again here rather than inherited: the step above
      // ends by unchecking it, because "and back" is half of ITS claim.
      await setting(shared, "#show-below", (c) => c.check());
      // THE CELL NEAREST THE MAP CENTRE, not the first in DOM order.
      //
      // Leaflet puts its controls in the CORNERS — zoom top-left, attribution
      // bottom-right — and they sit above the tile/vector panes. `.first()`
      // takes whatever the renderer happened to emit first, which can be a cell
      // underneath one of them; the centre is clickable by construction.
      //
      // This is what made the test fail on CI and never locally, from #256
      // onward: an eighth layer switch made the header taller, the map shorter,
      // and the first identity cell moved under the attribution bar. Whether it
      // lands there depends on font metrics, so Linux failed and Windows did
      // not. CI named it once the click stopped being forced:
      // "<div class=leaflet-control-attribution> intercepts pointer events".
      const identity = await shared.evaluate(() => {
        const map = document.querySelector("#map");
        if (map === null) return null;
        const box = map.getBoundingClientRect();
        const cx = box.left + box.width / 2;
        const cy = box.top + box.height / 2;
        let best = null;
        let bestDistance = Infinity;
        document
          .querySelectorAll("#map path.affordance-cell-identity")
          .forEach((path, index) => {
            const r = path.getBoundingClientRect();
            const d = Math.hypot(
              r.left + r.width / 2 - cx,
              r.top + r.height / 2 - cy,
            );
            if (d < bestDistance) {
              bestDistance = d;
              best = index;
            }
          });
        return best;
      });
      expect(identity).not.toBeNull();
      const identityCell = shared
        .locator("#map path.affordance-cell-identity")
        .nth(identity);
      await expect(identityCell).toBeVisible();

      // NOT `force: true`, and that is the diagnostic.
      //
      // `force` skips the actionability check — including "is this element
      // covered by another one?" — and dispatches at the coordinates anyway. So
      // an intercepted click looked identical to a click that landed and did
      // nothing, which is exactly the ambiguity that has cost four wrong
      // diagnoses of this CI-only failure.
      //
      // Without force, Playwright NAMES the element it is waiting for instead of
      // silently clicking through it — which is what tells an intercepted click
      // apart from one that landed and did nothing. The poll below covers the
      // second case.
      await identityCell.click();

      // ASSERTED THROUGH THE APP'S OWN STATE, not just on the panel.
      //
      // The bare `toBeVisible` here failed in CI on five consecutive PRs and
      // never once locally, and its message — "13 x locator resolved to <aside
      // hidden>" — could not distinguish the two ways this goes silent: the
      // worker no longer holding the cell, or the reply being dropped because
      // the selection changed mid-flight. A failure that cannot name its own
      // cause costs a debugging cycle every time it appears.
      //
      // So the poll reports the STATUS LINE alongside the panel state, and it
      // distinguishes the two ways the panel can be up:
      //
      // - `explained` — a real explanation, which is the only pass. Keyed on
      //   `.panel-threshold`, which only `DetailsPanel.render` emits.
      // - `unavailable` — the panel is up and saying it has nothing to explain.
      //   Since #265 that is a PANEL mode rather than a status-line error, so a
      //   bare `toBeVisible()` here would now go green on it. Naming it keeps
      //   this assertion about the explanation rather than about the overlay.
      // - `hidden` — nothing rendered. The status line comes with it, because
      //   that is where a refresh failure would show. A healthy-looking status
      //   line here means the click selected nothing, or the answer was dropped
      //   as stale on arrival (`explain-cycle.ts` returns silently for that, by
      //   design — a superseded answer is not an event the user should see).
      await expect
        .poll(
          async () => {
            const details = shared.locator("#details");
            if (!(await details.isVisible())) {
              return `hidden — status: ${await shared.locator("#status").textContent()}`;
            }
            const explained = await details.locator(".panel-threshold").count();
            if (explained > 0) return "explained";
            return `unavailable — panel: ${await details.textContent()}`;
          },
          { timeout: 30000 },
        )
        .toBe("explained");
    });
  });
});

test.describe("selecting a region", () => {
  /**
   * WHY THESE TESTS EXIST (DEC-R7b-3a). A testing session asked to click a heat
   * area and see its details, and reported that clicking one already showed a
   * bounding box. It did not: regions had a tooltip in 2D, no click handler in
   * either view, and were absent from the 3D raycast set by construction. What
   * was seen was the browser's focus outline on a Leaflet `<path>`.
   *
   * TWO TESTS RATHER THAN TWO STEPS, and that is a correction rather than a
   * style choice. Written as steps in one test, the 3D half ran against a panel
   * the 2D half had already opened — so `toBeVisible` passed on stale content
   * and the real assertion failed for a reason that had nothing to do with 3D.
   * The two routes to `regionSelected` are independent (a Leaflet handler and a
   * three.js raycast) and are now tested independently.
   */
  test("opens the details panel from the 2D map", async () => {
    const panel = shared.locator("#details");

    // CELLS OFF FIRST, and that is the realistic flow rather than a test
    // convenience: the cell layer draws in a pane ABOVE the region pane, so a
    // click anywhere a cell covers reaches the cell. That is deliberate --
    // `resolvePick` prefers the finer claim in 3D for the same reason -- and it
    // means a region is reachable exactly where the grid is not.
    await shared.locator("#layer-cells").uncheck();

    // The FILLED class, not the outline: an unfilled sub-threshold outline is
    // also a `<path>`, and matching it would pass while nothing was selected.
    const region = shared.locator("#map .region-fill").first();
    await region.waitFor({ state: "visible" });
    await region.click({ force: true });

    await expect(panel).toBeVisible();
    const stats = panel.locator(".panel-stats");
    await expect(stats).toBeVisible();
    // The statistic the whole panel exists for: the colour is the median, and
    // the range is what the colour cannot say.
    await expect(stats).toContainText("median");
    await expect(stats).toContainText("range");

    // CLOSING DESELECTS, so the SAME region can be re-opened.
    // `details-panel.ts.md` states this invariant, and nothing had asserted it
    // for REGIONS — only for cells. It holds through a single dispatch:
    // `cellSelected(undefined)` clears the cell, the feature AND the region.
    //
    // This assertion was written believing it was reproducing a defect (that
    // closing left the region selected, making a second click dead). It was
    // not — the reducer already cleared it, and the "fix" was dead code,
    // reverted after review on #271. The assertion is kept because the
    // invariant genuinely lacked region coverage; only its motive was wrong.
    await panel.locator(".panel-close").click();
    await expect(panel).toBeHidden();
    await region.click({ force: true });
    await expect(panel).toBeVisible();
  });

  // ITS OWN PAGE, and this one is an honest defeat rather than a known
  // limitation like the other three. It passes alone on the shared page and
  // fails after its predecessor, so something that test leaves behind breaks the
  // 3D raycast — and four attempts did not find what. Ruled out and disproved by
  // measurement, not by argument: the layer-baseline churn (fixed anyway), a
  // missing wait after hiding the cells (added anyway), and the leaked region
  // selection (a real app defect, fixed in `main.ts` and now pinned by the 2D
  // test above). None of them was it.
  //
  // Isolating it keeps six of ten tests sharing a page rather than blocking the
  // whole file on one unexplained interaction. **Left deliberately visible**: if
  // the shared page is ever extended to the other spec files, this is the known
  // unsolved case, and the 3D raycast is where to start looking.
  test("opens the same panel from the 3D scene", async ({ page }) => {
    await stubNetwork(page);
    await page.goto(AT_FIXTURE);
    await waitForRefresh(page);

    // WITH THE CELLS HIDDEN, which is the point rather than a convenience: a
    // slab lies directly under the grid and `resolvePick` prefers the finer
    // claim, so a region is reachable exactly where the grid is not.
    //
    // AND THE HIDING IS WAITED FOR — cheap insurance, not a fix for anything
    // observed. DEC-R7b-6 makes cells-off the default, so on this test's own
    // fresh page the `uncheck()` is a no-op and the click races nothing. The
    // wait costs one assertion and removes the test's dependence on that default
    // continuing to hold. (An earlier version of this comment justified the wait
    // by a cells-ON shared baseline; that baseline was reversed — the file now
    // captures the boot's own state — so the justification went with it.)
    await page.locator("#layer-cells").uncheck();
    await expect(page.locator("#map path.affordance-cell")).toHaveCount(0);

    // AND THE GROUND HIDDEN, the case without a place to go to: the region is
    // then only a selection. On drawn ground the next test clicks it.
    await setting(page, "#ground-mode", (c) => c.selectOption("none"));

    const canvas = page.locator("#scene canvas");
    const box = await canvas.boundingBox();
    if (box === null) throw new Error("no canvas box");
    await expectNoPanelOpen(page);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

    const panel = page.locator("#details");
    await expect(panel).toBeVisible();
    // The SAME panel and the same mode a 2D click produces -- one selection, one
    // explanation, and the panel does not know which view produced it.
    await expect(panel.locator(".panel-stats")).toContainText("median");
  });

  test("shows the area AND sends the figure on a tap on the 3D ground, and neither on a drag or a pinch", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS: on a phone a tap on a drawn area did nothing. The
    // finger rolls a few pixels while it taps, and that was taken for a drag;
    // and when it was not, the area under it stayed silent. Only the page shows
    // that the real touch events, the scene, the store, the panel and the
    // worker work together.
    await stubNetwork(page);
    await page.goto(`${AT_FIXTURE}&ring=off`);
    await waitForRefresh(page);
    await expectNoPanelOpen(page);

    const scene = page.locator("#scene");
    const panel = page.locator("#details");
    const box = await page.locator("#scene canvas").boundingBox();
    if (box === null) throw new Error("no canvas box");
    const touch = await page.context().newCDPSession(page);
    /** Puts fingers down, moves them, and lifts them all. */
    const gesture = async (from, to) => {
      const points = (list) =>
        list.map(([dx, dy], id) => ({
          x: box.x + box.width * 0.5 + dx,
          y: box.y + box.height * 0.72 + dy,
          id,
        }));
      const send = (type, list) =>
        touch.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: points(list),
        });
      for (let n = 1; n <= from.length; n++) {
        await send("touchStart", from.slice(0, n));
      }
      await send("touchMove", to);
      await send("touchEnd", []);
    };

    await gesture([[0, 0]], [[90, 0]]);
    await gesture(
      [
        [-40, 0],
        [40, 0],
      ],
      [
        [-40, 3],
        [40, 0],
      ],
    );
    // The tap comes last, so the worker has answered whatever the two before
    // it would have asked: then the first route on screen would be theirs.
    await expect(panel).toBeHidden();
    await expect(scene).not.toHaveAttribute("data-routing");

    // A finger that rolls 8 px.
    await gesture([[0, 0]], [[5, 3]]);
    await expect(panel.locator(".panel-stats")).toContainText("median");
    await expect
      .poll(() => scene.getAttribute("data-route"), REPAINT)
      .not.toBeNull();
    const figures = panel.locator(".panel-stats dt");
    const inScene = await figures.allTextContents();

    // THE SAME DETAILS as a click on an area in the 2D map.
    await panel.locator(".panel-close").click();
    await expect(panel).toBeHidden();
    await page.locator("#map .region-fill").first().click({ force: true });
    await expect(panel).toBeVisible();
    expect(await figures.allTextContents()).toStrictEqual(inScene);
  });

  test("replaces a region selection when a cell is selected", async () => {
    // The mutual-exclusivity rule, seen from the outside. There is one panel, so
    // there is one selection; a region panel left under a cell selection would
    // be a confidently wrong answer.

    const panel = shared.locator("#details");

    await shared.locator("#layer-cells").uncheck();
    const region = shared.locator("#map .region-fill").first();
    await region.waitFor({ state: "visible" });
    await region.click({ force: true });
    await expect(panel.locator(".panel-stats")).toBeVisible();

    await enableCellLayer(shared); // async since round 10 stage B
    const cell = shared.locator("#map .affordance-cell").first();
    await cell.click({ force: true });
    await expect(panel).toBeVisible();
    await expect(panel.locator(".panel-stats")).toHaveCount(0);
  });
});

test.describe("the geo-event", () => {
  /**
   * WHY THIS TEST EXISTS (round 9). Everything below the button is unit-tested —
   * the seeded candidates, the climb, the gate, the ensure-then-pin ordering —
   * but none of that proves the worker call, the button state and the drawing
   * are wired to each other. This is the only assertion that the feature exists
   * from a user's point of view.
   *
   * It also pins the in-progress state, which the root CLAUDE.md requires of an
   * async control and which is easy to omit: the operation can score hundreds of
   * chunks, so a button that looked inert while it worked would read as broken.
   */
  // ONE PRESS, ONE BOOT: finding the event, the picker that opens on the same
  // press, and clearing it all follow one press of the button.
  /**
   * WHY THIS TEST EXISTS (G1, DEC-G1). The reported complaint: pressing the
   * button a second time re-ran the identical search. "Identical" is exact
   * rather than approximate — the event is a pure function of tile and
   * quarter-hour — so within one 15-minute slot the second press could not
   * produce anything new, and it read as a broken button.
   *
   * INVERTED 2026-08-19 (F4f, DEC-U13). The two-press behaviour was itself the
   * fix for that complaint, and the owner then reported the two-step as the
   * problem: the choice should be visible on the FIRST press. The picker now
   * opens alongside the search rather than instead of it, so a second press no
   * longer means something different from the first — which removes the
   * original complaint by a different route.
   *
   * The unit tests cover the dialog's own behaviour. What only an e2e can show
   * is that one press does both.
   */
  test("finds an event from the button with the picker open on the same press, draws and clears it, takes the markers down on a category change, and keeps the map's own controls tappable once the picker is open", async ({
    page,
    context,
  }) => {
    // ONE BOOT FOR THE THREE GEO-EVENT CLAIMS. Each needs the quest clock
    // pinned, and that pin is an init script, so it has to be in place before
    // the page boots; the shared page of this file boots on the wall clock.
    // The geolocation grant and the WebXR stub are the third claim's (the AR
    // and locate buttons it measures). They are installed for all three and
    // change nothing the first two assert: the app opens no position watch at
    // boot (only walking and AR entry start one), and the stub only offers
    // the AR button.
    //
    // CLOCK PINNED FIRST (see `pinQuestClock`). The geo-event is a pure
    // function of tile and quarter-hour, so without this the test executes or
    // not depending on when the suite runs — CI went red on a quarter-hour
    // that yields nothing, on a change that touched none of this.
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 50.9231, longitude: 6.9445 });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "xr", {
        configurable: true,
        value: { isSessionSupported: () => Promise.resolve(true) },
      });
    });
    await pinQuestClock(page);
    await stubNetwork(page);
    await page.goto(AT_FIXTURE);
    await waitForRefresh(page);

    await test.step("finds an event from the button, opens a time picker on the same press, draws it on the map, and can clear it", async () => {
      const button = page.locator("#geo-event");
      // "Show Quests" is a UI string only: the store, the worker protocol and
      // every sidecar still say `geoEvent`, which is why the selector below
      // is unchanged and only the visible text moved.
      //
      // The label is also one of two CONSTANTS now (F4a) rather than the whole
      // description, so a test asserting it no longer proves a search ran -- what
      // proves that is the marker on the map and the toast, both asserted
      // elsewhere in this file.
      await expect(button).toHaveText(/Show Quests/);
      const picker = page.locator("#geo-event-picker");
      await expect(picker).toBeHidden();

      await button.click();

      // THE PICKER IS ALREADY OPEN (F4f, DEC-U13) — that is the whole change.
      // It used to take a second press, which made the second press mean
      // something different from the first; the owner asked for the choice to be
      // visible immediately, so it opens alongside the search.
      await expect(picker).toBeVisible();

      // THE RESULT MOVED OFF THE BUTTON (F4a, 2026-08-19). It used to become the
      // description — which is exactly why it grew and shrank on every press —
      // and the outcome is now announced in the toast instead. So the terminal
      // state is asserted where it actually appears.
      //
      // Either outcome is a pass: a fixture with no qualifying ground genuinely
      // has no quest, and asserting "one was found" would make this test depend
      // on the fixture's heat rather than on the wiring.
      const toast = page.locator("#toast-root .toast");
      await expect(toast).toHaveText(/Quest at|No quest nearby/, {
        timeout: 30_000,
      });

      // CAPTURED THE MOMENT IT IS KNOWN PRESENT, NOT RE-READ LATER (2026-08-24).
      // The shared toast REMOVES ITSELF from the DOM DEFAULT_TOAST_LINGER_MS
      // (6 s) after `show()`. Every read below used to happen after the two
      // button assertions, and on a loaded machine that lost the race in two
      // distinct ways:
      //
      //   - `textContent()` waited for an element that had already been
      //     removed, so it burned the whole 180 s test timeout — the observed
      //     failure, on a cascade run where this suite took 22.6 min against a
      //     16.5 min baseline;
      //   - `not.toContainText("geo-event failed")` passed VACUOUSLY once the
      //     toast was gone, because an absent element contains nothing. So the
      //     "and nothing failed" guarantee quietly stopped holding.
      //
      // The second is the worse of the two: a green assertion proving nothing.
      // One read, here, fixes both — and the linger is deliberately NOT widened,
      // since 6 s is the product's chosen lifetime and the test has no business
      // reshaping it.
      const announced = (await toast.textContent()) ?? "";

      await expect(button).toBeEnabled();
      // AND THE BUTTON WENT BACK TO ITS CONSTANT, which is the half that would
      // otherwise go unasserted: a button still reading "Finding…" after the
      // search settled is the async-feedback defect, and a button that grew again
      // is the reported one.
      await expect(button).toHaveText(/Show Quests/);

      // And nothing failed. ASSERTED ON THE CAPTURED STRING, for the reason
      // given above — watching the live locator could not fail once the toast
      // had lingered out. Watched on the toast rather than the status line:
      // errors stopped being written to `#status` when the old header's
      // self-expanding rule was retired (DEC-U10), so `geo-event failed` can
      // never appear there and this assertion held for a broken app too. Its
      // sibling in boot-and-shell.spec.js was repointed at the time; this one
      // was missed.
      expect(announced).not.toContain("geo-event failed");

      // If it found one, it is on the map. The winner carries a class of its own
      // so this cannot pass on a candidate marker.
      if (announced.includes("Quest at")) {
        // THE DISTANCE AND DIRECTION ARE THE POINT (F56), not decoration. The
        // winner is usually off-screen, so this string is the only feedback the
        // user gets; a label that lost them would look identical to a working
        // one on a map that happens to be showing nothing.
        // THE TILE COUNT IS GONE FROM THE SUCCESS PATH (F4e) and the distance
        // now lives in its own standing readout (F4a), so this asserts both
        // surfaces rather than one string:
        //
        // - the toast announces WHAT happened, once;
        // - the readout keeps saying WHERE, and re-reads as the user walks, which
        //   is F56's recorded win and the thing a constant label would otherwise
        //   have deleted.
        expect(announced).toMatch(
          /Quest at .+ · \d+(\.\d+)? (m|km) (N|NE|E|SE|S|SW|W|NW)$/,
        );
        expect(announced).not.toContain("searched");
        await expect(page.locator("#quest-readout")).toHaveText(
          /\d+(\.\d+)? (m|km) (N|NE|E|SE|S|SW|W|NW)/,
        );

        // VISIBLE, NOT MERELY PRESENT — AND THAT IS THE PAN'S TEST (F4c,
        // DEC-U12, 2026-08-19).
        //
        // This used to assert PRESENCE only, with a comment explaining that an
        // event tile is ~900 m across against a viewport showing a couple of
        // hundred metres, so the winner is very often outside it and Leaflet
        // renders an off-screen path as `d="M0 0"` — which reads as hidden.
        //
        // That reasoning was exactly what F56's label existed to compensate for,
        // and DEC-U12 removes the premise: the map now pans to the winner, so it
        // is ON SCREEN. Asserting visibility is therefore both stronger and the
        // only test the pan has — without it, deleting the `panTo` call leaves
        // the whole suite green.
        await expect(page.locator("#map .geo-winner")).not.toHaveCount(0);

        // THE WINNER IS AT THE VIEWPORT CENTRE, WHICH IS THE PAN (F4c, DEC-U12).
        //
        // `toBeVisible()` was tried first and is NOT a test of the pan: with the
        // `panTo` call deleted the seeded winner still happened to be on screen,
        // so the assertion passed against the mutant. Centring is the thing
        // `panTo` actually does, so it is the thing to assert.
        //
        // This also replaces an older comment claiming the winner is "very often
        // outside the viewport" and that asserting visibility would make the test
        // depend on where the candidate landed. That was true, and DEC-U12
        // removed the premise it rested on.
        // MEASURED UNTIL IT SETTLES, NOT ONCE — and the single read is what made
        // this test fail intermittently for two days.
        //
        // ⚠️ THE MECHANISM, finally measured rather than guessed at a third time.
        // Something resizes the map pane by ~42 px shortly after the marker is
        // drawn (the status line's own text changes as the search completes).
        // Leaflet's cached size is briefly stale, `map-view.ts`'s ResizeObserver
        // corrects it, and the correction lands WITHIN ONE FRAME. Provoked
        // directly: growing `#map` by 42 px and reading with **zero** wait gives
        // **21.172 px**; reading 16 ms later gives **0.172 px**. 21.172 is exactly
        // half the height delta plus the settled offset, and it is the
        // bit-identical value every failing run reported.
        //
        // So the app converges and the test did not wait for it. Under load the
        // sub-frame window widens until a single read lands inside it, which is
        // why this failed on a busy machine and passed on a quiet one — and why
        // two earlier investigations, both reasoning from one sample, concluded
        // "deterministic" and "stale cache" respectively. Neither survived.
        //
        // THE BOUND IS UNCHANGED AT 8 px. This waits for the state the bound
        // describes; it does not widen the bound to admit a state the app is
        // leaving. A genuine regression — the 61 px one this replaced — never
        // settles, so the poll times out and fails exactly as before.
        let lastAxes = { dx: 0, dy: 0 };
        const offsetNow = async () => {
          const winnerBox = await page
            .locator("#map .geo-winner")
            .first()
            .boundingBox();
          const mapBox = await page.locator("#map").boundingBox();
          if (winnerBox === null || mapBox === null)
            throw new Error("no boxes");
          // Kept per-axis: the stuck values seen so far (21.17 locally, 30.22
          // on CI) are consistent with HALF a #map height delta on one or both
          // axes, and the hypot alone cannot tell those apart.
          lastAxes = {
            dx:
              winnerBox.x + winnerBox.width / 2 - (mapBox.x + mapBox.width / 2),
            dy:
              winnerBox.y +
              winnerBox.height / 2 -
              (mapBox.y + mapBox.height / 2),
          };
          return Math.hypot(lastAxes.dx, lastAxes.dy);
        };

        // 8 px, DERIVED: the settled offset measures 0.2 px, so this is 40x the
        // real value and still catches anything that moves the target off centre.
        //
        // IT USED TO BE 80, justified by a comment saying a marker's anchor is
        // its tip rather than its centre. That is false for THIS marker —
        // `map-view.ts` sets `iconAnchor: [QUEST_MARKER_PX / 2, ...]` and says
        // why — and the slack it bought hid a real defect for as long as it
        // existed: Leaflet's cached container size was ~122 px too tall, so
        // every `setView` landed its target 61 px below the visible centre. The
        // old bound passed at 61.2 locally and failed at 86.5 on CI, which is
        // the only reason anyone looked.
        //
        // So a wider bound here would not have been a tolerance — it would
        // have been the defect's hiding place. ON TIMEOUT, ATTACH THE
        // FORENSICS. The stuck-offset failure has burned two investigations
        // that reasoned from the offset alone; this captures what
        // discriminates the surviving theories in the SAME failing run: did
        // map-view's ResizeObserver fire (count + when), what container sizes
        // it saw, and whether Leaflet's cached size still disagrees with the
        // real container at timeout — plus the per-axis offset, since
        // one-axis vs both-axes stuck values differ between the local and CI
        // failures.
        try {
          await expect.poll(offsetNow, { timeout: 15_000 }).toBeLessThan(8);
        } catch (error) {
          const forensics = await page.evaluate(() => {
            const d = globalThis.__osmDemoMapDiagnostics;
            if (d === undefined) return "no diagnostics hook";
            return {
              resize: d.resize,
              leafletSize: d.leafletSize(),
              containerSize: d.containerSize(),
            };
          });
          throw new Error(
            `geo-winner never settled: last per-axis offset ${JSON.stringify(
              lastAxes,
            )}, map diagnostics ${JSON.stringify(forensics)}`,
            { cause: error },
          );
        }
        await expect(page.locator("#map .geo-candidate")).not.toHaveCount(0);
      }

      // Pre-filled from the event on the map, so the common edit is "later", not
      // "type a whole date".
      await expect(page.locator("#geo-event-date")).not.toHaveValue("");
      await expect(page.locator("#geo-event-time")).not.toHaveValue("");

      // FAILS RATHER THAN SKIPS (owner decision 2026-08-17). This used to be
      // `test.skip(drawn === 0, "fixture yielded no event to clear")`, which read
      // like a data problem and is actually a CLOCK one: the geo-event is a pure
      // function of tile and quarter-hour, so whether this test executes at all
      // depended on which quarter-hour the suite happened to run in. Three runs of
      // the same commit reported 56, 56 and 54-passed-2-skipped — and every one of
      // them looked green. A test that cannot run is a defect, not a pass.
      const drawn = await page.locator("#map .geo-winner").count();
      expect(
        drawn,
        "no geo-event was drawn for the fixture tile in the CURRENT quarter-hour, " +
          "so this test cannot exercise clearing one. The event is a pure function " +
          "of tile and quarter-hour; the fix is to pin the clock or choose a " +
          "tile/instant known to yield one, not to skip.",
      ).toBeGreaterThan(0);

      await page.locator("#geo-event-clear").click();
      await expect(picker).toBeHidden();
      await expect(page.locator("#map .geo-winner")).toHaveCount(0);
      // THE READOUT is what is derived from that state now, so it is what goes
      // back with the markers (F4a). The button's label is a constant and would
      // read "Show Quests" whether or not the clear worked — asserting it here
      // would be an assertion that cannot fail.
      await expect(page.locator("#quest-readout")).toBeHidden();
    });

    await test.step("takes the markers down when the category changes", async () => {
      /**
       * WHY THIS TEST EXISTS (G2, DEC-G2). The reported defect, end to end: after
       * switching category the previous category's event markers were still on the
       * map, over the new category's cells. Nothing removed them, because they went
       * from the worker straight into a Leaflet layer without passing through the
       * store — so no action and no control could reach them.
       *
       * It is an e2e rather than a unit test because the unit tests can only prove
       * the state is cleared; that the LAYER goes with it is a claim about the
       * subscriber in `main.ts`, which has no other coverage.
       */

      // THE PREVIOUS STEP'S TOAST GOES FIRST. It lingers 6 s, and the toast
      // assertion below would otherwise match the old announcement before
      // this press's search has drawn anything.
      await expect(page.locator("#toast-root .toast")).toHaveCount(0, {
        timeout: 30_000,
      });

      const button = page.locator("#geo-event");
      await button.click();
      // The outcome is announced in the toast now, not on the button (F4a).
      await expect(page.locator("#toast-root .toast")).toHaveText(
        /Quest at|No quest nearby/,
        { timeout: 30_000 },
      );

      // Only meaningful if something was actually drawn — a fixture with no
      // qualifying ground has nothing to clear, and asserting on it would make
      // this pass for the wrong reason.
      //
      // FAILS RATHER THAN SKIPS, for the reason given at the sibling assertion
      // above: "nothing was drawn" is a wall-clock condition, and skipping on it
      // let this test silently stop covering anything in some quarter-hours while
      // the run still reported success.
      const drawn = await page.locator("#map .geo-winner").count();
      expect(
        drawn,
        "no geo-event was drawn for the fixture tile in the CURRENT quarter-hour, " +
          "so this test cannot exercise the markers coming down; pin the " +
          "clock or choose a tile/instant known to yield one, never skip.",
      ).toBeGreaterThan(0);

      const other = await page.evaluate(() => {
        const select = document.getElementById("category");
        const values = [...(select?.querySelectorAll("option") ?? [])].map(
          (option) => option.value,
        );
        return values.find((value) => value !== select?.value) ?? "";
      });
      test.skip(other === "", "rule table declares only one category");
      await page.locator("#category").selectOption(other);

      await expect(page.locator("#map .geo-winner")).toHaveCount(0);
      await expect(page.locator("#map .geo-candidate")).toHaveCount(0);
      // THE READOUT is derived from that state now, so it is what must go back
      // with them (F4a) — a readout still naming a distance to a quest that is no
      // longer drawn is the same disagreement in a different pane. The button's
      // label is a constant and would read "Show Quests" either way, so asserting
      // it here would be an assertion that cannot fail.
      await expect(page.locator("#quest-readout")).toBeHidden();
    });

    await test.step("keeps the map's own controls tappable, and stays small, once the picker is open", async () => {
      /**
       * WHY THIS TEST MATTERS (field report, 2026-08-23).
       *
       * "Behind it the DPS and AR buttons are not clickable anymore because this
       * quest box is on top of the AR button. I can't first click Show Quest and
       * then switch to AR mode because I just can't click the AR button."
       *
       * The picker shipped at `right: 0.5rem; bottom: 0.5rem; z-index: 1000` —
       * the exact corner `main.ts` moves the AR and locate buttons into at
       * runtime, and above them in z-order. With `max-width: calc(100% - 1rem)`
       * it also spanned the pane on a phone, so it covered the map as well as the
       * controls.
       *
       * A TRIAL CLICK rather than a box comparison, following the AR offer's own
       * guard: what matters is that the picker cannot SWALLOW a tap meant for the
       * control, and Playwright's actionability check states exactly that.
       * Overlap arithmetic would pass the moment the boxes merely touch.
       */

      // In the category the previous step switched to: the picker's place and
      // size do not depend on the category, and the toast this press writes
      // is either outcome ("Quest at" or "No quest nearby").
      //
      // FOCUS OFF THE CATEGORY SELECT, which the previous step left focused,
      // so the `?` press below reaches the hotkey handler.
      await page.locator("#category").blur();

      // AT 390 px, WHICH IS THE WHOLE POINT — the report is a phone one. On a
      // desktop split the picker has room to the left of the controls and every
      // assertion below holds whatever the width rule is.
      await page.setViewportSize({ width: 390, height: 780 });

      // The hotkey list FIRST, before the picker can take focus into its input
      // (`isTyping` would swallow the press there). It shares the bottom-left
      // corner with the picker, and the non-overlap claim below is asserted
      // rather than assumed.
      await page.keyboard.press("?");
      await expect(page.locator("#hotkey-help")).toBeVisible();

      // THE TOAST IS MEASURED BY THE PAGE, as it appears. It lingers 6 s, and the
      // search refresh that follows it keeps the main thread busy long enough
      // that a box read over the protocol can arrive after the toast is gone:
      // measured shown at 17.9 s, gone at 25.8 s, and `boundingBox()` answering
      // only at 25.8 s. So the page records the last laid-out box it showed, and
      // the assertion below reads that record instead of racing the linger.
      await page.evaluate(() => {
        const root = document.getElementById("toast-root");
        if (root === null) throw new Error("no toast root");
        const record = () => {
          const toast = root.querySelector(".toast");
          if (!(toast instanceof HTMLElement) || toast.textContent === "")
            return;
          const r = toast.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) return;
          if (getComputedStyle(toast).visibility === "hidden") return;
          /** @type {any} */ (window).__e2eToastBox = {
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
          };
        };
        new MutationObserver(record).observe(root, {
          childList: true,
          subtree: true,
          characterData: true,
        });
      });

      await page.locator("#geo-event").click();
      await expect(page.locator("#geo-event-picker")).toBeVisible();

      // THE PICKER MUST NOT COVER THE CONTROLS AT ALL — geometry, not a tap.
      //
      // ⚠️ A TRIAL CLICK WAS THE FIRST INSTRUMENT HERE AND IT PASSED ON A BROKEN
      // LAYOUT. Measured at 390 px, the picker's box was x 8→382, y 697→772 and
      // the AR button's x 346→378, y 712→744 — the control ENTIRELY inside the
      // overlay — and Playwright still found it actionable, because Leaflet's
      // control happens to win the hit test in desktop Chromium. The field
      // report says it does not win on a real phone.
      //
      // So tap-through is a z-order coincidence and cannot be the assertion. The
      // precedent guard on `#ar-offer` makes the opposite choice deliberately,
      // for the opposite reason: that overlay legitimately overlaps these
      // controls on a desktop split, so only the tap can be asserted. This one
      // must simply not be there.
      const overlaps = (a, b) =>
        a.x < b.x + b.width &&
        b.x < a.x + a.width &&
        a.y < b.y + b.height &&
        b.y < a.y + a.height;

      const arBox = await page.locator("#enter-ar").boundingBox();
      const locateBox = await page.locator(".locate-button").boundingBox();
      const pickerBox = await page.locator("#geo-event-picker").boundingBox();
      if (arBox === null || locateBox === null || pickerBox === null) {
        throw new Error("no boxes");
      }

      // Both, because the report named both and they share a stack — a fix that
      // clears one by moving up a row leaves the other underneath.
      expect(overlaps(pickerBox, arBox)).toBe(false);
      expect(overlaps(pickerBox, locateBox)).toBe(false);

      // And the tap still has to land, which is the harm the user actually felt.
      await page.locator("#enter-ar").click({ trial: true });
      await page.locator(".locate-button").click({ trial: true });

      // AND IT DOES NOT SPAN THE SCREEN. The tap is the harm; the width is the
      // complaint — "unnecessarily large … it fills the entire screen space".
      // Two thirds is deliberately loose: this pins that a bound EXISTS, not a
      // particular design, so a later re-layout does not fail here for being
      // different rather than for being wrong.
      expect(pickerBox.width).toBeLessThan(390 * 0.67);

      // AND IT DOES NOT COVER THE TOAST, which is the app's only 2D message
      // channel — and this very flow writes to it ("Quest at …" / "No quest
      // nearby"). The `#ar-offer` guard makes the same assertion for the same
      // reason: a message hidden under an overlay is one the user never sees.
      // ⚠️ WAITED FOR, AND THE FIRST VERSION DID NOT WAIT. It read the box a few
      // tens of milliseconds after the click, while the search that produces the
      // toast takes seconds — the sibling assertion in this file allows it 30 s.
      // So `boundingBox()` returned `null`, the `if` skipped the assertion
      // entirely, and the guard the fix was argued hardest for never ran. The
      // 6rem offset was measured against a toast this test never observed.
      // Caught by the PR #344 review.
      //
      // The wait is generous for the same reason the sibling's is: the search
      // hits a stubbed network but still crosses the worker boundary.
      // The box comes from the page-side record installed before the click: the
      // toast clears itself after `DEFAULT_TOAST_LINGER_MS` (6 s), so a box read
      // afterwards is `null` again and the assertion would go quiet the same way.
      await expect
        .poll(
          () =>
            page.evaluate(
              () => /** @type {any} */ (window).__e2eToastBox ?? null,
            ),
          {
            timeout: 30_000,
          },
        )
        .not.toBeNull();
      const toastBox = await page.evaluate(
        () => /** @type {any} */ (window).__e2eToastBox,
      );
      if (toastBox == null) throw new Error("no toast box");
      expect(overlaps(pickerBox, toastBox)).toBe(false);

      // AND IT DOES NOT COVER THE HOTKEY LIST — the third occupant of this
      // corner, and the one the picker's move dropped silently: the old
      // bottom-right position carried the invariant "sits opposite the hotkey
      // list so the two cannot cover each other", and the move re-argued the
      // toast band and Leaflet's controls but not this. The list is rendered
      // from `hotkeys.bindings()`, so EVERY future hotkey grows it by a row —
      // this assertion is what turns the CSS offset from a measurement into a
      // maintained claim. Caught by the PR #345 review.
      const helpBox = await page.locator("#hotkey-help").boundingBox();
      if (helpBox === null) throw new Error("no hotkey-help box");
      expect(overlaps(pickerBox, helpBox)).toBe(false);
    });
  });
});

test.describe("the cell layer toggle", () => {
  test("builds the 3D grid again on heights that came during the houses' build", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS. The grid stands on the ground of the moment it is
    // built, and it is built when the areas come. Better heights can come with
    // the houses, seconds later: the city and the areas move to them, and a
    // grid left behind hangs over the ground or lies under it until the next
    // tap. The new heights are put into the worker's reply here, so that they
    // come in the middle of a build every time.
    await page.addInitScript(() => {
      const w = /** @type {any} */ (window);
      /** @type {{ raise: boolean, field?: any, raised: number, gridsSince: number }} */
      const state = { raise: false, raised: 0, gridsSince: 0 };
      w.__late = state;
      const stepped = new Set();
      const Real = window.Worker;
      // @ts-expect-error - deliberately replacing the constructor.
      window.Worker = class extends Real {
        constructor(url, options) {
          super(url, options);
          // Ahead of the page's own listener, which gets the same object.
          this.addEventListener("message", ({ data }) => {
            if (data.step?.snapshot !== undefined) stepped.add(data.id);
            if (data.value?.field !== undefined) state.field = data.value.field;
            // The reply of a pass whose areas have come: the houses.
            if (!stepped.has(data.id) || data.value?.city === undefined) return;
            state.gridsSince = 0;
            if (!state.raise) return;
            state.raised += 1;
            data.value.city.heights = {
              version: 1e6 + state.raised,
              field: {
                ...state.field,
                heights: state.field.heights.map((h) => h + 40),
              },
            };
          });
        }

        postMessage(message, transfer) {
          if (message?.kind === "cellMesh") state.gridsSince += 1;
          super.postMessage(message, transfer);
        }
      };
    });
    /** @param {boolean} raise */
    const arm = (raise) =>
      page.evaluate((on) => {
        /** @type {any} */ (window).__late.raise = on;
      }, raise);
    const late = () =>
      page.evaluate(() => {
        const { raised, gridsSince } = /** @type {any} */ (window).__late;
        return { raised, gridsSince };
      });

    await stubNetwork(page);
    await page.goto(AT_FIXTURE);
    await waitForRefresh(page);
    await enableCellLayer(page);
    // The same ground: the grid built with the areas is still right.
    expect(await late()).toEqual({ raised: 0, gridsSince: 0 });

    await arm(true);
    const category = page.locator("#category");
    const other = await category
      .locator("option:not(:checked)")
      .first()
      .getAttribute("value");
    await category.selectOption(other);
    // The houses come with the widest ring, the fifth pass: over ten seconds
    // on a slow machine that draws without a graphics card.
    await expect
      .poll(async () => (await late()).raised, { timeout: 60_000 })
      .toBeGreaterThan(0);
    await expect
      .poll(async () => (await late()).gridsSince, REPAINT)
      .toBeGreaterThan(0);
  });

  /**
   * WHY THIS TEST EXISTS (F58).
   *
   * Round 10 stage B made switching the cell layer ON asynchronous: the snapshot
   * omits the array while the layer is off, so the toggle triggers a refresh
   * rather than a redraw. The round-10 summary ESTIMATED that this stays under
   * the "few hundred milliseconds" at which the root `CLAUDE.md` requires an
   * in-progress state, and flagged the estimate as an estimate.
   *
   * MEASURED AT ~1880 ms with the tiles already held — about 5x over. So the
   * switch needs a transitional state, and this asserts it is reached rather
   * than asserting a latency bound, which would be a machine-speed test.
   *
   * The rule the removed `setAvailable` left behind applies: DISABLED, never
   * hidden, stored value untouched. A control that disappears reads as a bug,
   * and one whose value is silently reset loses the choice just made.
   */
  test("hides 'below threshold' while the cell layer is off, and shows an in-progress state while the cells are fetched", async ({
    page,
  }) => {
    // WHY THIS TEST EXISTS, and it is not tidiness: the bug it catches shipped.
    //
    // DEC-U9 hides this checkbox while `cells` is off, because it has nothing
    // to be below the threshold OF. The first implementation painted it only
    // from the layers SUBSCRIBER — and `subscribe` fires on CHANGE, never on
    // registration. `cells` is off in DEFAULT_LAYERS, so the one state the
    // decision exists to cover was the one state never painted, and the
    // checkbox was visible on every fresh load.
    //
    // THE FIRST ASSERTION IS THE WHOLE POINT. A test that only toggled the
    // layer and back would have passed against the broken build, because every
    // path it exercised went through the subscriber.
    await stubNetwork(page);
    await page.goto(AT_FIXTURE);
    await waitForRefresh(page);

    // Judged with its drawer section OPEN: the drawer starts closed, so the
    // switch is out of sight either way, and only an open section shows
    // whether the layer hides it.
    const showBelow = page.locator("#show-below-label");
    await setting(page, "#show-below", () => expect(showBelow).toBeHidden());

    const toggle = page.locator("#layer-cells");
    const row = page.locator("label.layer-toggle", { has: toggle });

    // OBSERVED, NOT POLLED. The busy state is transient — on a warm fixture it
    // can close in a few milliseconds — and a poll interval wide enough to be
    // cheap is wide enough to miss it entirely. That is the same reasoning
    // `recordStatus` gives for watching `#status` with a MutationObserver, and
    // the same technique.
    //
    // Two sequential `expect`s were the first attempt and were worse than
    // wrong: they sampled two different instants, so the class check passed and
    // the disabled check then failed against a state that had already cleared.
    const observed = await page.evaluate(() => {
      const input = document.getElementById("layer-cells");
      const label = input?.closest("label");
      if (label === null || label === undefined) return Promise.resolve(null);
      /** @type {{busy: boolean, disabled: boolean}[]} */
      const seen = [];
      const sample = () => {
        seen.push({
          busy: label.classList.contains("layer-busy"),
          disabled: input instanceof HTMLInputElement ? input.disabled : false,
        });
      };
      const observer = new MutationObserver(sample);
      observer.observe(label, { attributes: true, subtree: true });
      const w = /** @type {Record<string, unknown>} */ (window);
      w["__busySamples"] = seen;
      w["__stopBusy"] = () => {
        observer.disconnect();
        return seen;
      };
      return Promise.resolve(true);
    });
    expect(observed).toBe(true);

    await toggle.check();

    // AND LEFT: the terminal state is the switch usable again, with the choice
    // preserved — not reset, which is the half a naive implementation loses.
    await expect(row).not.toHaveClass(/layer-busy/, { timeout: 30000 });
    await expect(toggle).toBeEnabled();
    await expect(toggle).toBeChecked();
    await expect(page.locator("#map path.affordance-cell")).not.toHaveCount(0);

    // AND THE TRANSITIONAL STATE WAS ACTUALLY REACHED. Read only now, because
    // the observer had to outlive the whole operation — this is the assertion
    // the two racing `expect`s were trying and failing to make.
    const samples = await page.evaluate(() => {
      const w = /** @type {Record<string, unknown>} */ (window);
      const stop = w["__stopBusy"];
      return typeof stop === "function"
        ? /** @type {() => {busy: boolean, disabled: boolean}[]} */ (stop)()
        : [];
    });
    expect(
      samples.some((sample) => sample.busy && sample.disabled),
      "never saw the row busy AND the input disabled at the same moment",
    ).toBe(true);

    // THE CHECKBOX FOLLOWS THE LAYER, in both directions, seen in its open
    // drawer section (the bar's `cells` switch stays on top of the drawer).
    await setting(page, "#show-below", async () => {
      await expect(showBelow).toBeVisible();
      await page.locator("#layer-cells").uncheck();
      await expect(showBelow).toBeHidden();
    });
  });

  test("leaves the switch usable when the refresh fails, and draws no cell", async ({
    page,
  }) => {
    // THE FAILURE PATH, which `CLAUDE.md` requires alongside the success one.
    // A busy state that only clears on success strands the control forever, and
    // that is exactly the shape a `.then()` instead of a `.finally()` produces.
    // EVERY TILE REFUSED, from the start. `fetchFailed` then CLEARS the
    // snapshot, so the toggle sees nothing held, asks for a refresh, and that
    // refresh fails too -- which is the state the busy flag has to survive.
    //
    // (Written first as a `page.evaluate` calling a `__failWorker` hook that does
    // not exist, so the evaluate was a no-op and the test silently re-ran the
    // success path. An unfailable test, in the file where this round has been
    // cataloguing unfailable tests.)
    await stubNetwork(page, { overpassStatus: 400 });
    await page.goto(AT_FIXTURE);
    await waitForRefresh(page);
    await expect(page.locator("#status")).toContainText(/unavailable|Failed/);

    const toggle = page.locator("#layer-cells");
    const row = page.locator("label.layer-toggle", { has: toggle });

    // INSTALLED BEFORE THE CLICK. The busy window opens and closes inside the
    // operation, so an observer attached afterwards sees nothing and reports
    // "never busy" — which is what happened on the first attempt at this, for
    // the third time in this file.
    const seenBusy = await page.evaluate(() => {
      const input = document.getElementById("layer-cells");
      const label = input?.closest("label");
      if (label === null || label === undefined) return false;
      /** @type {boolean[]} */
      const seen = [];
      const observer = new MutationObserver(() => {
        seen.push(label.classList.contains("layer-busy"));
      });
      observer.observe(label, { attributes: true, subtree: true });
      const w = /** @type {Record<string, unknown>} */ (window);
      w["__stopFailBusy"] = () => {
        observer.disconnect();
        return seen;
      };
      return true;
    });
    expect(seenBusy).toBe(true);

    await toggle.check();

    // However it settles, the control comes back — AND WAS BUSY IN BETWEEN.
    //
    // `not.toHaveClass` alone cannot tell "cleared" from "never applied": it
    // succeeds on its first sample, so the assertion passed with
    // `withLayerBusy` deleted from `main.ts` entirely. The rewrite that fixed
    // the no-op `__failWorker` hook replaced an unfailable MECHANISM and kept an
    // unfailable ASSERTION, which is the same defect one level down.
    //
    // So the observer from the success test is installed here too, and the
    // busy state has to have been REACHED before it is allowed to be gone.
    await expect(row).not.toHaveClass(/layer-busy/, { timeout: 30000 });
    await expect(toggle).toBeEnabled();

    const failSamples = await page.evaluate(() => {
      const w = /** @type {Record<string, unknown>} */ (window);
      const stop = w["__stopFailBusy"];
      return typeof stop === "function"
        ? /** @type {() => boolean[]} */ (stop)()
        : [];
    });
    expect(
      failSamples.some((busy) => busy),
      "the switch never entered the busy state, so 'not busy' proves nothing",
    ).toBe(true);

    await test.step("a failed fetch is reported, not silently blank", async () => {
      // A blank map with no message looks exactly like "there is no data at
      // this location" - the reading that would send someone debugging the
      // wrong layer. The status line is asserted above, right after the boot.
      //
      // And the converse: a map still drawing cells while the status line
      // says the refresh failed. With every tile refused there is nothing to
      // draw, so the grid must be empty although the layer is switched on.
      await expect(page.locator("#map path.affordance-cell")).toHaveCount(0);
    });

    // NOTE ON WHAT THIS STILL DOES NOT COVER. `refresh()` does not reject here:
    // `update` collects refused tiles into `missingTiles` rather than throwing,
    // so an HTTP 400 is a SUCCESSFUL, empty refresh (`refresh-cycle.ts.md` says
    // so). The `finally`-versus-`then` distinction is unreachable from a browser
    // and is unit-tested on `withLayerBusy` instead.
  });

  test("a site pick that fetches nothing takes both loading channels down when its refresh ends", async ({
    page,
  }) => {
    // THE OUTCOME WHERE A STUCK INDICATOR WOULD HURT MOST: the user waited, and
    // got nothing. An indicator left running would say the app is still trying
    // when it has stopped.
    //
    // WHAT THIS TEST LEARNED THE HARD WAY, twice.
    //
    // Its first draft expected an ERROR TOAST, on the assumption that a failed
    // query fails the refresh. It does not: the pipeline tolerates a tile it
    // could not fetch, publishes what it has, and reports the shortfall in the
    // status line. So the honest assertion is that the refresh ENDS and both
    // channels clear, not that an error appears.
    //
    // Its second form gave the status dot 8 s from the toast going down. But the
    // toast goes down on the FIRST ring and the dot only when the LAST of five
    // has published (`setRefreshBusy` in `main.ts`), and on a loaded CI runner
    // each empty ring took about 2 s, almost all of it the reply waiting for the
    // page's busy main thread. Four rings in an 8 s budget failed every retry
    // on some runs and passed on others: a measurement of the machine, not of
    // the indicator. So the dot is now judged against the end of the refresh as
    // the app states it (the last ring drops `widening…`), never against a
    // clock, and the class must be gone at that point.
    //
    // A TEST OF ITS OWN, not a step of the toggle failure test: it needs none of
    // that test's setup, and a retry no longer re-runs the toggle scenario.
    //
    // 400 rather than 503 deliberately (see `fixtures.js`): a non-retryable
    // status escapes the retry loop at once, so each ring's fetch costs no
    // exponential backoff.
    const AFTER_ANNOUNCE = { timeout: 8_000 };
    // The status line once the LAST ring has published: a cell count and no
    // `widening…` marker. The fetching message carries no count, so this cannot
    // match while a refresh is still running.
    const FINAL_RING = /^(?![\s\S]*widening)[\s\S]*\b\d+ cells\b/;
    const counts = await stubNetwork(page, { overpassStatus: 400 });
    await page.goto(AT_FIXTURE);
    await waitForRefresh(page);

    const status = page.locator("#status");
    const overlay = page.locator("#loading-overlay");
    counts.holdOverpass();
    await page.selectOption("#site", "porto-ribeira");

    // BOTH CHANNELS UP while the query is held, so "down" below means cleared
    // rather than never set. The hold is what makes this deterministic: the
    // refresh cannot pass its fetch, let alone its last ring.
    await expect(overlay).toBeVisible(AFTER_ANNOUNCE);
    await expect(status).toHaveClass(/is-loading/);
    await expect(status).not.toHaveText(FINAL_RING);

    counts.releaseOverpass();

    await expect(overlay).toBeHidden(AFTER_ANNOUNCE);
    // The refresh's own end, which `waitForRefresh` also waits on with this
    // limit. A refresh that never ends fails here, which is a stuck indicator
    // too.
    await expect(status).toHaveText(FINAL_RING, { timeout: 30_000 });
    await expect(status).not.toHaveClass(/is-loading/, AFTER_ANNOUNCE);
  });
});
