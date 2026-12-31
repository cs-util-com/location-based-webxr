// @vitest-environment jsdom
/**
 * Why these tests matter: no browser test can fill a real clipboard, and a
 * person whose picture does not come has only these words to go on.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { pictureInClipboard, pictureInPaste } from "./clipboard-picture.js";

const png = new Blob(["x"], { type: "image/png" });
const withClipboard = (read: unknown) =>
  vi.stubGlobal("navigator", { clipboard: { read } });
afterEach(() => vi.unstubAllGlobals());

describe("a picture in the clipboard", () => {
  it("is found behind text", async () => {
    withClipboard(() =>
      Promise.resolve([
        { types: ["text/plain"], getType: () => Promise.reject(new Error()) },
        {
          types: ["text/html", "image/png"],
          getType: (type: string) =>
            Promise.resolve(type === "image/png" ? png : new Blob()),
        },
      ]),
    );
    expect(await pictureInClipboard()).toBe(png);
  });

  it("is missed in words that say what to do", async () => {
    vi.stubGlobal("navigator", {});
    await expect(pictureInClipboard()).rejects.toThrow(/cannot hand/);
    withClipboard(() => Promise.resolve([]));
    await expect(pictureInClipboard()).rejects.toThrow(/holds no picture/);
    withClipboard(() =>
      Promise.reject(new DOMException("", "NotAllowedError")),
    );
    await expect(pictureInClipboard()).rejects.toThrow(/not allowed/);
    withClipboard(() => Promise.reject(new Error("other")));
    await expect(pictureInClipboard()).rejects.toThrow(/could not be read/);
  });
});

describe("a paste", () => {
  const paste = (target: Element, files: File[]) => {
    const event = new Event("paste") as ClipboardEvent;
    Object.defineProperty(event, "target", { value: target });
    Object.defineProperty(event, "clipboardData", { value: { files } });
    return pictureInPaste(event);
  };
  // Why: who pastes into a name must get their text and no new character.
  it("into a field is the field's own", () => {
    const file = new File([png], "a.png", { type: "image/png" });
    const text = new File(["x"], "a.txt", { type: "text/plain" });
    expect(paste(document.createElement("input"), [file])).toBe("for a field");
    expect(paste(document.body, [text, file])).toBe(file);
    expect(paste(document.body, [text])).toBeNull();
  });
});
