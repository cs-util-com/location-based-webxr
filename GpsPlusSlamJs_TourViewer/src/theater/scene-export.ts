/**
 * What a person takes away of a scene: all of it in one zip, or the log
 * alone. The voice and the movement of a take that somebody decided against
 * stay out, and the voice behind the cut of one that was shortened.
 *
 * Sidecar: `scene-export.ts.md`.
 */

import { packFilesAsZip } from "gps-plus-slam-app-framework/storage/pack-files-as-zip";
import { datedFileName } from "gps-plus-slam-app-framework/utils/dated-file-name";
import { keptTakes, type TheaterScene } from "../theater-document";
import { LOG_FILE, SCENE_FILE, type OpenScene } from "./open-scene";

interface HandedFile {
  readonly name: string;
  readonly blob: Blob;
}

/** The end of a scene's name tells two scenes of one minute apart. */
const nameOf = (kind: string, sceneId: string, now: Date): string =>
  datedFileName(kind.replace("*", sceneId.slice(-4)), now, "prefix");

/** `scene` as it is now, with the id it was first made as, `log`, every file
 *  of every take that is kept or not in `scene` yet, and the scene files that
 *  could not be read as one. Rejects when a file cannot be read. */
export async function exportScene(
  opened: Pick<OpenScene, "sceneId" | "takeFiles" | "refusedScenes">,
  scene: TheaterScene,
  log: string,
  now: Date,
): Promise<HandedFile> {
  const refused = scene.takes.filter((take) => take.status !== "kept");
  const files = await opened.takeFiles(
    new Set(refused.map((take) => take.takeId)),
    new Map(keptTakes(scene).map((take) => [take.takeId, take.lengthS])),
  );
  // A copy of a copy is one of the first scene.
  const { importedFrom = opened.sceneId } = scene;
  const blob = await packFilesAsZip([
    { path: SCENE_FILE, data: JSON.stringify({ ...scene, importedFrom }) },
    { path: LOG_FILE, data: log },
    ...(await opened.refusedScenes()),
    ...files,
  ]);
  return { name: nameOf("theater-*.zip", opened.sceneId, now), blob };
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
