/**
 * Why these tests matter: a creator picks by the name and the picture alone.
 * A photo that belongs to another item, or a poster, among the pictures
 * would be chosen by mistake, and a file without a name cannot be told from
 * the next one.
 */
import type { TourAsset } from "gps-plus-slam-app-framework/ar/tour-assets";
import type {
  TourObject,
  TourStation,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { describe, expect, it } from "vitest";

import { newFileItem } from "../editor/new-file-item.js";
import { KIND_EDIT, type FileAddKind } from "../kinds/edit-kinds.js";
import { tourOf } from "../test-support/tour-of.js";
import { createTourViewerSession } from "../tour-viewer-session.js";
import { tourFilesOf } from "./ar-tour-files.js";

const asset = (
  id: string,
  kind: TourAsset["kind"],
  ext: string,
): TourAsset => ({
  ...{ id, kind, path: `content/${id}.${ext}` },
  ...(kind === "image" ? { width: 4, height: 3 } : {}),
});
const FILE: Record<FileAddKind, TourAsset> = {
  picture: asset("pic", "image", "png"),
  video: asset("film", "video", "mp4"),
  audio: asset("bells", "audio", "mp3"),
  model: asset("ferry", "model", "glb"),
};
const POSTER = asset("still", "image", "jpg");
const PHOTO = asset("photo", "image", "jpg");

const geo = { lat: 48.5, lon: 9, alt: 300, headingDeg: 0 };
const at = {
  ...{ geo, children: [], id: "s", foundRadiusM: 20 },
} as unknown as TourStation;

/** An item of each kind from its file, and a photo taken on site. */
function tour() {
  const ctx = createTourViewerSession();
  const items = (Object.keys(FILE) as FileAddKind[]).map((kind): TourObject => {
    const { station: _none, ...item } = newFileItem(
      { station: at, id: `my-${kind}`, nowIso: "", groundAt: () => null },
      {
        ...{ kind, asset: FILE[kind], fileName: `St. ${kind}.x` },
        ...(kind === "video" ? { poster: POSTER } : {}),
      },
    );
    return item;
  });
  const photo = {
    ...{ id: "photo", kind: "picture", view: "plane", widthM: 1, geo },
    ...{ image: "photo", imageAsset: PHOTO },
  } as TourObject;
  const manifest = tourOf([...items, photo]);
  const listed = new Set(manifest.assets.map((a) => a.id));
  ctx.tourDocument.open({
    ...manifest,
    assets: [
      ...manifest.assets,
      ...[...Object.values(FILE), POSTER].filter((a) => !listed.has(a.id)),
    ],
  });
  return ctx.tourDocument;
}

describe("the tour's files for a new item", () => {
  it.each(Object.keys(FILE) as FileAddKind[])(
    "are, for a %s, those of its kind alone, named by the item made of them",
    (kind) => {
      const doc = tour();
      const files = tourFilesOf(kind, doc.state(), doc.broughtFile);
      expect(files).toEqual([
        {
          asset: FILE[kind],
          name: `St. ${kind}`,
          fileName: `St. ${kind}${FILE[kind].path.slice(-4)}`,
          ...(kind === "video" ? { poster: POSTER } : {}),
        },
      ]);
    },
  );

  it("name a file by what it was chosen as, the newest first, and one nobody named by its kind", async () => {
    const doc = tour();
    const blob = new Blob(["x"]);
    await doc.addFiles([
      { asset: asset("one", "audio", "mp3"), blob, name: "river.mp3" },
      { asset: asset("two", "audio", "ogg"), blob, name: "" },
    ]);
    expect(
      tourFilesOf("audio", doc.state(), doc.broughtFile).map((f) => f.name),
    ).toEqual([`${KIND_EDIT.audio.add.label} 3`, "river.mp3", "St. audio"]);
  });

  it("are none without a tour", () => {
    const { tourDocument: doc } = createTourViewerSession();
    expect(tourFilesOf("model", doc.state(), doc.broughtFile)).toEqual([]);
  });
});
