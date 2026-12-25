/**
 * A button of the page as a value: what it says, whether it works, and
 * whether it can be tapped. And the one that is needed in AR and outside.
 *
 * Sidecar: `page-button.ts.md`.
 */

import type { PageRootState } from "./page-slice";

export interface StartButton {
  readonly label: string;
  readonly isBusy: boolean;
  readonly isDisabled: boolean;
}

/** What is not on the disk, and the way to write it. */
export interface Trouble {
  readonly text: string;
  readonly again: StartButton;
}

/** Its button that starts `kind`, and says so while it runs. */
export function startButton(
  { page }: PageRootState,
  kind: NonNullable<PageRootState["page"]["busy"]> | null,
  [label, doing]: readonly [label: string, doing: string],
  isUsable = page.scene.is === "open",
): StartButton {
  const isBusy = kind !== null && page.busy === kind;
  return {
    label: isBusy ? doing : label,
    isBusy,
    isDisabled: page.busy !== null || page.goingTo !== null || !isUsable,
  };
}

/** `null` while everything is on the disk. */
export const troubleOf = (s: PageRootState): Trouble | null =>
  s.page.trouble === null
    ? null
    : {
        text: s.page.trouble,
        again: startButton(s, "writes", ["Write it again", "Writing"]),
      };
