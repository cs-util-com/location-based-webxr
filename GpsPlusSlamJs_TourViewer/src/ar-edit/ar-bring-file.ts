/**
 * A file chosen on the phone for a new item in AR: read and checked as the
 * desktop editor reads one, put into the tour and its draft, then placed at
 * the ring. Whether AR outlives the file picker is the phone's: when the
 * visit is over by the time the file is there, it stays in the tour, and the
 * creator is told how to place it.
 *
 * @see ar-bring-file.ts.md
 */
import type {
  TourAsset,
  TourAssetKind,
} from "gps-plus-slam-app-framework/ar/tour-assets";

import { disposeObject3D } from "gps-plus-slam-app-framework/visualization/three-dispose";

import type { ArAddHost } from "../ar-add-host.js";
import { creatorAddActions } from "../creator-add-slice.js";
import type { BroughtFile } from "../draft-persistence.js";
import {
  optimizePicture,
  PICTURE_DEVICE,
} from "../editor/asset-shelf/picture-step.js";
import { OPTIMIZER_SETTINGS } from "../editor/asset-shelf/optimizer-settings.js";
import type { FileItemSource } from "../editor/new-file-item.js";
import {
  readTourFile,
  TOUR_FILE_LIMITS,
  type TourFileContext,
  type TourFileLimits,
  type TourFileRead,
  type TourFileRefusal,
} from "../editor/tour-files.js";
import { videoLookOf } from "../editor/video-poster.js";
import { KIND_EDIT, type FileAddKind } from "../kinds/edit-kinds.js";
import { largestSide } from "../model-scale.js";
import { manifestNow } from "../tour-document.js";
import { arFileItem } from "./ar-new-item.js";
import { tourFilesOf } from "./ar-tour-files.js";

/** The largest file the phone takes (bytes). It is held in memory, copied
 *  when the tour is saved, and loaded by every visitor on a mobile
 *  connection: 64 MB are about half a minute of a phone's Full HD film, and
 *  half a minute of loading at 20 Mbit/s. */
export const PHONE_FILE_MAX_BYTES = 64 * 1024 * 1024;

const PHONE_LIMITS: TourFileLimits = {
  ...TOUR_FILE_LIMITS,
  maxEntryBytes: PHONE_FILE_MAX_BYTES + TOUR_FILE_LIMITS.marginBytes,
  ceilingBytes: PHONE_FILE_MAX_BYTES,
};

export const NOTHING_CHOSEN = "No file was chosen, so nothing was added.";
const FAILED = "That file could not be added.";
const NOT_KEPT =
  "This device could not keep a copy of it: finish before closing the page.";
const NOTHING_ADDED = "Nothing was added.";
const NO_TOUR_OPEN = "The tour was closed meanwhile.";

const inTour = (name: string): string => `"${name}" is in your tour`;

/** A picture made smaller; null when it is better left as it is. */
type MakeSmaller = (picture: Blob) => Promise<Blob | null>;

/** The editor's picture step, run on this page: a picture takes no other. */
const madeSmaller: MakeSmaller = async (picture) => {
  const answer = await optimizePicture(
    picture,
    OPTIMIZER_SETTINGS,
    { signal: new AbortController().signal, progress: () => undefined },
    PICTURE_DEVICE,
  );
  return answer.type === "done" &&
    answer.blob.size <= picture.size * OPTIMIZER_SETTINGS.keepAbove
    ? answer.blob
    : null;
};

/** `file` read for the tour, a picture made smaller first. */
async function readFor(
  kind: TourAssetKind,
  file: File,
  context: TourFileContext,
  smaller: MakeSmaller,
): Promise<TourFileRead | TourFileRefusal> {
  const read = await readTourFile(file, file.name, {
    ...context,
    ...(kind === "image" ? { shrinks: () => true } : {}),
  });
  if (read.kind === "refused" || kind !== "image" || !read.isNew) return read;
  const blob = await smaller(read.blob).catch(() => null);
  if (blob !== null) return readTourFile(blob, "picture.webp", context);
  return read.oversized === true
    ? {
        kind: "refused",
        reason:
          "That picture is too large, and this phone could not make it smaller.",
      }
    : read;
}

export interface ArBringFile {
  /** Opens the picker for an item of `kind`, and carries the file through.
   *  Settles once its outcome is said; never rejects. */
  choose(kind: FileAddKind): Promise<void>;
}

export function createArBringFile(
  host: ArAddHost,
  deps: {
    readonly pick: (kind: TourAssetKind) => Promise<File | null>;
    readonly smaller?: MakeSmaller;
    readonly videoLookOf?: typeof videoLookOf;
  },
): ArBringFile {
  const { ctx } = host;
  const tour = ctx.tourDocument;
  /** The picks so far: only the newest one's end is said. */
  let picks = 0;

  /** A 3D model's largest side, read from a copy that is freed at once. */
  const measureModel = async (blob: Blob) => {
    const model = await host.loadModel(blob);
    try {
      return largestSide(model);
    } finally {
      disposeObject3D(model);
    }
  };

  /** The tour's files, by id. */
  const listed = () =>
    new Map((manifestNow(tour.state())?.assets ?? []).map((a) => [a.id, a]));

  /** The files to add for `read`, those the tour lacks now, and the poster of
   *  a video. */
  function filesOf(
    kind: FileAddKind,
    file: File,
    read: TourFileRead,
  ): { files: BroughtFile[]; poster: TourAsset | undefined } {
    const { asset } = read;
    // A video the tour has keeps its poster: another browser makes another
    // one of it, which would belong to nothing.
    const shown =
      kind === "video" && !read.isNew
        ? tourFilesOf(kind, tour.state(), (id) => tour.broughtFile(id)).find(
            (f) => f.asset.id === asset.id,
          )?.poster
        : undefined;
    const made = shown === undefined ? read.poster : undefined;
    const poster = shown ?? made?.asset;
    // One the tour listed when it was read is new again once a save landing
    // meanwhile left it out, as a file nothing used.
    const now = listed();
    const lacks = (f: { asset: TourAsset; isNew: boolean }): boolean =>
      f.isNew || !now.has(f.asset.id);
    const files: BroughtFile[] = [
      ...(made !== undefined && lacks(made)
        ? [{ asset: made.asset, blob: made.blob, name: file.name }]
        : []),
      // Said again for a video that gets its first poster: its own record
      // says whose the poster is.
      ...(lacks(read) || made !== undefined
        ? [
            {
              asset,
              blob: read.blob,
              name: file.name,
              ...(made === undefined ? {} : { posterId: made.asset.id }),
            },
          ]
        : []),
    ];
    return { files, poster };
  }

  /**
   * A file that nothing uses yet is left out by a save that began before it
   * was chosen, although the tour listed it then and the page says that it is
   * in the tour. So it is added again once no save runs; nothing when the save
   * failed, an item came to use the file, or another tour was opened.
   */
  async function addOnceSaved(
    kind: FileAddKind,
    file: File,
    read: TourFileRead,
    generation: number,
  ): Promise<void> {
    const open = () => tour.state().generation === generation;
    if (tour.state().save.rebuilds === 0) return;
    await new Promise<void>((resolve) => {
      const stop = ctx.store.subscribe(() => {
        if (open() && tour.state().save.rebuilds > 0) return;
        stop();
        resolve();
      });
    });
    if (!open() || listed().has(read.asset.id)) return;
    const kept = await tour.addFiles(filesOf(kind, file, read).files);
    if (kept === false) host.say(`${inTour(file.name)}. ${NOT_KEPT}`);
  }

  /** Read `file`, put it into the tour and place it; what to say, or null
   *  when the placement said it, a copy that found no room included. */
  async function bring(
    kind: FileAddKind,
    file: File,
    { visit, generation }: { visit: number; generation: number },
  ): Promise<string | null> {
    const read = await readFor(
      KIND_EDIT[kind].add.file,
      file,
      {
        tourBytes: host.tourBytes(),
        known: (id) => listed().get(id),
        kinds: [KIND_EDIT[kind].add.file],
        limits: PHONE_LIMITS,
        measureModel,
        videoLookOf: deps.videoLookOf ?? ((blob) => videoLookOf(blob)),
      },
      deps.smaller ?? madeSmaller,
    );
    if (read.kind === "refused") return `${read.reason} ${NOTHING_ADDED}`;
    // The question about earlier work may have come up meanwhile.
    const refused =
      tour.state().generation === generation
        ? host.refusesFiles()
        : NO_TOUR_OPEN;
    if (refused !== null) return `${refused} ${NOTHING_ADDED}`;
    const { asset } = read;
    const { files, poster } = filesOf(kind, file, read);
    const kept = files.length === 0 || (await tour.addFiles(files));
    if (kept === null) return `${NO_TOUR_OPEN} ${NOTHING_ADDED}`;
    const copy = kept ? "" : ` ${NOT_KEPT}`;
    /** Said of a file that waits in the tour: a save that began before may
     *  still leave it out. */
    const waits = (text: string): string => {
      void addOnceSaved(kind, file, read, generation);
      return text;
    };
    if (ctx.arSessionGeneration !== visit || !host.inAr()) {
      const next = host.inAr()
        ? "Place it with Add."
        : "Start creating again and place it with Add.";
      return waits(`${inTour(file.name)}. ${next}${copy}`);
    }
    const source: FileItemSource = {
      kind,
      asset,
      fileName: file.name,
      ...(poster === undefined ? {} : { poster }),
    };
    const stations = tour.manifest()?.stations ?? [];
    const { item, liftM } = arFileItem(stations, source);
    const whyNot = host.place(item, liftM);
    return whyNot === null
      ? null
      : waits(`${inTour(file.name)}, but not placed yet. ${whyNot}${copy}`);
  }

  return {
    async choose(kind) {
      const refused = host.refusesFiles();
      if (refused !== null) {
        host.say(refused);
        return;
      }
      picks += 1;
      const pick = picks;
      const asked = {
        visit: ctx.arSessionGeneration,
        generation: tour.state().generation,
      };
      let said: string | null;
      let reading = false;
      try {
        const file = await deps.pick(KIND_EDIT[kind].add.file);
        // Another pick took this one's place.
        if (pick !== picks) return;
        if (file === null) said = NOTHING_CHOSEN;
        else {
          reading = true;
          ctx.store.dispatch(creatorAddActions.fileReading());
          said = await bring(kind, file, asked);
        }
      } catch {
        said = `${FAILED} ${NOTHING_ADDED}`;
      } finally {
        if (reading) ctx.store.dispatch(creatorAddActions.fileRead());
      }
      if (said !== null) host.say(said);
    },
  };
}
