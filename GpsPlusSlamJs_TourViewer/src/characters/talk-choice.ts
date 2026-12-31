/**
 * "How it talks": both ways beside each other, to choose one of them.
 *
 * @see talk-choice.ts.md
 */

import type { FrameCheck } from "./sheet-check.js";

/** `steady`: only the head moves. */
export type TalkChoice = "drawn" | "steady";

export interface TalkPictures {
  /** One canvas for each way. The page draws on them. */
  readonly canvases: Readonly<Record<TalkChoice, HTMLCanvasElement>>;
  /** Marks the one that is chosen. */
  show(choice: TalkChoice): void;
}

/** Why somebody chooses the steady body, or need not. */
export function talkWords({
  jitter,
  bodyDiff,
}: Pick<FrameCheck, "jitter" | "bodyDiff">): string {
  return jitter
    ? `The image AI drew each talking pose a little differently: ${Math.round(bodyDiff * 100)} in every 100 dots of the body change, so the body moves along while it talks.`
    : "Only the mouth changes between the talking poses, so both versions look almost the same.";
}

/** Fills `box`, also when it was filled before. */
export function createTalkChoice(
  box: HTMLElement,
  check: Pick<FrameCheck, "jitter" | "bodyDiff">,
  chosen: (choice: TalkChoice) => void,
): TalkPictures {
  const one = (value: TalkChoice, id: string, name: string, why: string) =>
    `<label class="choice"><input type="radio" name="style" value="${value}" /><canvas id="${id}" width="240" height="320"></canvas><b>${name}</b><span class="why">${why}</span></label>`;
  box.innerHTML = `<h3>How it talks</h3>
    <div class="choices" role="radiogroup" aria-label="How it talks">
      ${one("drawn", "pvDrawn", "As drawn", "Exactly the picture, like a hand-drawn cartoon.")}
      ${one("steady", "pvSteady", "Steady body", "Only the head moves. The body of pose 1 is kept.")}
    </div>
    <p class="small dim">${talkWords(check)}</p>`;
  const inputs = [...box.querySelectorAll<HTMLInputElement>("input")];
  for (const input of inputs) {
    input.addEventListener("change", () => chosen(input.value as TalkChoice));
  }
  return {
    canvases: {
      drawn: box.querySelector<HTMLCanvasElement>("#pvDrawn")!,
      steady: box.querySelector<HTMLCanvasElement>("#pvSteady")!,
    },
    show(choice) {
      for (const input of inputs) input.checked = input.value === choice;
    },
  };
}
