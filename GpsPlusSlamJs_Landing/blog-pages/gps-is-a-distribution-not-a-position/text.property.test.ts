import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { SCENE_NAMES } from "./scenes";
import { partsOf, sceneAt } from "./text";

// Why these tests matter: the text is typed in the wiki, with its markers in
// any number and order. A gap between two parts would drop a paragraph from the
// page, an overlap would move it to the wrong scene, and a step without a scene
// must never leave the map empty.

const scene = fc.constantFrom(...SCENE_NAMES);
const maybeScene = fc.option(scene, { nil: undefined });

describe("partsOf, for any markers", () => {
  it("covers every child once and in order, each part up to its marker", () => {
    fc.assert(
      fc.property(fc.array(maybeScene, { maxLength: 30 }), (scenes) => {
        const parts = partsOf(scenes);
        let end = 0;
        for (const { from, to } of parts) {
          expect(from).toBe(end);
          end = to;
        }
        expect(end).toBe(scenes.length);
        const markers = scenes.filter((name) => name !== undefined);
        expect(parts.map((part) => part.scene)).toEqual(
          markers.length > 0 ? markers : [undefined],
        );
        for (const part of parts) {
          const own = scenes.slice(part.from, part.to);
          expect(own.filter((name) => name !== undefined)).toEqual(
            part.scene === undefined ? [] : [part.scene],
          );
        }
      }),
    );
  });
});

describe("sceneAt, for any steps and reading height", () => {
  it("has a scene as soon as one step has one", () => {
    const step = fc.record({
      top: fc.integer({ min: -5000, max: 5000 }),
      scene: maybeScene,
    });
    fc.assert(
      fc.property(
        fc.array(step, { maxLength: 20 }),
        fc.integer({ min: -6000, max: 6000 }),
        (steps, line) => {
          steps.sort((a, b) => a.top - b.top);
          const names = steps.map((s) => s.scene).filter(Boolean);
          // Without a single scene there is none to find.
          const allowed = names.length > 0 ? names : [undefined];
          expect(allowed).toContain(sceneAt(steps, line));
        },
      ),
    );
  });
});
