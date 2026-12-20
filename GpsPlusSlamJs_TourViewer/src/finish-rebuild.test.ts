/**
 * Why these tests matter: the Finish's rules - which entries a finished
 * tour writes and removes, a listed tour's series continued, the newest
 * bytes as the input - are what the phone's Finish and the desktop editor
 * (M6 E0, B10's "shared business logic") must agree on. A desktop save that
 * called the raw rebuild would leave deleted photos, a dead signature or a
 * broken series list (M6 design §5, cold review #2). These pin the shared
 * module's contract directly, on real zips; `creator-finish.test.ts` still
 * pins the phone's wiring around it.
 */
import { describe, expect, it, vi } from "vitest";
import {
  DecompressionBudget,
  packFilesAsZip,
} from "gps-plus-slam-app-framework/storage";
import {
  readStoredCentralDirectory,
  readStoredEntryBytes,
} from "gps-plus-slam-app-framework/test-utils/zip-central-directory";
import {
  parseTourManifest,
  serializeTourManifest,
  type TourManifest,
  type TourObject,
  type TourPicture,
  type TourPin,
  type TourStation,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import {
  finishedFileName,
  finishedManifest,
  pendingAfterRebuild,
  rebuildFinishedTour,
} from "./finish-rebuild.js";
import { openTourFile, type TourSession } from "./tour-session.js";
import {
  buildListedTourFixture,
  buildSignedTourFixture,
  generateFixtureKey,
} from "gps-plus-slam-app-framework/test-utils/tour-signing-fixture";
import {
  stationIdOf,
  tourOf,
  withWorldObjects,
} from "./test-support/tour-of.js";
import { withTourContent } from "./tour-content.js";
import {
  stationContent,
  storyOf,
  stationBlocks,
} from "./test-support/station-content.js";

const WRAP = "mytour/";
const LEVEL_ID = "abc123";

function pin(id: string, label = `pin ${id}`): TourPin {
  return {
    id,
    kind: "shortText",
    view: "pin",
    caption: label,
    createdAtIso: "2026-09-11T00:00:01.000Z",
    geo: { lat: 47.5, lon: 8.7, alt: 400, headingDeg: 0 },
  };
}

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
    createdAtIso: "2026-09-11T00:00:01.000Z",
    geo: { lat: 47.5, lon: 8.7, alt: 400, rotation: [0, 0, 0, 1] },
  };
}

function manifestOf(objects: readonly TourObject[]): TourManifest {
  return tourOf([...objects]);
}

/** A station for the objects a test places: the tour document seats every
 *  object before a write, and the writer assigns none. */
const HERE: TourStation = {
  id: "here",
  geo: { lat: 47.5, lon: 8.7, alt: 400, rotation: [0, 0, 0, 1] },
  activateRadiusM: 50,
  foundRadiusM: 25,
  hint: "arrow",
  ...stationContent([]),
};

/** An empty tour with `HERE`. */
function hereTour(): TourManifest {
  return tourOf([], { stations: [HERE] });
}

/** `object` as the tour document seats it, in station `id`. */
function seated(object: TourObject, id = HERE.id): TourObject {
  return { ...object, station: id };
}

async function open(blob: Blob): Promise<TourSession> {
  return openTourFile(
    new File([blob], "mytour.zip", { type: "application/zip" }),
  );
}

/** A plain (unlisted) wrapped tour with these objects and content files. */
async function plainTour(
  objects: readonly TourObject[],
  content: Record<string, string> = {},
): Promise<TourSession> {
  return open(
    await packFilesAsZip([
      {
        path: `${WRAP}tour.json`,
        data: serializeTourManifest(manifestOf(objects)),
      },
      { path: `${WRAP}qr/${LEVEL_ID}.json`, data: '{"old":true}' },
      ...Object.entries(content).map(([path, data]) => ({
        path: `${WRAP}${path}`,
        data,
      })),
    ]),
  );
}

async function namesOf(blob: Blob): Promise<string[]> {
  return readStoredCentralDirectory(
    new Uint8Array(await blob.arrayBuffer()),
  ).map((e) => e.name);
}

/** An entry's text as the zip stores it - the bytes, not a report of
 *  them (E0 review #1: the in-memory manifest is no proof). */
async function textOf(blob: Blob, name: string): Promise<string | undefined> {
  const bytes = readStoredEntryBytes(
    new Uint8Array(await blob.arrayBuffer()),
    name,
  );
  return bytes === undefined ? undefined : new TextDecoder().decode(bytes);
}

/** The manifest the zip carries, parsed from its bytes, with its pins
 *  and photos in the world (version 3 keeps them in stations). */
async function zipManifest(
  blob: Blob,
): Promise<ReturnType<typeof withWorldObjects>> {
  const text = await textOf(blob, `${WRAP}tour.json`);
  expect(text, "the zip must carry tour.json").toBeDefined();
  return withWorldObjects(parseTourManifest(JSON.parse(text!)));
}

/** The edits a test does not care about. */
const NO_EDITS = {
  placed: [],
  deleted: [],
  levels: [],
  keepScan: false,
  previous: null,
} as const;

describe("rebuildFinishedTour (M6 E0: the Finish's rules, shared)", () => {
  it("writes the edits: an edit in place, a new object appended, a deleted photo's file removed, the level replaced inside the wrap", async () => {
    const tour = await plainTour([pin("a"), photo("gone"), photo("kept")], {
      "content/gone.jpg": "gone",
      "content/kept.jpg": "kept",
    });
    const manifest = manifestOf([pin("a"), photo("gone"), photo("kept")]);
    const result = await rebuildFinishedTour({
      ...NO_EDITS,
      tour,
      manifest,
      placed: [
        { object: pin("a", "new text") },
        { object: seated(pin("b"), stationIdOf("a")) },
      ],
      deleted: ["gone"],
      levels: [{ id: LEVEL_ID, json: '{"new":true}' }],
    });
    expect(result).not.toBeNull();
    const carried = await zipManifest(result!.blob);
    // In station order (version 3): the new "b" in the station it names,
    // a's.
    expect(carried.objects.map((o) => o.id)).toEqual(["a", "b", "kept"]);
    expect(carried.objects[0]).toMatchObject({ caption: "new text" });
    // What it reports writing is what the zip carries.
    expect(withWorldObjects(result!.written)).toEqual(carried);
    const names = await namesOf(result!.blob);
    expect(names).not.toContain(`${WRAP}content/gone.jpg`);
    expect(names).toContain(`${WRAP}content/kept.jpg`);
    // The level is REPLACED inside the wrap: one copy, with the new bytes.
    expect(names.filter((n) => n.endsWith(`${LEVEL_ID}.json`))).toEqual([
      `${WRAP}qr/${LEVEL_ID}.json`,
    ]);
    await expect(
      textOf(result!.blob, `${WRAP}qr/${LEVEL_ID}.json`),
    ).resolves.toBe('{"new":true}');
    await tour.close();
  });

  // Why (tour editor plan 2026-10-17-1816, W2): an emptied name used to
  // keep the old title silently, so a creator could not remove it. Now the
  // phone's own name field says what the title is: typed, emptied (gone),
  // or never touched (null: the tour keeps its own).
  it("titles the tour with a typed name, removes it for an emptied one, keeps its own for none", async () => {
    const tour = await plainTour([]);
    const own = { ...manifestOf([]), title: "Old name" };
    const typed = await rebuildFinishedTour({
      ...NO_EDITS,
      tour,
      manifest: own,
      title: "  New name ",
    });
    expect((await zipManifest(typed!.blob)).title).toBe("New name");
    const blank = await rebuildFinishedTour({
      ...NO_EDITS,
      tour,
      manifest: own,
      title: "   ",
    });
    expect(blank!.written).not.toHaveProperty("title");
    expect(await zipManifest(blank!.blob)).not.toHaveProperty("title");
    const untouched = await rebuildFinishedTour({
      ...NO_EDITS,
      tour,
      manifest: own,
      title: null,
    });
    expect(untouched!.written.title).toBe("Old name");
    await tour.close();
  });

  it("continues a listed tour's series: the same series, the next version, every file listed", async () => {
    const fixture = await buildListedTourFixture(
      {
        "tour.json": serializeTourManifest(manifestOf([pin("a")])),
        "content/kept.jpg": "0123456789",
      },
      { wrap: WRAP, version: 3 },
    );
    const tour = await open(new Blob([fixture.zip]));
    expect(tour.integrity.kind).toBe("listed");
    const result = await rebuildFinishedTour({
      ...NO_EDITS,
      tour,
      manifest: manifestOf([pin("a")]),
      placed: [{ object: seated(pin("b"), stationIdOf("a")) }],
      now: () => new Date("2026-10-13T18:00:00.000Z"),
    });
    expect(result!.signedManifest).toMatchObject({
      seriesId: fixture.manifest.seriesId,
      version: 4,
      createdAt: "2026-10-13T18:00:00.000Z",
    });
    const next = await open(result!.blob);
    expect(next.integrity).toMatchObject({
      kind: "listed",
      signature: null,
      manifest: { seriesId: fixture.manifest.seriesId, version: 4 },
    });
    await expect(next.wholeArchiveCheck).resolves.toBe("checked");
    await next.close();
    await tour.close();
  });

  it("rebuilds from the previous result's bytes, not the tour's, when there is one", async () => {
    // The second-finish bug (PR #435 review): rebuilding from the hosted
    // zip again drops the first batch's content entries.
    const tour = await plainTour([]);
    const first = await rebuildFinishedTour({
      ...NO_EDITS,
      tour,
      manifest: hereTour(),
      placed: [{ object: seated(photo("p1")), blob: new Blob(["jpg"]) }],
    });
    const read = vi.spyOn(tour, "readWholeArchive");
    const second = await rebuildFinishedTour({
      ...NO_EDITS,
      tour,
      manifest: first!.written,
      placed: [{ object: seated(pin("b")) }],
      previous: { blob: first!.blob },
    });
    expect(read).not.toHaveBeenCalled();
    expect(await namesOf(second!.blob)).toContain(`${WRAP}content/p1.jpg`);
    expect((await zipManifest(second!.blob)).objects.map((o) => o.id)).toEqual([
      "p1",
      "b",
    ]);
    await tour.close();
  });

  // Why: a smaller file replaces a photo's picture under the same id, so
  // the manifest lists the asset at its new path while the picture's own
  // inline record still names the old one. A picture written at the
  // inline path is an entry no manifest names, holding bytes of another
  // type than its extension says - and the listed path stays empty when
  // nothing else writes it.
  it("writes a placed photo's picture at the path the written tour lists for it, once", async () => {
    const tour = await plainTour([]);
    const webp = new Blob(["webp"], { type: "image/webp" });
    const object = seated(photo("p1"));
    const listed = {
      ...hereTour(),
      assets: [{ ...photo("p1").imageAsset, path: "content/p1.webp" }],
    };
    for (const files of [[], [{ path: "content/p1.webp", data: webp }]]) {
      const result = await rebuildFinishedTour({
        ...NO_EDITS,
        tour,
        manifest: listed,
        placed: [{ object, blob: webp }],
        files,
      });
      const names = await namesOf(result!.blob);
      expect(names).not.toContain(`${WRAP}content/p1.jpg`);
      expect(names.filter((n) => n === `${WRAP}content/p1.webp`)).toHaveLength(
        1,
      );
      await expect(
        textOf(result!.blob, `${WRAP}content/p1.webp`),
      ).resolves.toBe("webp");
      expect(result!.written.assets.map((a) => a.path)).toEqual([
        "content/p1.webp",
      ]);
    }
    await tour.close();
  });

  // (A test that a Finish wrote the walk's photos as the open baked them,
  // and a later Finish kept them, stood here: the open bakes none, and
  // a tour carries none (the field is gone from the format).

  it("stops without rebuilding when the caller no longer wants the result", async () => {
    const tour = await plainTour([]);
    const progress = vi.fn();
    const result = await rebuildFinishedTour({
      ...NO_EDITS,
      tour,
      manifest: hereTour(),
      placed: [{ object: seated(pin("b")) }],
      shouldContinue: () => false,
      onProgress: progress,
    });
    expect(result).toBeNull();
    expect(progress).not.toHaveBeenCalled();
    await tour.close();
  });

  it("leaves the walk out, and keeps it only when asked", async () => {
    // Why: visitors download the published copy, and the walk is the
    // creator's: no copy keeps it unless the creator asks. (This ran with
    // and without baked photo spots too, which once decided it; nothing
    // writes spots now.)
    const walk = [`${WRAP}session.json`, `${WRAP}actions/000001.json`];
    const tour = await plainTour([], {
      "session.json": "{}",
      "actions/000001.json": "[]",
    });
    const run = async (keepScan: boolean) => {
      const r = await rebuildFinishedTour({
        ...NO_EDITS,
        tour,
        manifest: manifestOf([]),
        keepScan,
      });
      return { left: r!.scanLeftOut, names: await namesOf(r!.blob) };
    };
    const out = await run(false);
    expect([...out.left].sort()).toEqual([...walk].sort());
    for (const name of walk) expect(out.names).not.toContain(name);
    const kept = await run(true);
    expect(kept.left).toEqual([]);
    for (const name of walk) expect(kept.names).toContain(name);
    await tour.close();
  });

  it("drops a signed tour's signature and continues its list unsigned", async () => {
    const fixture = await buildSignedTourFixture(
      { "tour.json": serializeTourManifest(manifestOf([])) },
      await generateFixtureKey(),
      { wrap: WRAP, version: 2 },
    );
    const tour = await open(new Blob([fixture.zip]));
    const result = await rebuildFinishedTour({
      ...NO_EDITS,
      tour,
      manifest: hereTour(),
      placed: [{ object: seated(pin("b")) }],
    });
    expect(await namesOf(result!.blob)).not.toContain(
      `${WRAP}manifest.sig.json`,
    );
    const next = await open(result!.blob);
    expect(next.integrity).toMatchObject({
      kind: "listed",
      signature: null,
      manifest: { version: 3 },
    });
    await next.close();
    await tour.close();
  });

  it("rebuilds the hosted zip under the tour's budget, a previous rebuild without it", async () => {
    // K0 milestone review R1: the hosted archive is untrusted; a previous
    // rebuild is the page's own output. A budget too small for the
    // archive stands in for a deflate bomb.
    const real = await plainTour([], { "content/big.jpg": "0123456789" });
    const first = await rebuildFinishedTour({
      ...NO_EDITS,
      tour: real,
      manifest: manifestOf([]),
    });
    const tiny: Parameters<typeof rebuildFinishedTour>[0]["tour"] = {
      entries: real.entries,
      manifestWrap: real.manifestWrap,
      integrity: real.integrity,
      readWholeArchive: () => real.readWholeArchive(),
      budget: new DecompressionBudget({ maxEntryBytes: 4, maxTotalBytes: 4 }),
    };
    await expect(
      rebuildFinishedTour({
        ...NO_EDITS,
        tour: tiny,
        manifest: manifestOf([]),
      }),
    ).rejects.toThrow(/too large once unpacked/);
    // Omitted counts as "no previous" too, under the budget (review #8).
    const { previous: _omitted, ...noPrevious } = NO_EDITS;
    await expect(
      rebuildFinishedTour({
        ...noPrevious,
        tour: tiny,
        manifest: manifestOf([]),
      }),
    ).rejects.toThrow(/too large once unpacked/);
    await expect(
      rebuildFinishedTour({
        ...NO_EDITS,
        tour: tiny,
        manifest: first!.written,
        previous: { blob: first!.blob },
      }),
    ).resolves.not.toBeNull();
    await real.close();
  });

  it("a rebuild chained on a previous one stays at the open-time version + 1, listing both batches", async () => {
    // E0 review #3: every rebuild of one open tour continues the list the
    // tour was OPENED with - one version for the page load, however often
    // it saves. E2's "one version per editing session" builds on this.
    const fixture = await buildListedTourFixture(
      { "tour.json": serializeTourManifest(manifestOf([])) },
      { wrap: WRAP, version: 3 },
    );
    const tour = await open(new Blob([fixture.zip]));
    const first = await rebuildFinishedTour({
      ...NO_EDITS,
      tour,
      manifest: hereTour(),
      placed: [{ object: seated(photo("p1")), blob: new Blob(["jpg"]) }],
    });
    const second = await rebuildFinishedTour({
      ...NO_EDITS,
      tour,
      manifest: first!.written,
      placed: [{ object: seated(pin("b")) }],
      previous: {
        blob: first!.blob,
        ...(first!.signedManifest === undefined
          ? {}
          : { signedManifest: first!.signedManifest }),
      },
    });
    expect(second!.signedManifest?.version).toBe(4);
    const next = await open(second!.blob);
    expect(next.integrity).toMatchObject({ manifest: { version: 4 } });
    // The first batch's photo is in the zip AND in the list.
    await expect(next.wholeArchiveCheck).resolves.toBe("checked");
    expect(await namesOf(second!.blob)).toContain(`${WRAP}content/p1.jpg`);
    await next.close();
    await tour.close();
  });
});

describe("rebuildFinishedTour drops the assets nothing uses", () => {
  // Why this test matters: the write is where an asset nothing names any
  // more leaves the tour - from the manifest AND from the zip, or every
  // copy keeps carrying its bytes. Read from the zip's bytes, so a manifest
  // that only says so would not pass.
  it("writes the step's asset and the cover, and leaves out a stray asset's entry", async () => {
    const told: TourStation = {
      ...HERE,
      ...stationContent([
        storyOf("story-1", [
          {
            id: "look-picture",
            kind: "picture",
            view: "card",
            image: "used",
            widthM: 1,
            pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
            advance: { mode: "tap" },
          },
        ]),
      ]),
    };
    const manifest = tourOf([], {
      stations: [told],
      assets: [
        { id: "used", path: "content/used.png", kind: "image" },
        { id: "cover-art", path: "content/cover-art.png", kind: "image" },
        { id: "stray", path: "content/stray.png", kind: "image" },
      ],
      cover: "cover-art",
    });
    const tour = await open(
      await packFilesAsZip([
        { path: `${WRAP}tour.json`, data: serializeTourManifest(manifest) },
        { path: `${WRAP}content/used.png`, data: "u" },
        { path: `${WRAP}content/cover-art.png`, data: "c" },
        { path: `${WRAP}content/stray.png`, data: "s" },
      ]),
    );
    const result = await rebuildFinishedTour({ tour, manifest, ...NO_EDITS });
    const names = await namesOf(result!.blob);
    expect(names).toContain(`${WRAP}content/used.png`);
    expect(names).toContain(`${WRAP}content/cover-art.png`);
    expect(names).not.toContain(`${WRAP}content/stray.png`);
    const written = parseTourManifest(
      JSON.parse((await textOf(result!.blob, `${WRAP}tour.json`))!),
    );
    expect(written.assets.map((a) => a.id)).toEqual(["used", "cover-art"]);
  });

  it("writes a placed model's file, and leaves out a model asset no item or step names", async () => {
    // Why: a placed model names its model file as an asset, not as a
    // content file of its own. Were the item not counted as naming it, the
    // write would delete the model's file from every copy; were every model
    // asset kept, a model the creator replaced would ride along for good.
    const statue: TourObject = {
      id: "m1",
      kind: "model",
      view: "placed",
      asset: "statue",
      sizeM: 4,
      createdAtIso: "2026-10-20T00:00:00.000Z",
      geo: { lat: 47.5, lon: 8.7, alt: 400, rotation: [0, 0, 0, 1] },
    };
    const manifest = tourOf([statue], {
      assets: [
        { id: "statue", path: "content/statue.glb", kind: "model" },
        { id: "spare", path: "content/spare.glb", kind: "model" },
      ],
    });
    const tour = await open(
      await packFilesAsZip([
        { path: `${WRAP}tour.json`, data: serializeTourManifest(manifest) },
        { path: `${WRAP}content/statue.glb`, data: "glTF-statue" },
        { path: `${WRAP}content/spare.glb`, data: "glTF-spare" },
      ]),
    );
    const result = await rebuildFinishedTour({ tour, manifest, ...NO_EDITS });
    const names = await namesOf(result!.blob);
    expect(names).toContain(`${WRAP}content/statue.glb`);
    expect(names).not.toContain(`${WRAP}content/spare.glb`);
    const written = parseTourManifest(
      JSON.parse((await textOf(result!.blob, `${WRAP}tour.json`))!),
    );
    expect(written.assets.map((a) => a.id)).toEqual(["statue"]);
    expect(withWorldObjects(written).objects.map((o) => o.id)).toEqual(["m1"]);
  });
});

describe("pendingAfterRebuild (M6 E0b: what is still to save after a write)", () => {
  // Why: a page that keeps editing while a save runs (the phone's Finish
  // during a rebuild, the desktop editor's continuous saving) must drop
  // exactly what the written zip carries - by CONTENT, not id: an object
  // edited again while the zip was rebuilt is in neither and waits for the
  // next save (M2c review #6). The phone had this inline; E2 needs it too.
  const written = manifestOf([pin("a", "saved text"), pin("b")]);

  it("drops what the zip carries with the same content, keeps a later edit and a new placement", () => {
    const savedA = { object: pin("a", "saved text") };
    const editedAgain = { object: pin("b", "edited during the save") };
    const placedDuring = { object: pin("c") };
    const out = pendingAfterRebuild(
      { placed: [savedA, editedAgain, placedDuring], deleted: [] },
      written,
      [],
    );
    expect(out.placed).toEqual([editedAgain, placedDuring]);
    expect(out.finished).toEqual([savedA]);
  });

  it("clears only the deletions the write applied", () => {
    const out = pendingAfterRebuild(
      { placed: [], deleted: ["gone", "deleted-during-the-save"] },
      written,
      ["gone"],
    );
    expect(out.deleted).toEqual(["deleted-during-the-save"]);
  });

  it("counts a placement as written when the station it joined reads it back a few micrometres off (version 3)", () => {
    // Why (tour editor plan W3): a pin that joins a station is stored at a
    // local pose and read back through the station's frame, so its geo
    // pose differs from the placed one in the last digits. Compared by raw
    // content it would never count as written, and every later save and
    // draft would offer it again.
    const near: TourObject = {
      ...pin("near"),
      geo: {
        lat: 47.5 + 7 / 111_320,
        lon: 8.70004,
        alt: 401.37,
        headingDeg: 0,
      },
    };
    const saved = withTourContent(manifestOf([pin("a")]), {
      objects: [pin("a"), seated(near, stationIdOf("a"))],
    });
    expect(
      saved.stations.map((s) => stationBlocks(s).map((i) => i.id)),
    ).toEqual([["a", "near"]]);
    const placed = { object: near };
    const out = pendingAfterRebuild(
      { placed: [placed], deleted: [] },
      saved,
      [],
    );
    expect(out.finished).toEqual([placed]);
    expect(out.placed).toEqual([]);
  });

  it("keeps the caller's objects, so a photo's bytes travel with it", () => {
    const shot = { object: photo("p"), blob: new Blob(["jpg"]) };
    const out = pendingAfterRebuild(
      { placed: [shot], deleted: [] },
      manifestOf([photo("p")]),
      [],
    );
    expect(out.finished[0]).toBe(shot);
  });
});

describe("finishedFileName (M6 E2a: the Finish's naming rule, shared)", () => {
  // Why: Drive offers "Replace" only for a file of the same name (Drive
  // replace plan §2 decision 3), so a saved tour keeps the hosted file's
  // name - made safe where a phone would change it - on the phone and on
  // the desktop alike (E2 plan review #7).
  const tour = (hosted: string | null, url: string) => ({
    hostedFileName: () => hosted,
    archive: { url },
  });

  it("keeps the hosted file's name", () => {
    expect(finishedFileName(tour("Altstadt.zip", "x"))).toBe("Altstadt.zip");
  });

  it("makes a name a download would change safe", () => {
    // A hosted name never carries a path separator (the header parser
    // refuses one); a save replaces what a file system refuses, and Chrome
    // appends a missing .zip.
    expect(finishedFileName(tour("Walk: part 2?.zip", "x"))).toBe(
      "Walk- part 2-.zip",
    );
    expect(finishedFileName(tour("walk", "x"))).toBe("walk.zip");
  });

  it("falls back to the link's file name, else tour.zip", () => {
    expect(
      finishedFileName(tour(null, "https://example.org/tours/walk.zip")),
    ).toBe("walk.zip");
    expect(finishedFileName(tour(null, "https://example.org/share?id=1"))).toBe(
      "tour.zip",
    );
  });
});

describe("a long text's media survive a Finish", () => {
  /** A free reading sign whose body shows `picture` (top level and in a
   *  quote, so a nested picture counts too). */
  function readingSign(
    narration?: Extract<TourObject, { kind: "longText" }>["narration"],
  ): TourObject {
    return {
      id: "essay",
      kind: "longText",
      view: "reading",
      title: "The mill",
      body: "It turned.\n\n![The wheel](asset:wheel)\n\n> ![The race](asset:race)",
      ...(narration === undefined ? {} : { narration }),
      createdAtIso: "2026-10-31T00:00:01.000Z",
      geo: { lat: 47.5, lon: 8.7, alt: 400, rotation: [0, 0, 0, 1] },
    };
  }

  // Why this test matters: a long text names the pictures its body shows
  // (`![alt](asset:<id>)`) only inside its Markdown. A Finish that did not
  // count them as used dropped their assets and DELETED their files from
  // the zip, so every Finish silently stripped a text's pictures. Read
  // from the zip's bytes, so a manifest that only lists them cannot pass.
  it("keeps the files of the pictures a long text's body shows", async () => {
    const manifest = tourOf([readingSign()], {
      assets: [
        { id: "wheel", path: "content/wheel.png", kind: "image" },
        { id: "race", path: "content/race.png", kind: "image" },
        { id: "stray", path: "content/stray.png", kind: "image" },
      ],
    });
    const tour = await open(
      await packFilesAsZip([
        { path: `${WRAP}tour.json`, data: serializeTourManifest(manifest) },
        { path: `${WRAP}content/wheel.png`, data: "w" },
        { path: `${WRAP}content/race.png`, data: "r" },
        { path: `${WRAP}content/stray.png`, data: "s" },
      ]),
    );
    const result = await rebuildFinishedTour({ tour, manifest, ...NO_EDITS });
    const names = await namesOf(result!.blob);
    expect(names).toContain(`${WRAP}content/wheel.png`);
    expect(names).toContain(`${WRAP}content/race.png`);
    expect(names).not.toContain(`${WRAP}content/stray.png`);
    const written = await zipManifest(result!.blob);
    expect(written.assets.map((a) => a.id)).toEqual(["wheel", "race"]);
  });

  // Why this test matters: a body still NAMES a picture it does not show
  // - one inside a paragraph (the creator's words on its line) and one
  // past the parser's cap of 20 (an earlier picture of 21 removed in the
  // Body field brings it back) - and a Finish that kept only the shown
  // ones deleted those files, so the picture was gone for good the moment
  // it could show again. The rule: every `![alt](asset:<id>)` the body
  // holds keeps its asset; a plain link `[text](asset:<id>)` and the bare
  // words `asset:<id>` are no picture and keep nothing. Read from the
  // zip's bytes.
  it("keeps the files of pictures the body names but does not show: an inline one and one past the cap", async () => {
    const shown = Array.from({ length: 21 }, (_, i) => `p${String(i)}`);
    const body = [
      "Look ![The sluice](asset:sluice) here.",
      ...shown.map((id) => `![Picture ${id}](asset:${id})`),
      "See [the race](asset:race), or asset:stray.",
    ].join("\n\n");
    const sign = readingSign();
    const essay: TourObject =
      sign.kind === "longText" ? { ...sign, body } : sign;
    const ids = ["sluice", ...shown, "race", "stray"];
    const manifest = tourOf([essay], {
      assets: ids.map((id) => ({
        id,
        path: `content/${id}.png`,
        kind: "image" as const,
      })),
    });
    const tour = await open(
      await packFilesAsZip([
        { path: `${WRAP}tour.json`, data: serializeTourManifest(manifest) },
        ...ids.map((id) => ({ path: `${WRAP}content/${id}.png`, data: id })),
      ]),
    );
    const result = await rebuildFinishedTour({ tour, manifest, ...NO_EDITS });
    const names = await namesOf(result!.blob);
    for (const id of ["sluice", "p20"]) {
      expect(names, id).toContain(`${WRAP}content/${id}.png`);
    }
    for (const id of ["race", "stray"]) {
      expect(names, id).not.toContain(`${WRAP}content/${id}.png`);
    }
    const written = await zipManifest(result!.blob);
    expect(written.assets.map((a) => a.id)).toEqual(["sluice", ...shown]);
  });

  // Why this test matters: a narration's voice is an audio asset the
  // manifest's reader REQUIRES. A Finish that dropped it wrote a manifest
  // its own re-parse refused, so no narrated tour could be finished. The
  // timing is a plain entry of the zip, kept since it is no walk file.
  it("keeps a narrated text's voice, its timing and its pictures, and writes a tour that reads", async () => {
    const narration = {
      audio: "voice",
      timing: "timing/essay.json",
      synthetic: true,
    };
    const manifest = tourOf([readingSign(narration)], {
      assets: [
        { id: "wheel", path: "content/wheel.png", kind: "image" },
        { id: "race", path: "content/race.png", kind: "image" },
        { id: "voice", path: "content/voice.mp3", kind: "audio" },
      ],
    });
    const tour = await open(
      await packFilesAsZip([
        { path: `${WRAP}tour.json`, data: serializeTourManifest(manifest) },
        { path: `${WRAP}content/wheel.png`, data: "w" },
        { path: `${WRAP}content/race.png`, data: "r" },
        { path: `${WRAP}content/voice.mp3`, data: "v" },
        { path: `${WRAP}timing/essay.json`, data: "{}" },
      ]),
    );
    const result = await rebuildFinishedTour({ tour, manifest, ...NO_EDITS });
    const names = await namesOf(result!.blob);
    for (const name of ["content/voice.mp3", "timing/essay.json"]) {
      expect(names, name).toContain(`${WRAP}${name}`);
    }
    const written = await zipManifest(result!.blob);
    expect(written.assets.map((a) => a.id)).toEqual(["wheel", "race", "voice"]);
    const essay = written.stations
      .flatMap((s) => stationBlocks(s))
      .find((b) => b.id === "essay");
    expect(essay?.kind === "longText" ? essay.narration : null).toEqual(
      narration,
    );
  });

  // Why this test matters: a narration's timing is an archive entry, not
  // an asset, so the asset rule never removed one: a narration removed,
  // or its text deleted, left its `timing/<id>.json` in every later copy.
  // A Finish removes a timing no narration names, but keeps one an undo
  // step still names (`keepEntries`), as it keeps such an asset; a file
  // under `timing/` that is no timing entry (deeper, or not `.json`)
  // stays. Read from the zip's bytes.
  it("removes a read-along entry no narration names, unless the undo history names it", async () => {
    const manifest = tourOf(
      [
        readingSign({
          audio: "voice",
          timing: "timing/essay.json",
          synthetic: true,
        }),
      ],
      {
        assets: [
          { id: "wheel", path: "content/wheel.png", kind: "image" },
          { id: "race", path: "content/race.png", kind: "image" },
          { id: "voice", path: "content/voice.mp3", kind: "audio" },
        ],
      },
    );
    const timings = [
      "timing/essay.json",
      "timing/gone.json",
      "timing/undone.json",
      "timing/notes/draft.json",
      "timing/readme.txt",
    ];
    const tour = await open(
      await packFilesAsZip([
        { path: `${WRAP}tour.json`, data: serializeTourManifest(manifest) },
        { path: `${WRAP}content/wheel.png`, data: "w" },
        { path: `${WRAP}content/race.png`, data: "r" },
        { path: `${WRAP}content/voice.mp3`, data: "v" },
        ...timings.map((path) => ({ path: `${WRAP}${path}`, data: "{}" })),
      ]),
    );
    const result = await rebuildFinishedTour({
      tour,
      manifest,
      ...NO_EDITS,
      keepEntries: new Set(["timing/undone.json"]),
    });
    const names = await namesOf(result!.blob);
    for (const kept of timings.filter((t) => t !== "timing/gone.json")) {
      expect(names, kept).toContain(`${WRAP}${kept}`);
    }
    expect(names).not.toContain(`${WRAP}timing/gone.json`);
  });
});

describe("finishedManifest keeps a story step's picture across a deleted photo", () => {
  // Why: a photo moved into a story that was then deleted lives on only in
  // an undo step's story block. The content step drops a deleted photo's
  // own image; `keepStoryAssets` (story blocks only) puts it back, while an
  // id that `keepAssets` (the whole undo history) alone names stays gone.
  // A photo deleted where it stood free must not keep its bytes in every
  // copy, and one an undo step shows inside a story must not lose them.
  // Were the story set fed the whole history's ids, both photos would come
  // back; were it empty, neither would.
  it("puts back the image a story step names, and only that one", () => {
    const manifest = tourOf(
      [seated(photo("in-story")), seated(photo("free"))],
      {
        stations: [HERE],
      },
    );
    expect(manifest.assets.map((a) => a.id).sort()).toEqual([
      "free",
      "in-story",
    ]);
    const written = finishedManifest({
      manifest,
      placed: [],
      deleted: ["in-story", "free"],
      keepAssets: new Set(["in-story", "free"]),
      keepStoryAssets: new Set(["in-story"]),
    });
    expect(written.assets.map((a) => a.id)).toEqual(["in-story"]);
  });

  it("puts back nothing when no story step names the image", () => {
    const manifest = tourOf([seated(photo("free"))], { stations: [HERE] });
    const written = finishedManifest({
      manifest,
      placed: [],
      deleted: ["free"],
      keepAssets: new Set(["free"]),
    });
    expect(written.assets).toEqual([]);
  });
});

describe("a smaller file of a photo an undo step keeps", () => {
  // Why: a smaller file replaces its asset's file under the same id, and
  // the document lists the asset at its new path. When that photo is
  // deleted but an undo step's story block still names its image, the
  // write puts the asset back from the document's list - which must be the
  // NEW record, with the new bytes written at the new path and the old
  // entry removed. Were the old record put back, the manifest would name
  // an entry the same write removes; were the new bytes left out, an undo
  // across the save would show the picture as the original or not at all.
  it("lists the new path, writes the new bytes there and removes the old entry", async () => {
    const opened = tourOf([seated(photo("in-story"))], { stations: [HERE] });
    const tour = await open(
      await packFilesAsZip([
        { path: `${WRAP}tour.json`, data: serializeTourManifest(opened) },
        { path: `${WRAP}content/in-story.jpg`, data: "original" },
      ]),
    );
    // As the document lists it after the swap (`manifestNow`).
    const swapped: TourManifest = {
      ...opened,
      assets: opened.assets.map((a) =>
        a.id === "in-story" ? { ...a, path: "content/in-story.webp" } : a,
      ),
    };
    const result = await rebuildFinishedTour({
      tour,
      manifest: swapped,
      ...NO_EDITS,
      deleted: ["in-story"],
      keepAssets: new Set(["in-story"]),
      keepStoryAssets: new Set(["in-story"]),
      files: [{ path: "content/in-story.webp", data: new Blob(["smaller"]) }],
      replaced: ["content/in-story.jpg"],
    });
    expect(result).not.toBeNull();
    const written = await zipManifest(result!.blob);
    expect(written.assets.filter((a) => a.id === "in-story")).toEqual([
      expect.objectContaining({ path: "content/in-story.webp" }),
    ]);
    expect(await textOf(result!.blob, `${WRAP}content/in-story.webp`)).toBe(
      "smaller",
    );
    expect(await namesOf(result!.blob)).not.toContain(
      `${WRAP}content/in-story.jpg`,
    );
  });
});
