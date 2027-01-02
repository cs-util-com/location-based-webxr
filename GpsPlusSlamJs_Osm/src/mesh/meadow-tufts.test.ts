import { describe, expect, it } from "vitest";

import type { OsmFeature } from "../model/osm-feature.js";
import {
  BOX,
  FRAME,
  groundOf,
  nodeOf,
  rectOf,
  wayOf,
} from "../test-utils/enu-features.js";
import { tuftsOf } from "../test-utils/tufts.js";
import { enuFrameAt } from "./enu.js";
import { groundTintValue } from "./ground-tint.js";
import { buildMeadowTufts, TUFT_KIND } from "./meadow-tufts.js";

const MIDDLE = { x: 0, y: 0 };
const plant = (
  features: readonly OsmFeature[],
  groundHeightM?: ReturnType<typeof groundOf>,
) =>
  tuftsOf(
    buildMeadowTufts(features, {
      frame: FRAME,
      box: BOX,
      centre: MIDDLE,
      ...(groundHeightM && { groundHeightM }),
    }),
  );

/** Ground that grows nothing all over the scene, so that only a lawn does. */
const bare = rectOf(900, { landuse: "industrial" }, [2400, 2400]);

const lawn = (tags: Record<string, string> = { landuse: "grass" }) =>
  rectOf(1, tags, [200, 200]);

describe("buildMeadowTufts", () => {
  // WHY THIS TEST MATTERS: a tuft on tarmac, in a house or in a pond is seen at
  // once, and each of these keeps the grass off by another rule.
  it("keeps off roads, houses, rails, ponds and hard ground", () => {
    const tufts = plant([
      bare,
      lawn(),
      wayOf(2, { highway: "residential", width: "6" }, [
        [-100, 0],
        [100, 0],
      ]),
      rectOf(3, { building: "yes" }, [30, 20]),
      wayOf(4, { railway: "rail" }, [
        [-60, -100],
        [-60, 100],
      ]),
      wayOf(5, { natural: "water" }, [
        [60, 40],
        [90, 40],
        [90, 70],
        [60, 70],
        [60, 40],
      ]),
      wayOf(6, { leisure: "pitch" }, [
        [60, -40],
        [90, -40],
        [90, -70],
        [60, -70],
        [60, -40],
      ]),
    ]);
    expect(tufts.length).toBeGreaterThan(500);
    const within = (x0: number, x1: number, y0: number, y1: number) =>
      tufts.filter(({ x, y }) => x > x0 && x < x1 && y > y0 && y < y1).length;
    expect(within(-100, 100, -3, 3)).toBe(0);
    expect(within(-15, 15, -10, 10)).toBe(0);
    expect(within(-62, -58, -100, 100)).toBe(0);
    expect(within(60, 90, 40, 70)).toBe(0);
    expect(within(60.8, 89.2, -69.2, -40.8)).toBe(0);
  });

  // WHY THIS TEST MATTERS: this is the look itself. Grass that stands as thick
  // in the middle of a lawn as beside its path is a carpet, not a place.
  it("stands thicker beside a path and round a tree than in the open", () => {
    const tufts = plant([
      bare,
      lawn(),
      wayOf(2, { highway: "footway", width: "2" }, [
        [-100, 0],
        [100, 0],
      ]),
      ...Array.from({ length: 30 }, (_, i) =>
        nodeOf(10 + i, { natural: "tree" }, [-90 + i * 6, 50]),
      ),
    ]);
    const open = tufts.filter(({ y }) => y > -60 && y < -20).length / 8000;
    const beside =
      tufts.filter(({ y }) => Math.abs(y) < 2.6).length / (200 * 2.6);
    const trunks =
      tufts.filter(({ x, y }) =>
        Array.from({ length: 30 }, (_, i) => -90 + i * 6).some(
          (tree) => Math.hypot(x - tree, y - 50) < 1.5,
        ),
      ).length /
      (30 * Math.PI * 2.25);
    expect(beside).toBeGreaterThan(open * 2.5);
    expect(trunks).toBeGreaterThan(open * 2.5);
  });

  // WHY THIS TEST MATTERS: a lawn is mown and a meadow is not, and that is
  // what tells them apart where you stand.
  it("is short on a lawn and high on a meadow", () => {
    const high = (tags: Record<string, string>): number => {
      const tufts = plant([bare, lawn(tags)]);
      const tall = tufts.filter(({ kind }) =>
        [TUFT_KIND.tall, TUFT_KIND.ears, TUFT_KIND.bloom].includes(
          kind as never,
        ),
      );
      return tall.length / tufts.length;
    };
    expect(high({ landuse: "grass" })).toBeLessThan(0.2);
    expect(high({ landuse: "meadow" })).toBeGreaterThan(0.6);
  });

  // WHY THIS TEST MATTERS: a visitor who comes back, or whose scene began some
  // streets away, must not find another meadow.
  it("plants the same tufts for a scene that begins elsewhere", () => {
    const features = [
      bare,
      lawn({ landuse: "meadow" }),
      wayOf(2, { highway: "path" }, [
        [-100, -20],
        [100, 30],
      ]),
    ];
    const from = (east: number, north: number) => {
      const frame = enuFrameAt(FRAME.toLatLng({ x: east, y: north }));
      const box = { minX: -900, minY: -900, maxX: 900, maxY: 900 };
      return tuftsOf(
        buildMeadowTufts(features, { frame, box, centre: MIDDLE }),
      ).map((t) => ({
        ...FRAME.toEnu(frame.toLatLng({ x: t.x, y: t.y })),
        look: `${String(t.kind)} ${String(t.size)} ${String(t.seed)}`,
      }));
    };
    const here = from(0, 0);
    // Near enough for the lawn to lie where the planted circle is still full.
    const there = from(41.3, -30.7);
    // A cell on the very edge may fall to the other side of a texel.
    expect(Math.abs(here.length - there.length)).toBeLessThan(
      here.length * 0.01,
    );
    const found = here.filter((a) =>
      there.some(
        (b) => b.look === a.look && Math.hypot(a.x - b.x, a.y - b.y) < 0.3,
      ),
    );
    expect(found.length).toBeGreaterThan(here.length * 0.99);
  });

  // WHY THIS TEST MATTERS: tufts hang in the air or vanish under a slope when
  // their height is packed or read wrongly.
  it("stands on the ground, on a slope too", () => {
    const tufts = plant(
      [bare, lawn()],
      groundOf((x, y) => 400 + x * 0.3 - y * 0.2),
    );
    for (const { x, y, h } of tufts) {
      expect(Math.abs(h - (400 + x * 0.3 - y * 0.2))).toBeLessThan(0.1);
    }
  });

  // WHY THIS TEST MATTERS: a tuft takes its colour from the paint it stands on,
  // and the wrong number would draw a blue or a grey one.
  it("names the paint under each tuft", () => {
    const values = new Set(plant([bare, lawn()]).map(({ value }) => value));
    expect([...values]).toEqual([groundTintValue("grass")]);
  });

  // WHY THIS TEST MATTERS: flowers of every colour mixed evenly look like
  // confetti; the same two everywhere look like a pattern.
  it("gives a patch one or two colours of flowers, and the field several", () => {
    const flowers = plant([bare, lawn({ landuse: "meadow" })]).filter(
      ({ kind }) => kind === TUFT_KIND.bloom,
    );
    const colours = (of: typeof flowers) => new Set(of.map((f) => f.bloom));
    expect(colours(flowers).size).toBeGreaterThan(3);
    const squares = new Map<string, typeof flowers>();
    for (const flower of flowers) {
      const [c, r] = [flower.x, flower.y].map((v) => Math.floor(v / 12));
      const key = `${String(c)},${String(r)}`;
      squares.set(key, [...(squares.get(key) ?? []), flower]);
    }
    const full = [...squares.values()].filter(({ length }) => length >= 6);
    const mean =
      full.reduce((sum, of) => sum + colours(of).size, 0) / full.length;
    expect(full.length).toBeGreaterThan(5);
    expect(mean).toBeLessThan(3);
  });

  // WHY THIS TEST MATTERS: most of the open country has no mapped use, and bare
  // it would be the one place without grass. A yard, the sea and a desert
  // are unmapped as well, and grass there is wrong.
  it("grows wild where nothing is mapped, but not in yards, sea or desert", () => {
    const houses = Array.from({ length: 64 }, (_, i) => {
      const [x, y] = [(i % 8) * 24 - 84, Math.floor(i / 8) * 24 - 84];
      return wayOf(100 + i, { building: "yes" }, [
        [x, y],
        [x + 15, y],
        [x + 15, y + 15],
        [x, y + 15],
        [x, y],
      ]);
    });
    const tufts = plant(houses);
    const inYards = tufts.filter(
      ({ x, y }) => Math.abs(x) < 70 && Math.abs(y) < 70,
    );
    expect(inYards.length).toBe(0);
    expect(tufts.length).toBeGreaterThan(5000);
    // The water lies to the right of a coast as it is drawn.
    const coast = wayOf(2, { natural: "coastline" }, [
      [0, -2000],
      [0, 2000],
    ]);
    const byTheSea = plant([coast]);
    expect(byTheSea.length).toBeGreaterThan(5000);
    expect(byTheSea.filter(({ x }) => x > 1)).toEqual([]);
    const sahara = enuFrameAt({ lat: 24, lng: 10 });
    const desert = { frame: sahara, box: BOX, centre: MIDDLE };
    expect(buildMeadowTufts([], desert).tufts.length).toBe(0);
  });

  // WHY THIS TEST MATTERS: bad input must leave a bare lawn, not a broken draw.
  // WHY THIS TEST MATTERS: the page fades tufts by their distance to the
  // camera, so a camera far from the user would see the planted circle end in
  // a line, and a lawn that crosses the whole circle must not be cut off.
  it("thins out towards the end of what is planted, round the middle given", () => {
    const wide = rectOf(1, { landuse: "meadow" }, [2400, 2400]);
    const centre = { x: 120, y: -60 };
    const built = buildMeadowTufts([wide], {
      frame: FRAME,
      box: { minX: -600, minY: -600, maxX: 600, maxY: 600 },
      centre,
    });
    const per = (from: number, to: number) =>
      tuftsOf(built).filter(({ x, y }) => {
        const away = Math.hypot(x - centre.x, y - centre.y);
        return away >= from && away < to;
      }).length /
      (to * to - from * from);
    expect(per(150, 200)).toBeGreaterThan(0.8 * per(0, 150));
    expect(per(250, 270)).toBeLessThan(0.6 * per(0, 150));
    expect(per(285, 300)).toBeLessThan(0.15 * per(0, 150));
    expect(per(300, 900)).toBe(0);
    expect(per(0, 150)).toBeGreaterThan(0.1);
  });

  it("gives nothing without ground to plant, at a pole or for bad heights", () => {
    expect(plant([bare])).toEqual([]);
    expect(plant([lawn()], () => Number.NaN)).toEqual([]);
    const frame = enuFrameAt({ lat: 89.9, lng: 0 });
    const options = { frame, box: BOX, centre: MIDDLE };
    expect(buildMeadowTufts([lawn()], options).tufts.length).toBe(0);
    const centre = { x: 9000, y: 0 };
    const away = { frame: FRAME, box: BOX, centre };
    expect(buildMeadowTufts([lawn()], away).blocks.length).toBe(0);
  });
});
