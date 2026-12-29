// @vitest-environment jsdom
/**
 * Why these tests matter: a tour can hold a hundred large pictures. Read all
 * at once they fill a phone's memory while it draws the camera, and an object
 * URL that is not revoked keeps its picture for the page's life.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { latePictures } from "./ar-late-pictures.js";

const settled = () => new Promise((done) => setTimeout(done));

function setUp(watched: boolean) {
  let see: (boxes: Element[]) => void = () => undefined;
  if (watched) {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe = vi.fn();
        disconnect = vi.fn();
        constructor(tell: (e: object[]) => void) {
          see = (boxes) => {
            tell(boxes.map((target) => ({ target, isIntersecting: true })));
          };
        }
      },
    );
  }
  const revoked = vi.fn();
  URL.createObjectURL = () => "blob:one";
  URL.revokeObjectURL = revoked;
  const reads: { path: string; land: (ok: boolean) => void }[] = [];
  const pictures = latePictures(
    document.createElement("div"),
    (path) =>
      new Promise((resolve, reject) => {
        reads.push({
          path,
          land: (ok) => {
            if (ok) resolve(new Blob([path]));
            else reject(new Error("unread"));
          },
        });
      }),
  );
  const boxes = ["a", "b"].map((path) => {
    const box = document.createElement("span");
    box.textContent = "icon";
    pictures.show(box, path);
    return box;
  });
  return { boxes, reads, revoked, pictures, see: (b: Element[]) => see(b) };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the small pictures of a list", () => {
  it("are read once their row is in sight, and once only", async () => {
    const { boxes, reads, see } = setUp(true);
    await settled();
    expect(reads).toEqual([]);
    see([boxes[1]!]);
    see([boxes[1]!]);
    await settled();
    expect(reads.map((r) => r.path)).toEqual(["b"]);
    reads[0]?.land(true);
    await settled();
    expect(boxes[1]?.querySelector("img")?.src).toBe("blob:one");
    expect(boxes[0]?.textContent).toBe("icon");
  });

  it("are read one after the other, and one that fails keeps its icon", async () => {
    const { boxes, reads } = setUp(false);
    await settled();
    expect(reads.map((r) => r.path)).toEqual(["a"]);
    reads[0]?.land(false);
    await settled();
    expect(boxes[0]?.textContent).toBe("icon");
    expect(reads.map((r) => r.path)).toEqual(["a", "b"]);
  });

  it("are let go with the list, one still being read too", async () => {
    const { boxes, reads, revoked, pictures } = setUp(false);
    await settled();
    reads[0]?.land(true);
    await settled();
    pictures.letGo();
    reads[1]?.land(true);
    await settled();
    expect(revoked.mock.calls).toEqual([["blob:one"]]);
    expect(boxes[1]?.querySelector("img")).toBeNull();
  });
});
