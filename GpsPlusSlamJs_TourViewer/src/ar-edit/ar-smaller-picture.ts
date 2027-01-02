/**
 * A chosen picture made smaller, off the page where that works.
 *
 * @see ar-smaller-picture.ts.md
 */
import { inTime } from "../ar-edit-loader.js";
import { OPTIMIZER_SETTINGS } from "../editor/asset-shelf/optimizer-settings.js";
import {
  optimizePicture,
  PICTURE_DEVICE,
} from "../editor/asset-shelf/picture-step.js";

/** The step's answer: the smaller file, or why the picture stays. */
type Answer = { readonly blob: Blob } | { readonly reason: string };
type Step = (picture: Blob) => Promise<Answer>;

/** Loaded with the first picture: most visits add none. */
const inEditorWorker: Step = (picture) =>
  import("../editor/asset-shelf/optimizer-client.js").then((client) =>
    client.pictureInWorker(picture),
  );

const onThisPage: Step = (picture) =>
  optimizePicture(
    picture,
    OPTIMIZER_SETTINGS,
    { signal: new AbortController().signal, progress: () => undefined },
    PICTURE_DEVICE,
  );

/** Null when `picture` is better left as it is. Rejects when the page cannot
 *  read it either. */
export async function smallerPicture(
  picture: Blob,
  { inWorker = inEditorWorker, onPage = onThisPage } = {},
): Promise<Blob | null> {
  // In time: a connection that stalls gives no error.
  const answer = await inTime(inWorker(picture)).catch(() => onPage(picture));
  return "blob" in answer &&
    answer.blob.size <= picture.size * OPTIMIZER_SETTINGS.keepAbove
    ? answer.blob
    : null;
}
