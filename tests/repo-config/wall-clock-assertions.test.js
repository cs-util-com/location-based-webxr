// Repo-meta test: a test file that measures a clock AND asserts a number must
// be a deliberate, justified choice — not something that arrives by habit.
//
// Why this test matters. On 2026-08-20 four packages failed their gates on
// timing in one day. Most of it was concurrency between gate runs (fixed by
// `scripts/test-timing/gate-lock.mjs`), but not all: `terrarium.test.ts` failed
// again at 95 ms against an 85 ms bound on a verifiably idle machine, because
// vitest spreads ~130 files across worker threads and a 60 ms platform timer
// lands 30-40 ms late however quiet the machine is.
//
// The expensive part was never the flake. It was that each failure invited
// "widen the threshold" — a one-line change — while the real answer required
// looking outside the failing test. `agent-route.test.ts` shows where that
// leads: its bound was raised 2000 -> 3000 ms because it was failing one run in
// three IN ISOLATION, and the widening is recorded in the file as a fix.
//
// WHAT THIS GUARD IS NOT. It does not ban clocks in tests, and it does not
// judge whether a bound is well-sized — a human does that when adding the
// allowlist entry. It enforces exactly one thing: that the set is enumerated,
// so the next addition is a reviewed decision rather than a habit, and so the
// list can be worked down deliberately.

import { describe, it, expect } from 'vitest';

import { readTracked, trackedFiles } from './tracked-tree.js';

/**
 * Clock ARITHMETIC, not merely a clock read.
 *
 * `Date.now()` alone is overwhelmingly a timestamp in a fixture and says
 * nothing about load. `now() - x` is an elapsed duration; `now() + x` is a
 * spin-burn deadline (`refresh-cycle.test.ts`). Both make a test's verdict
 * depend on how fast the machine ran it, which is the property being
 * enumerated. Anchoring on the identifier instead — `elapsed`, `duration`, `ms`
 * — is what an earlier draft did, and it could not see `nine.ms`,
 * `holed / bare` or `slimMs`.
 */
const CLOCK_ARITHMETIC = /(performance|Date)\.now\(\)\s*[-+]/;

/** A numeric comparison assertion of any shape. */
const NUMERIC_ASSERTION =
  /expect\(.*\)\.(toBeLessThan|toBeGreaterThan|toBeLessThanOrEqual|toBeGreaterThanOrEqual)/;

/**
 * Every test file that measures a clock and asserts a number, with the reason
 * it is allowed to.
 *
 * Adding an entry is the point of the guard: it is cheap, and it is visible in
 * review. Adding one WITHOUT a reason fails below.
 */
const ALLOWLIST = new Map([
  // --- Deliberate discriminators with large margins ---
  [
    'GpsPlusSlamJs_Osm/src/mesh/plates.test.ts',
    'Absolute budget with ~250x headroom: unclipped 2881 ms vs clipped ~2 ms against a 500 ms bound. Both designs measured; documented in-file.',
  ],
  [
    'GpsPlusSlamJs_Osm/src/model/multipolygon-builder.test.ts',
    'Absolute budget with ~90x headroom: 1063 ms vs 5.5 ms against 500 ms. The ratio form was tried and failed at 17x; the file records why.',
  ],
  [
    'GpsPlusSlamJs_Osm/src/mesh/triangulate.test.ts',
    'Ratio whose denominator is in milliseconds by construction, which is what makes a ratio meaningful here. Both designs measured by restoring the old code.',
  ],
  [
    'GpsPlusSlamJs_AppFramework/src/ar/floor-estimator.perf.test.ts',
    'A 50 ms ceiling against a measured best-of-15 of 0.44 ms (>100x). Minimum-of-N is load-robust: preemption can only inflate a sample.',
  ],
  [
    'GpsPlusSlamJs_AppFramework/src/ar/anchor-visibility.perf.test.ts',
    'Best-of-15 ceilings, measured under about 75 % CPU load: cached test 1 ms vs 0.006-0.008 ms and a 64-bone skinned part 2 ms vs 0.013-0.016 ms (>100x); a fresh 400-part traversal 150 ms vs 28.7 and 42.1 ms on two CI runs (~3.6x over the slower, the thinnest; 4.1-4.4 ms on the desktop); coincident and four-origin parts under 4x the grid case timed in the same test (eager rescan 9x and 31x, lazy rescan 1.0-1.5x). Minimum-of-N is load-robust, and the operation counts are asserted without a clock.',
  ],
  [
    'GpsPlusSlamJs_AppFramework/src/ar/occupancy-grid.perf.test.ts',
    'Ratio WITH an absolute floor — max(4 * smallMs, 5) — so it degrades to a plain 5 ms ceiling exactly when the ratio would misfire. The model for option 3.',
  ],
  [
    'GpsPlusSlamJs_RecorderApp/src/storage/pending-exports.test.ts',
    'Absolute budget separating linear from quadratic reading: a 20000-entry file read in 20-40 ms (map dedupe) vs 4300 ms (per-entry rescan, measured before the fix) against a 500 ms bound: 12x headroom below it, 8x above it. The cap and the last-wins order are asserted without a clock.',
  ],

  [
    'GpsPlusSlamJs_Globe/src/globe-speed-dust-pass.test.ts',
    'Absolute budget with ~40x headroom: 2,500 streaks step in 0.14-0.20 ms a frame (mean of 120) against 8 ms. A milestone review asked for a cost check of the per-frame path; its main assertion (no typed array made per frame) has no clock.',
  ],
  [
    'GpsPlusSlamJs_TourViewer/playwright-tests/editor3d-globe-clouds.spec.js',
    'The clouds drift on real time, not per frame: their offset change over the seconds waited lies between 0.4x and 1.2x of rate * seconds (0.69 measured on a loaded machine, 2026-11-04). A ratio of real time to real time, with wide margins; the waited seconds are the denominator, not a budget. The other numeric assertions (probe brightness ratios, counters) take no clock.',
  ],

  // --- Measured and reported, not asserted on the clock ---
  [
    'GpsPlusSlamJs_TourViewer/src/finish-rebuild-cost.sweep.test.ts',
    'Opt-in (TOUR_REBUILD_COST=1) measurement of the Finish rebuild, written to a file; its one numeric assertion is on byte sizes, never on the duration.',
  ],
  [
    'GpsPlusSlamJs_Osm/src/score/affordance-index.test.ts',
    'Measures and prints; every assertion is on counts, never on the duration.',
  ],
  [
    'GpsPlusSlamJs_AppFramework/src/ar/qr/qr-zxing.sweep.test.ts',
    'Opt-in sweep (QR_SWEEP=1, skipped in every gate). The empty-frame decode time is measured and printed only; the numeric assertions are on row counts.',
  ],
  [
    'GpsPlusSlamJs_TourViewer/src/viewer-vote-strength.test.ts',
    'Opt-in sweeps (VOTE_STRENGTH_SWEEP, skipped in every gate). Each arm run time is measured and printed only, as a cost column; the numeric assertions are on alignment error in metres and degrees.',
  ],
  [
    'GpsPlusSlamJs_OsmDemo/src/refresh-cycle.test.ts',
    'Lower bound on a duration the test deliberately burned (spin to now()+20 ms). Load can only make the measured value larger, so the assertion cannot flake.',
  ],

  // --- Migrated entries and admitted discriminators ---
  [
    'GpsPlusSlamJs_Osm/src/elevation/terrarium.test.ts',
    'MIGRATED (M2): the absolute bound is replaced by the GAP between the two callers settle times. A shared budget releases both on one deadline (gap ~0); a per-caller budget settles the second ~200 ms later. Scheduler lateness moves both stamps equally and cancels.',
  ],
  [
    'GpsPlusSlamJs_OsmDemo/src/refresh-payload.test.ts',
    'MIGRATED (M3): the zero-margin comparison and the small-denominator ratio are replaced by a payload-size assertion. The one clock left is a LOWER bound at the cap, which contention can only push away from failing.',
  ],
  [
    'GpsPlusSlamJs_Osm/src/mesh/poi-hosts-cost.test.ts',
    'ADMITTED. Both halves of the bar are now met with numbers. Headroom: timing checks measured this call at 5/10/34/118 ms across k=1..4 on a quiet machine, so the 5 s ceiling sits ~147x above the value it guards. And the design it rejects is measured, not hypothetical: pairsConsidered is pinned by a count above, which leaves a constant-factor regression inside containsPoint as the one failure no count can see.',
  ],
  [
    'GpsPlusSlamJs_Osm/src/spatial/chunk-cost.test.ts',
    'RESOLVED by DELETING the assertion, which makes the comment true. `expect(perChunk).toBeGreaterThan(0)` could not tell a fast index from a slow one - any work at all elapses more than zero - and could only FAIL on a fast machine, where a coarse timer quantises a short measurement to exactly 0. The per-chunk figure is still reported.',
  ],
  [
    'GpsPlusSlamJs_Osm/src/testdata/sites/site-obstacle-index-cost.test.ts',
    'RESOLVED by DELETING the `> 0` half, for the reason merge-and-score-cost was rejected: it distinguishes nothing and can only fail on a fast machine whose coarse timer reports 0. The `Number.isFinite` half stays - it catches a broken clock or a measurement that never ran, which is what would make the header figures meaningless.',
  ],

  // --- Clock arithmetic present, but the assertions are not on it ---
  [
    'GpsPlusSlamJs_AppFramework/src/ar/occupancy-mesher.perf.test.ts',
    'Timing is measured for reporting; the numeric assertions are on bytes-per-cell and triangle counts.',
  ],
  [
    'GpsPlusSlamJs_AppFramework/src/ar/depth-unprojection.bench.test.ts',
    'Bench-style file that still runs in the unit gate; assertions are on output values, not on the clock.',
  ],
  [
    'GpsPlusSlamJs_AppFramework/src/ar/occupancy-mesher.bench.test.ts',
    'Bench-style file that still runs in the unit gate; assertions are on mesh structure, not on the clock.',
  ],
  [
    'GpsPlusSlamJs_RecorderApp/src/recording/recording-session-handlers.test.ts',
    'Durations are recorded into session metadata; assertions are on the recorded structure.',
  ],
  [
    'GpsPlusSlamJs_RecorderApp/src/state/occupancy-mesh-recording.integration.test.ts',
    'Timestamps drive the recording fixture; assertions are on counts and ordering.',
  ],
  [
    'GpsPlusSlamJs_RecorderApp/playwright-tests/session-summary.spec.js',
    'Elapsed values are rendered into the summary UI; assertions are on the rendered text.',
  ],

  // --- Clock arithmetic that moves a made hand ---
  [
    'GpsPlusSlamJs_TourViewer/playwright-tests/theater-puppet.spec.js',
    'performance.now() - start says where the made hand is within its swing, whose speed is what the page judges; the numeric assertion is on the height of the buttons, never on a duration.',
  ],
  [
    'GpsPlusSlamJs_TourViewer/playwright-tests/theater-lead.spec.js',
    'performance.now() + 1000 * seconds says for how long the frames of one jump are watched while the made hand swings; the numeric assertions are on where the figure is, in metres, never on a duration.',
  ],

  // --- Clock arithmetic that only SYNTHESISES fixture timestamps ---
  // `Date.now() + i * 1000` builds a plausible series of GPS/event stamps. The
  // rule above catches it deliberately: the same expression can also express a
  // real deadline, and distinguishing them by pattern would put the guard back
  // to reading identifiers, which is exactly how the earlier draft went blind.
  // Four cheap entries are the price of a rule that cannot be fooled by a name.
  [
    'GpsPlusSlamJs_AppFramework/src/state/gps-event-coordinator.test.ts',
    'Date.now() + i * 1000 synthesises a GPS timestamp series; every assertion is on coordinator output values, never on a duration.',
  ],
  [
    'GpsPlusSlamJs_AppFramework/src/composition/store-subscribers.test.ts',
    'Date.now() + 1000 stamps fixture events; assertions are on listener counts and dispatch behaviour, never on a duration.',
  ],
  [
    'GpsPlusSlamJs_RecorderApp/src/state/recorder-store.test.ts',
    'Date.now() + i * 1000 stamps fixture samples; assertions are on listener call counts and store state, never on a duration.',
  ],
]);

/** @returns {string[]} tracked test files that could run in a gate */
function trackedTestFiles() {
  const listed = trackedFiles('*.test.ts', '*.test.js', '*.test.mjs', '*.spec.js')
    .map((line) => line.trim())
    .filter(Boolean);

  // A pure bench file is excluded by NOT being a test file at all — it has no
  // `.test.` segment, so it never matched above. Excluding `*.bench.*` by name
  // would be a hole: `depth-unprojection.bench.test.ts` and
  // `occupancy-mesher.bench.test.ts` DO run in the unit gate, and renaming
  // `foo.test.ts` to `foo.bench.test.ts` would otherwise be a one-token bypass.
  return listed.filter((file) => !file.endsWith('wall-clock-assertions.test.js'));
}

/** @returns {string[]} files whose verdict depends on how fast the machine ran */
function filesWithClockAssertions() {
  const found = [];
  for (const file of trackedTestFiles()) {
    let text;
    try {
      text = readTracked(file);
    } catch {
      continue; // deleted-but-tracked mid-rebase; not this gate's job
    }
    if (CLOCK_ARITHMETIC.test(text) && NUMERIC_ASSERTION.test(text)) {
      found.push(file);
    }
  }
  return found;
}

describe('wall-clock assertions are enumerated, not habitual', () => {
  it('finds test files at all', () => {
    // Why this test matters: `git ls-files` returning nothing — a wrong cwd, a
    // detached worktree — would make every assertion below vacuously green.
    // `max-file-size.test.js` guards its own enumeration the same way.
    expect(trackedTestFiles().length).toBeGreaterThan(100);
  });

  it('detects every shape that has actually been written here', () => {
    // Why this test matters: an earlier draft of this guard matched the
    // ASSERTION (`expect(elapsed)...`), so it would have passed its own vacuity
    // check while blind to four live cases. `retracted-osm-figures.test.js`
    // records shipping a pattern that matched nothing that had ever been wrong;
    // these are the real lines, from the real files.
    const witnesses = [
      'const elapsed = performance.now() - started;',
      'const ms = performance.now() - started;',
      'const until = performance.now() + BURN_MS;',
      'expect(performance.now() - startedAt).toBeLessThan(3000);',
      'const dt = Date.now() - startedAt;',
    ];
    for (const witness of witnesses) {
      expect(witness).toMatch(CLOCK_ARITHMETIC);
    }

    const assertions = [
      'expect(elapsed).toBeLessThan(85);',
      'expect(nine.ms).toBeLessThan(5_000);',
      'expect(holed / bare).toBeLessThan(15);',
      'expect(slimMs).toBeLessThan(fullMs);',
      'expect(largeMs).toBeLessThan(Math.max(4 * smallMs, 5));',
      'expect(ratio).toBeLessThanOrEqual(MAX_SCALING_FACTOR);',
    ];
    for (const assertion of assertions) {
      expect(assertion).toMatch(NUMERIC_ASSERTION);
    }
  });

  it('does not fire on a clock read that is only a timestamp', () => {
    // The guard must stay narrow enough to be worth having. A fixture stamping
    // `Date.now()` into a record is not a load-sensitive test.
    expect('const point = { timestamp: Date.now() };').not.toMatch(
      CLOCK_ARITHMETIC
    );
  });

  it('has no unlisted file measuring a clock and asserting a number', () => {
    const unlisted = filesWithClockAssertions().filter(
      (file) => !ALLOWLIST.has(file)
    );

    expect(
      unlisted,
      'A test whose verdict depends on machine speed was added without a decision.\n' +
        'Either restate the claim without a clock, or add it to ALLOWLIST here\n' +
        'with the reason it must stay.\n' +
        'Widening an existing bound is not one of the alternatives.\n' +
        `Unlisted:\n  ${unlisted.join('\n  ')}`
    ).toEqual([]);
  });

  it('has no allowlist entry that no longer applies', () => {
    // Why this test matters: an allowlist that outlives its reason silently
    // grants permission nobody would grant today. `max-file-size.test.js`
    // enforces the same property for the same reason — an entry must still be
    // tracked AND still be doing the thing it was excused for.
    const live = new Set(filesWithClockAssertions());
    const stale = [...ALLOWLIST.keys()].filter((file) => !live.has(file));

    expect(
      stale,
      `These entries no longer measure a clock and assert a number — delete them:\n  ${stale.join('\n  ')}`
    ).toEqual([]);
  });

  it('gives every allowlist entry a reason', () => {
    const unexplained = [...ALLOWLIST.entries()]
      .filter(([, reason]) => typeof reason !== 'string' || reason.length < 40)
      .map(([file]) => file);

    expect(unexplained).toEqual([]);
  });
});
