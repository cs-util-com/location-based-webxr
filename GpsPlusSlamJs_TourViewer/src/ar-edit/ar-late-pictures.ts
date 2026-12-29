/**
 * Small pictures of the tour's files in a list that scrolls: each is read
 * once its row comes into sight, one after the other, so a tour with many
 * large ones neither waits for them nor holds them all.
 *
 * @see ar-late-pictures.ts.md
 */
export interface LatePictures {
  /** Shows the picture at `path` in `box` once it is in sight; until then,
   *  and when it cannot be read, `box` keeps what it holds. */
  show(box: HTMLElement, path: string): void;
  /** The list goes: nothing more is read, and what was is let go. */
  letGo(): void;
}

/** Pictures for the rows of `scroller`, read by `read`. */
export function latePictures(
  scroller: HTMLElement,
  read: (path: string) => Promise<Blob>,
): LatePictures {
  const urls: string[] = [];
  const paths = new Map<Element, string>();
  let gone = false;
  let queue: Promise<void> = Promise.resolve();

  async function draw(box: Element, path: string): Promise<void> {
    if (gone) return;
    const blob = await read(path).catch(() => null);
    if (blob === null || gone) return;
    const url = URL.createObjectURL(blob);
    urls.push(url);
    const image = scroller.ownerDocument.createElement("img");
    image.alt = "";
    image.decoding = "async";
    image.src = url;
    box.replaceChildren(image);
  }
  const ask = (box: Element): void => {
    const path = paths.get(box);
    if (path === undefined) return;
    paths.delete(box);
    queue = queue.then(() => draw(box, path));
  };
  const watch =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver(
          (entries) => {
            for (const { target, isIntersecting } of entries) {
              if (isIntersecting) ask(target);
            }
          },
          { root: scroller },
        )
      : null;

  return {
    show(box, path) {
      paths.set(box, path);
      if (watch === null) ask(box);
      else watch.observe(box);
    },
    letGo() {
      gone = true;
      watch?.disconnect();
      for (const url of urls) URL.revokeObjectURL(url);
    },
  };
}
