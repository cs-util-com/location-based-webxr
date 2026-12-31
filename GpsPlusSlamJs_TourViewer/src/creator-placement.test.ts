/**
 * Placing an item of any kind at the ring.
 *
 * Why these tests matter: every kind the editor adds goes through one way
 * here, and a creator in the field sees only its result. One that turned its
 * back, stood in the wrong frame, landed unselected or left no way back
 * would have to be found and repaired by hand, or not be noticed at all.
 */
import fc from "fast-check";
import { MIN_ALIGNMENT_SAMPLES } from "gps-plus-slam-app-framework/ar/qr/qr-mint-level";
import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";
import { createEmptyTourManifest } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { Group, Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import type { UnplacedItem } from "./ar-add-host.js";
import { objectPoseNue } from "./content-placement.js";
import {
  wireCreatorPlacement,
  type CreatorPlacementDom,
} from "./creator-placement.js";
import { creatorSelectionActions as act } from "./creator-selection-slice.js";
import type { UndoOffer } from "./creator-undo.js";
import { tourManifestIs } from "./test-support/open-tour.js";
import { createTourViewerSession } from "./tour-viewer-session.js";

const ZERO = { lat: 47.5, lon: 8.7 };

function element() {
  const handlers = new Map<string, () => void>();
  return {
    hidden: true,
    disabled: false,
    value: "",
    placeholder: "",
    textContent: "",
    focus: () => undefined,
    setAttribute: () => undefined,
    removeAttribute: () => undefined,
    addEventListener: (type: string, run: () => void) =>
      handlers.set(type, run),
    click: () => handlers.get("click")?.(),
  };
}

interface At {
  readonly north: number;
  readonly east: number;
}

function setUp({
  ring = { north: 3, east: 1 },
  creator = { north: 0, east: 0 },
  yawDeg = 0,
  draw = () => undefined,
}: {
  readonly ring?: At;
  readonly creator?: At | null;
  /** The world group's turn about up against odometry. */
  readonly yawDeg?: number;
  /** Draws the scene. */
  readonly draw?: () => void;
} = {}) {
  const ctx = createTourViewerSession();
  ctx.session = {} as never;
  tourManifestIs(ctx, "settled");
  ctx.tourDocument.open(createEmptyTourManifest());
  const page = {
    visible: true,
    status: "running",
    ring,
    fixes: MIN_ALIGNMENT_SAMPLES,
  };
  const group = new Group();
  group.rotation.y = (yawDeg * Math.PI) / 180;
  group.updateMatrixWorld();
  ctx.reticle = {
    isVisible: () => page.visible,
    // The ring lies in the group: `ring` is its place in odometry.
    getWorldNormal: (v: Vector3) => v.set(0, 1, 0),
    getWorldPosition: (v: Vector3) =>
      group.localToWorld(v.set(page.ring.north, 0.2, page.ring.east)),
  } as never;
  const gpsData = {
    zero: ZERO,
    gpsEvents: {
      alignmentMatrix: group.matrixWorld.toArray(),
      gpsPositions: [],
    },
  };
  const dom = Object.fromEntries(
    ["addButton", "pinLabel", "pinSave", "pinCancel", "photoButton"].map(
      (key) => [key, element()],
    ),
  ) as unknown as Record<keyof CreatorPlacementDom, ReturnType<typeof element>>;
  const offers: UndoOffer[] = [];
  const selected = vi.fn<(id: string) => void>();
  const settleLate = vi.fn();
  const placement = wireCreatorPlacement({
    ctx,
    arStore: { getState: () => ({ gpsData }), dispatch: vi.fn() } as never,
    arController: { getState: () => ({ status: page.status }) } as never,
    seams: {
      getArWorldGroup: () => group,
      // Raw WebXR: x east, z south.
      getArPose: () =>
        creator === null
          ? null
          : { position: { x: creator.east, y: 1.6, z: -creator.north } },
      encodeFrameJpeg: vi.fn(),
    } as never,
    dom: dom as unknown as CreatorPlacementDom,
    alignmentPicks: { notePlaced: vi.fn(), noteStation: vi.fn() },
    draft: { warnNoBackup: vi.fn() },
    previews: { sync: draw },
    alignmentInfo: () => ({
      hasMatrix: true,
      sampleCount: page.fixes,
    }),
    sizeOf: () => 0.16,
    settledVisit: () => undefined,
    lateArrival: vi.fn(),
    settleLate,
    placedNow: selected,
    offerUndo: (offer) => {
      offers.push(offer);
    },
    sayWritten: (writes) => writes,
    render: vi.fn(),
  });
  const entries = () => ctx.tourDocument.entries();
  return { ctx, page, dom, placement, offers, selected, settleLate, entries };
}

type Page = ReturnType<typeof setUp>;

const video: UnplacedItem = {
  id: "clip",
  kind: "video",
  view: "screen",
  video: "v",
  widthM: 1.6,
};
const longText: UnplacedItem = {
  id: "words",
  kind: "longText",
  view: "reading",
  title: "New long text 1",
  body: "Write the text here.",
};

/** Where the front of something turned by `rotation` looks (x north, y up,
 *  z east): every drawing's front is its own +z. */
const frontOf = (rotation: readonly number[] | undefined) =>
  new Vector3(0, 0, 1).applyQuaternion(
    new Quaternion(...(rotation as [number, number, number, number])),
  );

/** The world's front of an item, from its stored pose. */
const worldFront = (geo: QrGeoPose) =>
  frontOf(objectPoseNue(geo, ZERO).rotationNue);

describe("an item placed at the ring", () => {
  it("stands at the ring, rigid in this visit", () => {
    const { placement, entries } = setUp();
    placement.placeNew(video);
    const [entry] = entries();
    expect(entry?.object).toMatchObject({ kind: "video", widthM: 1.6 });
    expect(entry?.placement?.local.position[0]).toBeCloseTo(3);
    expect(entry?.placement?.local.position[1]).toBeCloseTo(0.2);
    expect(entry?.placement?.local.position[2]).toBeCloseTo(1);
    expect(entry?.placement?.facing).toBe("room");
  });

  it("stands as far over the ground as its middle has to", () => {
    // Why this test matters: a picture's pose is its middle, so at the
    // ring's own height the lower half of it would be in the ground.
    const { placement, entries } = setUp();
    placement.placeNew(video, 0.75);
    const [entry] = entries();
    expect(entry?.placement?.local.position[1]).toBeCloseTo(0.95);
    const { positionNue } = objectPoseNue(entry!.object.geo, ZERO);
    expect(positionNue[1]).toBeCloseTo(0.95, 3);
  });

  it("faces the creator, upright, from every side and in any frame", () => {
    const coordinate = fc.double({ min: -8, max: 8, noNaN: true });
    const spot = fc.record({ north: coordinate, east: coordinate });
    fc.assert(
      fc.property(
        spot,
        spot,
        fc.integer({ min: -180, max: 180 }),
        (ring, creator, yawDeg) => {
          const away = Math.hypot(
            creator.north - ring.north,
            creator.east - ring.east,
          );
          fc.pre(away > 0.1);
          const { placement, entries } = setUp({ ring, creator, yawDeg });
          placement.placeNew(video);
          const [entry] = entries();
          const front = frontOf(entry?.placement?.local.rotation);
          expect(front.y).toBeCloseTo(0, 6);
          expect(front.x).toBeCloseTo((creator.north - ring.north) / away, 4);
          expect(front.z).toBeCloseTo((creator.east - ring.east) / away, 4);
          // The stored pose faces the same way in the world.
          const turned = front
            .clone()
            .applyMatrix4(
              new Matrix4().makeRotationY((yawDeg * Math.PI) / 180),
            );
          const stored = worldFront(entry!.object.geo);
          expect(stored.distanceTo(turned)).toBeLessThan(1e-3);
        },
      ),
      { numRuns: 60 },
    );
  });

  it("points a ground arrow away from the creator, whose way it shows", () => {
    const { placement, dom, entries } = setUp({
      ring: { north: 2, east: 0 },
    });
    placement.startText("ground");
    dom.pinLabel.value = "This way";
    dom.pinSave.click();
    const [entry] = entries();
    expect(entry?.object).toMatchObject({
      view: "ground",
      caption: "This way",
    });
    expect(frontOf(entry?.placement?.local.rotation).x).toBeCloseTo(1);
  });

  it.each([
    [
      "a long text, whose plate turns by itself",
      longText,
      { north: 0, east: 0 },
    ],
    ["any item while the phone's place is not known", video, null],
  ])("leaves the facing to the compass for %s", (_what, item, creator) => {
    const { placement, entries } = setUp({ creator });
    placement.placeNew(item);
    expect(entries()[0]?.placement?.facing).toBe("geo");
  });

  // Why this test matters: the item is in the tour before it is drawn. Without
  // the words and the Undo the creator would place it a second time.
  it("is said, offered for Undo and selected though drawing the scene threw", async () => {
    const { ctx, placement, offers, selected, entries } = setUp({
      draw: () => {
        throw new Error("no scene");
      },
    });
    expect(placement.placeNew(video)).toBeNull();
    expect(ctx.placementNote).toMatch(/^Video placed.* 1 item placed\.$/);
    expect(selected).toHaveBeenCalledWith("clip");
    await expect(offers[0]?.run(false)).resolves.toBe(true);
    expect(entries()).toEqual([]);
  });

  it("is selected at once and named in the note", () => {
    const { placement, selected, ctx } = setUp();
    placement.placeNew(longText);
    expect(selected.mock.calls).toEqual([["words"]]);
    expect(ctx.placementNote).toBe("Long text placed · 1 item placed.");
  });

  it("goes with one Undo, its station too", async () => {
    const { placement, offers, entries, ctx } = setUp();
    placement.placeNew(video);
    expect(offers.map((o) => o.target)).toEqual(["placing a video"]);
    expect(ctx.tourDocument.state().stations).toHaveLength(1);
    expect(await offers[0]?.run(false)).toBe(true);
    expect(entries()).toEqual([]);
    expect(ctx.tourDocument.manifest()?.stations).toEqual([]);
  });

  it("starts its own station once, when that is armed", () => {
    const { placement, entries, ctx } = setUp();
    placement.placeNew(longText);
    ctx.tourDocument.armNewStation(true);
    placement.placeNew(video);
    const [first, second] = entries().map((e) => e.object.station);
    expect(second).toBeDefined();
    expect(second).not.toBe(first);
    expect(ctx.tourDocument.newStationArmed()).toBe(false);
  });

  it("is not placed without a surface, and says it as for a pin", () => {
    const { placement, page, entries, ctx } = setUp();
    page.visible = false;
    ctx.tourDocument.armNewStation(true);
    const why = placement.placeNew(video);
    expect(entries()).toEqual([]);
    const said = ctx.placementNote;
    expect(why).toBe(said);
    expect(said).toMatch(/^Point the phone at a surface until the ring/);
    // The arm is still there for the next try.
    expect(ctx.tourDocument.newStationArmed()).toBe(true);
    ctx.placementNote = null;
    placement.startText("sign");
    expect(ctx.placementNote).toBe(said);
  });

  // Why: the list closes with the press. Without a word the item is gone, and
  // with the wrong one the creator looks for a surface that is there.
  it.each([
    [
      "the camera view is over",
      (p: Page) => {
        p.page.status = "stopping";
      },
      /camera view/,
    ],
    [
      "a Finish runs",
      (p: Page) => p.ctx.tourDocument.finishClaimed(),
      /zip is rebuilt/,
    ],
    [
      "no tour is open",
      (p: Page) => {
        p.ctx.session = null;
      },
      /hung code/,
    ],
    [
      "the tour still opens",
      (p: Page) => tourManifestIs(p.ctx, "pending"),
      /still opening/,
    ],
    [
      "the tour did not read",
      (p: Page) => tourManifestIs(p.ctx, "broken"),
      /did not read/,
    ],
    [
      "the phone is not lined up",
      (p: Page) => {
        p.page.fixes = 0;
      },
      /GPS/,
    ],
  ] as const)(
    "is not placed while %s, and that is said, as for a short text",
    (_what, lock, words) => {
      const locked = setUp();
      const { placement, entries, ctx, dom } = locked;
      lock(locked);
      const why = placement.placeNew(video);
      expect(why).toMatch(words);
      expect(entries()).toEqual([]);
      expect(ctx.placementNote).toBe(why);
      for (const press of [
        () => placement.startText("sign"),
        () => dom.pinSave.click(),
      ]) {
        ctx.placementNote = null;
        press();
        expect(ctx.placementNote).toBe(why);
        expect(dom.pinLabel.hidden).toBe(true);
      }
    },
  );

  // Why: a chosen file can land while the creator types into another item's
  // sheet or moves it. Selected then, the new item took the sheet, and the
  // rest of the words went into its title.
  it.each([
    ["a sheet is open", [act.sheetOpening(), act.sheetOpened()]],
    ["a sheet is on its way", [act.sheetOpening()]],
    [
      "a finger holds an item",
      [act.fingersReady({ ready: true }), act.itemHeld({ held: true })],
    ],
  ])("is placed, and not selected, while %s", (_what, steps) => {
    const { placement, selected, entries, offers, ctx } = setUp();
    placement.placeNew(longText);
    ctx.store.dispatch(act.selected({ id: "words" }));
    selected.mockClear();
    for (const step of steps) ctx.store.dispatch(step);
    placement.placeNew(video);
    expect(entries()).toHaveLength(2);
    expect(selected).not.toHaveBeenCalled();
    expect(offers).toHaveLength(2);
  });
});

describe("a short text", () => {
  it.each([
    ["pin", "The pin's text", "Save the pin", 'Pin "Gate" placed'],
    ["sign", "The sign's text", "Save the sign", 'Sign "Gate" placed'],
    [
      "edgeHint",
      "The edge hint's text",
      "Save the edge hint",
      'Edge hint "Gate" placed',
    ],
    [
      "ground",
      "The ground arrow's text",
      "Save the ground arrow",
      'Ground arrow "Gate" placed',
    ],
  ])("asks for its words, then stands as a %s", (view, asks, save, note) => {
    const { placement, dom, entries, ctx, selected } = setUp();
    placement.startText(view);
    expect(dom.pinLabel.hidden).toBe(false);
    expect(dom.pinLabel.placeholder).toBe(asks);
    expect(dom.pinSave.textContent).toBe(save);
    dom.pinLabel.value = "Gate";
    dom.pinSave.click();
    expect(entries()[0]?.object).toMatchObject({ view, caption: "Gate" });
    expect(ctx.placementNote).toContain(note);
    expect(selected).toHaveBeenCalledOnce();
    expect(dom.pinLabel.hidden).toBe(true);
  });
});
