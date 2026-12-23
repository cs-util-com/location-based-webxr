/**
 * Why these tests matter: the gizmo is the creator's grip on the scene -
 * the ring with its four dots, the turn knob on its stalk and the move
 * arrow in the middle - and its sizes are the design's (screen pixels,
 * so a handle stays grabbable at any zoom). A hit test that answers the
 * wrong handle turns a station when the creator meant to move it; a key
 * map off by a sign nudges the wrong way. These pin the layout, the hit
 * order, the drag maths and every key the scene owns, and that the keys
 * owned by the page and the shell (T, F, Home, Esc, Ctrl+Z, Ctrl+Y) are
 * not answered twice here.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  GIZMO,
  KEY_STEPS,
  angleDiffDeg,
  bentDeg,
  compassDeg,
  draggedScale,
  draggedRadiusM,
  draggedSizeM,
  gizmoLayout,
  groupHull,
  groupSpanM,
  handleAt,
  norm360,
  sceneKey,
  turnedHeadingDeg,
  viewHeightAtOneM,
  type GizmoSubject,
} from "./gizmo-maths.js";
import {
  STATION_PLACEMENT,
  blockPlacement,
} from "../placement/placement-rows.js";

const CENTRE = { x: 10, y: 3, z: -4 };

/** A turning item without dots (a lectern, a picture in this step). */
const ITEM: GizmoSubject = {
  centre: CENTRE,
  headingDeg: 0,
  turns: true,
  extent: null,
  locked: false,
};
/** A model of `sizeM`. */
const model = (sizeM: number): GizmoSubject => ({
  ...ITEM,
  extent: { kind: "size", value: sizeM },
});
/** A station of found radius `radiusM`. */
const station = (radiusM: number, headingDeg = 0): GizmoSubject => ({
  ...ITEM,
  headingDeg,
  extent: { kind: "reach", value: radiusM },
});

/** A ground arrow at scale `scale`, bent `bendDeg` (its row's ring). */
const arrow = (scale: number, bendDeg = 0): GizmoSubject => ({
  ...ITEM,
  extent: { kind: "scale", value: scale, ring: { baseM: 0.3, perM: 0.075 } },
  bendDeg,
});
const RING = { baseM: 0.3, perM: 0.075 };

/** The dots' bounds, from the placement rows (one copy of them). */
function boundsOf(spec: { min: number; max: number } | undefined) {
  if (spec === undefined) throw new Error("the row has no extent");
  return { min: spec.min, max: spec.max };
}
const RADIUS = boundsOf(STATION_PLACEMENT.extent);
const SIZE = boundsOf(blockPlacement("model", "placed")?.extent);

function key(
  code: string,
  extra: Partial<{
    key: string;
    shiftKey: boolean;
    altKey: boolean;
    ctrlKey: boolean;
    metaKey: boolean;
  }> = {},
) {
  return {
    code,
    key: extra.key ?? code,
    shiftKey: extra.shiftKey ?? false,
    altKey: extra.altKey ?? false,
    ctrlKey: extra.ctrlKey ?? false,
    metaKey: extra.metaKey ?? false,
  };
}

describe("the gizmo's layout", () => {
  it("puts an item's ring on the ground under it, at least 32 px or 1.25 m", () => {
    // 0.01 m a pixel: 32 px is 0.32 m, so the 1.25 m floor holds.
    const near = gizmoLayout(ITEM, 0.01);
    expect(near.ringM).toBeCloseTo(1.25, 9);
    expect(near.moveM).toBeCloseTo(1.25, 9);
    expect(near.dots).toEqual([]);
    // 0.1 m a pixel: 32 px is 3.2 m.
    const far = gizmoLayout(ITEM, 0.1);
    expect(far.ringM).toBeCloseTo(3.2, 9);
  });

  it("gives a model its four dots on a ring of 0.625 x its size", () => {
    const layout = gizmoLayout(model(8), 0.01);
    expect(layout.ringM).toBeCloseTo(5, 9);
    expect(layout.dots).toHaveLength(4);
    // The first dot at 45 degrees from the heading (north-east): east is
    // +x, north is -z.
    const s = Math.SQRT1_2 * 5;
    expect(layout.dots[0]?.x).toBeCloseTo(CENTRE.x + s, 9);
    expect(layout.dots[0]?.z).toBeCloseTo(CENTRE.z - s, 9);
  });

  it("puts a station's dots on its found radius, no ring, and a move disc of 26 px or 2.2 m", () => {
    const layout = gizmoLayout(station(25, 90), 0.2);
    expect(layout.ringM).toBeNull();
    expect(layout.moveM).toBeCloseTo(5.2, 9);
    expect(layout.dots).toHaveLength(4);
    for (const dot of layout.dots) {
      expect(Math.hypot(dot.x - CENTRE.x, dot.z - CENTRE.z)).toBeCloseTo(25, 9);
    }
    // Facing east: the knob 30 px past the circle, east of the centre.
    expect(layout.knob?.x).toBeCloseTo(CENTRE.x + 25 + 30 * 0.2, 9);
    expect(layout.knob?.z).toBeCloseTo(CENTRE.z, 9);
    expect(layout.bar?.fromM).toBe(25);
    expect(layout.bar?.lengthM).toBeCloseTo(6, 9);
    expect(layout.bar?.widthM).toBeCloseTo(0.4, 9);
  });

  // Why: what always faces the camera or the viewer (a pin's label, a
  // sound's icon) shows no turn, so its gizmo offers none - a knob there
  // would turn a heading nobody ever sees. Its ring and disc stay.
  it("draws no knob and no stalk for what does not turn", () => {
    const pin = gizmoLayout({ ...ITEM, turns: false }, 0.01);
    expect(pin.knob).toBeNull();
    expect(pin.bar).toBeNull();
    expect(pin.ringM).toBeCloseTo(1.25, 9);
    expect(pin.posable).toBe(true);
    expect(
      handleAt({
        pointer: { x: 0, y: 0 },
        knob: null,
        dots: [],
        onDisc: true,
        underPointer: "selected",
      }),
    ).toBe("move");
  });

  it("refuses a scale nobody can draw", () => {
    expect(() => gizmoLayout(ITEM, 0)).toThrow(RangeError);
  });

  it("keeps the knob 30 px beyond the ring, along the heading, for any heading and zoom", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 360, noNaN: true }),
        fc.double({ min: 1e-4, max: 5, noNaN: true }),
        (headingDeg, mpp) => {
          const l = gizmoLayout({ ...model(3), headingDeg }, mpp);
          const ring = l.ringM ?? 0;
          const knob = l.knob;
          if (knob === null) throw new Error("a turning model has a knob");
          const dx = knob.x - CENTRE.x;
          const dz = knob.z - CENTRE.z;
          expect(Math.hypot(dx, dz)).toBeCloseTo(ring + 30 * mpp, 6);
          expect(
            Math.abs(angleDiffDeg(compassDeg(CENTRE, knob), headingDeg)),
          ).toBeLessThan(1e-6);
        },
      ),
    );
  });

  // Why: a locked station's gizmo is its radius dots alone, so nothing
  // drawn invites a drag the lock would refuse.
  it("keeps a locked station's dots and takes its middle and knob", () => {
    const subject = station(25);
    expect(gizmoLayout(subject, 0.2).posable).toBe(true);
    const locked = gizmoLayout({ ...subject, locked: true }, 0.2);
    expect(locked.posable).toBe(false);
    expect(locked.dots).toHaveLength(4);
  });
});

// Why: a folder is moved as a whole, so its gizmo must ring all of its
// items (a creator sees what follows) and keep its move grip small at the
// pivot - an item-size disc there would hide the items and take every
// press meant for one of them. Pinned to the chosen prototype's sizes.
describe("a group's gizmo (a folder at its pivot)", () => {
  const group = (spanM: number, headingDeg = 0): GizmoSubject => ({
    ...ITEM,
    headingDeg,
    extent: { kind: "factor", value: 1 },
    spanM,
  });

  it("rings its members: their reach plus 0.2 m, at least 0.8 m and 34 px", () => {
    expect(gizmoLayout(group(3), 0.01).ringM).toBeCloseTo(3.2, 9);
    // A tight group (or an empty one): the 0.6 m floor plus the margin.
    expect(gizmoLayout(group(0.1), 0.01).ringM).toBeCloseTo(0.8, 9);
    expect(gizmoLayout(group(0), 0.01).ringM).toBeCloseTo(0.8, 9);
    // Far away: 34 px of 0.1 m is 3.4 m.
    expect(gizmoLayout(group(3), 0.1).ringM).toBeCloseTo(3.4, 9);
  });

  it("keeps its move disc 26 px at any zoom, and its members' bodies as grips", () => {
    for (const mpp of [0.001, 0.01, 0.1, 1]) {
      const l = gizmoLayout(group(3), mpp);
      expect(l.moveM / mpp).toBeCloseTo(GIZMO.groupMovePx, 9);
      expect(l.bodyGrips).toBe(true);
    }
    // An item's and a station's gizmo keep theirs: no body grips.
    expect(gizmoLayout(model(2), 0.01).bodyGrips).toBe(false);
    expect(gizmoLayout(station(25), 0.01).bodyGrips).toBe(false);
  });

  it("puts its scale dots on the ring and its knob 30 px beyond, for any heading, span and zoom", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 360, noNaN: true }),
        fc.double({ min: 0, max: 5_000, noNaN: true }),
        fc.double({ min: 1e-4, max: 5, noNaN: true }),
        (headingDeg, spanM, mpp) => {
          const l = gizmoLayout(group(spanM, headingDeg), mpp);
          const ring = l.ringM ?? Number.NaN;
          expect(ring).toBeGreaterThanOrEqual(
            Math.max(0.6, spanM) + 0.2 - 1e-9,
          );
          expect(ring).toBeGreaterThanOrEqual(34 * mpp - 1e-9);
          expect(l.dots).toHaveLength(4);
          for (const dot of l.dots) {
            expect(Math.hypot(dot.x - CENTRE.x, dot.z - CENTRE.z)).toBeCloseTo(
              ring,
              6,
            );
          }
          const knob = l.knob;
          if (knob === null) throw new Error("a folder turns");
          expect(Math.hypot(knob.x - CENTRE.x, knob.z - CENTRE.z)).toBeCloseTo(
            ring + 30 * mpp,
            6,
          );
        },
      ),
    );
  });

  it("reads its members' reach as the farthest corner of their footprints", () => {
    const centre = { x: 10, y: 0, z: -4 };
    expect(groupSpanM(centre, [])).toBe(0);
    expect(
      groupSpanM(centre, [
        { minX: 11, maxX: 12, minZ: -4, maxZ: -4 },
        { minX: 7, maxX: 8, minZ: -8, maxZ: -6 },
      ]),
    ).toBeCloseTo(5, 9);
    // A box the pivot stands in still counts its far corner.
    expect(
      groupSpanM(centre, [{ minX: 9, maxX: 13, minZ: -4, maxZ: 0 }]),
    ).toBeCloseTo(5, 9);
    // An empty or broken box (nothing drawn yet) counts nothing.
    expect(
      groupSpanM(centre, [
        { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity },
        { minX: Number.NaN, maxX: 1, minZ: 0, maxZ: 1 },
      ]),
    ).toBe(0);
  });
});

describe("the dashed outline round a group", () => {
  // Why: the outline is how the creator sees what a folder holds and
  // where its name stands; it must hold every member's footprint, sit
  // square to the folder's heading (it turns with the folder), and keep
  // its margin, or a member would poke out of the drawn group.
  it("rings its members' footprints square to the heading, padded, its tag at the front left", () => {
    const hull = groupHull(
      { x: 10, z: -4 },
      0,
      [
        { minX: 11, maxX: 12, minZ: -4, maxZ: -4 },
        { minX: 7, maxX: 8, minZ: -8, maxZ: -6 },
      ],
      0.5,
    );
    // Heading 0 faces north (-z): front is the north edge, left the west.
    const near = (
      p: { x: number; z: number } | undefined,
      x: number,
      z: number,
    ) => {
      expect(p?.x).toBeCloseTo(x, 9);
      expect(p?.z).toBeCloseTo(z, 9);
    };
    near(hull?.corners[0], 6.5, -8.5);
    near(hull?.corners[1], 12.5, -8.5);
    near(hull?.corners[2], 12.5, -3.5);
    near(hull?.corners[3], 6.5, -3.5);
    near(hull?.tag, 6.5, -8.5);
  });

  it("holds every footprint corner, each edge one margin from the nearest, at any heading", () => {
    const box = fc
      .tuple(
        fc.double({ min: -20, max: 20, noNaN: true }),
        fc.double({ min: -20, max: 20, noNaN: true }),
        fc.double({ min: 0, max: 5, noNaN: true }),
        fc.double({ min: 0, max: 5, noNaN: true }),
      )
      .map(([x, z, w, d]) => ({ minX: x, maxX: x + w, minZ: z, maxZ: z + d }));
    fc.assert(
      fc.property(
        fc.double({ min: -360, max: 720, noNaN: true }),
        fc.array(box, { minLength: 1, maxLength: 5 }),
        (headingDeg, boxes) => {
          const centre = { x: 1, z: 2 };
          const pad = 0.3;
          const hull = groupHull(centre, headingDeg, boxes, pad);
          expect(hull).not.toBeNull();
          const c = hull?.corners ?? [];
          expect(c).toHaveLength(4);
          // Each edge as the line through two corners; a point's signed
          // distance inside it.
          const inside = (p: { x: number; z: number }, a: number) => {
            const p0 = c[a];
            const p1 = c[(a + 1) % 4];
            const p3 = c[(a + 3) % 4];
            if (p0 === undefined || p1 === undefined || p3 === undefined)
              throw new Error("corner");
            const len = Math.hypot(p3.x - p0.x, p3.z - p0.z);
            return (
              ((p.x - p0.x) * (p3.x - p0.x) + (p.z - p0.z) * (p3.z - p0.z)) /
              len
            );
          };
          const corners = boxes.flatMap((b) => [
            { x: b.minX, z: b.minZ },
            { x: b.maxX, z: b.minZ },
            { x: b.maxX, z: b.maxZ },
            { x: b.minX, z: b.maxZ },
          ]);
          for (let edge = 0; edge < 4; edge += 1) {
            const depths = corners.map((p) => inside(p, edge));
            expect(Math.min(...depths)).toBeCloseTo(pad, 6);
          }
        },
      ),
    );
  });

  it("is none without a drawn member", () => {
    expect(groupHull({ x: 0, z: 0 }, 0, [], 0.3)).toBeNull();
    expect(
      groupHull(
        { x: 0, z: 0 },
        0,
        [{ minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity }],
        0.3,
      ),
    ).toBeNull();
  });
});

// Why: a ground arrow's ring is the prototype's (0.3 m + 0.075 m per unit
// of its scale), not a model's 0.625 per metre, and its bend knob stands
// behind its start, swung by the bend like a tiller: what the creator
// grabs must be where the arrow's own maths says.
describe("a ground arrow's gizmo", () => {
  it("rings its scale linearly and puts the dots on that ring", () => {
    const at6 = gizmoLayout(arrow(6), 1e-4);
    expect(at6.ringM).toBeCloseTo(0.75, 9);
    expect(
      Math.hypot(at6.dots[0]!.x - CENTRE.x, at6.dots[0]!.z - CENTRE.z),
    ).toBeCloseTo(0.75, 9);
    expect(gizmoLayout(arrow(40), 1e-4).ringM).toBeCloseTo(3.3, 9);
    // Far away the ring keeps its least on-screen size, as an item's.
    expect(gizmoLayout(arrow(6), 1).ringM).toBe(GIZMO.itemRingPx);
  });

  it("puts the bend knob behind the start, swung clockwise by the bend", () => {
    const straight = gizmoLayout(arrow(6), 1e-4);
    const r =
      straight.knob === null
        ? NaN
        : Math.hypot(straight.knob.x - CENTRE.x, straight.knob.z - CENTRE.z);
    expect(straight.bendKnob).not.toBeNull();
    const k = straight.bendKnob!;
    expect(Math.hypot(k.x - CENTRE.x, k.z - CENTRE.z)).toBeCloseTo(r, 9);
    expect(compassDeg(CENTRE, k)).toBeCloseTo(180, 6);
    const bent = gizmoLayout({ ...arrow(6, 30), headingDeg: 90 }, 1e-4);
    expect(compassDeg(CENTRE, bent.bendKnob!)).toBeCloseTo(-60, 6);
    expect(gizmoLayout(ITEM, 1e-4).bendKnob).toBeNull();
    expect(
      gizmoLayout({ ...arrow(6), locked: true }, 1e-4).bendKnob,
    ).toBeNull();
  });

  it("is the bend handle under the pointer, not on a locked placeable", () => {
    const base = {
      knob: null,
      dots: [],
      onDisc: true,
      underPointer: null,
    } as const;
    expect(
      handleAt({ ...base, pointer: { x: 3, y: 0 }, bendKnob: { x: 0, y: 0 } }),
    ).toBe("bend");
    expect(
      handleAt({
        ...base,
        pointer: { x: 3, y: 0 },
        bendKnob: { x: 0, y: 0 },
        posable: false,
      }),
    ).toBeNull();
  });

  it("puts the point handle where the text points, and none for a locked one or none", () => {
    // Why: the handle is drawn where the format's point is; on a locked
    // station's text it would be a handle that refuses every drag.
    const point = { x: 4, y: 1.5, z: -9 };
    expect(
      gizmoLayout({ ...arrow(6), pointAt: point }, 1e-4).pointKnob,
    ).toEqual(point);
    expect(gizmoLayout(arrow(6), 1e-4).pointKnob).toBeNull();
    expect(
      gizmoLayout({ ...arrow(6), pointAt: point, locked: true }, 1e-4)
        .pointKnob,
    ).toBeNull();
  });

  it("is the point handle under the pointer, the nearest of the knobs winning", () => {
    const base = {
      knob: null,
      dots: [],
      onDisc: true,
      underPointer: "other",
    } as const;
    expect(
      handleAt({ ...base, pointer: { x: 3, y: 0 }, pointKnob: { x: 0, y: 0 } }),
    ).toBe("point");
    expect(
      handleAt({
        ...base,
        pointer: { x: 3, y: 0 },
        pointKnob: { x: 0, y: 0 },
        bendKnob: { x: 5, y: 0 },
      }),
    ).toBe("bend");
    expect(
      handleAt({
        ...base,
        pointer: { x: 3, y: 0 },
        pointKnob: { x: 0, y: 0 },
        posable: false,
      }),
    ).toBeNull();
  });

  it("sets the scale from the dot's distance: whole units, tenths with Shift, 1 to 40", () => {
    const B = { min: 1, max: 40 };
    expect(draggedScale(0.75, false, RING, B)).toBe(6);
    expect(draggedScale(0.8, false, RING, B)).toBe(7);
    expect(draggedScale(0.8, true, RING, B)).toBe(6.7);
    expect(draggedScale(0, false, RING, B)).toBe(1);
    expect(draggedScale(99, false, RING, B)).toBe(40);
  });

  it("bends by the knob's sweep, whole degrees or 5 with Shift, within the bound", () => {
    expect(bentDeg(0, 180, 210.4, false, 60)).toBe(30);
    expect(bentDeg(10, 180, 172, true, 60)).toBe(0);
    expect(bentDeg(50, 180, 230, false, 60)).toBe(60);
    expect(bentDeg(-50, 180, 130, false, 60)).toBe(-60);
  });

  it("holds every dragged scale and bend in bounds, and finds a ring's own scale again", () => {
    const B = { min: 1, max: 40 };
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 1e4, noNaN: true }),
        fc.boolean(),
        fc.integer({ min: 1, max: 40 }),
        fc.double({ min: -60, max: 60, noNaN: true }),
        fc.double({ min: -720, max: 720, noNaN: true }),
        fc.double({ min: -720, max: 720, noNaN: true }),
        (d, fine, scale, b0, from, to) => {
          const s = draggedScale(d, fine, RING, B);
          expect(s).toBeGreaterThanOrEqual(1);
          expect(s).toBeLessThanOrEqual(40);
          const ring = gizmoLayout(arrow(scale), 1e-4).ringM ?? NaN;
          expect(draggedScale(ring, fine, RING, B)).toBe(scale);
          const b = bentDeg(b0, from, to, fine, 60);
          expect(Math.abs(b)).toBeLessThanOrEqual(60);
          expect(Number.isInteger(b)).toBe(true);
        },
      ),
    );
  });
});

describe("which handle the pointer is on", () => {
  const knob = { x: 100, y: 100 };
  const dots = [
    { x: 200, y: 100 },
    { x: 300, y: 100 },
  ];

  it("answers the knob and a dot within half their drawn size", () => {
    const at = (x: number, y: number) =>
      handleAt({
        pointer: { x, y },
        knob,
        dots,
        onDisc: false,
        underPointer: null,
      });
    expect(at(100 + GIZMO.knobPx / 2 - 0.5, 100)).toBe("turn");
    expect(at(100 + GIZMO.knobPx / 2 + 0.5, 100)).toBeNull();
    expect(at(200, 100 + GIZMO.dotPx / 2 - 0.5)).toBe("dot");
    expect(at(300, 100 + GIZMO.dotPx / 2 + 0.5)).toBeNull();
  });

  // Why: a fingertip is wider than a mouse pointer; in AR a dot of 30 px is
  // missed. The editor's own grips must not grow by it.
  it("widens a grip to the finger's width when asked, and only then", () => {
    const at = {
      pointer: { x: 100, y: 122 },
      knob: null,
      dots: [{ x: 100, y: 100 }],
      onDisc: false,
      underPointer: null,
    };
    expect(handleAt(at)).toBeNull();
    expect(handleAt({ ...at, leastGripPx: 48 })).toBe("dot");
    expect(
      handleAt({ ...at, pointer: { x: 100, y: 125 }, leastGripPx: 48 }),
    ).toBeNull();
  });

  it("takes the handle nearest the pointer when two overlap", () => {
    expect(
      handleAt({
        pointer: { x: 112, y: 100 },
        knob,
        dots: [{ x: 120, y: 100 }],
        onDisc: true,
        underPointer: null,
      }),
    ).toBe("dot");
  });

  // Why: only the disc moves an item. A large item (an ambient sound's
  // glow, a model) covers much of the view; when its body moved it, every
  // drag meant to turn the camera shifted the item instead. One case per
  // thing that can lie under a press.
  describe("one case per thing under the press", () => {
    const base = { pointer: { x: 0, y: 0 }, knob, dots };

    it("the selected item's body, off the disc: the camera's (a tap selects)", () => {
      expect(
        handleAt({ ...base, onDisc: false, underPointer: "selected" }),
      ).toBeNull();
    });

    it("the disc: moves", () => {
      expect(handleAt({ ...base, onDisc: true, underPointer: null })).toBe(
        "move",
      );
    });

    it("the disc under the selected item's own body: moves", () => {
      // A pin or a model stands on its disc; from most views its body
      // covers the disc's middle, which must still move it.
      expect(
        handleAt({ ...base, onDisc: true, underPointer: "selected" }),
      ).toBe("move");
    });

    it("the turn knob: turns, over the body and the disc", () => {
      expect(
        handleAt({
          ...base,
          pointer: knob,
          onDisc: true,
          underPointer: "selected",
        }),
      ).toBe("turn");
    });

    it("a size dot: sizes, over the body and the disc", () => {
      expect(
        handleAt({
          ...base,
          pointer: { x: 200, y: 100 },
          onDisc: true,
          underPointer: "selected",
        }),
      ).toBe("dot");
    });

    it("another item, even over the disc: no handle, so a click selects it", () => {
      expect(
        handleAt({ ...base, onDisc: true, underPointer: "other" }),
      ).toBeNull();
      expect(
        handleAt({ ...base, onDisc: false, underPointer: "other" }),
      ).toBeNull();
    });

    // Why: a folder has no body of its own; its items are what a creator
    // sees and grabs, so each member's body moves the whole folder, and the
    // small disc at the pivot wins over whatever stands under it (it is
    // drawn over the scene). Another object still takes no handle.
    describe("with body grips (a folder)", () => {
      const grips = { ...base, bodyGrips: true };
      it("a member's body, off the disc: moves", () => {
        expect(
          handleAt({ ...grips, onDisc: false, underPointer: "selected" }),
        ).toBe("move");
      });
      it("the disc, even over another object: moves", () => {
        expect(
          handleAt({ ...grips, onDisc: true, underPointer: "other" }),
        ).toBe("move");
      });
      it("another object off the disc: no handle; empty ground: the camera's", () => {
        expect(
          handleAt({ ...grips, onDisc: false, underPointer: "other" }),
        ).toBeNull();
        expect(
          handleAt({ ...grips, onDisc: false, underPointer: null }),
        ).toBeNull();
      });
      it("the knob and the dots still come first", () => {
        expect(
          handleAt({
            ...grips,
            pointer: knob,
            onDisc: true,
            underPointer: "selected",
          }),
        ).toBe("turn");
        expect(
          handleAt({
            ...grips,
            pointer: { x: 200, y: 100 },
            onDisc: false,
            underPointer: "other",
          }),
        ).toBe("dot");
      });
    });

    it("empty ground: the camera's", () => {
      expect(
        handleAt({ ...base, onDisc: false, underPointer: null }),
      ).toBeNull();
    });
  });

  // Why: with the body no longer a grip, the disc is the one way to move
  // an item, so it must stay a fair touch target wherever the camera is.
  // Swept over camera distances of 5-300 m, a 50 degree lens and the
  // short side of a phone (390 px) and a desktop view (900 px): the disc
  // is never under 32 px across its radius for an item, nor 26 px for a
  // station, and never under its metre floor.
  it("keeps the move disc at least its touch size from 5 m to 300 m", () => {
    for (const viewportPx of [390, 900]) {
      for (const distanceM of [5, 10, 20, 50, 100, 200, 300]) {
        const mpp = (distanceM * viewHeightAtOneM(50)) / viewportPx;
        const item = gizmoLayout(ITEM, mpp);
        const disc = gizmoLayout(station(25), mpp);
        expect(item.moveM / mpp).toBeGreaterThanOrEqual(
          GIZMO.itemRingPx - 1e-9,
        );
        expect(item.moveM).toBeGreaterThanOrEqual(GIZMO.itemRingMinM);
        expect(disc.moveM / mpp).toBeGreaterThanOrEqual(
          GIZMO.stationMovePx - 1e-9,
        );
        expect(disc.moveM).toBeGreaterThanOrEqual(GIZMO.stationMoveMinM);
      }
    }
  });

  it("puts the knob and the dots before anything under them", () => {
    expect(
      handleAt({
        pointer: knob,
        knob,
        dots: [],
        onDisc: true,
        underPointer: "other",
      }),
    ).toBe("turn");
  });

  it("answers only a dot when the middle and the knob are no handles (a locked station)", () => {
    const base = { knob, dots, posable: false } as const;
    expect(
      handleAt({ ...base, pointer: knob, onDisc: true, underPointer: null }),
    ).toBeNull();
    expect(
      handleAt({
        ...base,
        pointer: { x: 0, y: 0 },
        onDisc: true,
        underPointer: "selected",
      }),
    ).toBeNull();
    expect(
      handleAt({
        ...base,
        pointer: { x: 200, y: 100 },
        onDisc: true,
        underPointer: null,
      }),
    ).toBe("dot");
  });
});

describe("the drag maths", () => {
  it("measures bearings clockwise from north (east +x, north -z)", () => {
    const o = { x: 0, z: 0 };
    expect(compassDeg(o, { x: 0, z: -1 })).toBeCloseTo(0, 9);
    expect(compassDeg(o, { x: 1, z: 0 })).toBeCloseTo(90, 9);
    expect(compassDeg(o, { x: 0, z: 1 })).toBeCloseTo(180, 9);
    expect(compassDeg(o, { x: -1, z: 0 })).toBeCloseTo(-90, 9);
    expect(angleDiffDeg(350, 10)).toBeCloseTo(20, 9);
    expect(angleDiffDeg(10, 350)).toBeCloseTo(-20, 9);
    // Why: the turn is the framework's `bearingDeltaDeg(b, a)`, in
    // (-180, 180], so a half turn either way reads as +180, never -180.
    // Pinned so a local copy with the other boundary shows up as red.
    expect(angleDiffDeg(0, 180)).toBe(180);
    expect(angleDiffDeg(180, 0)).toBe(180);
    expect(angleDiffDeg(0, 179)).toBe(179);
    expect(angleDiffDeg(0, 181)).toBe(-179);
  });

  it("a half-turn sweep bends to +max and turns a heading by half a turn", () => {
    // Why: a half turn has no signed direction, so a bend swept by exactly
    // half a turn clamps to the end the shared helper's boundary picks
    // (+180, so +max); a heading wraps and lands on one bearing either way.
    expect(bentDeg(0, 0, 180, false, 60)).toBe(60);
    expect(bentDeg(0, 180, 0, false, 60)).toBe(60);
    expect(turnedHeadingDeg(30, 0, 180, false)).toBe(210);
  });

  it("turns by the knob's sweep to whole degrees, or 15 with Shift", () => {
    expect(turnedHeadingDeg(30, 0, 44.6, false)).toBe(75);
    expect(turnedHeadingDeg(30, 0, 44.6, true)).toBe(75);
    expect(turnedHeadingDeg(30, 0, 50, true)).toBe(75);
    expect(turnedHeadingDeg(350, 0, 20, false)).toBe(10);
    expect(turnedHeadingDeg(10, 0, -20, false)).toBe(350);
  });

  it("sets a station's radius in half metres, tenths with Shift, within 2-300 m", () => {
    expect(RADIUS).toEqual({ min: 2, max: 300 });
    expect(draggedRadiusM(12.34, false, RADIUS)).toBe(12.5);
    expect(draggedRadiusM(12.34, true, RADIUS)).toBe(12.3);
    expect(draggedRadiusM(0.2, false, RADIUS)).toBe(2);
    expect(draggedRadiusM(9000, false, RADIUS)).toBe(300);
  });

  it("scales a model's size with the dot's distance, to 3 digits, within 0.05-500 m", () => {
    expect(SIZE).toEqual({ min: 0.05, max: 500 });
    expect(draggedSizeM(2, 4, 8, SIZE)).toBe(4);
    expect(draggedSizeM(2.4, 3, 4, SIZE)).toBe(3.2);
    expect(draggedSizeM(1.234, 1, 1, SIZE)).toBe(1.23);
    expect(draggedSizeM(1, 10, 0, SIZE)).toBe(0.05);
    expect(draggedSizeM(400, 1, 10, SIZE)).toBe(500);
  });

  // Why: the bounds are the placement row's, so a row with other bounds
  // (a picture's width) is held to its own, not to a model's.
  it("holds a dot to the bounds it is given", () => {
    expect(draggedSizeM(1, 1, 100, { min: 0.1, max: 50 })).toBe(50);
    expect(draggedRadiusM(1, false, { min: 5, max: 10 })).toBe(5);
  });

  it("keeps any dragged radius and size inside the format's bounds", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 1e6, noNaN: true }),
        fc.boolean(),
        fc.double({ min: 0.05, max: 500, noNaN: true }),
        fc.double({ min: 0.2, max: 1e3, noNaN: true }),
        (d, fine, size0, d0) => {
          const r = draggedRadiusM(d, fine, RADIUS);
          expect(r).toBeGreaterThanOrEqual(2);
          expect(r).toBeLessThanOrEqual(300);
          const s = draggedSizeM(size0, d0, d, SIZE);
          expect(s).toBeGreaterThanOrEqual(0.05);
          expect(s).toBeLessThanOrEqual(500);
        },
      ),
    );
  });
});

describe("the scene's keys", () => {
  it("nudges 0.1 m east and north by the arrows, 1 m with Shift", () => {
    expect(sceneKey(key("ArrowRight"))).toEqual({
      kind: "nudge",
      eastM: 0.1,
      northM: 0,
    });
    expect(sceneKey(key("ArrowLeft"))).toEqual({
      kind: "nudge",
      eastM: -0.1,
      northM: 0,
    });
    expect(sceneKey(key("ArrowUp", { shiftKey: true }))).toEqual({
      kind: "nudge",
      eastM: 0,
      northM: 1,
    });
    expect(sceneKey(key("ArrowDown"))).toEqual({
      kind: "nudge",
      eastM: 0,
      northM: -0.1,
    });
  });

  it("turns 5 degrees with Q and E and Alt+Left/Right, 15 with Shift", () => {
    expect(sceneKey(key("KeyE", { key: "e" }))).toEqual({
      kind: "turn",
      deg: 5,
    });
    expect(sceneKey(key("KeyQ", { key: "Q", shiftKey: true }))).toEqual({
      kind: "turn",
      deg: -15,
    });
    expect(sceneKey(key("ArrowRight", { altKey: true }))).toEqual({
      kind: "turn",
      deg: 5,
    });
    expect(
      sceneKey(key("ArrowLeft", { altKey: true, shiftKey: true })),
    ).toEqual({ kind: "turn", deg: -15 });
    // Alt with Up and Down still nudges, as the design does.
    expect(sceneKey(key("ArrowUp", { altKey: true }))).toEqual({
      kind: "nudge",
      eastM: 0,
      northM: 0.1,
    });
  });

  it("lifts with PageUp and PageDown, 0.1 m or 1 m", () => {
    expect(sceneKey(key("PageUp"))).toEqual({ kind: "lift", m: 0.1 });
    expect(sceneKey(key("PageDown", { shiftKey: true }))).toEqual({
      kind: "lift",
      m: -1,
    });
  });

  it("deletes with Delete and Backspace, duplicates with Ctrl+D or Cmd+D", () => {
    expect(sceneKey(key("Delete"))).toEqual({ kind: "delete" });
    expect(sceneKey(key("Backspace"))).toEqual({ kind: "delete" });
    expect(sceneKey(key("KeyD", { key: "d", ctrlKey: true }))).toEqual({
      kind: "duplicate",
    });
    expect(sceneKey(key("KeyD", { key: "d", metaKey: true }))).toEqual({
      kind: "duplicate",
    });
    expect(sceneKey(key("KeyD", { key: "d" }))).toBeNull();
  });

  it("leaves the keys the shell and the page answer to them", () => {
    for (const k of [
      key("KeyT", { key: "t" }),
      key("KeyF", { key: "f" }),
      key("Home"),
      key("Escape"),
      key("KeyZ", { key: "z", ctrlKey: true }),
      key("KeyZ", { key: "Z", ctrlKey: true, shiftKey: true }),
      key("KeyY", { key: "y", ctrlKey: true }),
      key("ArrowRight", { ctrlKey: true }),
    ]) {
      expect(sceneKey(k), k.code).toBeNull();
    }
  });

  it("uses the design's steps", () => {
    expect(KEY_STEPS).toEqual({
      nudgeM: 0.1,
      nudgeShiftM: 1,
      turnDeg: 5,
      turnShiftDeg: 15,
      liftM: 0.1,
      liftShiftM: 1,
    });
  });
});

// Why: the lens arithmetic (the view's height at 1 m, 2 tan(fov / 2)) was
// written out in three 3D-editor modules (one rule, one
// implementation); the gizmo's sprites, the billboards and a
// code's size on screen must agree on it.
describe("viewHeightAtOneM", () => {
  it("is 2 tan(fov / 2): 2 m at 90 degrees, about 0.9326 m at 50", () => {
    expect(viewHeightAtOneM(90)).toBeCloseTo(2, 12);
    expect(viewHeightAtOneM(50)).toBeCloseTo(0.932615, 6);
    expect(viewHeightAtOneM(60)).toBeCloseTo(2 / Math.sqrt(3), 12);
  });
});

describe("norm360", () => {
  // Why this test matters: a stored heading passes through here on every
  // read and every turn of a heading-only pose (`pose-edits.ts`), so a
  // wrap through `x + 360` would turn a written 12.3 into
  // 12.300000000000011 and the edited tour would no longer hold the
  // number the author typed.
  it("returns an in-range heading exactly, and wraps the rest into [0, 360)", () => {
    expect(norm360(12.3)).toBe(12.3);
    expect(norm360(0.1)).toBe(0.1);
    expect(Object.is(norm360(-0), 0)).toBe(true);
    expect(norm360(-10)).toBe(350);
    expect(norm360(370)).toBe(10);
    expect(norm360(360)).toBe(0);
    expect(norm360(Number.NaN)).toBeNaN();
  });
});
