/**
 * What a person takes away of a scene: all of it in one zip, or the log
 * alone. The voice and the movement of a take that somebody decided against
 * stay out, and the voice behind the cut of one that was shortened.
 *
 * Sidecar: `scene-export.ts.md`.
 */

import { packFilesAsZip } from "gps-plus-slam-app-framework/storage/pack-files-as-zip";
import { datedFileName } from "gps-plus-slam-app-framework/utils/dated-file-name";
import { cleanName, keptTakes, type TheaterScene } from "../theater-document";
import { endSecond } from "./clip-time";
import { LOG_FILE, offerOf, type OpenScene } from "./open-scene";
import { PLAY_VERSION, playText, type PlayFacts } from "./play-file";
import { PLAY_FILE, SCENE_FILE } from "./scene-folder";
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
  /** How many of the recordings that this page cannot read `importScene`
   *  would not take out of it either. */
  readonly unreadable: number;
}

/** The take `takeId` as it is in `files`. */
const takeFrom = (files: ReadonlyMap<string, Blob>, takeId: string) =>
  readTake((name) => Promise.resolve(files.get(`${takeId}/${name}`) ?? null));

/** How many of `takeIds`, which `scene` does not name, are no takes. */
async function unreadableIn(
  files: ReadonlyMap<string, Blob>,
  scene: TheaterScene,
  takeIds: readonly string[],
): Promise<number> {
  let n = 0;
  for (const takeId of takeIds) {
    const take = await takeFrom(files, takeId).catch(() => null);
    if (typeof offerOf(scene, takeId, take) === "string") n += 1;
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

/** For a page of before there was a `PLAY_FILE`: it says of the zip what it
 *  is, made by a newer one, and not that it is none of a scene. */
const FOR_OLDER_PAGES = JSON.stringify({ version: PLAY_VERSION });

/** `scene` as it is now, with the id it was first made as, `log`, every file
 *  of every take that is kept or not in `scene` yet, and the scene files that
 *  could not be read as one. `unusable` are the takes that this page cannot
 *  read. Rejects when a file cannot be read. */
export async function exportScene(
  opened: Pick<OpenScene, "sceneId" | "playId" | "takeFiles" | "refusedScenes">,
  scene: TheaterScene,
  log: string,
  now: Date,
  unusable: readonly string[] = [],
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
  const play = playText({ ...scene, importedFrom }, { playId, recorded });
  const blob = await packFilesAsZip([
    { path: PLAY_FILE, data: play },
    { path: SCENE_FILE, data: FOR_OLDER_PAGES },
    { path: LOG_FILE, data: log },
    ...(await opened.refusedScenes()),
    ...files,
  ]);
  return {
    name: nameOf("theater-*.zip", opened.sceneId, now),
    blob,
    notWhole,
    unreadable: await unreadableIn(data, scene, unusable),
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
