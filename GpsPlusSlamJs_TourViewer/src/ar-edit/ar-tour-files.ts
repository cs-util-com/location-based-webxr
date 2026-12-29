/**
 * The files of the open tour that a new item in AR can be made of, by the
 * kind of the item: what the list behind "Add" offers before the phone's own
 * files. Pure.
 *
 * @see ar-tour-files.ts.md
 */
import type { TourAsset } from "gps-plus-slam-app-framework/ar/tour-assets";

import type { BroughtFile } from "../draft-persistence.js";
import { KIND_EDIT, type FileAddKind } from "../kinds/edit-kinds.js";
import { objectTitle } from "../object-describe.js";
import {
  fileUsesAll,
  freeImageAssets,
  manifestNow,
  type TourDocumentState,
} from "../tour-document.js";

/** A file of the tour, as the list shows it. */
export interface TourFileChoice {
  readonly asset: TourAsset;
  /** What it is called: by the name it was chosen under, else by the first
   *  item made of it. */
  readonly name: string;
  /** The name an item made of it is titled after, with an extension. */
  readonly fileName: string;
  /** A video's still picture. */
  readonly poster?: TourAsset;
}

/** The tour's files for an item of `kind`, the newest first. Without the
 *  pictures that belong to something else: a captured photo's own, a video's
 *  poster and a character's drawings. */
export function tourFilesOf(
  kind: FileAddKind,
  state: TourDocumentState,
  broughtFile: (
    id: string,
  ) => Pick<BroughtFile, "name" | "posterId"> | undefined,
): TourFileChoice[] {
  const row = KIND_EDIT[kind].add;
  const all = manifestNow(state)?.assets ?? [];
  const byId = new Map(all.map((a) => [a.id, a]));
  const uses = fileUsesAll(state);
  /** The items made of the file `id`. */
  const itemsOf = (id: string) =>
    (uses.get(id)?.own ?? []).filter((block) => block.kind === kind);
  const posterOf = (id: string): string | undefined =>
    broughtFile(id)?.posterId ??
    itemsOf(id).flatMap((b) =>
      b.kind === "video" && b.poster !== undefined ? [b.poster] : [],
    )[0];
  const posters = new Set(
    all.flatMap((a) => {
      if (a.kind !== "video") return [];
      const own = (uses.get(a.id)?.own ?? []).flatMap((b) =>
        b.kind === "video" && b.poster !== undefined ? [b.poster] : [],
      );
      return [...own, broughtFile(a.id)?.posterId ?? ""];
    }),
  );
  const belongs = ({ id }: TourAsset): boolean =>
    itemsOf(id).length === 0 &&
    (posters.has(id) || (uses.get(id)?.characters.length ?? 0) > 0);
  const files =
    row.file === "image"
      ? freeImageAssets(state).filter((a) => !belongs(a))
      : all.filter((a) => a.kind === row.file);
  return files
    .map((asset, i): TourFileChoice => {
      const [item] = itemsOf(asset.id);
      const chosen = broughtFile(asset.id)?.name ?? "";
      const name =
        chosen !== ""
          ? chosen
          : item === undefined
            ? `${row.label} ${String(i + 1)}`
            : objectTitle(item);
      const poster = byId.get(posterOf(asset.id) ?? "");
      return {
        asset,
        name,
        fileName:
          chosen !== ""
            ? chosen
            : `${name}${asset.path.slice(asset.path.lastIndexOf("."))}`,
        ...(poster === undefined ? {} : { poster }),
      };
    })
    .reverse();
}
