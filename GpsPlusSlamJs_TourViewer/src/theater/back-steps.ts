/**
 * The back gesture of a phone closes the layer on top: each layer of the page
 * is an entry in the browser's history.
 *
 * Sidecar: `back-steps.ts.md`.
 */

type Page = Pick<Window, "addEventListener"> & {
  readonly history: Pick<History, "state" | "pushState" | "go">;
};

export interface BackSteps {
  /** So many layers are open now. */
  follow(open: number): void;
}

const KEY = "theaterLayer";

/** The layer an entry of the history was made for; 0 for any other entry. */
function layerOf(state: unknown): number {
  const layer = (state as Partial<Record<string, unknown>> | null)?.[KEY];
  return typeof layer === "number" ? layer : 0;
}

/** `back` closes one layer; when it does not, that one keeps its entry. */
export function createBackSteps(
  page: Page,
  back: () => void,
  signal: AbortSignal,
): BackSteps {
  const { history } = page;
  let open = 0;
  /** Where the browser is. After a reload that can be within the layers of the
   *  page before. */
  let at = layerOf(history.state);
  /** The browser is on its way and has not said where it is. */
  let isGoing = false;
  /** Layers are being closed, of which the page tells step by step. */
  let isClosing = false;

  function settle(): void {
    if (isGoing || isClosing) return;
    while (at < open) {
      at += 1;
      history.pushState({ [KEY]: at }, "");
    }
    if (at === open) return;
    isGoing = true;
    history.go(open - at);
  }

  page.addEventListener(
    "popstate",
    (event) => {
      const wasGoing = isGoing;
      isGoing = false;
      at = layerOf(event.state);
      isClosing = true;
      try {
        for (let n = open - at; !wasGoing && n > 0; n--) back();
      } finally {
        isClosing = false;
      }
      settle();
    },
    { signal },
  );
  settle();

  return {
    follow(now) {
      open = now;
      settle();
    },
  };
}
