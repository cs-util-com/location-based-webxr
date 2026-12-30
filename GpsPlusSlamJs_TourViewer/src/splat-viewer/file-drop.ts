/**
 * A file dropped anywhere on the page.
 *
 * @see file-drop.ts.md
 */

const carriesFile = (event: DragEvent): boolean =>
  [...(event.dataTransfer?.types ?? [])].includes("Files");

export interface FileDropDeps {
  readonly win: Window;
  /** A file is held over the page, or no longer. */
  readonly over: (over: boolean) => void;
  readonly file: (file: File) => void;
  /** Ends the listening. */
  readonly signal: AbortSignal;
}

export function attachFileDrop({
  win,
  over,
  file: take,
  signal,
}: FileDropDeps): void {
  let depth = 0;
  win.addEventListener(
    "dragenter",
    (event) => {
      if (!carriesFile(event)) return;
      depth++;
      over(true);
    },
    { signal },
  );
  win.addEventListener(
    "dragleave",
    (event) => {
      if (carriesFile(event) && --depth <= 0) over(false);
    },
    { signal },
  );
  win.addEventListener("dragover", (e) => e.preventDefault(), { signal });
  win.addEventListener(
    "drop",
    (event) => {
      event.preventDefault();
      depth = 0;
      over(false);
      const file = event.dataTransfer?.files[0];
      if (file !== undefined) take(file);
    },
    { signal },
  );
}
