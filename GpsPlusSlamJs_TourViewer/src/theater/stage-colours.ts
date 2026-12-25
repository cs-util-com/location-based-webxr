/**
 * The colours of what is drawn on the stage besides the figures. The page
 * says them, as variables of its style sheet.
 *
 * Sidecar: `stage-colours.ts.md`.
 */

/** Colours as three.js reads them. */
export interface StageColours {
  /** The ring around the stage. */
  readonly stage: string;
  /** Where the person's own figure will stand. */
  readonly mark: string;
  /** Under a figure at hand where it has a pin, and where it has none. */
  readonly pin: string;
  readonly free: string;
  /** Under those who can be looked at. */
  readonly ask: string;
  readonly way: string;
  readonly acted: string;
}

/** Where nobody says any. */
export const PLAIN: StageColours = {
  ...{ stage: "white", mark: "white" },
  ...{ pin: "white", free: "white", ask: "white" },
  ...{ way: "white", acted: "white" },
};

/** Red, green and blue of a drawn point, 0 to 255 each. */
type Drawn = readonly number[];

/** What the browser draws for `colour`; `null` where it cannot draw. What is
 *  no colour is white. */
function drawnAs(colour: string): Drawn | null {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  if (!pen) return null;
  pen.fillStyle = "white";
  // Stays as it was when this is no colour.
  pen.fillStyle = colour;
  pen.fillRect(0, 0, 1, 1);
  return [...pen.getImageData(0, 0, 1, 1).data.slice(0, 3)];
}

const hexOf = (drawn: Drawn): string =>
  `#${drawn.map((part) => part.toString(16).padStart(2, "0")).join("")}`;

/** Those that `style` sets as `--theater-<name>`, in any way that CSS has to
 *  write a colour: three.js knows only the old ones, so each is drawn once. */
export function stageColoursOf(
  style: Pick<CSSStyleDeclaration, "getPropertyValue">,
  draw: (colour: string) => Drawn | null = drawnAs,
): StageColours {
  const colour = (name: keyof StageColours): string => {
    const written = style.getPropertyValue(`--theater-${name}`).trim();
    if (written === "") return PLAIN[name];
    const drawn = draw(written);
    return drawn === null ? written : hexOf(drawn);
  };
  return {
    ...{ stage: colour("stage"), mark: colour("mark") },
    ...{ pin: colour("pin"), free: colour("free"), ask: colour("ask") },
    ...{ way: colour("way"), acted: colour("acted") },
  };
}
