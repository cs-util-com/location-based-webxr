/**
 * "Adjust the cut": its sliders, what they say, and the words for what became
 * of a new cut. The page makes the cut itself.
 *
 * @see cut-controls.ts.md
 */

import {
  CUT_CHOICE_DEFAULTS,
  CUT_SLIDERS,
  type CutChoice,
  type CutSliderKey,
} from "./cut-settings.js";

/** What is said of a new cut under the sliders. */
export interface CutLine {
  readonly is: "ok" | "bad" | "busy";
  readonly text: string;
}
export const NO_LINE: CutLine = { is: "ok", text: "" };
export const CUTTING: CutLine = { is: "busy", text: "Cutting again..." };

export interface CutControls {
  /** Puts the settings into the sliders. */
  show(cut: CutChoice): void;
  readonly tell: (line: CutLine) => void;
}

interface Slider {
  readonly key: CutSliderKey;
  readonly id: string;
  readonly label: string;
  readonly hint: string;
}
const SLIDERS: Readonly<Record<CutSliderKey, Slider>> = {
  whiteTol: {
    ...{ key: "whiteTol", id: "rTol", label: "Background tolerance" },
    hint: "How far a dot may be from the background colour and still be cut away.",
  },
  shadowFloor: {
    ...{
      key: "shadowFloor",
      id: "rFloor",
      label: "How light a shadow must be",
    },
    hint: "Lower takes darker grey shadows away too.",
  },
  islandMin: {
    ...{ key: "islandMin", id: "rSpeck", label: "Clean small specks" },
    hint: "Loose bits smaller than this are removed.",
  },
  edgeSoft: {
    ...{ key: "edgeSoft", id: "rEdge", label: "Edge softness" },
    hint: "Higher gives a softer outline.",
  },
};

const valueWords = (key: CutSliderKey, value: number): string => {
  if (key !== "islandMin") return String(value);
  return value > 0 ? `up to ${value} dots` : "off";
};

const sliderHtml = ({ key, id, label, hint }: Slider): string => {
  const { min, max, step } = CUT_SLIDERS[key];
  return `<label class="rng"><span class="lbl">${label} <output></output></span><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" /><span class="hint">${hint}</span></label>`;
};

/** Fills `box`. `changed` gets all settings after each move of one. */
export function createCutControls(
  box: HTMLElement,
  changed: (cut: CutChoice) => void,
): CutControls {
  const { whiteTol, shadowFloor, islandMin, edgeSoft } = SLIDERS;
  box.innerHTML = [
    sliderHtml(whiteTol),
    '<label class="check-line"><input type="checkbox" id="cShadow" /> Remove a ground shadow</label>',
    ...[shadowFloor, islandMin, edgeSoft].map(sliderHtml),
    '<p class="cut-status" id="cutStatus" aria-live="polite"></p>',
    '<div><button class="btn small" id="cutReset" type="button">Back to the usual settings</button></div>',
  ].join("");
  const all = Object.values(SLIDERS).map(({ key, id }) => {
    const input = box.querySelector<HTMLInputElement>(`#${id}`)!;
    const row = input.closest("label")!;
    return { key, input, row, output: row.querySelector("output")! };
  });
  const shadow = box.querySelector<HTMLInputElement>("#cShadow")!;
  const status = box.querySelector<HTMLElement>("#cutStatus")!;

  function show(cut: CutChoice): void {
    for (const { key, input, row, output } of all) {
      input.value = String(cut[key]);
      output.textContent = valueWords(key, cut[key]);
      if (key !== "shadowFloor") continue;
      input.disabled = !cut.shadowOn;
      row.classList.toggle("off", !cut.shadowOn);
    }
    shadow.checked = cut.shadowOn;
  }
  function read(): void {
    const values = all.map(({ key, input }) => [key, Number(input.value)]);
    const sliders = Object.fromEntries(values) as Record<CutSliderKey, number>;
    const cut = { ...sliders, shadowOn: shadow.checked };
    show(cut);
    changed(cut);
  }
  for (const { input } of all) input.addEventListener("input", read);
  shadow.addEventListener("change", read);
  box.querySelector("#cutReset")!.addEventListener("click", () => {
    show(CUT_CHOICE_DEFAULTS);
    changed({ ...CUT_CHOICE_DEFAULTS });
  });

  return {
    show,
    tell({ is, text }) {
      status.className = `cut-status ${is}`;
      if (status.textContent !== text) status.textContent = text;
    },
  };
}

/** After a new cut that cleaned `specks` away. */
export function cutDone({ islandMin }: CutChoice, specks: number): CutLine {
  const cleaned = `${specks} small speck${specks === 1 ? "" : "s"} cleaned away`;
  const news = specks > 0 ? cleaned : "No small specks found";
  return {
    is: "ok",
    text: `Updated. ${islandMin > 0 ? news : "Cleaning small specks is off"}.`,
  };
}

/** The settings do not cut the picture; `e` says why. */
export const cutRefused = (e: unknown): CutLine => ({
  is: "bad",
  text: `With these settings the picture cannot be cut: ${e instanceof Error ? e.message : "it did not work."} The last good cut is still shown.`,
});
