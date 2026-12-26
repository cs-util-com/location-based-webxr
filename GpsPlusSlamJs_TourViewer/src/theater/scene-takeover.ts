/**
 * What becomes of the file of before once its play is in the new one. A page
 * of before that is still open in a tab reads that file, and empties the bin
 * that it finds there. So the file goes on without one; as it was it stays
 * beside it.
 *
 * Sidecar: `scene-takeover.ts.md`.
 */

import {
  binnedTakes,
  parseTheaterScene,
  type TheaterScene,
} from "../theater-document";
import { keptAlone } from "./kept-alone";
import {
  BEFORE_FILE,
  movementsIn,
  PLAY_FILE,
  playOf,
  SCENE_FILE,
} from "./scene-folder";
import type { SceneFiles } from "./scene-files";
import type { TheaterLog } from "./theater-log";

const inSilence = (): void => undefined;

/** The scene in a file of before; `null`: it holds none. */
async function oldSceneIn(file: Blob): Promise<TheaterScene | null> {
  const text = await file.text();
  try {
    return parseTheaterScene(JSON.parse(text), inSilence);
  } catch {
    return null;
  }
}

const bytesOf = async (file: Blob): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await file.arrayBuffer());
const isSame = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Takes the bin out of the `scene.json` of the folder `sceneId`, after a copy
 * of it was made. Does nothing where that is done already, or where there is
 * no such file, and can be asked again after it was cut off at any step.
 * `log` hears when a page of before had put something into that bin since.
 *
 * Rejects when the disk refuses or gives back something else, and when the
 * folder has no play in a file of its own: `scene.json` is as it was then.
 */
export async function settleOldFile(
  files: Pick<SceneFiles, "read" | "write" | "remove">,
  sceneId: string,
  log: Pick<TheaterLog, "add">,
): Promise<void> {
  const pathOf = (name: string): string => `${sceneId}/${name}`;
  const old = await files.read(pathOf(SCENE_FILE));
  const scene = old && (await oldSceneIn(old));
  if (old === null || scene === null) return;
  const binned = binnedTakes(scene).length;
  const hasBin = binned > 0;
  const before = await files.read(pathOf(BEFORE_FILE));
  const isCopied = before !== null && (await oldSceneIn(before)) !== null;
  // One that was spoilt since: what is here now may be without its bin, and
  // is no copy to put in its place.
  const isSpoilt = !isCopied && before !== null && before.size > 0;
  if (!hasBin && (isCopied || isSpoilt)) return;

  const play = await files.read(pathOf(PLAY_FILE));
  playOf(PLAY_FILE, (await play?.text()) ?? "", inSilence);

  const whole = await bytesOf(old);
  if (!isCopied) {
    const copy = pathOf(BEFORE_FILE);
    await files.write(copy, new Blob([whole]));
    const written = await files.read(copy);
    if (written === null || !isSame(await bytesOf(written), whole)) {
      await files.remove(copy);
      throw new Error("the copy is not what was written");
    }
  } else if (!isSame(await bytesOf(before), whole)) {
    // It is the same where this page was cut off after the copy.
    log.add("old page wrote", { binned });
  }
  if (!hasBin) return;
  const left = await keptAlone(scene, movementsIn(files, sceneId));
  await files.write(pathOf(SCENE_FILE), JSON.stringify(left));
}
