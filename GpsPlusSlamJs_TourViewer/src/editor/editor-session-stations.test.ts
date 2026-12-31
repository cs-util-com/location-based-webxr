/**
 * Why these tests matter: the 3D editor edits the tour's stations through
 * the editor session - a station renamed, resized, added, deleted,
 * reordered or copied, an item copied, put on the ground, resized, or
 * moved into a station of its own. The session is where each gesture
 * becomes one undo step, where a copied photo gets its own picture (or the
 * save writes a photo with no content file, a tour the reader refuses), and
 * where a draft's offer comes back after a reload. These tests drive the
 * real session, the real draft and the real save, and read the saved zip.
 */

import {
  tourStationStoryBlocks,
  tourStories,
} from "gps-plus-slam-app-framework/ar/tour-story";
import type { TourBlock } from "gps-plus-slam-app-framework/ar/tour-blocks";
import { beforeAll, describe, expect, it } from "vitest";
import {
  parseTourManifest,
  serializeTourManifest,
  type TourManifest,
  type TourObject,
  type TourPicture,
  type TourPin,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { packFilesAsZip } from "gps-plus-slam-app-framework/storage";
import { readStoredEntryBytes } from "gps-plus-slam-app-framework/test-utils/zip-central-directory";
import { tourObjects } from "gps-plus-slam-app-framework/ar/tour-station-pose";
import { manifestToWrite, tourDocumentActions } from "../tour-document.js";
import { folderRefusalLine } from "../tour-folder-edit.js";
import { placeableOf } from "../placement/placeables.js";
import { openTourFile, type TourSession } from "../tour-session.js";
import { editorStore } from "../test-support/editor-store.js";
import {
  freeLocks,
  memoryDraftStores,
} from "../test-support/memory-draft-stores.js";
import { photoKey } from "../draft-persistence.js";
import { createEditorDraft } from "./editor-draft.js";
import { NOTE_IN_RESIZED_FOLDER } from "./clipboard.js";
import { createEditorSession, NOT_IN_TOUR } from "./editor-session.js";
import { stationIdOf, tourOf } from "../test-support/tour-of.js";
import {
  editedBlocks,
  stationContent,
  stationBlocks,
  storyOf,
} from "../test-support/station-content.js";

beforeAll(() => {
  editorStore();
});

/** The world view of `tour` (none without one). */
function tourObjectsOf(tour: TourManifest | null): readonly TourObject[] {
  return tour === null ? [] : tourObjects(tour);
}

function pin(id: string, lat = 48.52): TourPin {
  return {
    id,
    kind: "shortText",
    view: "pin",
    caption: `pin ${id}`,
    createdAtIso: "2026-10-13T00:00:00.000Z",
    geo: { lat, lon: 9.05, alt: 340, rotation: [0, 0, 0, 1] },
  };
}

function photo(id: string, lat: number): TourPicture {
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
    createdAtIso: "2026-10-13T00:00:00.000Z",
    geo: { lat, lon: 9.05, alt: 340, rotation: [0, 0, 0, 1] },
  };
}

function model(id: string, lat: number): TourObject {
  return {
    id,
    kind: "model",
    view: "placed",
    asset: "m1",
    sizeM: 2,
    createdAtIso: "2026-10-13T00:00:00.000Z",
    geo: { lat, lon: 9.05, alt: 340, rotation: [0, 0, 0, 1] },
  };
}

const OBJECTS = [
  pin("a"),
  pin("b", 48.5202),
  photo("f", 48.5204),
  model("m", 48.5206),
];

/** The tour of `OBJECTS` opened as a file; `changed` edits it first (the
 *  same tour as changed on another device). */
async function opened(
  changed: (manifest: TourManifest) => TourManifest = (m) => m,
  { picture = true }: { readonly picture?: boolean } = {},
): Promise<{
  session: TourSession;
  manifest: TourManifest;
}> {
  const manifest = parseTourManifest(
    JSON.parse(
      serializeTourManifest(
        changed(
          tourOf(OBJECTS, {
            assets: [{ id: "m1", path: "content/m1.glb", kind: "model" }],
          }),
        ),
      ),
    ),
  );
  const zip = await packFilesAsZip([
    { path: "tour.json", data: serializeTourManifest(manifest) },
    // Left out, f's picture cannot be read: the zip lacks it.
    ...(picture ? [{ path: "content/f.jpg", data: "the picture of f" }] : []),
    { path: "content/m1.glb", data: "glb" },
  ]);
  const session = await openTourFile(
    new File([zip], "tour.zip", { type: "application/zip" }),
  );
  return { session, manifest };
}

/** An entry of a saved zip, as text; undefined when it lacks it. */
async function entryText(
  blob: Blob,
  name: string,
): Promise<string | undefined> {
  try {
    const bytes = readStoredEntryBytes(
      new Uint8Array(await blob.arrayBuffer()),
      name,
    );
    return new TextDecoder().decode(bytes);
  } catch {
    return undefined;
  }
}

async function savedTour(blob: Blob): Promise<TourManifest> {
  const text = await entryText(blob, "tour.json");
  if (text === undefined) throw new Error("no tour.json");
  return parseTourManifest(JSON.parse(text));
}

const K = "local-file:00000000000000000000000000000002";

describe("the editor session's station edits", () => {
  it("each edit is one undo step, and a refusal says why in words and changes nothing", async () => {
    const { session, manifest } = await opened();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
    });
    const st = stationIdOf("a");
    expect(editor.editStation(st, { title: "The gate" })).toEqual({
      kind: "edited",
    });
    expect(editor.changeCount()).toBe(1);
    expect(editor.editStation(st, { title: "The gate" })).toEqual({
      kind: "unchanged",
    });
    const refused = editor.editStation(st, { foundRadiusM: 1.999 });
    expect(refused).toMatchObject({ kind: "refused" });
    expect(refused.kind === "refused" ? refused.reason : "").toMatch(/2 m/);
    expect(editor.editStation("nope", { title: "x" })).toMatchObject({
      kind: "refused",
    });
    expect(editor.setExtent("a", 3)).toMatchObject({ kind: "refused" });
    expect(editor.setExtent("m", 500.01)).toMatchObject({
      kind: "refused",
    });
    expect(editor.setExtent("m", 0.05)).toEqual({ kind: "resized" });
    expect(editor.changeCount()).toBe(2);
    expect(editor.undo()).toMatchObject({ kind: "undone" });
    expect(editor.undo()).toMatchObject({ kind: "undone" });
    expect(editor.changeCount()).toBe(0);
    // A picture's width, by the same call and its own row's bounds.
    const wide = editor.setExtent("f", 50.01);
    expect(wide).toMatchObject({ kind: "refused" });
    expect(wide.kind === "refused" ? wide.reason : "").toBe(
      "Its width must be from 0.05 m to 50 m.",
    );
    expect(editor.setExtent("f", 1)).toEqual({ kind: "unchanged" });
    expect(editor.setExtent("f", 3)).toEqual({ kind: "resized" });
    expect(editor.changeCount()).toBe(1);
    expect(editor.undo()).toMatchObject({ kind: "undone" });
    await session.close();
  });

  // Why: the 3D inspector writes a model's notes, sections and view
  // through `editModel`; each is one undo step written to the saved file.
  // A model read from the file keeps its view: the creator chose it when
  // the tour was made, and a first note must not override it (the owner's
  // rule: the first note switches placed to hotspots once; an explicit
  // choice is never overridden).
  it("edits a model's notes and view as single steps, a view read from the file kept", async () => {
    const { session, manifest } = await opened();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
    });
    const at = { position: [0, 1, 0], normal: [0, 1, 0] } as const;
    expect(editor.editModel("a", { kind: "note-add", at })).toMatchObject({
      kind: "refused",
    });
    expect(editor.editModel("nope", { kind: "note-add", at })).toMatchObject({
      kind: "refused",
    });
    expect(editor.editModel("m", { kind: "note-add", at })).toEqual({
      kind: "edited",
    });
    expect(editor.changeCount()).toBe(1);
    let tour = await savedTour((await editor.save({ keepScan: false })).blob);
    const block = () =>
      tour.stations.flatMap((s) => stationBlocks(s)).find((b) => b.id === "m");
    expect(block()).toMatchObject({
      view: "placed",
      annotations: [{ title: "Note 1", position: [0, 1, 0] }],
    });
    expect(editor.editModel("m", { kind: "view", view: "ghost" })).toEqual({
      kind: "edited",
    });
    expect(editor.editModel("m", { kind: "note-delete", index: 0 })).toEqual({
      kind: "edited",
    });
    tour = await savedTour((await editor.save({ keepScan: false })).blob);
    expect(block()).toMatchObject({ view: "ghost" });
    expect(block()).not.toHaveProperty("annotations");
    const undone = editor.undo();
    expect(undone).toMatchObject({ kind: "undone" });
    expect(undone.kind === "undone" ? undone.what : "").toContain(
      "the delete of note 1 of",
    );
    await session.close();
  });

  // Why: the default rule is for a model the creator has just placed and
  // whose view he has not touched: its first note switches it to hotspots,
  // and deleting that note again switches it back. Clicking the view chip
  // that is already pressed is a choice too, so it ends the rule.
  it("switches a model placed in this session to hotspots with its first note, until its view is chosen", async () => {
    const { session, manifest } = await opened();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
    });
    const at = { position: [0, 1, 0], normal: [0, 1, 0] } as const;
    const viewOf = async (id: string) => {
      const saved = await editor.save({ keepScan: false });
      const found = (await savedTour(saved.blob)).stations
        .flatMap((s) => stationBlocks(s))
        .find((b) => b.id === id);
      return found?.kind === "model" ? found.view : undefined;
    };
    expect(editor.place(model("n", 48.5206))).toEqual({ kind: "placed" });
    expect(editor.editModel("n", { kind: "note-add", at })).toEqual({
      kind: "edited",
    });
    expect(await viewOf("n")).toBe("hotspots");
    expect(editor.editModel("n", { kind: "note-delete", index: 0 })).toEqual({
      kind: "edited",
    });
    expect(await viewOf("n")).toBe("placed");

    expect(editor.place(model("p", 48.5206))).toEqual({ kind: "placed" });
    // The chip already pressed: no change, but the creator's choice.
    expect(editor.editModel("p", { kind: "view", view: "placed" })).toEqual({
      kind: "unchanged",
    });
    expect(editor.editModel("p", { kind: "note-add", at })).toEqual({
      kind: "edited",
    });
    expect(await viewOf("p")).toBe("placed");
    await session.close();
  });

  // Why: the rule used to live in a set of the views chosen in this
  // session, so after a reopen every model was the rule's again and a
  // first note overrode the view the creator had saved; deleting a model's
  // only note could likewise switch a saved hotspots model to placed.
  it("after a reopen, a first note or the last note's delete leaves a saved view as it is", async () => {
    const { session, manifest } = await opened((m) => ({
      ...m,
      stations: m.stations.map((s) => ({
        ...s,
        ...editedBlocks(s, (b) =>
          b.id === "m"
            ? ({
                ...b,
                view: "hotspots",
                annotations: [
                  { position: [0, 1, 0], normal: [0, 1, 0], title: "Door" },
                ],
              } as TourBlock)
            : b,
        ),
      })),
    }));
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
    });
    const at = { position: [0, 1, 0], normal: [0, 1, 0] } as const;
    expect(editor.place(model("n", 48.5206))).toEqual({ kind: "placed" });
    const saved = await editor.save({ keepScan: false });
    await session.close();

    const reopened = await openTourFile(
      new File([saved.blob], "tour.zip", { type: "application/zip" }),
    );
    const again = createEditorSession({
      session: reopened,
      manifest: await savedTour(saved.blob),
      levels: new Map(),
    });
    expect(again.editModel("n", { kind: "note-add", at })).toEqual({
      kind: "edited",
    });
    expect(again.editModel("m", { kind: "note-delete", index: 0 })).toEqual({
      kind: "edited",
    });
    const tour = await savedTour((await again.save({ keepScan: false })).blob);
    const blocks = tour.stations.flatMap((s) => stationBlocks(s));
    expect(blocks.find((b) => b.id === "n")).toMatchObject({
      view: "placed",
      annotations: [{ title: "Note 1" }],
    });
    expect(blocks.find((b) => b.id === "m")).toMatchObject({
      view: "hotspots",
    });
    expect(blocks.find((b) => b.id === "m")).not.toHaveProperty("annotations");
    await reopened.close();
  });

  // Why: an edit of a station a delete emptied - its radius alone - is
  // dropped by the document (the next write and a reload leave such a
  // station out, so the live tour must not list it again). Reported as
  // "edited", the page would offer an undo of a step that was never taken
  // and start an autosave for nothing.
  it("an edit the document drops, of a station a delete emptied, is unchanged, not edited", async () => {
    const { session, manifest } = await opened();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
    });
    expect(editor.remove("a")).toEqual({ kind: "deleted" });
    expect(editor.changeCount()).toBe(1);
    expect(editor.editStation(stationIdOf("a"), { foundRadiusM: 40 })).toEqual({
      kind: "unchanged",
    });
    expect(editor.changeCount()).toBe(1);
    expect(editor.undo()).toMatchObject({ kind: "undone" });
    expect(editor.changeCount()).toBe(0);
    await session.close();
  });

  it("the last station cannot be deleted; another can, and its delete is one step", async () => {
    const { session, manifest } = await opened();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
    });
    for (const id of ["a", "b", "f"]) {
      expect(editor.deleteStation(stationIdOf(id))).toEqual({
        kind: "deleted",
      });
    }
    const last = editor.deleteStation(stationIdOf("m"));
    expect(last).toMatchObject({ kind: "refused" });
    expect(last.kind === "refused" ? last.reason : "").toMatch(/last station/);
    expect(editor.undo()).toMatchObject({ kind: "undone" });
    expect(
      editor.model().items.filter((i) => i.kind === "station"),
    ).toHaveLength(2);
    await session.close();
  });

  it("counts a copied photo's picture among the bytes the next save adds", async () => {
    // Why: the archive room check and the autosave cap judge the next save
    // by `addedBytes`; the copy's picture is an entry that save writes.
    const { session, manifest } = await opened();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
    });
    expect(editor.addedBytes()).toBe(0);
    expect(await editor.duplicateObject("f")).toMatchObject({
      kind: "duplicated",
    });
    expect(editor.addedBytes()).toBe("the picture of f".length);
    await editor.save({ keepScan: false });
    expect(editor.addedBytes()).toBe(0);
    await session.close();
  });

  it("a copied photo station saves the copy's picture under the copy's own content file", async () => {
    // Why: a photo copied under a new id names `content/<new id>.jpg`; a
    // save that wrote no such entry would write a tour the reader refuses.
    const { session, manifest } = await opened();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
    });
    const copied = await editor.duplicateStation(stationIdOf("f"));
    expect(copied).toMatchObject({ kind: "duplicated" });
    const pinCopy = await editor.duplicateObject("a");
    expect(pinCopy).toMatchObject({ kind: "duplicated" });
    const saved = await editor.save({ keepScan: false });
    const tour = await savedTour(saved.blob);
    const stationId = copied.kind === "duplicated" ? copied.stationId : "";
    const copy = tour.stations.find((s) => s.id === stationId);
    expect(stationBlocks(copy!)).toHaveLength(1);
    const item = stationBlocks(copy!)[0];
    expect(item?.kind).toBe("picture");
    const image = item?.kind === "picture" ? item.image : "";
    const path = tour.assets.find((a) => a.id === image)?.path ?? "";
    expect(path).toBe(`content/${image}.jpg`);
    expect(path).not.toBe("content/f.jpg");
    expect(await entryText(saved.blob, path)).toBe("the picture of f");
    expect(
      stationBlocks(tour.stations.find((s) => s.id === stationIdOf("a"))!),
    ).toHaveLength(2);
    await session.close();
  });

  it("a copied story station saves its story under new block ids, the original's unchanged", async () => {
    // Why: block ids are unique across the tour (format 4); a copy that
    // kept its story blocks' ids would save a tour the reader refuses.
    const { session, manifest } = await opened((m) => ({
      ...m,
      stations: m.stations.map((s) =>
        s.id === stationIdOf("a")
          ? {
              ...s,
              ...stationContent([
                storyOf("welcome", [
                  {
                    id: "intro",
                    kind: "shortText",
                    view: "card",
                    caption: "Welcome",
                    pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
                  },
                ]),
                ...stationBlocks(s),
              ]),
            }
          : s,
      ),
    }));
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
    });
    const copied = await editor.duplicateStation(stationIdOf("a"));
    expect(copied).toMatchObject({ kind: "duplicated" });
    const tour = await savedTour((await editor.save({ keepScan: false })).blob);
    const stationId = copied.kind === "duplicated" ? copied.stationId : "";
    const copy = tour.stations.find((s) => s.id === stationId);
    const shown = tourStationStoryBlocks(copy!).map((b) => b.id);
    expect(shown).toHaveLength(1);
    expect(shown[0]).not.toBe("intro");
    expect(stationBlocks(copy!).find((b) => b.id === shown[0])).toMatchObject({
      kind: "shortText",
      caption: "Welcome",
    });
    expect(
      stationBlocks(tour.stations.find((s) => s.id === stationIdOf("a"))!).some(
        (b) => b.id === "intro",
      ),
    ).toBe(true);
    await session.close();
  });

  // Why: "Move to a new station" splits an item out where it stands, and
  // the page selects the station it made - so the session must say which,
  // move nothing, and take it back in one undo.
  it("moveToNewStation gives an item a station of its own where it stands, one step, and names it", async () => {
    const { session, manifest } = await opened();
    const store = editorStore();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
      store,
    });
    const tour = () => manifestToWrite(store.getState().tourDocument);
    const stationOf = (id: string) =>
      tour()?.stations.find((st) => stationBlocks(st).some((i) => i.id === id));
    const before = tourObjectsOf(tour()).find((o) => o.id === "b")?.geo;
    const outcome = editor.moveToNewStation("b");
    expect(outcome).toMatchObject({ kind: "moved" });
    const made = "stationId" in outcome ? outcome.stationId : "";
    expect(made).not.toBe(stationIdOf("b"));
    expect(stationOf("b")?.id).toBe(made);
    // Where it stood, turned as it was.
    expect(tourObjectsOf(tour()).find((o) => o.id === "b")?.geo).toEqual(
      before,
    );
    expect(editor.changeCount()).toBeGreaterThan(0);
    expect(editor.undo()).toMatchObject({ kind: "undone" });
    expect(stationOf("b")?.id).toBe(stationIdOf("b"));
    expect(editor.moveToNewStation("nope")).toMatchObject({
      kind: "refused",
    });
    await session.close();
  });

  // Why: a folder belongs to its station, so a folder's item stays in
  // its station - the tree's drag refuses to carry it to another one.
  // "Move to a new station" must follow the same rule with the same
  // words, not split it out and leave its folder behind.
  it("moveToNewStation refuses a folder's item as the tree does, saying why, and moves nothing", async () => {
    const { session, manifest } = await opened();
    const store = editorStore();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
      store,
    });
    store.dispatch(
      tourDocumentActions.folderGrouped({
        folderId: "grp",
        title: "Benches",
        ids: ["b"],
        what: "group",
      }),
    );
    const tour = () => manifestToWrite(store.getState().tourDocument);
    const before = tour();
    expect(editor.moveToNewStation("b")).toEqual({
      kind: "refused",
      reason: folderRefusalLine("staysInStation"),
    });
    expect(tour()).toEqual(before);
    await session.close();
  });

  // Why: the gizmo moves and scales a folder chosen in the tree through
  // these two calls alone; each must be one undo step that carries the
  // folder's items with it, and each refusal must say why in words and
  // change nothing.
  it("moveFolder and scaleFolder carry a folder's items, each one step, and refuse in words", async () => {
    const { session, manifest } = await opened();
    const store = editorStore();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
      store,
    });
    store.dispatch(
      tourDocumentActions.folderGrouped({
        folderId: "grp",
        title: "Benches",
        ids: ["b"],
        what: "group",
      }),
    );
    const tour = () => {
      const out = manifestToWrite(store.getState().tourDocument);
      if (out === null) throw new Error("nothing open");
      return out;
    };
    const steps = () => store.getState().tourDocument.past.length;
    const geoOf = (id: string) => {
      const found = tourObjects(tour()).find((o) => o.id === id);
      if (found === undefined) throw new Error(`no item ${id}`);
      return found.geo;
    };
    const folder = placeableOf(tour(), "folder:grp");
    if (folder === null) throw new Error("no folder");
    expect(folder.ref).toEqual({ kind: "folder", id: "grp" });

    const bBefore = geoOf("b");
    let was = steps();
    expect(
      editor.moveFolder("grp", { ...folder.geo, lat: folder.geo.lat + 1e-5 }),
    ).toEqual({ kind: "moved" });
    expect(steps()).toBe(was + 1);
    expect(geoOf("b").lat - bBefore.lat).toBeCloseTo(1e-5, 9);
    expect(geoOf("b").lon).toBeCloseTo(bBefore.lon, 9);

    was = steps();
    expect(editor.scaleFolder("grp", 2)).toEqual({ kind: "resized" });
    expect(steps()).toBe(was + 1);
    expect(placeableOf(tour(), "folder:grp")?.extent?.value).toBe(2);
    expect(placeableOf(tour(), "b")?.inheritedScale).toBe(2);
    expect(editor.scaleFolder("grp", 2)).toEqual({ kind: "unchanged" });

    const before = tour();
    was = steps();
    for (const value of [0.0999, 10.0001, 0, Number.NaN]) {
      expect(editor.scaleFolder("grp", value)).toEqual({
        kind: "refused",
        reason: "Its scale must be from 0.1 to 10 times.",
      });
    }
    expect(editor.scaleFolder("nope", 2)).toEqual({
      kind: "refused",
      reason: "That folder is no longer in this tour.",
    });
    expect(editor.moveFolder("nope", folder.geo)).toEqual({
      kind: "refused",
      reason: "That folder is no longer in this tour.",
    });
    expect(
      editor.moveFolder("grp", { ...folder.geo, lat: Number.NaN }),
    ).toEqual({ kind: "refused", reason: "That spot is not on the map." });
    // About 22 km north: beyond any station's reach.
    expect(
      editor.moveFolder("grp", { ...folder.geo, lat: folder.geo.lat + 0.2 }),
    ).toMatchObject({ kind: "refused", reason: /stay within 10 km/ });
    expect(tour()).toEqual(before);
    expect(steps()).toBe(was);
    await session.close();
  });

  // Why: a folder's Duplicate copies a photo in it under a new id, so the
  // copy names a content file of its own; a save that did not write the
  // picture under it would save a tour the reader refuses. And the copy,
  // with all it holds, is ONE undo step.
  it("duplicateFolder copies a folder with its photo as one step, the save writing the copy's picture", async () => {
    const { session, manifest } = await opened();
    const store = editorStore();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
      store,
    });
    store.dispatch(
      tourDocumentActions.folderGrouped({
        folderId: "grp",
        title: "Shots",
        ids: ["f"],
        what: "group",
      }),
    );
    const steps = () => store.getState().tourDocument.past.length;
    const was = steps();
    const copied = await editor.duplicateFolder("grp");
    if (copied.kind !== "duplicated") throw new Error("not copied");
    expect(copied.folderId).not.toBe("grp");
    expect(steps()).toBe(was + 1);
    const saved = await editor.save({ keepScan: false });
    const tour = await savedTour(saved.blob);
    const items = tourObjects(tour).filter((o) => o.kind === "picture");
    const copy = items.find((o) => o.folder?.[0] === copied.folderId);
    if (copy?.kind !== "picture") throw new Error("no copy");
    expect(copy.id).not.toBe("f");
    const path = tour.assets.find((a) => a.id === copy.image)?.path ?? "";
    expect(path).toBe(`content/${copy.image}.jpg`);
    expect(await entryText(saved.blob, path)).toBe("the picture of f");
    expect(await editor.duplicateFolder("nope")).toEqual({
      kind: "refused",
      reason: "That folder is no longer in this tour.",
    });
    await session.close();
  });

  // Why: Duplicate reads the folder's pictures first, and the tour may
  // change during that read. The copy is made only of the folder as it
  // is after the read, and only while it holds exactly the items whose
  // pictures were read (an item moved in meanwhile has no picture read
  // and, before, no new id: the store refused it and the creator was told
  // the copy would go too far). A change refuses it, saying the tour
  // changed. The step label names the folder in quotes, as the other
  // folder steps do.
  it("duplicateFolder refuses, saying the tour changed, when the folder's items change during the picture read", async () => {
    const { session, manifest } = await opened();
    const store = editorStore();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
      store,
    });
    store.dispatch(
      tourDocumentActions.folderGrouped({
        folderId: "grp",
        title: "Shots",
        ids: ["f"],
        what: "group",
      }),
    );
    const was = store.getState().tourDocument;
    const copying = editor.duplicateFolder("grp");
    store.dispatch(
      tourDocumentActions.objectsFoldered({
        ids: ["f"],
        folderId: null,
        what: "out",
      }),
    );
    expect(store.getState().tourDocument).not.toBe(was);
    const steps = store.getState().tourDocument.past.length;
    expect(await copying).toEqual({
      kind: "refused",
      reason: "That change could not be made to the tour as it is now.",
    });
    expect(store.getState().tourDocument.past.length).toBe(steps);
    // Asked again, it copies the folder as it is now, the step named.
    expect(editor.undo()).toMatchObject({ kind: "undone" });
    const copied = await editor.duplicateFolder("grp");
    expect(copied.kind).toBe("duplicated");
    expect(editor.undo()).toEqual({
      kind: "undone",
      what: 'the copy of "Shots"',
    });
    await session.close();
  });

  // Why: a copy of a photo needs its picture, so a folder whose photo's
  // picture cannot be read (the file lacks it) is not copied, and saying
  // so leaves the tour and its undo steps as they were.
  it("duplicateFolder refuses, saying the picture could not be read, when a photo's picture is unreadable", async () => {
    const { session, manifest } = await opened(undefined, { picture: false });
    const store = editorStore();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
      store,
    });
    store.dispatch(
      tourDocumentActions.folderGrouped({
        folderId: "grp",
        title: "Shots",
        ids: ["f"],
        what: "group",
      }),
    );
    const was = store.getState().tourDocument;
    expect(await editor.duplicateFolder("grp")).toEqual({
      kind: "refused",
      reason: "This photo's picture could not be read, so it cannot be copied.",
    });
    expect(store.getState().tourDocument).toBe(was);
    await session.close();
  });

  // Why: a folder's Delete takes everything in it as ONE step, and its
  // Undo must bring a photo back with its picture even after a save wrote
  // the delete (the picture is kept for that, as for an item's delete).
  it("deleteFolder deletes a folder with its items as one step, and an undo after a save keeps the photo's picture", async () => {
    const { session, manifest } = await opened();
    const store = editorStore();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
      store,
    });
    store.dispatch(
      tourDocumentActions.folderGrouped({
        folderId: "grp",
        title: "Shots",
        ids: ["f"],
        what: "group",
      }),
    );
    const steps = () => store.getState().tourDocument.past.length;
    const was = steps();
    expect(editor.deleteFolder("grp")).toEqual({ kind: "deleted", items: 1 });
    expect(steps()).toBe(was + 1);
    const gone = await savedTour((await editor.save({ keepScan: false })).blob);
    expect(tourObjects(gone).map((o) => o.id)).not.toContain("f");
    expect(editor.undo()).toEqual({
      kind: "undone",
      what: 'the delete of "Shots"',
    });
    const back = await editor.save({ keepScan: false });
    const tour = await savedTour(back.blob);
    expect(tourObjects(tour).find((o) => o.id === "f")?.folder).toEqual([
      "grp",
    ]);
    expect(await entryText(back.blob, "content/f.jpg")).toBe(
      "the picture of f",
    );
    expect(editor.deleteFolder("nope")).toEqual({
      kind: "refused",
      reason: "That folder is no longer in this tour.",
    });
    await session.close();
  });

  // Why: a story's entry moved by its disc in 3D is written back into its
  // story, in place (its order kept), as ONE step that Undo takes back; it
  // keeps its facing (the disc does not turn it), and the save carries
  // it. A spot beyond the format's reach, an id that is no story entry,
  // and one the tour lacks are refused in words, changing nothing.
  it("moveStoryEntry moves a story's entry in its story as one step, its facing kept", async () => {
    const turned: [number, number, number, number] = [0, 0.6, 0, 0.8];
    const entry = (id: string, position: [number, number, number]) => ({
      id,
      kind: "shortText" as const,
      view: "pin" as const,
      caption: id,
      pose: { position, rotation: turned },
    });
    const withStory = (
      m: { readonly stations: readonly TourManifest["stations"][number][] },
      story: ReturnType<typeof storyOf>,
    ) =>
      m.stations.map((s) =>
        s.id === stationIdOf("a")
          ? { ...s, ...stationContent([...stationBlocks(s), story]) }
          : s,
      );
    const { session, manifest } = await opened((m) => ({
      ...m,
      stations: withStory(
        m,
        storyOf("legend", [
          {
            id: "intro",
            kind: "shortText",
            view: "card",
            caption: "Welcome",
            pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
          },
          entry("sign", [1, 0, 2]),
        ]),
      ),
    }));
    const store = editorStore();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
      store,
    });
    const now = () => {
      const tour = manifestToWrite(store.getState().tourDocument);
      if (tour === null) throw new Error("nothing open");
      return tour;
    };
    const place = placeableOf(now(), "sign");
    // Where the disc lets go of it: 3 m further north, read as a probe
    // entry standing there would be.
    const target = placeableOf(
      {
        stations: withStory(
          now(),
          storyOf("probe", [entry("probe", [4, 0, 2])]),
        ),
      },
      "probe",
    );
    if (place === null || target === null) throw new Error("no placeable");
    const steps = () => store.getState().tourDocument.past.length;
    const was = steps();
    expect(editor.moveStoryEntry("sign", target.geo)).toEqual({
      kind: "edited",
    });
    expect(steps()).toBe(was + 1);
    const saved = await savedTour(
      (await editor.save({ keepScan: false })).blob,
    );
    const blocksOf = (tour: TourManifest) =>
      tourStationStoryBlocks(
        tour.stations.find((s) => s.id === stationIdOf("a")) ?? {
          children: [],
        },
      );
    expect(blocksOf(saved).map((b) => b.id)).toEqual(["intro", "sign"]);
    const sign = blocksOf(saved)[1];
    expect(sign?.pose.position[0]).toBeCloseTo(4, 3);
    expect(sign?.pose.position[1]).toBeCloseTo(0, 3);
    expect(sign?.pose.position[2]).toBeCloseTo(2, 3);
    expect(sign?.pose.rotation).toEqual(turned);
    expect(editor.undo()).toMatchObject({ kind: "undone" });
    expect(blocksOf(now()).find((b) => b.id === "sign")?.pose).toEqual({
      position: [1, 0, 2],
      rotation: turned,
    });
    const before = steps();
    const far = { ...place.geo, lat: place.geo.lat + 0.2 };
    expect(editor.moveStoryEntry("sign", far)).toEqual({
      kind: "refused",
      reason: expect.stringContaining("km of its station") as unknown,
    });
    expect(editor.moveStoryEntry("a", place.geo)).toMatchObject({
      kind: "refused",
    });
    expect(editor.moveStoryEntry("nope", place.geo)).toMatchObject({
      kind: "refused",
    });
    expect(steps()).toBe(before);
    await session.close();
  });

  it("an item moved into a station of its own, and items put on the ground as one step", async () => {
    const { session, manifest } = await opened();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
    });
    const a = editor.model().items.find((i) => i.id === "a");
    expect(a).toBeDefined();
    const geo = {
      lat: 48.52,
      lon: 9.05,
      alt: 342,
      rotation: [0, 0, 0, 1] as [number, number, number, number],
    };
    expect(editor.pose("a", geo, { newStation: true })).toEqual({
      kind: "moved",
    });
    expect(
      editor.groundItems([
        { id: "a", alt: 339 },
        { id: "b", alt: 338 },
      ]),
    ).toEqual({ kind: "grounded" });
    expect(editor.changeCount()).toBe(2);
    expect(editor.undo()).toMatchObject({ kind: "undone" });
    expect(editor.changeCount()).toBe(1);
    await session.close();
  });
});

// Why: a picture pushed into the ground until its pose stood at the ground's
// height would else answer "nothing to do" and stay cut for every visitor.
it("puts an item pushed into the ground on it, though its height stays", async () => {
  const { session, manifest } = await opened();
  const stations = structuredClone(manifest.stations) as unknown as {
    children: { id: string; groundM?: number }[];
  }[];
  const child = stations.flatMap((s) => s.children).find((c) => c.id === "a");
  child!.groundM = 0.2;
  const sunk = { ...manifest, stations } as unknown as TourManifest;
  const { alt } = tourObjects(sunk).find((o) => o.id === "a")!.geo;
  const editor = createEditorSession({
    session,
    manifest: sunk,
    levels: new Map(),
  });
  const ground = () => editor.groundItems([{ id: "a", alt }]);
  expect(ground()).toEqual({ kind: "grounded" });
  expect(ground()).toEqual({ kind: "unchanged" });
  await session.close();
});

// Why: a copy is in no saved file yet, but its folder draws it at its scale
// all the same. Raised by the wrong metres its cut hangs at a wrong height.
it("raises an unsaved copy in a scaled folder out of the ground by the folder's metres", async () => {
  const { session, manifest } = await opened();
  const store = editorStore();
  const editor = createEditorSession({
    ...{ session, manifest, store },
    levels: new Map(),
  });
  const act = tourDocumentActions;
  const tour = () => manifestToWrite(store.getState().tourDocument)!;
  const itemOf = (id: string) => tourObjects(tour()).find((o) => o.id === id)!;
  store.dispatch(
    act.folderGrouped({
      ...{ folderId: "grp", title: "Benches", ids: ["b"] },
      what: "group",
    }),
  );
  expect(editor.scaleFolder("grp", 2)).toEqual({ kind: "resized" });
  const sunk = { ...itemOf("b"), groundM: 0.5 };
  store.dispatch(act.edited({ object: sunk, what: "sink" }));
  const copy = await editor.duplicateObject("b");
  if (copy.kind !== "duplicated") throw new Error(copy.kind);
  const { geo } = placeableOf(tour(), copy.id)!;
  expect(editor.pose(copy.id, { ...geo, alt: geo.alt + 0.2 })).toEqual({
    kind: "moved",
  });
  expect(itemOf(copy.id).groundM).toBeCloseTo(0.4, 6);
  await session.close();
});

// Why: raised with its station, an item that stood in the ground comes out of
// it, as one raised alone does. Left as it was, visitors see it cut in the air
// and its author, who sees it whole, nothing wrong.
it("raises a station's items out of the ground with it, and only when it rises", async () => {
  const { session, manifest } = await opened();
  const store = editorStore();
  const editor = createEditorSession({
    ...{ session, manifest, store },
    levels: new Map(),
  });
  const act = tourDocumentActions;
  const doc = () => store.getState().tourDocument;
  const itemOf = (id: string) =>
    tourObjects(manifestToWrite(doc())!).find((o) => o.id === id)!;
  store.dispatch(
    act.folderGrouped({
      ...{ folderId: "grp", title: "Benches", ids: ["b"] },
      what: "group",
    }),
  );
  expect(editor.scaleFolder("grp", 2)).toEqual({ kind: "resized" });
  const sunk = { ...itemOf("b"), groundM: 0.5 };
  store.dispatch(act.edited({ object: sunk, what: "sink" }));
  const { id, geo } = doc().stations.find((s) => s.id === sunk.station)!;
  const steps = doc().past.length;
  const raised = { ...geo, alt: geo.alt + 0.2 };
  expect(editor.moveStation(id, raised)).toEqual({ kind: "moved" });
  // Its folder draws it twice as large: 0.2 m are 0.1 of its own.
  expect(itemOf("b").groundM).toBeCloseTo(0.4, 6);
  expect(itemOf("b").geo.alt).toBeCloseTo(sunk.geo.alt + 0.2, 6);
  expect(doc().past.length).toBe(steps + 1);
  expect(editor.undo().kind).toBe("undone");
  expect(itemOf("b").groundM).toBe(0.5);
  // The control: lowered, or moved elsewhere, it takes its depth along.
  for (const to of [
    { ...geo, alt: geo.alt - 0.2 },
    { ...geo, lat: geo.lat + 1e-4, alt: geo.alt + 3 },
  ]) {
    expect(editor.moveStation(id, to)).toEqual({ kind: "moved" });
    expect(itemOf("b").groundM).toBe(0.5);
    editor.undo();
  }
  await session.close();
});

describe("a folder raised with items that stand in the ground", () => {
  /** A tour file whose folder "grp", at `scale`, holds two items pushed 0.5
   *  of their own metres into the ground, and one ("up") that is not. */
  async function sunkTour(scale: number) {
    const { session, manifest } = await opened();
    const store = editorStore();
    const editor = createEditorSession({
      ...{ session, manifest, store },
      levels: new Map(),
    });
    const act = tourDocumentActions;
    const tour = () => manifestToWrite(store.getState().tourDocument)!;
    store.dispatch(
      act.folderGrouped({
        ...{ folderId: "grp", title: "Benches", ids: ["b"] },
        what: "group",
      }),
    );
    if (scale !== 1) editor.scaleFolder("grp", scale);
    const copies: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const copy = await editor.duplicateObject("b");
      if (copy.kind !== "duplicated") throw new Error(copy.kind);
      copies.push(copy.id);
    }
    const [second, up] = copies as [string, string];
    for (const id of ["b", second]) {
      const item = tourObjects(tour()).find((o) => o.id === id)!;
      const object = { ...item, groundM: 0.5 };
      store.dispatch(act.edited({ object, what: "sink" }));
    }
    const sunk = parseTourManifest(JSON.parse(serializeTourManifest(tour())));
    return { session, sunk, second, up };
  }

  const groundOf = (tour: TourManifest, id: string) =>
    (tourObjects(tour).find((o) => o.id === id) as { groundM?: number })
      .groundM;
  const altOf = (tour: TourManifest, id: string) =>
    tourObjects(tour).find((o) => o.id === id)!.geo.alt;

  // Why: raised with its folder, an item that stood in the ground comes out of
  // it, as one raised alone or with its station does. Left as it was, visitors
  // see it cut in the air and its author, who sees it whole, nothing wrong.
  it.each(
    [0.1, 0.4, 3].flatMap((byM) => [1, 2].map((scale) => ({ byM, scale }))),
  )(
    "leaves the ground where it is: raised $byM m, the folder's scale $scale",
    async ({ byM, scale }) => {
      const { session, sunk, second, up } = await sunkTour(scale);
      const store = editorStore();
      const editor = createEditorSession({
        ...{ session, manifest: sunk, store },
        levels: new Map(),
      });
      const doc = () => store.getState().tourDocument;
      const tour = () => manifestToWrite(doc())!;
      const { geo } = placeableOf(tour(), "folder:grp")!;
      const steps = doc().past.length;
      const to = { ...geo, alt: geo.alt + byM };
      expect(editor.moveFolder("grp", to)).toEqual({ kind: "moved" });
      for (const id of ["b", second]) {
        expect(altOf(tour(), id)).toBeCloseTo(altOf(sunk, id) + byM, 6);
        expect(groundOf(tour(), id)).toBeCloseTo(0.5 - byM / scale, 6);
      }
      expect(groundOf(tour(), up)).toBeUndefined();
      // What did not stand in the ground follows its folder without an entry.
      expect(
        doc()
          .placed.map((p) => p.object.id)
          .sort(),
      ).toEqual(["b", second].sort());
      expect(doc().past.length).toBe(steps + 1);
      expect(editor.undo().kind).toBe("undone");
      expect(tour().stations).toEqual(sunk.stations);
      await session.close();
    },
  );

  // Why: only a rise where it stands brings an item out of the ground. Turned
  // or lowered, or carried elsewhere, it takes its depth along; resized, its
  // depth is in its own metres. None of these may write a record of it: the
  // drafts of today write none.
  it("keeps the depth, and lists no item, when the folder is lowered, turned, carried off or resized", async () => {
    const { session, sunk: plain, second } = await sunkTour(1);
    // As in a real tour, whose stations are turned anyhow.
    const sunk = {
      ...plain,
      stations: plain.stations.map(
        ({ geo: { headingDeg: _, ...at }, ...s }) => ({
          ...s,
          geo: { ...at, rotation: [0, 0.3420201433, 0, 0.9396926208] },
        }),
      ),
    } as unknown as TourManifest;
    const store = editorStore();
    const editor = createEditorSession({
      ...{ session, manifest: sunk, store },
      levels: new Map(),
    });
    const doc = () => store.getState().tourDocument;
    const tour = () => manifestToWrite(doc())!;
    const { geo } = placeableOf(tour(), "folder:grp")!;
    const turns = [30, 90, 179].map((deg) => {
      const half = (deg * Math.PI) / 360;
      return [0, Math.sin(half), 0, Math.cos(half)] as const;
    });
    // A turn about a pivot at any place: read back through the station's
    // frame its height is off by rounding, which is no rise.
    for (const off of [0.1, 1.1, 3.3, 7.7, 23.9]) {
      const at = { ...geo, lat: geo.lat + off * 1e-6, alt: geo.alt - off };
      editor.moveFolder("grp", at);
      for (const rotation of turns) {
        editor.moveFolder("grp", { ...at, rotation });
        expect(doc().placed, `turned ${String(off)} m off`).toEqual([]);
        editor.undo();
      }
      editor.undo();
    }
    const edits = [
      ...[
        { ...geo, alt: geo.alt - 0.2 },
        { ...geo, lat: geo.lat + 1e-4, alt: geo.alt + 3 },
        ...turns.map((rotation) => ({ ...geo, rotation })),
      ].map((to) => () => editor.moveFolder("grp", to)),
      () => editor.scaleFolder("grp", 2),
    ];
    for (const edit of edits) {
      expect(["moved", "resized"]).toContain(edit().kind);
      expect(groundOf(tour(), "b")).toBe(0.5);
      expect(groundOf(tour(), second)).toBe(0.5);
      expect(doc().placed).toEqual([]);
      editor.undo();
    }
    await session.close();
  });

  // Why: the opened file holds the old depth, so the draft must hold the new
  // one, and a tab closes between any two writes. Whatever landed, no item may
  // come back raised with its old depth where the draft has its record, and
  // the whole draft brings back what the creator saw.
  it("comes back from the draft, also when the tab closed between two writes", async () => {
    const { session, sunk, second } = await sunkTour(1);
    const draftOver = (stores: ReturnType<typeof memoryDraftStores>) =>
      createEditorDraft({
        openStore: stores.open,
        holdLock: freeLocks,
        noBackup: () => undefined,
      });
    /** The tour as the next page has it, when only `landed` changes of the
     *  draft reached the disk, and what they were. */
    const after = async (landed: number | null, undo = false) => {
      const stores = memoryDraftStores();
      const draft = draftOver(stores);
      await draft.open(K, sunk);
      const editor = createEditorSession({
        ...{ session, manifest: sunk, draft: draft.writes() },
        levels: new Map(),
      });
      const { geo } = placeableOf(sunk, "folder:grp")!;
      await draft.idle();
      stores.log.length = 0;
      stores.crashAfter = landed;
      editor.moveFolder("grp", { ...geo, alt: geo.alt + 0.2 });
      if (undo) editor.undo();
      await draft.idle();
      draft.close();
      stores.crashAfter = null;
      const log = [...stores.log];
      const again = draftOver(stores);
      const { offer } = await again.open(K, sunk);
      const store = editorStore();
      const next = createEditorSession({
        ...{ session, manifest: sunk, store, draft: again.writes() },
        levels: new Map(),
      });
      if (offer !== null) next.restore(offer);
      await again.idle();
      again.close();
      return { tour: manifestToWrite(store.getState().tourDocument)!, log };
    };
    const whole = await after(null);
    for (const id of ["b", second]) {
      expect(groundOf(whole.tour, id)).toBeCloseTo(0.3, 6);
      expect(altOf(whole.tour, id)).toBeCloseTo(altOf(sunk, id) + 0.2, 6);
    }
    expect(whole.log.length).toBeGreaterThan(2);
    for (let landed = 0; landed < whole.log.length; landed += 1) {
      const { tour } = await after(landed);
      for (const id of ["b", second]) {
        const rose = altOf(tour, id) - altOf(sunk, id);
        expect(
          groundOf(tour, id)! + rose,
          `${id} after ${String(landed)} writes`,
        ).toBeCloseTo(0.5, 6);
      }
    }
    const undone = await after(null, true);
    expect(undone.tour.stations).toEqual(sunk.stations);
    await session.close();
  });
});

describe("the station edits across a reload", () => {
  it("renamed, added, copied, deleted and reordered stations come back from the draft as the save had them", async () => {
    const { session, manifest } = await opened();
    const stores = memoryDraftStores();
    const draft = createEditorDraft({
      openStore: stores.open,
      holdLock: freeLocks,
      noBackup: () => undefined,
    });
    await draft.open(K, manifest);
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
      draft: draft.writes(),
    });
    expect(
      editor.editStation(stationIdOf("a"), {
        title: "The gate",
        foundRadiusM: 40,
      }),
    ).toEqual({ kind: "edited" });
    expect(
      editor.addStation({ lat: 48.53, lon: 9.05, alt: 340 }),
    ).toMatchObject({
      kind: "added",
    });
    expect(await editor.duplicateStation(stationIdOf("f"))).toMatchObject({
      kind: "duplicated",
    });
    expect(await editor.duplicateObject("b")).toMatchObject({
      kind: "duplicated",
    });
    expect(editor.deleteStation(stationIdOf("m"))).toEqual({ kind: "deleted" });
    const order = editor
      .model()
      .items.filter((i) => i.kind === "station")
      .map((i) => i.id.replace(/^station:/, ""))
      .reverse();
    expect(editor.reorderStations(order)).toEqual({ kind: "reordered" });
    const pending = editor.changeCount();
    const before = await editor.save({ keepScan: false });
    const beforeTour = await savedTour(before.blob);
    await draft.idle();
    draft.close();

    const again = createEditorDraft({
      openStore: stores.open,
      holdLock: freeLocks,
      noBackup: () => undefined,
    });
    const { offer } = await again.open(K, manifest);
    expect(offer).not.toBeNull();
    expect(offer?.text).toMatch(/station/);
    const reloaded = createEditorSession({
      session,
      manifest,
      levels: new Map(),
      draft: again.writes(),
    });
    const restored = reloaded.restore(offer!);
    expect(restored.changed).toBeGreaterThan(0);
    expect(reloaded.changeCount()).toBe(pending);
    const after = await reloaded.save({ keepScan: false });
    expect((await savedTour(after.blob)).stations).toEqual(beforeTour.stations);
    for (const station of beforeTour.stations) {
      for (const item of stationBlocks(station)) {
        if (item.kind !== "picture") continue;
        const path = beforeTour.assets.find((a) => a.id === item.image)?.path;
        expect(await entryText(after.blob, path ?? "")).toBe(
          "the picture of f",
        );
      }
    }
    await session.close();
  });

  // Why: an item split off into a station of its own, right after its
  // first station, came back from a reload without that station - the
  // item was seated back into the station it had left - while the save
  // before the reload had them apart.
  it("an added station, an order changed, an item split off and a station deleted come back from the draft as the save had them", async () => {
    const { session, manifest } = await opened();
    const stores = memoryDraftStores();
    const draft = draftOver(stores);
    await draft.open(K, manifest);
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
      draft: draft.writes(),
    });
    const added = editor.addStation({ lat: 48.53, lon: 9.05, alt: 340 });
    if (added.kind !== "added") throw new Error("not added");
    const ids = () =>
      editor
        .model()
        .items.filter((i) => i.kind === "station")
        .map((i) => i.id.replace(/^station:/, ""));
    const order = ids();
    const at = order.indexOf(added.stationId);
    order.splice(at, 1);
    order.splice(at - 1, 0, added.stationId);
    expect(editor.reorderStations(order)).toEqual({ kind: "reordered" });
    expect(editor.moveToNewStation("b")).toMatchObject({ kind: "moved" });
    expect(editor.deleteStation(stationIdOf("a"))).toEqual({ kind: "deleted" });
    const pending = editor.changeCount();
    const beforeTour = await savedTour(
      (await editor.save({ keepScan: false })).blob,
    );
    await draft.idle();
    draft.close();

    const again = draftOver(stores);
    const { offer } = await again.open(K, manifest);
    expect(offer).not.toBeNull();
    const reloaded = createEditorSession({
      session,
      manifest,
      levels: new Map(),
      draft: again.writes(),
    });
    reloaded.restore(offer!);
    expect(reloaded.changeCount()).toBe(pending);
    const after = await savedTour(
      (await reloaded.save({ keepScan: false })).blob,
    );
    expect(after.stations.map((s) => s.id)).toEqual(
      beforeTour.stations.map((s) => s.id),
    );
    expect(after.stations).toEqual(beforeTour.stations);
    await session.close();
  });

  /** A draft over `stores`, as one page load opens it. */
  function draftOver(stores: ReturnType<typeof memoryDraftStores>) {
    return createEditorDraft({
      openStore: stores.open,
      holdLock: freeLocks,
      noBackup: () => undefined,
    });
  }

  it("an in-place save of an added station and a photo card offers nothing after a reload", async () => {
    // Why: the record's frames were compared with the file's by their JSON
    // text, so a frame alike in every field but written with its keys in
    // another order (a card image put back after the rest) read as edited:
    // the record outlived the save that wrote it, and every reload offered
    // "the details of a station" that Restore could not change.
    const { session, manifest } = await opened();
    const stores = memoryDraftStores();
    const draft = draftOver(stores);
    await draft.open(K, manifest);
    const writes = draft.writes();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
      draft: writes,
    });
    expect(
      editor.addStation({ lat: 48.53, lon: 9.05, alt: 340 }),
    ).toMatchObject({ kind: "added" });
    expect(editor.editStation(stationIdOf("f"), { image: "f" })).toEqual({
      kind: "edited",
    });
    const saved = await editor.save({ keepScan: false });
    writes.built(saved.written);
    writes.landed(saved.written, K);
    await draft.idle();
    draft.close();
    const { offer } = await draftOver(stores).open(
      K,
      await savedTour(saved.blob),
    );
    expect(offer).toBeNull();
    await session.close();
  });

  it("a record restored over a file changed elsewhere brings back only the stations edited here, at the file's poses", async () => {
    // Why: the record kept every station whole, its pose included, so a
    // restore over a file moved and renamed on another device silently put
    // the old poses and the old names of stations nobody edited here back.
    const { session: here, manifest } = await opened();
    const stores = memoryDraftStores();
    const draft = draftOver(stores);
    await draft.open(K, manifest);
    const editor = createEditorSession({
      session: here,
      manifest,
      levels: new Map(),
      draft: draft.writes(),
    });
    expect(editor.editStation(stationIdOf("a"), { title: "The gate" })).toEqual(
      { kind: "edited" },
    );
    await draft.idle();
    draft.close();
    await here.close();

    const movedA = { lat: 48.5201, lon: 9.0502, alt: 341 };
    const { session, manifest: elsewhere } = await opened((m) => ({
      ...m,
      stations: m.stations.map((s) =>
        s.id === stationIdOf("a")
          ? { ...s, geo: { ...s.geo, ...movedA } }
          : s.id === stationIdOf("b")
            ? { ...s, title: "Named elsewhere" }
            : s,
      ),
    }));
    const again = draftOver(stores);
    const { offer } = await again.open(K, elsewhere);
    expect(offer?.text).toMatch(/the details of a station\b/);
    const reloaded = createEditorSession({
      session,
      manifest: elsewhere,
      levels: new Map(),
      draft: again.writes(),
    });
    expect(reloaded.restore(offer!).changed).toBe(1);
    const tour = await savedTour(
      (await reloaded.save({ keepScan: false })).blob,
    );
    const a = tour.stations.find((s) => s.id === stationIdOf("a"));
    expect(a?.title).toBe("The gate");
    expect(a?.geo).toMatchObject(movedA);
    expect(tour.stations.find((s) => s.id === stationIdOf("b"))?.title).toBe(
      "Named elsewhere",
    );
    await session.close();
  });

  it("a copy made here, saved in place, deleted, saved in place and undone is offered after a reload", async () => {
    // Why: a record of an id the opened file lacks is offered only as a
    // copy made here (no file this browser opened showed it); one that a
    // save once wrote must still count as made here once an undo brings it
    // back after a later save wrote its delete, or the reload loses it.
    const { session, manifest } = await opened();
    const stores = memoryDraftStores();
    const draft = draftOver(stores);
    await draft.open(K, manifest);
    const writes = draft.writes();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
      draft: writes,
    });
    const copy = await editor.duplicateObject("b");
    const copyId = copy.kind === "duplicated" ? copy.id : "";
    expect(copyId).not.toBe("");
    const first = await editor.save({ keepScan: false });
    writes.built(first.written);
    writes.landed(first.written, K);
    expect(editor.remove(copyId)).toEqual({ kind: "deleted" });
    const second = await editor.save({ keepScan: false });
    writes.built(second.written);
    writes.landed(second.written, K);
    expect(editor.undo()).toMatchObject({ kind: "undone" });
    await draft.idle();
    draft.close();
    const { offer } = await draftOver(stores).open(
      K,
      await savedTour(second.blob),
    );
    expect(offer?.made).toEqual([copyId]);
    expect(offer?.objects.map((o) => o.id)).toEqual([copyId]);
    await session.close();
  });

  it("a copied photo whose picture does not read is told as unread, not as replaced", async () => {
    // Why: such a copy was counted among the
    // records "replaced by a newer one in the tour file" and deleted, so
    // the author was told of an edit elsewhere that never happened and was
    // never told a part of the draft did not read.
    const { session, manifest } = await opened();
    const stores = memoryDraftStores();
    const draft = draftOver(stores);
    await draft.open(K, manifest);
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
      draft: draft.writes(),
    });
    const copy = await editor.duplicateObject("f");
    const copyId = copy.kind === "duplicated" ? copy.id : "";
    expect(copyId).not.toBe("");
    await draft.idle();
    draft.close();
    // The next page's store hands out no bytes for the copy's picture.
    const blind = async (key: string) => {
      const store = await stores.open(key);
      if (store === undefined) return undefined;
      return {
        ...store,
        getBlob: (k: string) =>
          k === photoKey(copyId)
            ? Promise.resolve(undefined)
            : store.getBlob(k),
      };
    };
    let unread = 0;
    const reloaded = createEditorDraft({
      openStore: blind,
      holdLock: freeLocks,
      noBackup: () => undefined,
      unreadDraft: () => {
        unread += 1;
      },
    });
    const again = await reloaded.open(K, manifest);
    expect(unread).toBe(1);
    expect(again.offer?.objects.map((o) => o.id) ?? []).not.toContain(copyId);
    await session.close();
  });
});

describe("the editor session's paste", () => {
  /** The session over `OBJECTS` with folder grp (photo f in it) in f's
   *  station. */
  async function withFolder(options?: { readonly picture?: boolean }) {
    const { session, manifest } = await opened(undefined, options);
    const store = editorStore();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
      store,
    });
    store.dispatch(
      tourDocumentActions.folderGrouped({
        folderId: "grp",
        title: "Shots",
        ids: ["f"],
        what: "group",
      }),
    );
    const steps = () => store.getState().tourDocument.past.length;
    return { session, store, editor, steps };
  }

  // Why: a paste copies a folder's photo under a new id into another
  // station, so the copy needs a picture of its own, or the save writes a
  // photo with no content file (a tour the reader refuses). A note and a
  // folder pasted together are ONE undo step, named for what was pasted.
  it("pastes a note and a folder with its photo into another station as one step, the save writing the copy's picture", async () => {
    const { session, editor, steps } = await withFolder();
    const was = steps();
    const pasted = await editor.paste({
      toStationId: stationIdOf("a"),
      objects: ["b"],
      folders: [{ stationId: stationIdOf("f"), folderId: "grp" }],
    });
    if (pasted.kind !== "pasted") throw new Error(JSON.stringify(pasted));
    expect(steps()).toBe(was + 1);
    const [note] = pasted.objects;
    const [folder] = pasted.folders;
    expect(note).not.toBe("b");
    expect(folder).not.toBe("grp");
    const saved = await editor.save({ keepScan: false });
    const tour = await savedTour(saved.blob);
    const copy = tourObjects(tour).find((o) => o.folder?.[0] === folder);
    if (copy?.kind !== "picture") throw new Error("no copy");
    expect(copy.station).toBe(stationIdOf("a"));
    const path = tour.assets.find((a) => a.id === copy.image)?.path ?? "";
    expect(await entryText(saved.blob, path)).toBe("the picture of f");
    expect(tourObjects(tour).find((o) => o.id === note)?.station).toBe(
      stationIdOf("a"),
    );
    expect(editor.undo()).toEqual({
      kind: "undone",
      what: "the paste of 2 copies",
    });
    await session.close();
  });

  // Why: the paste reads pictures before it writes, and the tour may
  // change meanwhile; a copy of what changed would miss a picture, so the
  // paste is refused with the tour as it was, and asked again it pastes
  // the tour as it is now, its step named for the one thing pasted.
  it("refuses, saying the tour changed, when what is copied changes during the picture read", async () => {
    const { session, store, editor, steps } = await withFolder();
    const pasting = editor.paste({
      toStationId: stationIdOf("a"),
      objects: [],
      folders: [{ stationId: stationIdOf("f"), folderId: "grp" }],
    });
    store.dispatch(
      tourDocumentActions.objectsFoldered({
        ids: ["f"],
        folderId: null,
        what: "out",
      }),
    );
    const was = steps();
    expect(await pasting).toEqual({
      kind: "refused",
      reason: "That change could not be made to the tour as it is now.",
    });
    expect(steps()).toBe(was);
    expect(editor.undo()).toMatchObject({ kind: "undone" });
    const again = await editor.paste({
      toStationId: stationIdOf("a"),
      objects: [],
      folders: [{ stationId: stationIdOf("f"), folderId: "grp" }],
    });
    expect(again.kind).toBe("pasted");
    expect(editor.undo()).toEqual({
      kind: "undone",
      what: 'the copy of "Shots"',
    });
    await session.close();
  });

  // Why: the station pasted into may go during the picture read too. The
  // document refuses a paste into a station it lacks, and that must be
  // said as the tour having changed, not as a copy going too far.
  it("refuses, saying the tour changed, when the target station goes during the picture read", async () => {
    const { session, store, editor, steps } = await withFolder();
    const pasting = editor.paste({
      toStationId: stationIdOf("a"),
      objects: [],
      folders: [{ stationId: stationIdOf("f"), folderId: "grp" }],
    });
    store.dispatch(
      tourDocumentActions.stationDeleted({
        stationId: stationIdOf("a"),
        what: "the station",
      }),
    );
    const was = steps();
    expect(await pasting).toEqual({
      kind: "refused",
      reason: "That change could not be made to the tour as it is now.",
    });
    expect(steps()).toBe(was);
    await session.close();
  });

  // Why: a Paste of copied stations puts the copies after the station the
  // selection names, in the order copied, as ONE undo step; a copied photo
  // needs its own picture, or the save writes a tour the reader refuses.
  it("pastes copied stations after the target in the order copied, as one step, the save writing each copied photo's picture", async () => {
    const { session, store, editor, steps } = await withFolder();
    const was = steps();
    const pasted = await editor.pasteStations({
      afterStationId: stationIdOf("a"),
      stations: [stationIdOf("f"), stationIdOf("b")],
    });
    if (pasted.kind !== "pasted") throw new Error(JSON.stringify(pasted));
    expect(steps()).toBe(was + 1);
    const [first, second] = pasted.stations;
    const order = (
      manifestToWrite(store.getState().tourDocument)?.stations ?? []
    ).map((s) => s.id);
    const at = order.indexOf(stationIdOf("a"));
    expect(order.slice(at, at + 3)).toEqual([stationIdOf("a"), first, second]);
    const saved = await editor.save({ keepScan: false });
    const tour = await savedTour(saved.blob);
    const copy = tourObjects(tour).find((o) => o.station === first);
    if (copy?.kind !== "picture") throw new Error("no copied photo");
    const path = tour.assets.find((a) => a.id === copy.image)?.path ?? "";
    expect(await entryText(saved.blob, path)).toBe("the picture of f");
    expect(editor.undo()).toMatchObject({ kind: "undone" });
    expect(steps()).toBe(was);
    await session.close();
  });

  // Why: a copied station deleted since is refused rather than pasted as a
  // partial set.
  it("refuses a stations' paste that names a station the tour lacks", async () => {
    const { session, editor, steps } = await withFolder();
    const was = steps();
    expect(
      await editor.pasteStations({
        afterStationId: stationIdOf("a"),
        stations: [stationIdOf("f"), "gone"],
      }),
    ).toMatchObject({ kind: "refused" });
    expect(steps()).toBe(was);
    await session.close();
  });

  // Why: a stations' paste and a note's Duplicate copy what they read
  // before the picture read; a note deleted meanwhile must not come back
  // as a copy, nor a copy be made of a note no longer in the tour.
  it("refuses a stations' paste and a note's duplicate whose tour changed during the picture read", async () => {
    const { session, editor, steps } = await withFolder();
    const was = steps();
    const pasting = editor.pasteStations({
      afterStationId: stationIdOf("a"),
      stations: [stationIdOf("f"), stationIdOf("b")],
    });
    expect(editor.remove("b")).toEqual({ kind: "deleted" });
    expect(await pasting).toMatchObject({ kind: "refused" });
    expect(steps()).toBe(was + 1);
    const duplicating = editor.duplicateObject("f");
    expect(editor.remove("f")).toEqual({ kind: "deleted" });
    expect(await duplicating).toEqual({ kind: "refused", reason: NOT_IN_TOUR });
    expect(steps()).toBe(was + 2);
    await session.close();
  });

  // Why: a Paste of copied stories copies everything in them under new
  // ids into the target station, after the story named (else at the end
  // of its stories), as ONE step; a story deleted since is refused.
  it("pastes copied stories into another station as one step under new ids, refusing a story the tour lacks", async () => {
    const { session, manifest } = await opened((m) => ({
      ...m,
      stations: m.stations.map((s) =>
        s.id === stationIdOf("a")
          ? {
              ...s,
              ...stationContent([
                storyOf("welcome", [
                  {
                    id: "intro",
                    kind: "shortText",
                    view: "card",
                    caption: "Welcome",
                    pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
                  },
                ]),
                storyOf("farewell", []),
                ...stationBlocks(s),
              ]),
            }
          : s,
      ),
    }));
    const store = editorStore();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
      store,
    });
    const steps = () => store.getState().tourDocument.past.length;
    expect(
      editor.pasteStories({
        toStationId: stationIdOf("f"),
        afterStory: null,
        stories: ["welcome", "gone"],
      }),
    ).toMatchObject({ kind: "refused" });
    expect(steps()).toBe(0);
    const pasted = editor.pasteStories({
      toStationId: stationIdOf("f"),
      afterStory: null,
      stories: ["welcome", "farewell"],
    });
    if (pasted.kind !== "pasted") throw new Error(JSON.stringify(pasted));
    expect(steps()).toBe(1);
    expect(pasted.stories).toHaveLength(2);
    expect(pasted.stories).not.toContain("welcome");
    const tour = await savedTour((await editor.save({ keepScan: false })).blob);
    const target = tour.stations.find((s) => s.id === stationIdOf("f"));
    const shown = tourStationStoryBlocks(target!).map((b) => b.id);
    expect(shown).toHaveLength(1);
    expect(shown[0]).not.toBe("intro");
    expect(stationBlocks(target!).find((b) => b.id === shown[0])).toMatchObject(
      {
        caption: "Welcome",
      },
    );
    await session.close();
  });

  // Why: Duplicate names the copy it made, which the page then selects. A
  // copy under the story's own id would make two stories of one.
  it("duplicates a story under a new id, as one step", async () => {
    const { session, manifest } = await opened((m) => ({
      ...m,
      stations: m.stations.map((s) =>
        s.id === stationIdOf("a")
          ? {
              ...s,
              ...stationContent([storyOf("tale", []), ...stationBlocks(s)]),
            }
          : s,
      ),
    }));
    const store = editorStore();
    const editor = createEditorSession({
      session,
      manifest,
      levels: new Map(),
      store,
    });
    const made = editor.duplicateStory("tale");
    if (made.kind !== "duplicated") throw new Error(JSON.stringify(made));
    expect(made.id).not.toBe("tale");
    expect(store.getState().tourDocument.past).toHaveLength(1);
    const tour = manifestToWrite(store.getState().tourDocument);
    expect(
      tour?.stations.flatMap((s) => tourStories(s)).map((story) => story.id),
    ).toContain(made.id);
    await session.close();
  });

  // Why: a folder resized during the picture read makes a note in it
  // change size in another station, so the document refuses the paste.
  // Said as "too far", the creator would look for a distance that is not
  // the cause; it is said as the resize it is.
  it("says a paste refused by a folder resized during the picture read as the resize", async () => {
    const { session, store, editor } = await withFolder();
    const pasting = editor.paste({
      toStationId: stationIdOf("a"),
      objects: ["f"],
      folders: [],
    });
    store.dispatch(
      tourDocumentActions.folderScaled({
        stationId: stationIdOf("f"),
        folderId: "grp",
        scale: 2,
        what: "resize",
      }),
    );
    expect(await pasting).toEqual({
      kind: "refused",
      reason: NOTE_IN_RESIZED_FOLDER,
    });
    await session.close();
  });

  // Why: a photo whose picture cannot be read is not copied, and saying so
  // leaves the tour and its steps as they were; an id the tour lacks is
  // refused before anything is read.
  it("refuses an unreadable picture and anything the tour lacks, changing nothing", async () => {
    const { session, store, editor, steps } = await withFolder({
      picture: false,
    });
    const was = store.getState().tourDocument;
    expect(
      await editor.paste({
        toStationId: stationIdOf("a"),
        objects: [],
        folders: [{ stationId: stationIdOf("f"), folderId: "grp" }],
      }),
    ).toMatchObject({
      kind: "refused",
      reason: expect.stringMatching(/picture/),
    });
    for (const plan of [
      { toStationId: stationIdOf("a"), objects: ["nope"], folders: [] },
      {
        toStationId: stationIdOf("a"),
        objects: [],
        folders: [{ stationId: stationIdOf("f"), folderId: "nope" }],
      },
    ]) {
      expect((await editor.paste(plan)).kind).toBe("refused");
    }
    expect(store.getState().tourDocument).toBe(was);
    expect(steps()).toBe(was.past.length);
    await session.close();
  });
});
