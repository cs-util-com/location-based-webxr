/**
 * `creator-previews.ts` on its own, with the photo decoder injected: the
 * composed suites cannot decode a texture in node (`decodeFrameTexture`
 * needs `createImageBitmap`), so which BYTES a photo preview is decoded
 * from is invisible to them.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  BoxGeometry,
  type Camera,
  Group,
  Mesh,
  type Matrix4,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  Quaternion,
  Texture,
  Vector3,
} from "three";
import type { TourAsset } from "gps-plus-slam-app-framework/ar/tour-assets";
import type { TourBlock } from "gps-plus-slam-app-framework/ar/tour-blocks";
import {
  createEmptyTourManifest,
  type TourManifest,
  type TourObject,
  type TourPicture,
  type TourStation,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { tourObjects } from "gps-plus-slam-app-framework/ar/tour-station-pose";
import { createSlamAppStore } from "gps-plus-slam-app-framework/state";
import { NullStorageBackend } from "gps-plus-slam-app-framework/storage";
import { writeArPose } from "./ar-pose-write.js";
import { objectPoseNue, renderTourStation } from "./content-placement.js";
import { pickObject } from "./object-pick.js";
import {
  notShownNote,
  wireCreatorPreviews,
  type CreatorPreviewDrawings,
} from "./creator-previews.js";
import type { AuthoringObject } from "./object-editing.js";
import { BLOCK_PLACEMENT } from "./placement/placement-rows.js";
import type { TourSession } from "./tour-session.js";
import {
  createTourViewerSession,
  createTourViewerStore,
  type TourViewerStore,
} from "./tour-viewer-session.js";
import {
  mountedWorldPartSet,
  worldEnv,
  unmountWorldPart,
  type WorldEnv,
  type WorldPart,
} from "./world-part.js";

const ZERO = { lat: 47.5, lon: 8.7 };

// A hosted item is placed through its station's frame, whose geodesy the
// core's licence gates (as `main.ts` activates it at boot).
createSlamAppStore({ storageBackend: new NullStorageBackend() });

function photo(id: string): TourPicture {
  return {
    id,
    kind: "picture",
    view: "plane",
    image: id,
    widthM: 1,
    imageAsset: {
      id: id,
      path: `content/${id}.jpg`,
      kind: "image",
      width: 4,
      height: 3,
    },
    createdAtIso: "2026-10-06T00:00:00.000Z",
    geo: { lat: 47.5, lon: 8.7, alt: 400, rotation: [0, 0, 0, 1] },
  };
}

/** A hosted object with nothing on this device: its preview's bytes come
 *  from the Finish's keep, or else from the zip. */
function hosted(object: TourObject): AuthoringObject {
  return { object, hosted: true, changed: false, placed: null };
}

function harness(
  objects: readonly AuthoringObject[],
  options: {
    drawings?: CreatorPreviewDrawings;
    assets?: readonly TourAsset[];
    /** The open tour (its stations hold the hosted items); else one
     *  with `assets` and no station. */
    manifest?: TourManifest;
    modelScene?: Object3D;
    camera?: Camera;
    selected?: string;
    viewHeightPx?: number;
    /** Every photo's decode rejects. */
    decodeFails?: boolean;
    /** The AR world group (its matrix is the visit's alignment). */
    worldGroup?: Group;
  } = {},
) {
  const ctx = createTourViewerSession();
  if (options.manifest !== undefined) {
    ctx.tourDocument.open(options.manifest);
  } else if (options.assets !== undefined) {
    ctx.tourDocument.open({
      ...createEmptyTourManifest(),
      assets: [...options.assets],
    });
  }
  const camera = { value: options.camera ?? null };
  const models: Blob[] = [];
  const modelScene = options.modelScene ?? new Object3D();
  const zipBytes = new Blob(["zip"]);
  const zipReads: string[] = [];
  ctx.session = {
    loadContentEntry: (name: string) => {
      zipReads.push(name);
      return Promise.resolve(zipBytes);
    },
  } as unknown as TourSession;
  const real = createTourViewerStore();
  const arStore = {
    ...real,
    getState: () => ({ ...real.getState(), gpsData: { zero: ZERO } }) as never,
  } as unknown as TourViewerStore;
  const scene = new Group();
  const decoded: Blob[] = [];
  /** Each report: the items missing now, as [id, why]. */
  const notShown: [string, string][][] = [];
  const previews = wireCreatorPreviews({
    ctx,
    arStore,
    seams: {
      getScene: () => scene,
      getArWorldGroup: () => options.worldGroup ?? null,
      createLabel: () => ({ object: new Object3D(), dispose: () => undefined }),
      getViewerCamera: () => camera.value,
      loadGlbModel: (blob) => {
        models.push(blob);
        return Promise.resolve(modelScene);
      },
      enableClipping: () => undefined,
    },
    creator: true,
    objects: () => objects,
    selected: () => options.selected ?? null,
    viewHeightPx: () => options.viewHeightPx ?? 0,
    decodePhoto: (blob) => {
      decoded.push(blob);
      return options.decodeFails === true
        ? Promise.reject(new Error("cannot decode"))
        : Promise.resolve(new Texture());
    },
    notShown: () => {
      notShown.push(previews.notShownNow().map((m) => [m.object.id, m.why]));
    },
    ...(options.drawings === undefined ? {} : { drawings: options.drawings }),
  });
  const settled = async (): Promise<void> => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  };
  return {
    ctx,
    scene,
    previews,
    decoded,
    notShown,
    zipBytes,
    zipReads,
    settled,
    camera,
    models,
    modelScene,
  };
}

type WorldFrame = Parameters<NonNullable<WorldPart["update"]>>[0];

/** The world door as the creator's previews ask it, recorded: each block
 *  with the environment it came with, each part it gave. */
function recordingDoor() {
  const asked: { block: TourBlock; env: WorldEnv }[] = [];
  type Recorded = WorldPart & { frames: WorldFrame[]; disposed: boolean };
  const parts = new Map<string, Recorded>();
  const stands: string[] = [];
  const stand = (block: { readonly id: string }) => {
    stands.push(block.id);
    return { object: new Object3D(), dispose: () => undefined };
  };
  const drawings: CreatorPreviewDrawings = {
    worldPart: (block, env) => {
      asked.push({ block, env });
      const part: Recorded = {
        object: new Object3D(),
        frames: [],
        disposed: false,
        update(frame) {
          part.frames.push(frame);
        },
        dispose() {
          part.disposed = true;
          unmountWorldPart(part);
        },
      };
      parts.set(block.id, part);
      return part;
    },
    makeLectern: stand,
    makeReadingSign: stand,
  };
  return { asked, parts, stands, drawings };
}

describe("creator-previews: a photo's bytes", () => {
  // Why this test matters: a Finish takes a photo out of the page's work
  // while the hosted zip does not carry its bytes yet (the creator still
  // has to upload the rebuilt file). Its preview must decode the bytes the
  // Finish kept; reading the zip instead finds nothing and the photo
  // vanishes from the scene until the next open.
  it("decodes the bytes a Finish kept, not the hosted zip's", async () => {
    const h = harness([hosted(photo("g"))]);
    const kept = new Blob(["kept"]);
    h.previews.keepFinishedPhoto("g", kept);
    h.previews.sync();
    await h.settled();
    expect(h.decoded).toEqual([kept]);
    expect(h.zipReads).toEqual([]);
    expect(h.ctx.placedPreviews.has("g")).toBe(true);
  });

  // The positive control: without a kept copy the zip is read, so the test
  // above distinguishes the two sources.
  it("reads a hosted photo from the zip when no Finish kept its bytes", async () => {
    const h = harness([hosted(photo("g"))]);
    h.previews.sync();
    await h.settled();
    expect(h.zipReads).toEqual(["content/g.jpg"]);
    expect(h.decoded).toEqual([h.zipBytes]);
  });

  // Why this test matters: the kept bytes belong to the tour they were
  // finished in; a tour close must not hand them to the next tour's photo
  // of the same id.
  it("forgets the kept bytes when the tour closes", async () => {
    const h = harness([hosted(photo("g"))]);
    h.previews.keepFinishedPhoto("g", new Blob(["kept"]));
    h.previews.reset();
    h.previews.sync();
    await h.settled();
    expect(h.decoded).toEqual([h.zipBytes]);
  });
});

describe("creator-previews: an item drawn anew", () => {
  const model = (sizeM: number, id = "m"): TourObject => ({
    id,
    kind: "model",
    view: "placed",
    asset: "arch",
    sizeM,
    createdAtIso: "2026-10-06T00:00:00.000Z",
    geo: { lat: 47.5001, lon: 8.7001, alt: 401, rotation: [0, 0, 0, 1] },
  });

  /** A tour of one model whose parts are ready only when told. */
  function editedModel() {
    const files: { arrive: () => void; fail: () => void }[] = [];
    const parts: { disposed: boolean; frames: number }[] = [];
    let throws = false;
    const stand = () => ({
      object: new Object3D(),
      dispose: () => undefined,
    });
    const objects = [hosted(model(2))];
    const h = harness(objects, {
      camera: new PerspectiveCamera(),
      drawings: {
        worldPart: () => {
          if (throws) throw new Error("no canvas");
          const seen = { disposed: false, frames: 0 };
          parts.push(seen);
          const part: WorldPart = {
            object: new Object3D(),
            ready: new Promise<void>((resolve, reject) => {
              files.push({
                arrive: resolve,
                fail: () => {
                  reject(new Error("offline"));
                },
              });
            }),
            update: () => {
              seen.frames += 1;
            },
            dispose() {
              seen.disposed = true;
              unmountWorldPart(part);
            },
          };
          return part;
        },
        makeLectern: stand,
        makeReadingSign: stand,
      },
    });
    const settled = async (): Promise<void> => {
      await h.settled();
      await h.settled();
    };
    return {
      ...h,
      files,
      parts,
      settled,
      /** The model drawn and loaded, then given another size. */
      async edited(): Promise<Object3D> {
        h.previews.sync();
        await settled();
        files[0]!.arrive();
        await settled();
        const { root } = h.ctx.placedPreviews.get("m")!;
        objects[0] = hosted(model(3));
        h.previews.sync();
        await settled();
        return root;
      },
      resize(sizeM: number) {
        objects[0] = hosted(model(sizeM));
        h.previews.sync();
      },
      remove() {
        objects.splice(0);
        h.previews.sync();
      },
      failNext() {
        throws = true;
      },
    };
  }

  // Why: every edit draws the item anew, and a model's file takes a moment
  // to be read. Taking the old drawing away first makes the item vanish
  // under the finger that just let it go.
  it("keeps the old drawing, alive, until the new one has loaded", async () => {
    const h = editedModel();
    const before = await h.edited();
    expect(h.parts).toHaveLength(2);
    expect(h.ctx.placedPreviews.get("m")?.root).toBe(before);
    expect(h.parts[0]!.disposed).toBe(false);
    h.previews.tick(1);
    expect(h.parts[0]!.frames).toBe(1);

    h.files[1]!.arrive();
    await h.settled();
    const after = h.ctx.placedPreviews.get("m")!.root;
    expect(after).not.toBe(before);
    expect(after.visible).toBe(true);
    expect(h.parts.map((p) => p.disposed)).toEqual([true, false]);
    h.previews.tick(2);
    expect(h.parts.map((p) => p.frames)).toEqual([1, 1]);
  });

  // Why: two drawings of one item at once is a double image.
  it("does not show the new drawing beside the old one", async () => {
    const h = editedModel();
    const before = await h.edited();
    const roots: Object3D[] = [];
    h.scene.traverse((o) => {
      if (o.userData["objectId"] === "m") roots.push(o);
    });
    const visible = roots.filter((o) => {
      for (let n: Object3D | null = o; n !== null; n = n.parent) {
        if (!n.visible) return false;
      }
      return true;
    });
    expect(visible).toHaveLength(1);
    expect(before.children).toContain(visible[0]);
  });

  // Why: a drawing that still loads belongs to nobody yet; each way out
  // must free it, or it stays in the scene for good.
  it.each([
    ["a second edit", (h: ReturnType<typeof editedModel>) => h.resize(4)],
    ["a delete", (h: ReturnType<typeof editedModel>) => h.remove()],
    [
      "the visit's end",
      (h: ReturnType<typeof editedModel>) => h.previews.endVisit(),
    ],
    [
      "the tour's close",
      (h: ReturnType<typeof editedModel>) => h.previews.reset(),
    ],
  ])("frees a drawing that still loads at %s", async (_name, out) => {
    const h = editedModel();
    await h.edited();
    out(h);
    expect(h.parts[1]!.disposed).toBe(true);
    h.files[1]!.arrive();
    await h.settled();
    expect(h.parts[1]!.disposed).toBe(true);
  });

  // Why: two edits and their Undo can ask for one drawing twice before the
  // first is made. Both are then wanted, and the one that is not kept would
  // stay in the scene, hidden, for good.
  it("frees the first of two drawings asked for alike", async () => {
    const h = editedModel();
    await h.edited();
    h.resize(4);
    h.resize(5);
    h.resize(4);
    await h.settled();
    for (const file of h.files) file.arrive();
    await h.settled();
    expect(h.parts.filter((p) => !p.disposed)).toHaveLength(1);
    h.previews.reset();
    expect(h.parts.filter((p) => !p.disposed)).toEqual([]);
  });

  // Why: a deleted item must be gone at once, not when a file arrives.
  it("takes the old drawing away with a delete at once", async () => {
    const h = editedModel();
    await h.edited();
    h.remove();
    expect(h.parts[0]!.disposed).toBe(true);
    expect(h.ctx.placedPreviews.size).toBe(0);
  });

  // Why: the old drawing would claim the item is there as it was, while the
  // note says it is not shown.
  it.each(["its file fails", "it cannot be drawn"])(
    "does not keep the old drawing when %s",
    async (how) => {
      const h = editedModel();
      if (how === "its file fails") {
        await h.edited();
        h.files[1]!.fail();
      } else {
        h.previews.sync();
        await h.settled();
        h.files[0]!.arrive();
        await h.settled();
        h.failNext();
        h.resize(3);
      }
      await h.settled();
      expect(h.parts[0]!.disposed).toBe(true);
      expect(h.notShown).toHaveLength(1);
    },
  );
});

describe("creator-previews: a model of which only the pose changed", () => {
  const yaw = (deg: number): [number, number, number, number] => {
    const half = (deg * Math.PI) / 360;
    return [0, Math.sin(half), 0, Math.cos(half)];
  };
  const STATION_GEO = { lat: 47.5002, lon: 8.7003, alt: 401 };
  const FILES: readonly TourAsset[] = [
    { id: "arch", path: "content/arch.glb", kind: "model" },
    { id: "gate", path: "content/gate.glb", kind: "model" },
  ];
  const inFolder = (scale: number): TourManifest =>
    ({
      ...createEmptyTourManifest(),
      assets: FILES,
      stations: [
        {
          id: "s",
          geo: { ...STATION_GEO, rotation: yaw(45) },
          activateRadiusM: 50,
          foundRadiusM: 25,
          hint: "arrow",
          children: [
            {
              id: "folder",
              kind: "folder",
              pose: { position: [2, 0, 1], rotation: yaw(30) },
              scale,
              children: [
                {
                  ...{ id: "m", kind: "model", view: "placed" },
                  ...{ asset: "arch", sizeM: 2 },
                  pose: { position: [1, 0.5, 0], rotation: yaw(20) },
                },
              ],
            },
          ],
        },
      ],
    }) as unknown as TourManifest;

  /** A model on a page with the real drawing, its file read from the zip. */
  function page(hostedInStation: boolean) {
    const manifest = inFolder(2);
    const hostedModel = tourObjects(manifest)[0]!;
    const { station: _station, ...free } = hostedModel;
    const object = (hostedInStation ? hostedModel : free) as TourObject;
    const entries: AuthoringObject[] = [hosted(object)];
    const worldGroup = new Group();
    worldGroup.position.set(5, 400, -8);
    worldGroup.quaternion.set(...yaw(70));
    const h = harness(entries, {
      manifest: hostedInStation
        ? manifest
        : { ...createEmptyTourManifest(), assets: [...FILES] },
      worldGroup,
    });
    h.scene.add(worldGroup);
    const settled = () => modelLoaded(h);
    return {
      ...h,
      worldGroup,
      settled,
      entries,
      root: () => h.ctx.placedPreviews.get("m")?.root,
      async show(entry: AuthoringObject) {
        entries[0] = entry;
        h.previews.sync();
        await settled();
      },
      /** The connection is gone: no file can be read. */
      goOffline() {
        h.ctx.session = {
          loadContentEntry: () => Promise.reject(new Error("offline")),
        } as unknown as TourSession;
      },
      /** The world matrices of every drawing of the model that is seen. */
      seen(): number[][] {
        h.previews.tick(0);
        h.scene.updateMatrixWorld(true);
        const found: number[][] = [];
        h.scene.traverseVisible((o) => {
          if (o.userData["objectId"] === "m") {
            found.push(o.matrixWorld.toArray());
          }
        });
        return found;
      },
    };
  }

  const posed = (
    entry: AuthoringObject,
    geo: Partial<TourObject["geo"]>,
  ): AuthoringObject => ({
    ...entry,
    object: { ...entry.object, geo: { ...entry.object.geo, ...geo } },
  });

  // Why: a model's file can have tens of megabytes. Read and parsed again
  // after each gesture, it holds the page's main thread each time.
  it.each([
    ["place", { lat: 47.50025 }],
    ["height", { alt: 403 }],
    ["heading", { rotation: yaw(200) }],
  ])("reads no file for another %s, and shows it there", async (_what, geo) => {
    const h = page(true);
    await h.show(h.entries[0]!);
    expect(h.zipReads).toEqual(["content/arch.glb"]);
    const root = h.root();
    const before = h.seen();
    await h.show(posed(h.entries[0]!, geo));
    expect(h.zipReads).toEqual(["content/arch.glb"]);
    expect(h.models).toHaveLength(1);
    expect(h.root()).toBe(root);
    const moved = h.seen();
    expect(moved).not.toEqual(before);
    h.previews.beginVisit(h.scene);
    await h.settled();
    expect(h.zipReads).toHaveLength(2);
    expectAlike(h.seen(), moved);
  });

  // Why: a hosted tour that is not wholly on the phone yet, out of reach of
  // the network: the model a finger moved vanished from the scene, for its
  // file could not be read a second time.
  it("stays when its file can no longer be read", async () => {
    const h = page(true);
    await h.show(h.entries[0]!);
    h.goOffline();
    await h.show(posed(h.entries[0]!, { lat: 47.50025 }));
    expect(h.seen()).toHaveLength(1);
    expect(h.notShown).toEqual([]);
  });

  // Why: only a pose can be given to a drawing that stands. What changes the
  // drawing itself has to be drawn, or the edit never shows.
  it.each<[string, Partial<TourObject>]>([
    ["file", { asset: "gate" }],
    ["size", { sizeM: 3 }],
    ["view", { view: "ghost" }],
    ["depth in the ground", { groundM: 0.2 }],
  ])("is drawn anew for another %s, moved or not", async (_what, change) => {
    const h = page(true);
    await h.show(h.entries[0]!);
    const root = h.root();
    const moved = posed(h.entries[0]!, { alt: 403 });
    await h.show({
      ...moved,
      object: { ...moved.object, ...change } as TourObject,
    });
    expect(h.zipReads).toHaveLength(2);
    expect(h.root()).not.toBe(root);
    expect(h.seen()).toHaveLength(1);
  });

  // Why: its folder's scale is no field of the item, so a comparison of the
  // item alone would leave it at the old size.
  it("is drawn anew for another scale of its folder", async () => {
    const h = page(true);
    await h.show(h.entries[0]!);
    h.ctx.tourDocument.open(inFolder(3));
    await h.show(hosted(tourObjects(inFolder(3))[0]!));
    expect(h.zipReads).toHaveLength(2);
    const [matrix] = h.seen();
    expect(Math.hypot(...matrix!.slice(0, 3))).toBeCloseTo(3, 5);
  });

  // Why: another size is still being read when the finger moves the model
  // on. Moving the old drawing then would drop the size for good.
  it("is drawn anew while another drawing of it is on its way", async () => {
    const h = page(true);
    await h.show(h.entries[0]!);
    const { object } = h.entries[0]!;
    h.entries[0] = hosted({ ...object, sizeM: 3 } as TourObject);
    h.previews.sync();
    await h.show(posed(h.entries[0], { alt: 403 }));
    expect(h.zipReads).toHaveLength(3);
    const now = h.seen();
    expect(now).toHaveLength(1);
    h.previews.beginVisit(h.scene);
    await h.settled();
    expectAlike(h.seen(), now);
  });

  // Why: the finger has cut the old drawing where it pushed it into the
  // ground. Taken back at once, it must not stand there cut.
  it("is drawn anew when taken back while another drawing is on its way", async () => {
    const h = page(true);
    const first = h.entries[0]!;
    await h.show(first);
    const root = h.root();
    h.entries[0] = hosted({ ...first.object, groundM: 0.2 });
    h.previews.sync();
    await h.show(first);
    expect(h.root()).not.toBe(root);
    expect(h.seen()).toHaveLength(1);
  });

  // Why: the finger leaves the drawing where it let go, by a matrix of its
  // own. Kept, that would hide each later place, an Undo's among them.
  it("leaves the place a finger gave its drawing", async () => {
    const h = page(true);
    const first = h.entries[0]!;
    await h.show(first);
    const before = h.seen();
    const root = h.root()!;
    root.matrixAutoUpdate = false;
    root.matrix.makeTranslation(90, 90, 90);
    await h.show(posed(first, { alt: 403 }));
    await h.show(first);
    expectAlike(h.seen(), before);
    expect(h.zipReads).toHaveLength(1);
  });

  function expectAlike(now: number[][], then: number[][]): void {
    expect(now).toHaveLength(1);
    expect(then).toHaveLength(1);
    then[0]!.forEach((v, i) => expect(now[0]![i]).toBeCloseTo(v, 4));
  }

  // Why: a drawing hangs under the world group, in a code's frame or at the
  // scene's root, as the item was placed, turned or only read. An edit, an
  // Undo or a settle leads from any of these to any other, and a moved
  // drawing must stand exactly where a new one would.
  it("stands where a new drawing would, after any edits", async () => {
    const m = fc.double({ min: -30, max: 30, noNaN: true });
    const deg = fc.double({ min: -180, max: 180, noNaN: true });
    const step = fc.record({
      where: fc.constantFrom("earlier", "placed", "turned"),
      ...{ north: m, east: m, up: m, turn: deg },
      code: fc.boolean(),
      codeYaw: deg,
      groupYaw: deg,
    });
    await fc.assert(
      fc.asyncProperty(
        fc.boolean(),
        fc.array(step, { minLength: 2, maxLength: 6 }),
        deg,
        async (hostedInStation, steps, easedTo) => {
          const h = page(hostedInStation);
          h.previews.beginVisit(h.scene);
          await h.settled();
          const { object } = h.entries[0]!;
          let frames: Parameters<typeof h.previews.placeEarlier>[0] = [];
          for (const s of steps) {
            h.worldGroup.quaternion.set(...yaw(s.groupYaw));
            const alignment = new Object3D();
            alignment.position.set(s.north, 400, s.east);
            alignment.quaternion.set(...yaw(s.codeYaw));
            alignment.updateMatrix();
            frames = s.code
              ? [
                  {
                    levelId: "code",
                    alignment: alignment.matrix.toArray(),
                    geo: STATION_GEO,
                  },
                ]
              : [];
            const geo = {
              lat: STATION_GEO.lat + s.north * 1e-5,
              lon: STATION_GEO.lon + s.east * 1e-5,
              alt: 401 + s.up,
              rotation: yaw(s.turn),
            };
            const now = { ...object, geo };
            const local = {
              position: [s.east, s.up, s.north] as const,
              rotation: yaw(-s.turn),
            };
            const visit = h.ctx.arSessionGeneration;
            h.previews.placeEarlier(frames);
            await h.show({
              object: now,
              hosted: true,
              changed: true,
              placed:
                s.where === "earlier"
                  ? null
                  : {
                      object: now,
                      placement: {
                        facing: "room",
                        ...(s.where === "turned" && { place: "geo" }),
                        ...{ visit, local },
                      },
                    },
            });
          }
          expect(h.zipReads).toHaveLength(1);
          // The visit's alignment goes on easing after the last edit.
          h.worldGroup.quaternion.set(...yaw(easedTo));
          const moved = h.seen();
          h.previews.beginVisit(h.scene);
          h.previews.placeEarlier(frames);
          await h.settled();
          expect(h.zipReads).toHaveLength(2);
          expectAlike(moved, h.seen());
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("creator-previews: every kind through the world door", () => {
  const geo = {
    lat: 47.5001,
    lon: 8.7001,
    alt: 401,
    rotation: [0, 0, 0, 1],
  } as const;
  const base = { createdAtIso: "2026-10-06T00:00:00.000Z", geo };
  const every: readonly TourObject[] = [
    { ...base, id: "pin", kind: "shortText", view: "pin", caption: "Gate" },
    { ...base, id: "sign", kind: "shortText", view: "sign", caption: "Sign" },
    {
      ...base,
      id: "model",
      kind: "model",
      view: "placed",
      asset: "arch",
      sizeM: 2,
    },
    {
      ...base,
      id: "framed",
      kind: "picture",
      view: "framed",
      image: "framed",
      widthM: 1,
      imageAsset: { id: "framed", path: "content/framed.jpg", kind: "image" },
    },
    {
      ...base,
      id: "video",
      kind: "video",
      view: "screen",
      video: "clip",
      widthM: 1,
    },
    {
      ...base,
      id: "sound",
      kind: "audio",
      view: "spot",
      audio: "voice",
    } as unknown as TourObject,
    {
      ...base,
      id: "figure",
      kind: "character",
      view: "speak",
      name: "Warden",
      image: "framed",
    },
    {
      ...base,
      id: "stand",
      kind: "longText",
      view: "lectern",
      title: "T",
      body: "B",
    },
    {
      ...base,
      id: "board",
      kind: "longText",
      view: "reading",
      title: "T",
      body: "B",
    },
  ];
  const doorIds = [
    "pin",
    "sign",
    "model",
    "framed",
    "video",
    "sound",
    "figure",
  ];

  // Why this test matters: before this, the creator's AR previews drew a
  // model, video, sound, character, framed picture or sign as nothing
  // and no long text at all, so the creator could neither see nor tap
  // most of the tour in AR. Every free kind must have a drawn look under
  // its preview's root, named by its id (what a tap's pick reads).
  it("draws every free kind, each under its preview's root by its id", async () => {
    const door = recordingDoor();
    const h = harness(every.map(hosted), { drawings: door.drawings });
    h.previews.sync();
    await h.settled();
    expect(door.asked.map((a) => a.block.id).sort()).toEqual(
      [...doorIds].sort(),
    );
    expect(door.stands.sort()).toEqual(["board", "stand"]);
    for (const object of every) {
      const root = h.ctx.placedPreviews.get(object.id)?.root;
      expect(root, object.id).toBeDefined();
      expect(
        root!.children.some((c) => c.userData["objectId"] === object.id),
        object.id,
      ).toBe(true);
    }
  });

  // Why this test matters: the creator's previews are the editor's look,
  // still and silent (a video does not play, a sound does not speak), and
  // a model is read by the page's own glb reader from the tour's file; a
  // picture placed on this device is read from its bytes here, not from a
  // zip that does not hold it yet.
  it("hands the door the edit mode, the page's model reader and this device's bytes first", async () => {
    const door = recordingDoor();
    const kept = new Blob(["framed here"]);
    const model = every.find((o) => o.id === "model")!;
    const framed = every.find((o) => o.id === "framed")!;
    const h = harness(
      [
        hosted(model),
        {
          object: framed,
          hosted: false,
          changed: true,
          placed: { object: framed, blob: kept },
        },
      ],
      {
        drawings: door.drawings,
        assets: [{ id: "arch", path: "content/arch.glb", kind: "model" }],
      },
    );
    h.previews.sync();
    await h.settled();
    const modelEnv = door.asked.find((a) => a.block.id === "model")!.env;
    expect(modelEnv.mode).toBe("edit");
    const scene = await modelEnv.loadModel("arch");
    expect(h.zipReads).toEqual(["content/arch.glb"]);
    expect(h.models).toEqual([h.zipBytes]);
    expect(scene).toBe(h.modelScene);
    const framedEnv = door.asked.find((a) => a.block.id === "framed")!.env;
    expect(await framedEnv.loadAsset("framed")).toBe(kept);
    expect(h.zipReads).toEqual(["content/arch.glb"]);
  });

  // Why this test matters: a delete in the AR list must take the item out
  // of the scene; a part left mounted keeps drawing (and ticking) an item
  // the tour no longer holds.
  it("disposes and unmounts a deleted item's parts", async () => {
    const door = recordingDoor();
    const objects = every.slice(0, 3).map(hosted);
    const h = harness(objects, { drawings: door.drawings });
    h.previews.sync();
    await h.settled();
    const part = door.parts.get("model")!;
    expect(mountedWorldPartSet().has(part)).toBe(true);
    objects.splice(2, 1);
    h.previews.sync();
    expect(part.disposed).toBe(true);
    expect(mountedWorldPartSet().has(part)).toBe(false);
    expect(h.ctx.placedPreviews.has("model")).toBe(false);
  });

  // Why this test matters: an edit-mode look keeps its size on the screen
  // and turns to the camera (a sound's icon, a character's figure), and
  // shows more of itself while selected; without a frame each tick it
  // stays as built, a speck far off and a giant up close.
  it("ticks every drawn part with the camera, its lens, the viewer and the selection", async () => {
    const door = recordingDoor();
    const camera = new PerspectiveCamera(60, 1, 0.1, 100);
    camera.position.set(0, 1.6, 0);
    camera.updateMatrixWorld();
    const h = harness(every.map(hosted), {
      drawings: door.drawings,
      camera,
      selected: "figure",
      viewHeightPx: 800,
    });
    h.previews.sync();
    await h.settled();
    h.previews.tick(1500);
    for (const id of doorIds) {
      const frames = door.parts.get(id)!.frames;
      expect(frames, id).toHaveLength(1);
      expect(frames[0]!.camera).toBe(camera);
      expect(frames[0]!.selected).toBe("figure");
      expect(frames[0]!.seconds).toBe(1.5);
      expect(frames[0]!.metresPerPxAtOneM).toBeGreaterThan(0);
    }
  });

  // Why this test matters: a part a failed load took out (no parent) and a
  // deleted item's part must not be ticked, and nothing is ticked without
  // a camera (outside a session) or after the visit ended.
  it("skips a detached or deleted part, and ticks nothing without a camera or after the visit", async () => {
    const door = recordingDoor();
    const objects = every.slice(0, 3).map(hosted);
    const camera = new PerspectiveCamera();
    const h = harness(objects, { drawings: door.drawings, camera });
    h.previews.sync();
    await h.settled();
    door.parts.get("pin")!.object.removeFromParent();
    objects.splice(2, 1);
    h.previews.sync();
    h.previews.tick(0);
    expect(door.parts.get("pin")!.frames).toHaveLength(0);
    expect(door.parts.get("model")!.frames).toHaveLength(0);
    expect(door.parts.get("sign")!.frames).toHaveLength(1);
    h.camera.value = null;
    h.previews.tick(0);
    expect(door.parts.get("sign")!.frames).toHaveLength(1);
    // A visit's end forgets the parts (the entry's teardown disposes them).
    h.camera.value = camera;
    h.previews.endVisit();
    h.previews.tick(0);
    expect(door.parts.get("sign")!.frames).toHaveLength(1);
  });
});

describe("creator-previews: a hosted item is drawn in its station's frame", () => {
  /** A station high above the zero and turned, holding a ground arrow
   *  with a point to aim at and a then-and-now picture with its viewpoint
   *  inside a folder drawn twice as large, and a model at its top. */
  const station: TourStation = {
    id: "gate",
    geo: {
      lat: 47.5002,
      lon: 8.7003,
      alt: 400,
      rotation: [0, 0.3826834, 0, 0.9238795],
    },
    activateRadiusM: 50,
    foundRadiusM: 25,
    hint: "arrow",
    children: [
      {
        id: "arch",
        kind: "model",
        view: "placed",
        asset: "arch",
        sizeM: 2,
        pose: { position: [0, 0, 4], rotation: [0, 0, 0, 1] },
      },
      {
        id: "folder",
        kind: "folder",
        pose: { position: [2, 0, 1], rotation: [0, 0, 0, 1] },
        scale: 2,
        children: [
          {
            id: "arrow",
            kind: "shortText",
            view: "ground",
            caption: "This way",
            pointsTo: [6, 0, 5],
            pose: { position: [1, 0, 0], rotation: [0, 0, 0, 1] },
          },
          {
            id: "then",
            kind: "picture",
            view: "thenNow",
            image: "old",
            widthM: 1,
            viewpoint: {
              position: [0, 1.6, -3],
              rotation: [0, 0, 0, 1],
              hfovDeg: 60,
              distanceM: 3,
            },
            pose: { position: [0, 1.6, 0], rotation: [0, 0, 0, 1] },
          },
        ],
      },
    ],
  } as unknown as TourStation;
  const assets: TourAsset[] = [
    { id: "arch", path: "content/arch.glb", kind: "model" },
    { id: "old", path: "content/old.jpg", kind: "image" },
  ];
  const manifest: TourManifest = {
    ...createEmptyTourManifest(),
    assets,
    stations: [station],
  };

  /** The visitor's drawing of the same station, through a door that
   *  records as the creator's does. */
  async function visitorParts() {
    const door = recordingDoor();
    const scene = new Group();
    await renderTourStation(station, {
      scene,
      zero: ZERO,
      assets,
      makeLabel: () => ({ object: new Object3D(), dispose: () => undefined }),
      loadPhotoTexture: () => Promise.resolve(new Texture()),
      worldPart: (block) =>
        door.drawings.worldPart(
          block,
          worldEnv("edit", assets, () => {
            return Promise.reject(new Error("unused"));
          }),
        ),
    });
    scene.updateMatrixWorld(true);
    return door;
  }

  // Why this test matters: a world part reads its parent as its station's
  // frame - a viewpoint, the point an arrow or a pin aims at, the ground
  // under a framed picture or a video. Drawn at its own pose inside the
  // GPS-world frame (where up is the altitude), a viewpoint picture of a
  // station at 400 m hung 400 m underground and an arrow aimed near the
  // session's zero. The creator must hand every part the block and the
  // parent frame the visitor's station renderer hands it, so any part,
  // however it reads its frame, draws the same.
  it("hands each part the visitor's block and frame, so a viewpoint stays at the station's ground and its folder's scale holds", async () => {
    const door = recordingDoor();
    const h = harness(tourObjects(manifest).map(hosted), {
      drawings: door.drawings,
      manifest,
    });
    h.previews.sync();
    await h.settled();
    h.scene.updateMatrixWorld(true);
    const visitor = await visitorParts();
    for (const id of ["arch", "arrow", "then"]) {
      const creator = door.asked.find((a) => a.block.id === id)!.block;
      const seen = visitor.asked.find((a) => a.block.id === id)!.block;
      const { pose, ...fields } = creator;
      const { pose: seenPose, ...seenFields } = seen;
      expect(fields, id).toEqual(seenFields);
      pose.position.forEach((v, i) => {
        expect(v, `${id} position ${i}`).toBeCloseTo(seenPose.position[i]!, 4);
      });
      const mine = door.parts.get(id)!.object;
      const theirs = visitor.parts.get(id)!.object;
      mine.matrixWorld.elements.forEach((v, i) => {
        expect(v, `${id} matrix ${i}`).toBeCloseTo(
          theirs.matrixWorld.elements[i]!,
          3,
        );
      });
      theirs.parent!.matrixWorld.elements.forEach((v, i) => {
        expect(
          mine.parent!.matrixWorld.elements[i]!,
          `${id} frame ${i}`,
        ).toBeCloseTo(v, 3);
      });
    }
    // The viewpoint, in the frame its part stands in, is 1.6 m above the
    // station's ground, not 1.6 m above the session's zero.
    const then = door.parts.get("then")!.object;
    const eye = then.parent!.localToWorld(new Vector3(0, 1.6, -3));
    const ground = objectPoseNue(station.geo, ZERO).positionNue[1];
    expect(eye.y).toBeCloseTo(ground + 1.6, 2);
    // The folder draws its arrow twice as large; the model at the top at 1.
    expect(door.parts.get("arrow")!.object.scale.x).toBeCloseTo(2, 6);
    expect(door.parts.get("arch")!.object.scale.x).toBeCloseTo(1, 6);
  });

  // Why this test matters: a tap selects by casting the camera's ray at
  // each preview's root (`object-pick.ts`); the e2e's pick is scripted, so
  // only here does a real ray meet a real part. A model's preview must
  // hold its mesh where the ray can hit it, and a root the door drew
  // nothing into must not be hit.
  it("is hit by a real ray at its drawn model, and an empty root is not", async () => {
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    const modelScene = new Group();
    modelScene.add(mesh);
    const arch = tourObjects(manifest).find((o) => o.id === "arch")!;
    const h = harness([hosted(arch)], { manifest, modelScene });
    h.previews.sync();
    await h.settled();
    await modelLoaded(h);
    h.scene.updateMatrixWorld(true);
    const root = h.ctx.placedPreviews.get("arch")!.root;
    const at = mesh.getWorldPosition(new Vector3());
    const camera = new PerspectiveCamera(60, 1, 0.1, 1000);
    camera.position.set(at.x - 6, at.y, at.z);
    camera.lookAt(at);
    camera.updateMatrixWorld(true);
    expect(pickObject(camera, new Map([["arch", root]]))).toBe("arch");
    // The control: the same item where the door draws nothing.
    const none = harness([hosted(arch)], {
      manifest,
      drawings: { ...recordingDoor().drawings, worldPart: () => null },
    });
    none.previews.sync();
    await none.settled();
    none.scene.updateMatrixWorld(true);
    const empty = none.ctx.placedPreviews.get("arch")!.root;
    expect(pickObject(camera, new Map([["arch", empty]]))).toBeNull();
  });
});

describe("creator-previews: a hosted item moved in this visit", () => {
  const VISIT_ZERO_UP = 400;
  type Row = {
    readonly posed: boolean;
    readonly turns: boolean;
    readonly linedUp?: true;
  };
  /** Every view the world shows. */
  const VIEWS = Object.entries(BLOCK_PLACEMENT).flatMap(([kind, views]) =>
    Object.entries(views as Record<string, Row>)
      .filter(([, row]) => row.posed)
      .map(([view]) => ({ kind, view })),
  );
  const VIEWPOINT = {
    position: [0, 1.6, -3],
    rotation: [0, 0, 0, 1],
    hfovDeg: 60,
    distanceM: 3,
  };
  const yaw = (deg: number): [number, number, number, number] => {
    const half = (deg * Math.PI) / 360;
    return [0, Math.sin(half), 0, Math.cos(half)];
  };

  interface Case {
    readonly item: Record<string, unknown>;
    readonly stationYaw: number;
    readonly itemYaw: number;
    readonly scale: number;
    /** The visit's alignment: its turn and its place. */
    readonly alignmentYaw: number;
    readonly shift: readonly [number, number];
    /** The spot moved to, in odometry. */
    readonly to: readonly [number, number, number];
  }

  /** The item of `c` in its folder, drawn as hosted, then moved in AR and
   *  drawn again: what each drawing looks like in the world. */
  async function moved(c: Case) {
    const manifest = {
      ...createEmptyTourManifest(),
      assets: [{ id: "old", path: "content/old.jpg", kind: "image" }],
      stations: [
        {
          id: "gate",
          geo: {
            lat: 47.5002,
            lon: 8.7003,
            alt: 401,
            rotation: yaw(c.stationYaw),
          },
          activateRadiusM: 50,
          foundRadiusM: 25,
          hint: "arrow",
          children: [
            {
              id: "folder",
              kind: "folder",
              pose: { position: [2, 0, 1], rotation: yaw(30) },
              scale: c.scale,
              children: [
                {
                  id: "it",
                  ...c.item,
                  pose: { position: [1, 0.5, 0], rotation: yaw(c.itemYaw) },
                },
              ],
            },
          ],
        },
      ],
    } as unknown as TourManifest;
    const object = tourObjects(manifest)[0]!;
    const entries: AuthoringObject[] = [hosted(object)];
    const worldGroup = new Group();
    worldGroup.position.set(c.shift[0], VISIT_ZERO_UP, c.shift[1]);
    worldGroup.quaternion.set(...yaw(c.alignmentYaw));
    worldGroup.updateMatrixWorld(true);
    const door = recordingDoor();
    const h = harness(entries, {
      drawings: door.drawings,
      manifest,
      worldGroup,
    });
    const drawn = async () => {
      h.previews.sync();
      // A plane's picture decodes a few awaits deep.
      await modelLoaded(h);
      h.scene.updateMatrixWorld(true);
      worldGroup.updateMatrixWorld(true);
      let it: Object3D | null = null;
      h.ctx.placedPreviews.get("it")!.root.traverse((o) => {
        if (o.userData["objectId"] === "it") it = o;
      });
      const found = it as Object3D | null;
      if (found === null) throw new Error("the item is not drawn");
      return {
        at: found.getWorldPosition(new Vector3()),
        scale: found.getWorldScale(new Vector3()),
        /** What a world part reads its station's frame from. */
        frame: found.parent!.matrixWorld.clone(),
        turn: found.quaternion.clone(),
      };
    };
    const before = await drawn();
    const visit = h.ctx.arSessionGeneration;
    const written = writeArPose({
      visit,
      alignment: worldGroup.matrixWorld.toArray(),
      zero: ZERO,
      mintedLevel: null,
      measurement: null,
      sighting: null,
      object,
      change: { to: { position: [...c.to] } },
    })!;
    entries[0] = {
      object: written.object,
      hosted: true,
      changed: true,
      placed: { object: written.object, placement: written.placement! },
    };
    const after = await drawn();
    const to = new Vector3(...c.to).applyMatrix4(worldGroup.matrixWorld);
    /** A settle writes the item's geo anew; its placement stays. */
    const settledAt = (geo: TourObject["geo"]) => {
      const { object: was, placed } = entries[0]!;
      const now = { ...was, geo };
      entries[0] = {
        ...entries[0]!,
        object: now,
        placed: { ...placed!, object: now },
      };
      return drawn();
    };
    return { before, after, to, geo: written.object.geo, settledAt };
  }

  /** How far apart two frames put the points a part reads in them. */
  function frameGapM(a: Matrix4, b: Matrix4): number {
    return Math.max(
      ...[
        [0, 0, 0],
        [6, 0, 5],
        [0, 1.6, -3],
      ].map((p) =>
        new Vector3(...p)
          .applyMatrix4(a)
          .distanceTo(new Vector3(...p).applyMatrix4(b)),
      ),
    );
  }

  const plain: Omit<Case, "item"> = {
    stationYaw: 45,
    itemYaw: 20,
    scale: 2,
    alignmentYaw: 70,
    shift: [5, -8],
    to: [4, 0, -6],
  };

  // Why this test matters: an item drawn straight under the AR world group
  // has no folder around it, so a model in a folder of scale 2 shrank to
  // half its size at the very tap that moved it.
  it("keeps the size its folder draws it at", async () => {
    const { before, after, to } = await moved({
      ...plain,
      item: { kind: "model", view: "placed", asset: "arch", sizeM: 2 },
    });
    expect(before.scale.x).toBeCloseTo(2, 5);
    expect(after.scale.x).toBeCloseTo(2, 5);
    expect(after.at.distanceTo(to)).toBeLessThan(1e-2);
  });

  // Why this test matters: a sign, a pin and a ground arrow read the point
  // they aim at in their station's frame. Read in the world group's, the
  // arrow turned to a spot near where the AR session began.
  it.each(["sign", "ground", "pin"])(
    "aims a moved %s at the same point as before",
    async (view) => {
      const { before, after, to } = await moved({
        ...plain,
        item: {
          kind: "shortText",
          view,
          caption: "This way",
          pointsTo: [6, 0, 5],
        },
      });
      const aim = (m: Matrix4) => new Vector3(6, 0, 5).applyMatrix4(m);
      expect(aim(after.frame).distanceTo(aim(before.frame))).toBeLessThan(1e-2);
      expect(after.at.distanceTo(to)).toBeLessThan(1e-2);
    },
  );

  // Why this test matters: the spot a stand-here video is watched from is
  // the station's, not the video's: moving the projection must not carry
  // its footprints away to the session's origin.
  it("leaves a moved stand-here video's viewpoint where it was", async () => {
    const { before, after } = await moved({
      ...plain,
      item: {
        kind: "video",
        view: "standHere",
        video: "clip",
        widthM: 1,
        viewpoint: VIEWPOINT,
      },
    });
    const eye = (m: Matrix4) => new Vector3(0, 1.6, -3).applyMatrix4(m);
    expect(eye(after.frame).distanceTo(eye(before.frame))).toBeLessThan(1e-2);
  });

  // Why this test matters: a settle in the middle of a visit corrects the
  // item's geo while the item itself stays where it was put. Its station
  // is then somewhere else beside it, so an arrow drawn from the frame of
  // before goes on aiming beside its point.
  it("hangs the station's frame anew when a settle corrects the item's geo", async () => {
    const { after, to, geo, settledAt } = await moved({
      ...plain,
      item: {
        kind: "shortText",
        view: "ground",
        caption: "C",
        pointsTo: [6, 0, 5],
      },
    });
    const now = await settledAt({ ...geo, alt: geo.alt + 3 });
    expect(now.at.distanceTo(to)).toBeLessThan(1e-2);
    const aim = (m: Matrix4) => new Vector3(6, 0, 5).applyMatrix4(m);
    expect(aim(after.frame).y - aim(now.frame).y).toBeCloseTo(3, 3);
  });

  // Why this test matters: the ones above are single views; what a part
  // reads its frame for is the part's own business, so for EVERY view the
  // move must change the item's place and nothing else: its size, the
  // frame of its station, and (for a view that turns) its facing in it.
  it("changes an item's place only, in every view, however the visit is aligned", async () => {
    const deg = fc.double({ min: -180, max: 180, noNaN: true });
    const m = fc.double({ min: -40, max: 40, noNaN: true });
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...VIEWS),
        fc.boolean(),
        fc.record({
          stationYaw: deg,
          itemYaw: deg,
          scale: fc.double({ min: 0.2, max: 5, noNaN: true }),
          alignmentYaw: deg,
          shift: fc.tuple(m, m),
          to: fc.tuple(m, fc.double({ min: -2, max: 2, noNaN: true }), m),
        }),
        async ({ kind, view }, withViewpoint, c) => {
          const { before, after, to } = await moved({
            ...c,
            item: {
              kind,
              view,
              caption: "C",
              title: "T",
              body: "B",
              image: "old",
              widthM: 1,
              ...(withViewpoint ? { viewpoint: VIEWPOINT } : {}),
            },
          });
          expect(after.at.distanceTo(to)).toBeLessThan(1e-2);
          expect(after.scale.distanceTo(before.scale)).toBeLessThan(1e-5);
          expect(frameGapM(after.frame, before.frame)).toBeLessThan(2e-2);
          const row = (
            BLOCK_PLACEMENT as unknown as Record<string, Record<string, Row>>
          )[kind]![view]!;
          // Without a viewpoint such a view is a plane at its pose.
          const turns = row.turns || (row.linedUp === true && !withViewpoint);
          const turnGap = turns
            ? new Quaternion().copy(after.turn).angleTo(before.turn)
            : 0;
          expect(turnGap).toBeLessThan(1e-3);
        },
      ),
      { numRuns: 150 },
    );
  });
});

/** Lets a model part's load land (its `ready`, a few awaits deep). */
async function modelLoaded(h: { settled(): Promise<void> }): Promise<void> {
  for (let i = 0; i < 4; i += 1) await h.settled();
}

describe("creator-previews: an item that cannot be shown is said", () => {
  // Why these tests matter: a preview that failed (a photo that did not
  // decode, a model's file that did not load, a drawing that threw) used
  // to leave the item missing from the AR scene with no word, so the
  // creator walked to its place and found nothing, not knowing why. Each
  // failure must reach the creator once, with its reason; a shown item and
  // a render the visit no longer wants must say nothing.
  const pin: TourObject = {
    id: "pin",
    kind: "shortText",
    view: "pin",
    caption: "Gate",
    createdAtIso: "2026-10-06T00:00:00.000Z",
    geo: { lat: 47.5, lon: 8.7, alt: 400, rotation: [0, 0, 0, 1] },
  };
  function door(part: () => WorldPart | null): CreatorPreviewDrawings {
    return { ...recordingDoor().drawings, worldPart: () => part() };
  }

  it("says a photo whose picture did not load", async () => {
    const h = harness([hosted(photo("g"))], { decodeFails: true });
    h.previews.sync();
    await h.settled();
    expect(h.notShown).toEqual([[["g", "its picture did not load"]]]);
  });

  it("says a part whose file did not load, once", async () => {
    const h = harness([hosted(pin)], {
      drawings: door(() => ({
        object: new Object3D(),
        ready: Promise.reject(new Error("no such file")),
        dispose: () => undefined,
      })),
    });
    h.previews.sync();
    await h.settled();
    await h.settled();
    expect(h.notShown).toEqual([[["pin", "its file did not load"]]]);
  });

  it("says an item whose drawing threw", async () => {
    const h = harness([hosted(pin)], {
      drawings: door(() => {
        throw new Error("no canvas");
      }),
    });
    h.previews.sync();
    await h.settled();
    expect(h.notShown).toEqual([[["pin", "it could not be drawn"]]]);
    expect(h.ctx.placedPreviews.has("pin")).toBe(false);
  });

  // Why this test matters: every placement, settle and undo syncs again,
  // and a drawing that throws is retried by each sync. Said again each
  // time, it would overwrite the note of what the creator just did.
  it("says an item that keeps failing once, however often the previews sync", async () => {
    const h = harness([hosted(pin)], {
      drawings: door(() => {
        throw new Error("no canvas");
      }),
    });
    h.previews.sync();
    await h.settled();
    h.previews.sync();
    await h.settled();
    expect(h.notShown).toEqual([[["pin", "it could not be drawn"]]]);
  });

  // Why this test matters: the render key holds the item's place, so a
  // settle, a move or an undo of a broken item renders it again under a
  // new key; said again then, the whole list would overwrite the note of
  // that settle or undo. Said is judged by the item and its cause.
  it("says a broken item once, though its place changes between syncs", async () => {
    const objects: AuthoringObject[] = [hosted(pin)];
    const h = harness(objects, {
      drawings: door(() => {
        throw new Error("no canvas");
      }),
    });
    h.previews.sync();
    await h.settled();
    objects[0] = hosted({ ...pin, geo: { ...pin.geo, lat: 47.5001 } });
    h.previews.sync();
    await h.settled();
    expect(h.notShown).toHaveLength(1);
  });

  // Why this test matters: a part's file fails long after its render
  // landed. Taken off the list at the landing, the item's failure under its
  // next place counted as a new one, and undoing the settle that moved a
  // hosted model with a missing file replaced "Undid ..." with the note
  // about the model.
  it("says a part whose file fails late once, though its place changes between syncs", async () => {
    const fail: (() => void)[] = [];
    const objects: AuthoringObject[] = [hosted(pin)];
    const h = harness(objects, {
      drawings: door(() => ({
        object: new Object3D(),
        ready: new Promise<void>((_, reject) => {
          fail.push(() => {
            reject(new Error("no such file"));
          });
        }),
        dispose: () => undefined,
      })),
    });
    h.previews.sync();
    await h.settled();
    fail[0]!();
    await h.settled();
    objects[0] = hosted({ ...pin, geo: { ...pin.geo, lat: 47.5001 } });
    h.previews.sync();
    await h.settled();
    // Rendered again and still loading: not known to show yet.
    expect(h.ctx.placedPreviews.has("pin")).toBe(true);
    expect(h.previews.notShownNow().map((m) => m.object.id)).toEqual(["pin"]);
    fail[1]!();
    await h.settled();
    expect(h.notShown).toEqual([[["pin", "its file did not load"]]]);
  });

  // The other end: a file that loads after all takes the item off the list.
  it("takes an item off the list once its file loaded, not before", async () => {
    const ends: { resolve: () => void; reject: (e: Error) => void }[] = [];
    const objects: AuthoringObject[] = [hosted(pin)];
    const h = harness(objects, {
      drawings: door(() => ({
        object: new Object3D(),
        ready: new Promise<void>((resolve, reject) => {
          ends.push({ resolve, reject });
        }),
        dispose: () => undefined,
      })),
    });
    h.previews.sync();
    await h.settled();
    ends[0]!.reject(new Error("offline"));
    await h.settled();
    objects[0] = hosted({ ...pin, geo: { ...pin.geo, lat: 47.5001 } });
    h.previews.sync();
    await h.settled();
    expect(h.previews.notShownNow()).toHaveLength(1);
    ends[1]!.resolve();
    await h.settled();
    expect(h.previews.notShownNow()).toEqual([]);
  });

  // Why this test matters: a report that waits for a held Undo is worded
  // when it is said, from this list; an item the Undo took away must be
  // off it by then, or the note names an item that is gone.
  it("lists the items missing now, and forgets one that is gone", async () => {
    const objects: AuthoringObject[] = [hosted(pin)];
    const h = harness(objects, {
      drawings: door(() => {
        throw new Error("no canvas");
      }),
    });
    h.previews.sync();
    await h.settled();
    expect(h.previews.notShownNow().map((m) => m.why)).toEqual([
      "it could not be drawn",
    ]);
    objects.splice(0);
    h.previews.sync();
    expect(h.previews.notShownNow()).toEqual([]);
  });

  // The visit's generation guard: a throwing drawing that settles after
  // the visit ended says nothing.
  it("says nothing for a drawing that threw after the visit ended", async () => {
    const h = harness([hosted(pin)], {
      drawings: door(() => {
        throw new Error("no canvas");
      }),
    });
    h.previews.sync();
    h.ctx.arSessionGeneration += 1;
    await h.settled();
    expect(h.notShown).toEqual([]);
  });

  // Why this test matters: a drawing that threw once and draws on the
  // next sync's retry shows; still listed, it would be named as missing
  // with the next failure of any other item.
  it("takes an item off the list once its retry shows it", async () => {
    let calls = 0;
    const objects: AuthoringObject[] = [hosted(pin)];
    const h = harness(objects, {
      decodeFails: true,
      drawings: door(() => {
        calls += 1;
        if (calls === 1) throw new Error("no canvas yet");
        return {
          object: new Object3D(),
          ready: Promise.resolve(),
          dispose: () => undefined,
        };
      }),
    });
    h.previews.sync();
    await h.settled();
    h.previews.sync();
    await h.settled();
    expect(h.ctx.placedPreviews.has("pin")).toBe(true);
    objects.push(hosted(photo("g")));
    h.previews.sync();
    await h.settled();
    expect(h.notShown.at(-1)).toEqual([["g", "its picture did not load"]]);
  });

  // Why this test matters: a reopened tour whose pictures are all missing
  // fails item after item; naming only the last one would leave the
  // others missing with no word.
  it("names every item missing now, not only the last one", async () => {
    const h = harness([hosted(photo("g")), hosted(photo("h"))], {
      decodeFails: true,
    });
    h.previews.sync();
    await h.settled();
    expect(h.notShown.at(-1)).toEqual([
      ["g", "its picture did not load"],
      ["h", "its picture did not load"],
    ]);
  });

  // Why: the note stands in the AR view; an unbounded list of names is
  // the station's items in the HUD, and "Photo", "Photo", ... tells
  // nothing apart. The newest failure is named, the rest counted.
  it("words the note for one item and for several, naming only the newest", () => {
    const g = { object: photo("g"), why: "its picture did not load" };
    const h = {
      object: { ...pin, caption: "Gate" },
      why: "it could not be drawn",
    };
    const k = {
      object: { ...pin, id: "k", caption: "Tower" },
      why: "its file did not load",
    };
    expect(notShownNote([g, h])).toBe(
      '"Gate" and 1 more item are not shown in AR: it could not be drawn.',
    );
    expect(notShownNote([g, h, k])).toBe(
      '"Tower" and 2 more items are not shown in AR: its file did not load.',
    );
  });

  it("words the note for one item", () => {
    const g = { object: photo("g"), why: "its picture did not load" };
    expect(notShownNote([g])).toBe(
      '"Photo" is not shown in AR: its picture did not load.',
    );
  });

  it("says nothing for a shown item or a render the visit no longer wants", async () => {
    const shown = harness([hosted(photo("g")), hosted(pin)], {
      drawings: door(() => ({
        object: new Object3D(),
        ready: Promise.resolve(),
        dispose: () => undefined,
      })),
    });
    shown.previews.sync();
    await shown.settled();
    expect(shown.ctx.placedPreviews.size).toBe(2);
    expect(shown.notShown).toEqual([]);
    const late = harness([hosted(photo("g"))], { decodeFails: true });
    late.previews.sync();
    late.ctx.arSessionGeneration += 1;
    await late.settled();
    expect(late.notShown).toEqual([]);
  });
});
