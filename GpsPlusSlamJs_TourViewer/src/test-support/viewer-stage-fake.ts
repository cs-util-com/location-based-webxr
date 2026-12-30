/**
 * Test-only: a viewer's picture that draws nothing, for pages under jsdom.
 */
import { Group } from "three";
import { vi } from "vitest";

import type { ViewerStage } from "../splat-viewer/viewer-stage.js";

export type AddStretch = ViewerStage["layer"]["add"];

/** A stage that has everything in the picture at once. */
export function fakeStage(
  add: AddStretch = () => Promise.resolve({ kind: "loaded" }),
  appears = true,
) {
  const held = new Map<number, { shown: number }>();
  const stage: ViewerStage = {
    layer: {
      group: new Group(),
      add: async (number, stretch) => {
        const added = await add(number, stretch);
        if (added.kind === "loaded") held.set(number, { shown: 1 });
        return added;
      },
      setShown: () => undefined,
      setOpacity: (number, shown) => void held.set(number, { shown }),
      remove: (number) => void held.delete(number),
      drawn: () => Promise.resolve(true),
      settled: (number) => appears && held.has(number),
      stats: () => ({
        stretches: [...held.keys()].map((number) => ({
          number,
          splats: 1,
          shown: true,
          bounds: { min: [0, 0, 0], max: [1, 1, 1] },
        })),
        splatsShown: held.size,
        bounds: null,
      }),
      dispose: () => held.clear(),
    },
    graphics: "a stand-in",
    drawnSize: () => ({ width: 618, height: 1373 }),
    resize: () => undefined,
    narrowFov: () => 1,
    halfView: () => ({ side: 0.5, up: 0.7 }),
    paint: vi.fn(),
    above: () => ({ position: [0, 30, 0], yaw: 0, pitch: -1 }),
    draw: vi.fn(),
    dispose: vi.fn(),
  };
  return stage;
}
