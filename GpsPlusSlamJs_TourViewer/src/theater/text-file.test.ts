/**
 * Why these tests matter: a script comes out of any program. A file that is
 * read in the wrong way has broken letters in every line, and one that is no
 * text would fill the page with signs.
 */
import { Blob as NodeBlob } from "node:buffer";
import { expect, it } from "vitest";
import { MOST_CHARACTERS } from "./script-text";
import { textInFile } from "./text-file";

const file = (...bytes: number[]) =>
  new NodeBlob([new Uint8Array(bytes)]) as unknown as Blob;

it("reads what text programs write", async () => {
  const words = "König: Où?";
  const utf8 = [...new TextEncoder().encode(words)];
  const wide = [...words].flatMap((c) => [c.charCodeAt(0), 0]);
  const old = [...words].map((c) => c.charCodeAt(0));
  expect(await textInFile(file(...utf8))).toBe(words);
  expect(await textInFile(file(0xef, 0xbb, 0xbf, ...utf8))).toBe(words);
  expect(await textInFile(file(0xff, 0xfe, ...wide))).toBe(words);
  expect(await textInFile(file(...old))).toBe(words);
});

it("says why a file cannot be used", async () => {
  await expect(textInFile(file(0x50, 0x4b, 3, 4, 0, 0))).rejects.toThrow(
    "no plain text",
  );
  await expect(textInFile(file())).rejects.toThrow("nothing in this file");
  const large = { size: 4 * MOST_CHARACTERS + 1 } as Blob;
  await expect(textInFile(large)).rejects.toThrow("too long");
});
