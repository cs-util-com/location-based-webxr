/**
 * Why these tests matter: the ring gives a point on the ground, and a video's
 * pose is its middle. Without the right lift the screen's lower bar stands in
 * the ground, or the screen floats.
 */
import type { TourAsset } from "gps-plus-slam-app-framework/ar/tour-assets";
import { beforeAll, describe, expect, it } from "vitest";

import type { FileItemSource } from "../editor/new-file-item.js";
import {
  SCREEN_FOOT,
  VIDEO_DEFAULT_ASPECT,
} from "../kinds/video/video-look.js";
import { createTourViewerStore } from "../tour-viewer-session.js";
import { arFileItem } from "./ar-new-item.js";

const source = (
  kind: FileItemSource["kind"],
  asset: Partial<TourAsset>,
  poster?: TourAsset,
): FileItemSource => ({
  kind,
  asset: { id: "a", path: "content/a.bin", kind: "video", ...asset },
  fileName: "a.bin",
  ...(poster === undefined ? {} : { poster }),
});

// The store activates the library, whose ids the makers use.
beforeAll(() => void createTourViewerStore());

describe("arFileItem", () => {
  it.each([
    [
      "with a poster, by the poster's shape",
      {
        id: "p",
        path: "content/p.png",
        kind: "image",
        width: 200,
        height: 300,
      },
      1.5,
    ],
    ["without one, by the usual shape", undefined, VIDEO_DEFAULT_ASPECT],
  ] as const)(
    "lifts a video onto its lower bar: %s",
    (_what, poster, shape) => {
      const { item, liftM } = arFileItem([], source("video", {}, poster));
      const widthM = (item as { widthM?: number }).widthM ?? 1;
      expect(liftM).toBeCloseTo(widthM * (shape / 2 + SCREEN_FOOT), 9);
    },
  );

  it("puts a sound and a model on the ring's own point, and gives no item a place", () => {
    const made = (["audio", "model", "video"] as const).map((kind) =>
      arFileItem([], source(kind, { kind })),
    );
    expect(made.slice(0, 2).map((m) => m.liftM)).toEqual([0, 0]);
    for (const { item } of made) {
      expect(item).not.toHaveProperty("geo");
      expect(item).not.toHaveProperty("station");
    }
  });
});
