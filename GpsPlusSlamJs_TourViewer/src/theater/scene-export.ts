/**
 * What a person takes away of a scene: all of it in one zip, or the log
 * alone. The voice and the movement of a take that somebody decided against
 * stay out, and the voice behind the cut of one that was shortened.
 *
 * Sidecar: `scene-export.ts.md`.
 */

import { packFilesAsZip } from "gps-plus-slam-app-framework/storage/pack-files-as-zip";
import { datedFileName } from "gps-plus-slam-app-framework/utils/dated-file-name";
import {
  castInUse,
  cleanName,
  keptTakes,
  withoutBin,
  type TheaterScene,
  type WaitingTake,
} from "../theater-document";
import { endSecond } from "./clip-time";
import { LOG_FILE, offerOf, type OpenScene } from "./open-scene";
import { playText, type PlayFacts } from "./play-file";
import { PLAY_FILE } from "./scene-folder";
import { readTake } from "./take-files";

interface HandedFile {
  readonly name: string;
  readonly blob: Blob;
}

/** The end of a scene's name tells two scenes of one minute apart. */
const nameOf = (kind: string, sceneId: string, now: Date): string =>
  datedFileName(kind.replace("*", sceneId.slice(-4)), now, "prefix");

interface HandedScene extends HandedFile {
  /** Whose kept takes are not whole in it, each once: `importScene` refuses
   *  such a file. */
  readonly notWhole: readonly string[];
  /** How many of the recordings that wait, or that this page cannot read,
   *  `importScene` would not take out of it. */
  readonly unreadable: number;
  /** How many figures have no picture in it that should have one: it is
   *  missing here, or the disk does not give it. */
  readonly pictureless: number;
}

/** The take `takeId` as it is in `files`. */
const takeFrom = (files: ReadonlyMap<string, Blob>, takeId: string) =>
  readTake((name) => Promise.resolve(files.get(`${takeId}/${name}`) ?? null));

/** How many of `takeIds`, which `scene` does not name, are no takes. */
async function unreadableIn(
  files: ReadonlyMap<string, Blob>,
  scene: TheaterScene,
  takeIds: Iterable<string>,
): Promise<number> {
  let n = 0;
  for (const takeId of takeIds) {
    const take = await takeFrom(files, takeId).catch(() => null);
    if (typeof offerOf({ scene }, takeId, take) === "string") n += 1;
  }
  return n;
}

/** The names of those of whom a kept take is not whole in `files`, and how
 *  long the recordings of the others are there. */
async function keptIn(
  files: ReadonlyMap<string, Blob>,
  scene: TheaterScene,
): Promise<Pick<PlayFacts, "recorded"> & { readonly notWhole: string[] }> {
  const lacking = new Set<string>();
  const recorded = new Map<string, number>();
  // One at a time: a take can be large.
  for (const { takeId, actorId } of keptTakes(scene)) {
    const take = await takeFrom(files, takeId);
    const hasBoth =
      take !== null && take.voiceChunks > 0 && take.poseChunks > 0;
    if (!hasBoth || !take.isWhole) lacking.add(actorId);
    else recorded.set(takeId, take.recordedS);
  }
  const names = scene.actors
    .filter((actor) => lacking.has(actor.actorId))
    .map((actor) => cleanName(actor.name) ?? actor.actorId);
  return { recorded, notWhole: [...new Set(names)] };
}

/** The takes that `scene` does not name, as far as the page knows them. */
interface Undecided {
  /** Those that this page cannot read. */
  readonly unusable?: readonly string[];
  /** Those that wait, as they are now. The files of them go in whole. */
  readonly waiting?: readonly WaitingTake[];
}

/** `scene` as it is now, with the id it was first made as, `log`, every file
 *  of every take that is kept or not in `scene` yet, the pictures of the
 *  figures that play in them, and the scene files that could not be read as
 *  one, with every picture that is there: they may need it. Rejects when a
 *  file cannot be read, but for a picture. */
export async function exportScene(
  opened: Pick<
    OpenScene,
    "sceneId" | "playId" | "takeFiles" | "pictureFiles" | "refusedScenes"
  >,
  scene: TheaterScene,
  log: string,
  now: Date,
  { unusable = [], waiting = [] }: Undecided = {},
): Promise<HandedScene> {
  const refused = scene.takes.filter((take) => take.status !== "kept");
  const files = await opened.takeFiles(
    new Set(refused.map((take) => take.takeId)),
    new Map(keptTakes(scene).map((take) => [take.takeId, endSecond(take)])),
  );
  // A copy of a copy is one of the first scene.
  const { importedFrom = opened.sceneId } = scene;
  const data = new Map(files.map((file) => [file.path, file.data]));
  const { recorded, notWhole } = await keptIn(data, scene);
  const { playId } = opened;
  const facts = { playId, recorded, waiting };
  const undecided = [...unusable, ...waiting.map((take) => take.takeId)];
  // A take that this page cannot read may need an actor that nothing else
  // leads back to.
  const isAllKnown = unusable.length === 0;
  const whole = isAllKnown ? castInUse(scene, waiting) : scene;
  const seen = isAllKnown ? castInUse(withoutBin(scene), waiting) : scene;
  const play = playText({ ...whole, importedFrom }, facts);
  const aside = await opened.refusedScenes();
  const pictures = await opened.pictureFiles(
    seen.figures ?? [],
    aside.length > 0,
  );
  const blob = await packFilesAsZip([
    { path: PLAY_FILE, data: play },
    { path: LOG_FILE, data: log },
    ...aside,
    ...pictures.files,
    ...files,
  ]);
  return {
    name: nameOf("theater-*.zip", opened.sceneId, now),
    blob,
    notWhole,
    pictureless: pictures.lacking,
    unreadable: await unreadableIn(data, scene, new Set(undecided)),
  };
}

/** The log alone, to be sent when something went wrong. */
export const exportLog = (
  sceneId: string,
  log: string,
  now: Date,
): HandedFile => ({
  name: nameOf("theater-log-*.json", sceneId, now),
  blob: new Blob([log], { type: "application/json" }),
});
