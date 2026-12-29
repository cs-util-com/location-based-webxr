// @ts-check
/**
 * What goes over the wire and what does not: the OPFS tile cache, the rule
 * table cache, the background ring prefetch, and the two request paths that
 * must not block or corrupt each other.
 *
 * Split out of the single 4 486-line `osm-demo.spec.js` so the suite's shape
 * and its growth are visible; `fixtures.js` carries the shared setup and the
 * reasoning for why the whole suite is offline.
 */

import { test, expect } from "./e2e-test.js";

import {
  AT_FIXTURE,
  recordStatus,
  recordToasts,
  holdWorkerCalls,
  recordWorkerTraffic,
  stubNetwork,
  waitForRefresh,
  workerClock,
  enableCellLayer,
  REPAINT,
  setting,
} from "./fixtures.js";

test.describe("the static tile host switch", () => {
  // Why this test matters: the demo asks the static tile host before the
  // Overpass race (asserted on the prefetch test's boot below); with the
  // read-only `tiles=off` knob the host is never asked at all.
  // Its own test rather than a second page: each test has a fresh context, so
  // its OPFS cache is empty and every tile really goes to a source.
  test("tiles=off never asks the static tile host", async ({ page }) => {
    const counts = await stubNetwork(page);
    await page.goto(`${AT_FIXTURE}&tiles=off`);
    await waitForRefresh(page);
    expect(counts.staticTiles).toBe(0);
    expect(counts.overpassQuery).toBeGreaterThan(0);
  });
});

/**
 * W2 / finding R3-5 — "the 3D scene sometimes resets".
 *
 * It never was a reset. A newer click or category change aborts the run in
 * flight, the RPC rejects, and the cycle reported that as a DATA failure —
 * which clears the snapshot and the selection by design, blanking both views
 * and closing the details panel. With three progressive rings over a 2.8 km
 * mesh build, the window in which to be superseded is most of every click.
 */
test.describe("a superseded refresh", () => {
  /**
   * A category value that is not the current one.
   *
   * BY VALUE, never by index: the picker is populated from the rule table and
   * the demo then selects its default explicitly. A test that switched to
   * index 1 and "back" to index 0 silently ended on a third category — which is
   * exactly how the camera assertion below first failed, at 43 % of pixels
   * changed, for a reason that had nothing to do with the camera.
   *
   * The default happens to be option 0 today (`battleArea` is the sheet's first
   * column, DEC-G3) — which is precisely why by-index would now look correct
   * and break again the next time the sheet is reordered.
   */
  const otherCategory = async (page, current) => {
    const values = await page
      .locator("#category option")
      .evaluateAll((nodes) =>
        nodes.map((node) => /** @type {HTMLOptionElement} */ (node).value),
      );
    const other = values.find((value) => value !== current);
    if (other === undefined) throw new Error("only one category in the picker");
    return other;
  };

  test("reports no failure, blanks nothing, and keeps the panel and camera", async ({
    page,
  }) => {
    await stubNetwork(page);
    // `damping=off`: the drag below then costs its own frames, not an eased
    // tail of software-rendered repaints. The pan's total is the same either
    // way; the app keeps its damping by default.
    await page.goto(`${AT_FIXTURE}&damping=off`);
    await waitForRefresh(page);
    // CELLS ON: they start OFF since DEC-R7b-6, and the grid is what this test
    // watches for blanking. With the layer off it would compare zero against
    // zero and pass for the wrong reason once the assertion below was relaxed.
    //
    // Through the helper because the cells now ARRIVE ASYNCHRONOUSLY (round 10,
    // stage B): the array is not sent while the layer is off, so switching it on
    // is a refresh rather than a redraw.
    await enableCellLayer(page);

    // TWO INVARIANTS ON ONE SUPERSEDE, because both are about what it must NOT
    // touch. The selection half is `fetchFailed` clearing `selectedCell`: the
    // panel dismissing itself while it is being read. The camera half: a reset
    // must not start happening unnoticed.
    //
    // Move the camera off its default pose first, or "the camera did not move"
    // is satisfied by a camera that was reset TO the pose it was already in.
    /** The camera as the app reports it, once it has stopped changing. */
    const settledCamera = async () => {
      const read = () => {
        const params = new URL(page.url()).searchParams;
        return ["clat", "clng", "cdist"].map((k) => params.get(k)).join(",");
      };
      let previous = "";
      let stable = 0;
      await expect
        .poll(
          () => {
            const current = read();
            stable = current === previous ? stable + 1 : 0;
            previous = current;
            return current.includes(",,") || current.startsWith(",")
              ? 0
              : stable;
          },
          { timeout: 30000, intervals: [500] },
        )
        .toBeGreaterThanOrEqual(3);
      return previous;
    };
    const canvas = page.locator("#scene canvas");
    const box = await canvas.boundingBox();
    if (box === null) throw new Error("no canvas box");
    const drag = async () => {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      // ONE move: each move costs several frames on a software-rendered
      // runner, and the pan covers the same 200 px however many moves lead
      // there.
      await page.mouse.move(
        box.x + box.width / 2 - 200,
        box.y + box.height / 2,
      );
      await page.mouse.up();
    };
    // Twice: the URL holds no camera until the first change, and the second
    // drag is the one measured below.
    await drag();
    const cameraStart = await settledCamera();
    await drag();

    const cells = page.locator("#map path.affordance-cell");
    await cells.first().click();
    await expect(page.locator("#details")).toBeVisible();
    expect(await cells.count()).toBeGreaterThan(0);
    const cameraBefore = await settledCamera();

    const statusHistory = await recordStatus(page);
    const toastHistory = await recordToasts(page);

    // TWO CHANGES IN QUICK SUCCESSION, with no wait between them: the second
    // supersedes the first while it is still in flight, which is the whole
    // input. A test that waited between them would exercise nothing.
    const picker = page.locator("#category");
    const started = await picker.inputValue();
    await picker.selectOption(await otherCategory(page, started));
    await picker.selectOption(started);
    await waitForRefresh(page);

    // Errors go to the toast, and `writeStatus` does not render the error phase
    // at all, so both channels are checked: watching only `#status` would be
    // green for a build that surfaced the superseded message loudly.
    const history = [...(await statusHistory()), ...(await toastHistory())];
    // ANCHORED TO THE MESSAGE, not to the bare word. `Failed: ` with the colon
    // is how `writeStatus` renders an error phase; every status line here
    // already contains "live fetch failed and no cache", which `main.ts` folds
    // in through `tableNote` whenever the suite blocks the live rule sheet.
    expect(history.join(" | ")).not.toMatch(/Failed: |superseded/i);

    // And the picture survived: the grid is still there, drawn for the category
    // the picker ended on.
    expect(await cells.count()).toBeGreaterThan(0);

    // A category change KEEPS the selection by design (`categoryChanged` in the
    // slice): "what does this same cell score for the other category?" is the
    // obvious next question. Only `fetchFailed` cleared it.
    await expect(page.locator("#details")).toBeVisible();

    // The URL's camera keys are the one machine-readable statement of the view;
    // every controls change writes them on a 400 ms throttle.
    //
    // THE DISTANCE IS EXACT, THE TARGET NEARLY. The view repaints on demand, so
    // with damping on (the app's default) the drag's damping is only finished
    // off by the refresh's own repaints, and the target creeps 0.00002-0.00005
    // degrees (about 4 m) in a passing run; this test boots with it off.
    // So the target is judged against the drag itself: the drag must be large
    // enough to see (about 60 m, 0.0005 degrees; under 0.0003 a reset could not
    // be told from the creep), and the target must stay nearer to where the
    // drag ended than half the drag. A reset to the pose before it is a whole
    // drag away. A partial reset of under half would pass.
    const cameraAfter = await settledCamera();
    const [latStart, lngStart] = cameraStart.split(",");
    const [latBefore, lngBefore, distanceBefore] = cameraBefore.split(",");
    const [latAfter, lngAfter, distanceAfter] = cameraAfter.split(",");
    const dragged = Math.hypot(
      Number(latBefore) - Number(latStart),
      Number(lngBefore) - Number(lngStart),
    );
    expect(dragged).toBeGreaterThan(3e-4);
    expect(distanceAfter).toBe(distanceBefore);
    expect(
      Math.hypot(
        Number(latAfter) - Number(latBefore),
        Number(lngAfter) - Number(lngBefore),
      ),
    ).toBeLessThan(dragged / 2);
  });
});

/**
 * W3 / finding R3-3 — the refresh no longer waits for the DEM grid.
 *
 * ORDERING, NOT A WALL CLOCK. An e2e that asserts a duration measures the
 * machine, and this suite has a scar from exactly that. What is behavioural is
 * that the cells arrive while the terrain is still loading — which is only
 * possible if the two run concurrently.
 */
test.describe("the terrain load and the refresh", () => {
  test("run concurrently — Overpass is queried while the DEM is still out", async ({
    page,
  }) => {
    // WHAT THIS DOES *NOT* ASSERT, and why. The cells still cannot appear before
    // the terrain: the mesh build genuinely needs the field, so the worker holds
    // it at the gate. What W3 changed is everything BEFORE the mesh — the fetch
    // and the scoring — which used to be queued behind the whole DEM round trip
    // by `loadTerrain(p).finally(() => refresh())`.
    //
    // So the observable is the Overpass request: it is issued while the DEM is
    // still outstanding. Held rather than delayed, so this is an ordering
    // assertion with no timer in it.
    const counts = await stubNetwork(page, { holdTerrain: true });
    await page.goto(AT_FIXTURE);

    // The DEM cannot have answered — nothing has released it — so a query here
    // proves the two are in flight together.
    //
    // GIVEN THE REPAINT BUDGET RATHER THAN Playwright's default 5 s. The
    // ordering claim is unchanged; what changed is how long the page takes to
    // GET to its first Overpass call: the slope shader on the default ground,
    // and headless Chromium compiles and rasterises on the CPU — so under
    // three-worker contention the boot no longer fits in five seconds. It
    // passes standalone in 22 s. Raising a *timeout* is safe here in a way that
    // raising a *threshold* would not be: the assertion is "greater than zero",
    // so a longer wait cannot make a wrong answer look right.
    await expect.poll(() => counts.overpassQuery, REPAINT).toBeGreaterThan(0);

    counts.releaseTerrain();
    await waitForRefresh(page);
    await expect(page.locator("#status")).toContainText(/terrain ±/);
  });
});

/**
 * W8 / DEC-R2-6 — the ring is pulled in the background, one tile at a time.
 *
 * THE COST IS ACCEPTED WITH THE NUMBER STATED: 170–400 MB per move against
 * donated Overpass infrastructure. Throttling spreads that total over time; it
 * does not reduce it. So what these tests actually guard is the discipline —
 * that the user's own fetch is never queued behind a background one, and that a
 * prefetched tile is genuinely reused rather than fetched twice.
 */
test.describe("the background ring prefetch and the rule table cache", () => {
  /** A minimal but real table: one rule, one category. */
  const CSV = ["id,Key,Value,walkable", "leisure_park,leisure,park,3"].join(
    "\n",
  );

  /** The same table after an edit in the sheet: one more category. */
  const EDITED_CSV = [
    "id,Key,Value,walkable,battleArea",
    "leisure_park,leisure,park,3,5",
  ].join("\n");

  // Why this test matters: every start waits for the sheet. The map cell the
  // user stands in is fetched meanwhile; asked for only afterwards, that wait
  // would come on top of the download.
  test("fetches the user's map cell while the rule sheet is still on its way", async ({
    page,
  }) => {
    let answer = () => {};
    const held = new Promise((resolve) => {
      answer = () => resolve(CSV);
    });
    const counts = await stubNetwork(page, { ruleSheetCsv: () => held });
    await page.goto(`${AT_FIXTURE}&ring=off`);
    await expect
      .poll(() => counts.overpassQuery, { timeout: 7000 })
      .toBeGreaterThan(0);
    await expect(page.locator("#status")).toContainText("rule table");
    answer();
    await waitForRefresh(page);
    await expect(page.locator("#status")).toContainText(/rules: live/);
  });

  test("asks the static tile host first, warms the neighbours, asks the sheet again and serves every tile from OPFS on a reload, and reuses the neighbours instead of refetching @pr", async ({
    page,
  }) => {
    // ONE BOOT, and here the sharing is more than a saving: the prefetch steps
    // assert on the SAME request counter, and the last one's claim — that moving
    // does not refetch what the ring already pulled — is only meaningful against
    // a ring the first step has just established. The reload is the cache's
    // own test too: a fresh context, so the first load really went to a
    // source, and the reload must go to none.
    // `ring=off` because the subject is the prefetch ALONE: a warmed tile that
    // is stored and not drawn. With the ring each warmed tile also refreshes
    // the page; that the ring adds no request is the neighbour ring's own
    // test below.
    let ruleSheetCsv = CSV;
    const counts = await stubNetwork(page, {
      ruleSheetCsv: () => ruleSheetCsv,
    });
    await page.goto(`${AT_FIXTURE}&ring=off`);
    await waitForRefresh(page);

    // First load: the live sheet, and the status line names the tier it used.
    await expect(page.locator("#status")).toContainText(/rules: live/);
    const fetchedOnce = counts.ruleSheet;
    expect(fetchedOnce).toBeGreaterThan(0);

    // Why this step matters: the demo asks the static tile host before the
    // Overpass race, and a refused host must cost no tile: the fixture aborts
    // every host request, so the scene still loads from the race.
    await test.step("asks the static tile host first and falls back to the race on its refusal", async () => {
      expect(counts.staticTiles).toBeGreaterThan(0);
      expect(counts.overpassQuery).toBeGreaterThan(0);
      // First: the very first tile request goes to the host, and the race
      // starts only after it.
      expect(counts.tileSourceOrder[0]).toBe("static");
    });

    await test.step("warms the neighbours, and never more than one at a time", async () => {
      // The user's own tile, plus the ring arriving behind it. The count is what
      // proves the ring is being pulled at all — the map looks identical either
      // way, which is the same reason the OPFS cache test counts requests.
      await expect
        .poll(() => counts.overpassQuery, { timeout: 30000 })
        .toBeGreaterThan(1);

      // AT MOST EIGHT REQUESTS for seven TILES - the one the user is in plus its
      // six neighbours (`fetchWorkingSet`). The split is the point: the user's
      // own tile is raced at two operators and costs TWO requests, while each
      // background neighbour is fetched speculatively and costs ONE. More than
      // that would mean the queue is following the ring of a ring, which is how
      // a background loader becomes a crawler.
      //
      // ⚠️ THE UNITS ARE REQUESTS, NOT TILES, and this number has moved twice
      // in one day - 7, then 14, now 8 - so read it rather than adjusting it.
      // Racing exists so a tile the USER is waiting for arrives at all:
      // measured 4 of 9 served inside the 45 s deadline without it against 7 of
      // 9 with it. It briefly applied to prefetches too, which is what this
      // test caught at 14. Nobody is waiting on a background warm - if it fails
      // the neighbour simply is not warm, and the user's later fetch is itself
      // raced - so `FetchTileOptions.speculative` exempts it, and the doubling
      // is back to where it buys something.
      expect(counts.overpassQuery).toBeLessThanOrEqual(8);
    });

    // Let the ring settle before the reload below ends it.
    //
    // WAIT FOR THE BACKGROUND PREFETCH TO GO QUIET FIRST, or the baseline is a
    // moving target. `prefetch.replace(...)` queues tile fetches AFTER the
    // visible work (W8), so queries keep arriving once `waitForRefresh` has
    // returned -- and any that land after this capture are counted against the
    // RELOAD, failing the test with "the cache missed" when the cache was fine.
    //
    // Seen under full-suite load; it passes 3/3 standalone, because the window
    // only opens when the machine is busy. Moving the capture later does NOT
    // fix it -- it was already immediately before the reload -- so the fix has
    // to be waiting for quiescence rather than picking a better moment.
    // THREE consecutive equal samples, not one. Two readings 500 ms apart are
    // equal whenever the prefetch merely PAUSES for longer than the interval,
    // which under full-suite load it does — so the first version of this
    // quiescence check declared victory mid-prefetch and the flake it was
    // written to remove came back and failed a gate. Same rule and same count as
    // `stashStableFrame` in `fixtures.js`, which settled this for frames first.
    await prefetchQuiet(counts);

    const queriesAfterFirst = counts.overpassQuery;
    expect(queriesAfterFirst).toBeGreaterThan(0);

    await test.step("a reload shows an edit of the sheet, and refetches no tile", async () => {
      // Why this step matters: whoever edits a cell and reloads must see the
      // effect. A stored table used to be served for 100 minutes without
      // asking, so this step once pinned that no request went out. The edit
      // adds a category, which the picker shows.
      ruleSheetCsv = EDITED_CSV;
      await page.reload();
      await waitForRefresh(page);

      await expect(page.locator("#status")).toContainText(/rules: live/);
      expect(counts.ruleSheet).toBeGreaterThan(fetchedOnce);
      await expect(
        page.locator('#category option[value="battleArea"]'),
      ).toHaveCount(1);

      // A res-7 tile is tens of megabytes; refetching it on every reload would
      // abuse donated infrastructure. The OPFS store is what stops that, and a
      // request count is the ONLY way to see it working — the map looks identical
      // either way.
      //
      // EXACTLY zero new queries, not 'at most one'. The earlier version counted
      // status probes and queries together and allowed a slack of 1, which also
      // passed when the cache was completely broken and the reload issued one
      // fresh query with no probe — the precise failure this test exists to catch.
      expect(counts.overpassQuery).toBe(queriesAfterFirst);
    });

    await test.step("a prefetched neighbour is reused, not fetched again", async () => {
      // The payoff, and the only way to see it is a request count. Without the
      // prefetch this click is an ~15–90 s fetch; with it, the tile is already in
      // OPFS and the click costs nothing on the wire.
      const spent = counts.overpassQuery;

      // Move far enough to need a different fetch tile — the fixture answers every
      // tile, so what is being asserted is the COUNT, not the content.
      await page.goto(`/?lat=${50.9231 + 0.02}&lng=${6.9445 + 0.02}&ring=off`);
      await waitForRefresh(page);

      // Some of the new ring will be fetched; what must NOT happen is a refetch of
      // a tile already in the store. Bounded by one fresh working set plus its
      // ring rather than by everything all over again.
      expect(counts.overpassQuery - spent).toBeLessThanOrEqual(7);
    });
  });
});

test.describe("the neighbour ring", () => {
  test("a plain link draws the six neighbour cells from the warmed tiles, fetches none twice, and answers the forests over them", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS. A link without a `ring` key draws the six cells
    // around the loaded one after it, from the tiles the background prefetch
    // pulls anyway. The pane's `data-ring` is the ring's settled state: `ready`
    // once every wanted cell is drawn or failed. The request bound is the
    // prefetch test's own: the ring must not add a fetch, so seven tiles
    // still cost at most eight requests. The forests are on so the forest
    // tiles over the ring cells are asked: none may still wait on one of the
    // seven cells (`data-ring-forests-waiting` 0) once the ring is drawn.
    // Tiles at the window's corners may wait on a cell outside the seven;
    // the window is a box and the seven cells are not, so those stay
    // pending and are not counted.
    // Each tile's answer has its own ids here, so every held ring cell adds
    // the park's 21 buildings again to the drawn city: the status line's
    // volume count must be the centre's 21 plus 21 per held cell. It is
    // read once, with no waiting: `ready` has to mean that every held cell is
    // drawn, and the cells are built one after the other, so a pane that only
    // followed the ring's state would be ready with some of them missing.
    const counts = await stubNetwork(page, { distinctIdsPerQuery: true });
    const traffic = await recordWorkerTraffic(page);
    await page.goto(`${AT_FIXTURE}&forests=on`);
    await waitForRefresh(page);
    const scene = page.locator("#scene");
    await expect(scene).toHaveAttribute("data-ring", "ready", {
      timeout: 60000,
    });
    // The fixture answers every tile, so every wanted cell is held, and at
    // least one is wanted: a ring that wanted none would be ready at once.
    await expect(scene).toHaveAttribute("data-ring-cells", /^([1-6])\/\1$/);
    const held = Number(
      /^(\d)/.exec((await scene.getAttribute("data-ring-cells")) ?? "")?.[1],
    );
    expect(await volumesIn(page.locator("#status"))).toBe(
      PARK_VOLUMES * (1 + held),
    );
    await expect(scene).toHaveAttribute("data-forests", "ready", {
      timeout: 60000,
    });
    await expect(scene).toHaveAttribute("data-ring-forests-waiting", "0");
    // THE WINDOW FOLLOWS THE RING, in its two uses. The volumes above stand
    // on the features alone: a window still cut to the centre's cell would
    // draw them and silently lose the ring's painted ground, its street
    // furniture and its pedestrian areas, and every forest tile out there
    // would be refused for good. The painted ground must span the whole 4.8 km
    // ground square, where the centre's cell is under 3 km across.
    const { widthM, heightM } = lastTint(await traffic());
    expect(widthM).toBeGreaterThan(4600);
    expect(heightM).toBeGreaterThan(4600);
    // And no forest tile well inside that square may end refused.
    const inside = (await lastForestAnswers(traffic)).filter(
      ({ key }) => offsetFromFixtureM(key) < 2000,
    );
    expect(inside.length).toBeGreaterThan(60);
    await expect
      .poll(
        async () =>
          (await lastForestAnswers(traffic)).filter(
            ({ key, status }) =>
              status === "outside-window" && offsetFromFixtureM(key) < 2000,
          ),
        REPAINT,
      )
      .toEqual([]);
    expect(counts.overpassQuery).toBeLessThanOrEqual(8);
  });

  test("ring=off draws the loaded cell alone, and the neighbours stay a warmed cache", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS. `ring=off` is the switch for comparisons: the
    // page must draw what one cell holds and nothing of the six around it,
    // while the prefetch still warms them. The volumes are read after the
    // prefetch went quiet, when a drawn neighbour would have shown.
    const counts = await stubNetwork(page, { distinctIdsPerQuery: true });
    const traffic = await recordWorkerTraffic(page);
    await page.goto(`${AT_FIXTURE}&ring=off`);
    await waitForRefresh(page);
    await expect.poll(() => counts.overpassQuery, REPAINT).toBeGreaterThan(2);
    await prefetchQuiet(counts);
    await waitForRefresh(page);
    expect(await volumesIn(page.locator("#status"))).toBe(PARK_VOLUMES);
    const scene = page.locator("#scene");
    expect(await scene.getAttribute("data-ring")).toBeNull();
    expect(await scene.getAttribute("data-ring-cells")).toBeNull();
    // The painted ground ends with the one cell, and no neighbour's arrival
    // reached the page.
    const messages = await traffic();
    expect(lastTint(messages).widthM).toBeLessThan(3500);
    expect(messages.filter(({ notice }) => notice === "ringChanged")).toEqual(
      [],
    );
  });

  test("a jump away from a neighbour still in flight costs no refresh for the place left behind", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS. A jump aborts the neighbour's request before
    // the user's own fetch starts, and the abort settles while that fetch
    // runs. The ring must have moved to the new place by then: a ring still
    // on the old one wants that cell, tells the page it changed, and the
    // page runs one more full refresh of a scene that did not change.
    const counts = await stubNetwork(page, { holdOtherTiles: true });
    const traffic = await recordWorkerTraffic(page);
    await page.goto(AT_FIXTURE);
    await waitForRefresh(page);
    // The centre's tile (raced at two operators), and one neighbour, held.
    await expect.poll(() => counts.overpassQuery, REPAINT).toBe(3);
    const before = (await traffic()).length;

    await page.selectOption("#site", "porto-ribeira");
    // The user's own fetch is out, so the dropped neighbour had its turn.
    await expect.poll(() => counts.overpassQuery, REPAINT).toBeGreaterThan(3);
    counts.releaseOverpass();
    const firstReply = async () =>
      (await traffic())
        .slice(before)
        .findIndex(
          ({ dir, kind, ok }) => dir === "in" && kind === "update" && ok,
        );
    await expect.poll(firstReply, { timeout: 60000 }).toBeGreaterThan(-1);
    const untilReply = (await traffic()).slice(
      before,
      before + (await firstReply()),
    );
    expect(untilReply.filter(({ notice }) => notice === "ringChanged")).toEqual(
      [],
    );
  });

  test("an arriving neighbour costs its own build and no refresh", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS. A neighbour cell adds geometry and changes no
    // score. A refresh for it would shrink the cells and regions to the first
    // radius and back, and building the drawn cells again with it made every
    // arrival dearer than the last. The neighbours are held until the boot's
    // own sequence is through, so everything later is the ring's.
    const counts = await stubNetwork(page, {
      holdOtherTiles: true,
      distinctIdsPerQuery: true,
    });
    const traffic = await recordWorkerTraffic(page);
    await page.goto(AT_FIXTURE);
    await waitForRefresh(page);
    await expect.poll(() => counts.overpassQuery, REPAINT).toBe(3);
    const booted = await traffic();
    expect(booted.filter(isRingNotice)).toEqual([]);

    counts.releaseOverpass();
    const scene = page.locator("#scene");
    await expect(scene).toHaveAttribute("data-ring", "ready", {
      timeout: 60000,
    });
    await expect(scene).toHaveAttribute("data-ring-cells", /^([1-6])\/\1$/);
    const since = (await traffic()).slice(booted.length);
    expect(since.filter(passAsked)).toEqual([]);
    const held = Number((await scene.getAttribute("data-ring-cells"))?.[0]);
    const built = since.flatMap(({ part }) => part ?? []);
    expect(built).toHaveLength(held);
    expect(new Set(built).size).toBe(held);
  });

  test("a build switch stays applying until the neighbours show the choice too", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS. The cells are rebuilt one after the other, the
    // user's own first. A switch that ended on that first one would say done
    // and unlock while the streets around still show the old choice. The
    // question for the next cell is held, so the page stands exactly there.
    await stubNetwork(page, { distinctIdsPerQuery: true });
    const worker = await holdWorkerCalls(page);
    const traffic = await recordWorkerTraffic(page);
    await page.goto(AT_FIXTURE);
    await waitForRefresh(page);
    await expect(page.locator("#scene")).toHaveAttribute("data-ring", "ready", {
      timeout: 60000,
    });

    const before = (await traffic()).length;
    await worker.hold("cityPart");
    const box = page.locator("#markings");
    const status = page.locator("#markings-status");
    await setting(page, "#markings", (c) => c.uncheck());
    await expect.poll(() => worker.held(), { timeout: 60000 }).toBe(1);
    // The own cell is drawn with the choice, and others are still owed.
    const own = (await traffic()).slice(before).filter(({ part }) => part);
    expect(own).toHaveLength(1);
    expect(own[0]?.owed).toBeGreaterThan(0);
    await expect(status).not.toHaveText("");
    await expect(box).toBeDisabled();

    await worker.release();
    await expect(status).toHaveText("", { timeout: 60000 });
    await expect(box).toBeEnabled();
    await expect(box).not.toBeChecked();
    expect((await traffic()).findLast(({ part }) => part)?.owed).toBe(0);
  });

  test("refused neighbours cost no build, release a waiting orbit, and are asked for again without a move", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS. A refused cell changes nothing drawn, so no cell
    // may be built again for it, and with ONE question however many refused.
    // Nor are the details near the camera: they came with the user's own cell,
    // and with every neighbour refused there is nothing to add to them.
    // The pane must say so and the orbit that waits for it must start. And a map server that refused under load is asked again later,
    // since a user who stays in place would otherwise look at a hole for
    // good. The first further try is due 30 s after the refusal. The refusals
    // are held until the boot's own sequence is through: during it, its next
    // pass would hide a pass they cost.
    test.setTimeout(150_000);
    const counts = await stubNetwork(page, {
      holdOtherTiles: true,
      refuseOtherTiles: true,
    });
    const traffic = await recordWorkerTraffic(page);
    await page.goto(`${AT_FIXTURE}&orbit=5`);
    await waitForRefresh(page);
    await expect.poll(() => counts.overpassQuery, REPAINT).toBe(3);
    const scene = page.locator("#scene");
    await expect(scene).toHaveAttribute("data-orbit", "waiting");
    const booted = (await traffic()).length;
    counts.releaseOverpass();
    await expect(scene).toHaveAttribute("data-ring", "ready", {
      timeout: 60000,
    });
    await expect(scene).toHaveAttribute("data-ring-cells", /^0\/[1-6]$/);
    await expect(scene).toHaveAttribute("data-orbit", /^(running|done)$/, {
      timeout: 60000,
    });
    const since = (await traffic()).slice(booted);
    expect(since.filter(isRingNotice).length).toBeGreaterThan(0);
    expect(since.filter(passAsked)).toEqual([]);
    const questions = since.filter(cellAsked);
    expect(questions).toHaveLength(1);
    // BY ITS QUESTION: the answer to the boot's last one can come late.
    const replies = since.filter(
      ({ dir, id }) => dir === "in" && id === questions[0]?.id,
    );
    expect(replies).toHaveLength(1);
    expect(replies[0]).toMatchObject({ owed: 0, details: false });
    // Without this, details that never come at all would pass as well.
    expect((await traffic()).filter(({ details }) => details)).toHaveLength(1);
    expect(replies[0]?.part).toBeUndefined();
    expect(replies[0]?.tint).toBeUndefined();

    const asked = counts.overpassQuery;
    await expect
      .poll(() => counts.overpassQuery, { timeout: 60000 })
      .toBeGreaterThan(asked);
  });
});

test.describe("the data saver", () => {
  test("draws the user's own cell once a refused one is asked for again, and asks for no neighbour", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS. The wait for a refused cell, its request in the
    // worker, the notice to the page and the page's refresh are each tested
    // alone, but only the running page shows that they are joined: with one of
    // them unwired, a user who stays in place looks at an empty city for good.
    // And a neighbour's download has no mark on the page at all, so with the
    // data saver on only the requests can show that none went out.
    await turnDataSaverOn(page);
    const counts = await stubNetwork(page, { refuseOverpass: true });
    // Held, so that the wait after the refusal starts on the test's clock.
    counts.holdOverpass();
    const clock = workerClock(page);
    await page.goto(AT_FIXTURE);
    await clock.ready;
    counts.releaseOverpass();
    await waitForRefresh(page);
    const status = page.locator("#status");
    await expect(status).toContainText("data saver on");
    await expect(status).toContainText("1 tile(s) unavailable");

    const wait = await firstWait(clock);
    const asked = counts.overpassQuery;
    counts.acceptOverpass();
    await clock.advance(wait);

    await expect(status).toContainText(`${PARK_VOLUMES} volumes`, {
      timeout: 60000,
    });
    await expect(status).not.toContainText("unavailable");
    expect(counts.overpassQuery).toBeGreaterThan(asked);
    await waitForRefresh(page);
    // The neighbours' download would start after the visible work.
    await prefetchQuiet(counts);
    expect(counts.tilesQueried.size).toBe(1);
  });

  test("asks again for a refused neighbour the scoring needs near a border, and for no other", async ({
    page,
  }) => {
    // WHY THIS TEST MATTERS. With the data saver on nothing else downloads a
    // neighbour, and only the worker knows which one the scoring reaches into.
    // If it does not name that cell to the retry, or does not report it as
    // refused, a user near a border who stays in place is scored against
    // ground that never arrives, and only the status line says so.
    await turnDataSaverOn(page);
    const counts = await stubNetwork(page, { refuseOtherTiles: true });
    // Held, so that the wait after the refusal starts on the test's clock.
    counts.holdOverpass();
    const clock = workerClock(page);
    await page.goto(NEAR_A_BORDER);
    await clock.ready;
    counts.releaseOverpass();
    await waitForRefresh(page);
    const status = page.locator("#status");
    await expect(status).toContainText("data saver on");
    // The user's own cell is drawn, the neighbour alone is missing.
    await expect(status).toContainText(`${PARK_VOLUMES} volumes`);
    await expect(status).toContainText("1 tile(s) unavailable");
    expect(counts.tilesQueried.size).toBe(2);

    const wait = await firstWait(clock);
    const asked = counts.overpassQuery;
    counts.acceptOverpass();
    await clock.advance(wait);

    await expect
      .poll(() => counts.overpassQuery, REPAINT)
      .toBeGreaterThan(asked);
    // The word goes as soon as a refresh starts, so this only waits for the
    // old state to end.
    await expect(status).not.toContainText("unavailable", { timeout: 60000 });
    await waitForRefresh(page);
    // Still gone once that refresh has ended: the neighbour came and the
    // widest passes had it.
    await expect(status).not.toContainText("unavailable");
    await prefetchQuiet(counts);
    expect(counts.tilesQueried.size).toBe(2);
  });
});

/**
 * A place beside the park whose own cell answers the first scoring circles
 * alone, while the widest ones reach into exactly one neighbour cell.
 */
const NEAR_A_BORDER = "/?lat=50.9256&lng=6.9405";

/**
 * Makes the browser report its data saver as on. Call it before `goto`.
 *
 * @param {import('@playwright/test').Page} page
 */
async function turnDataSaverOn(page) {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "connection", {
      get: () => ({ saveData: true }),
    });
  });
}

/**
 * Waits until the worker waits to ask for a refused cell the first time, and
 * gives that wait's length: 30 s and up to a fifth of it on top.
 *
 * @param {ReturnType<typeof workerClock>} clock
 * @returns {Promise<number>}
 */
async function firstWait(clock) {
  let found = 0;
  await expect
    .poll(async () => {
      const waits = await clock.waits();
      found = waits.find((ms) => ms >= 30_000 && ms <= 36_000) ?? 0;
      return found;
    }, REPAINT)
    .toBeGreaterThan(0);
  return found;
}

/** @param {import("./fixtures.js").WorkerMessage} message */
function passAsked({ dir, kind }) {
  return dir === "out" && kind === "update";
}

/** @param {import("./fixtures.js").WorkerMessage} message */
function cellAsked({ dir, kind }) {
  return dir === "out" && kind === "cityPart";
}

/** @param {import("./fixtures.js").WorkerMessage} message */
function isRingNotice({ notice }) {
  return notice === "ringChanged";
}

/**
 * The size of the last ground paint the worker sent.
 *
 * @param {import("./fixtures.js").WorkerMessage[]} messages
 */
function lastTint(messages) {
  const tint = messages.findLast((message) => message.tint !== undefined)?.tint;
  if (tint === undefined) throw new Error("the worker sent no ground paint");
  return tint;
}

/**
 * Each forest tile's last answer.
 *
 * @param {() => Promise<import("./fixtures.js").WorkerMessage[]>} traffic
 */
async function lastForestAnswers(traffic) {
  const last = new Map();
  for (const { key, status } of await traffic()) {
    if (key !== undefined) last.set(key, status);
  }
  return [...last].map(([key, status]) => ({ key, status }));
}

/**
 * How far a `16/x/y` tile's centre lies from the fixture's position, the
 * larger of its east and north offsets in metres.
 *
 * @param {string} key
 */
function offsetFromFixtureM(key) {
  const [, x, y] = key.split("/").map(Number);
  const tiles = 2 ** 16;
  const lng = ((x + 0.5) / tiles) * 360 - 180;
  const lat =
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / tiles))) * 180) /
    Math.PI;
  const metresPerDeg = 111320;
  return Math.max(
    Math.abs(lat - 50.9231) * metresPerDeg,
    Math.abs(lng - 6.9445) * metresPerDeg * Math.cos((lat * Math.PI) / 180),
  );
}

/**
 * Waits until the background prefetch sends no more queries: four equal
 * samples half a second apart, since two are equal whenever it merely pauses.
 *
 * @param {{ overpassQuery: number }} counts
 */
async function prefetchQuiet(counts) {
  let previousCount = -1;
  let stable = 0;
  await expect
    .poll(
      () => {
        stable = counts.overpassQuery === previousCount ? stable + 1 : 0;
        previousCount = counts.overpassQuery;
        return stable;
      },
      { timeout: 30000, intervals: [500] },
    )
    .toBeGreaterThanOrEqual(3);
}

/** Buildings the park fixture's one answer draws. */
const PARK_VOLUMES = 21;

/**
 * The status line's volume count.
 *
 * @param {import('@playwright/test').Locator} status
 */
async function volumesIn(status) {
  const match = /(\d+) volumes/.exec(await status.innerText());
  if (match === null) throw new Error("the status line shows no volume count");
  return Number(match[1]);
}
