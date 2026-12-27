// @vitest-environment jsdom
/**
 * Why these tests matter: a small picture is how a person finds somebody
 * among others. The wrong one sends them to the wrong figure or scene.
 */
import { describe, expect, it } from "vitest";
import { createPictures } from "./scene-picture";

describe("the picture of a figure", () => {
  /** Each picture comes when it is told to. */
  function slowPictures() {
    const come = new Map<string, () => void>();
    const show = createPictures(
      (libraryId) =>
        new Promise((done) => {
          come.set(libraryId, () =>
            done({ src: `picture:${libraryId}`, isOutline: false }),
          );
        }),
    );
    return { show, comes: (libraryId: string) => come.get(libraryId)!() };
  }

  it("is the one that was asked for last, whichever comes last", async () => {
    const { show, comes } = slowPictures();
    const image = document.createElement("img");
    const first = show(image, { libraryId: "a" });
    const second = show(image, { libraryId: "b" });
    comes("b");
    expect(await second).toBe(true);
    comes("a");
    await first;
    expect(image.getAttribute("src")).toBe("picture:b");
    // The one that came too late is there for others, and for a way back.
    const other = document.createElement("img");
    expect(await show(other, { libraryId: "a" })).toBe(true);
    expect(await show(image, { libraryId: "a" })).toBe(true);
    for (const one of [other, image]) {
      expect(one.getAttribute("src")).toBe("picture:a");
    }
  });
});
