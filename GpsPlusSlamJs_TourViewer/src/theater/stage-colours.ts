/**
 * The colours of what is drawn on the stage besides the figures. The page
 * says them, as variables of its style sheet.
 *
 * Sidecar: `stage-colours.ts.md`.
 */

/** Colours as CSS writes them. */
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

/** Those that `style` sets as `--theater-<name>`. */
export function stageColoursOf(
  style: Pick<CSSStyleDeclaration, "getPropertyValue">,
): StageColours {
  const colour = (name: keyof StageColours): string =>
    style.getPropertyValue(`--theater-${name}`).trim() || PLAIN[name];
  return {
    ...{ stage: colour("stage"), mark: colour("mark") },
    ...{ pin: colour("pin"), free: colour("free"), ask: colour("ask") },
    ...{ way: colour("way"), acted: colour("acted") },
  };
}
