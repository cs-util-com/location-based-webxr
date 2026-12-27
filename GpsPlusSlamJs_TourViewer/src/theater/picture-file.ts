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
/** Four pictures of that size that nothing could make smaller are 16 MiB. */
export const LARGEST_PICTURE = 17 * 1024 * 1024;

/** How many pictures lie side by side in the file. */
export const picturesIn = ({
  hasMouths,
  hasBack,
}: Pick<OwnFigure, "hasMouths" | "hasBack">): number =>
  (hasMouths === true ? 3 : 1) + (hasBack === true ? 1 : 0);

/** Why `file` is not the picture of `figure`, or `null`. Reads its beginning
 *  only: it may be broken further on. */
export async function whyNoPicture(
  file: Blob,
  figure: Pick<OwnFigure, "hasMouths" | "hasBack">,
): Promise<string | null> {
  if (file.size > LARGEST_PICTURE) return "too large";
  const info = await imageInfoOfBlob(file);
  if (info?.type !== "png") return "no PNG";
  const { width, height } = info;
  const many = picturesIn(figure);
  if (width > many * MOST_DOTS || height > MOST_DOTS) return "too many dots";
  return width % many === 0 ? null : "not as many pictures as it should have";
}
