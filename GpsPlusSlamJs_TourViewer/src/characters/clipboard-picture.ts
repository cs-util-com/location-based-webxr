/**
 * A picture that a person copied somewhere else: read from the clipboard, or
 * out of a paste.
 *
 * @see clipboard-picture.ts.md
 */

/** The copied picture. Rejects, with words to show, when there is none or the
 *  browser does not hand it over. Asks for permission, and needs HTTPS. */
export async function pictureInClipboard(): Promise<Blob> {
  const { clipboard } = navigator as Partial<Navigator>;
  if (typeof clipboard?.read !== "function") {
    throw new Error(
      "This browser cannot hand a copied picture to the page. Save the picture and choose it instead.",
    );
  }
  let picture: Blob | undefined;
  try {
    for (const item of await clipboard.read()) {
      const type = item.types.find((t) => t.startsWith("image/"));
      if (type === undefined) continue;
      picture = await item.getType(type);
      break;
    }
  } catch (cause) {
    const isRefused =
      cause instanceof DOMException && cause.name === "NotAllowedError";
    throw new Error(
      isRefused
        ? "This page was not allowed to read the clipboard. Allow it when the browser asks, or choose the picture instead."
        : "The clipboard could not be read. Save the picture and choose it instead.",
      { cause },
    );
  }
  if (picture === undefined) {
    throw new Error(
      "The clipboard holds no picture. In your image AI, copy the picture itself, then tap Paste picture again.",
    );
  }
  return picture;
}

/** The picture of a paste (Ctrl+V); `null` for anything else, and
 *  `"for a field"` when it goes into a text. */
export function pictureInPaste(
  event: ClipboardEvent,
): File | "for a field" | null {
  const { target, clipboardData } = event;
  if (target instanceof Element && target.closest("textarea, input")) {
    return "for a field";
  }
  const files = Array.from(clipboardData?.files ?? []);
  return files.find(({ type }) => type.startsWith("image/")) ?? null;
}

/** Said to a paste without a picture. */
export const PASTED_TEXT =
  "That was text, not a picture. Copy the picture itself, then paste again.";
