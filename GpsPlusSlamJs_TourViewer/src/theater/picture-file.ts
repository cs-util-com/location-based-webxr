/**
 * What the picture file of an own figure may be, asked before anything of it
 * is decoded: a few bytes can say that they are a picture of gigabytes.
 *
 * Sidecar: `picture-file.ts.md`.
 */

import { imageInfoOfBlob } from "gps-plus-slam-app-framework/utils/image-header";
import type { OwnFigure } from "./own-figure";

/** The most dots of one picture, either way. */
export const MOST_DOTS = 1024;
/** Three pictures of that size that nothing could make smaller are 12 MiB. */
export const LARGEST_PICTURE = 13 * 1024 * 1024;

/** How many pictures lie side by side in the file. */
export const picturesIn = ({
  hasMouths,
}: Pick<OwnFigure, "hasMouths">): 1 | 3 => (hasMouths === true ? 3 : 1);

/** Why `file` is not the picture of `figure`, or `null`. Reads its beginning
 *  only: it may be broken further on. */
export async function whyNoPicture(
  file: Blob,
  figure: Pick<OwnFigure, "hasMouths">,
): Promise<string | null> {
  if (file.size > LARGEST_PICTURE) return "too large";
  const info = await imageInfoOfBlob(file);
  if (info?.type !== "png") return "no PNG";
  const { width, height } = info;
  const many = picturesIn(figure);
  if (width > many * MOST_DOTS || height > MOST_DOTS) return "too many dots";
  return width % many === 0 ? null : "not as many pictures as it should have";
}
