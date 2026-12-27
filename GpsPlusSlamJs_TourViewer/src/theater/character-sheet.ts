/**
 * The sheet of a character: ready voices to tap and sliders to change them,
 * and below them how its movement is corrected.
 * It draws what it is given, shows where a slider is dragged to, and hands a
 * change over once the finger lifts.
 *
 * Sidecar: `character-sheet.ts.md`.
 */

import { calledFirst } from "./actor-words";
import { onHold } from "./hold-area";
import type { MovementSettings } from "./movement-settings";
import { wordsOf, type SheetView } from "./sheet-view";
import {
  READY_VOICES,
  VOICE_RANGES,
  withPitch,
  withRough,
  withSize,
  type VoiceSettings,
  type VoiceWay,
} from "./voice/voice-settings";

interface SheetAsks {
  readonly sound: (voice: VoiceSettings) => void;
  readonly move: (movement: MovementSettings) => void;
  readonly way: (way: VoiceWay) => void;
  /** The voice as it was spoken is heard while `isHeld`. */
  readonly own: (isHeld: boolean) => void;
  readonly undo: () => void;
  readonly redo: () => void;
  readonly close: () => void;
}

interface CharacterSheet {
  /** `null` hides it. A slider under a finger stays where the finger is. */
  render(view: SheetView | null): void;
}

const WAYS: readonly VoiceWay[] = ["A", "B"];
type Key = "pitch" | "size" | "rough";
const SLIDERS: readonly {
  readonly key: Key;
  readonly label: string;
  readonly step: number;
  /** To the right is less: a bigger body has the smaller number. */
  readonly isTurned?: boolean;
  readonly change: (voice: VoiceSettings, value: number) => VoiceSettings;
}[] = [
  { key: "pitch", label: "Pitch", step: 0.5, change: withPitch },
  {
    ...{ key: "size", label: "Size", step: 0.5 },
    ...{ isTurned: true, change: withSize },
  },
  { key: "rough", label: "Rough", step: 0.05, change: withRough },
];

function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.append(...children);
  return element;
}

function button(
  text: string,
  className: string,
  run: () => void,
  label = text,
): HTMLButtonElement {
  const b = make("button", `btn btn--prose ${className}`.trimEnd(), text);
  b.type = "button";
  b.setAttribute("aria-label", label);
  b.addEventListener("click", run);
  return b;
}

interface Slider {
  /** `value` is never below its range or above. */
  show(value: number, words: string): void;
}

/** One line of the sheet: `moved` while a finger drags, `set` when it lifts;
 *  `left` when the browser takes the finger away. */
function sliderIn(
  root: HTMLElement,
  {
    label,
    min,
    max,
    step,
  }: Record<"min" | "max" | "step", number> & {
    readonly label: string;
  },
  on: {
    readonly moved: (value: number) => void;
    readonly set: (value: number) => void;
    readonly left: () => void;
  },
): Slider {
  const input = make("input", "slider");
  input.type = "range";
  Object.assign(input, { min: `${min}`, max: `${max}`, step: `${step}` });
  const words = make("span", "words");
  root.append(make("label", "row", make("span", "", label), input, words));
  input.addEventListener("input", () => on.moved(input.valueAsNumber));
  input.addEventListener("change", () => on.set(input.valueAsNumber));
  input.addEventListener("pointercancel", on.left);
  return {
    show(value, text) {
      if (input.valueAsNumber !== value) input.value = String(value);
      if (words.textContent === text) return;
      words.textContent = text;
      input.setAttribute("aria-valuetext", text);
    },
  };
}

export function createCharacterSheet(
  root: HTMLElement,
  asks: SheetAsks,
): CharacterSheet {
  let view: SheetView | null = null;
  /** The ready voice that the row was moved to. */
  let shownId: string | null = null;
  /** What a finger has made of the voice so far. */
  let tried: VoiceSettings | null = null;
  /** How smooth it has made the movement. */
  let triedSmooth: number | null = null;

  const name = make("b", "");
  const making = make("span", "making", "Changing the voice");
  making.setAttribute("role", "status");
  const trouble = make("p", "bad");
  trouble.setAttribute("role", "alert");
  const undo = button("↶", "btn--icon btn--glyph", asks.undo, "Undo");
  const redo = button("↷", "btn--icon btn--glyph", asks.redo, "Redo");
  const top = make(
    "header",
    "",
    make("div", "who", name, making),
    ...[undo, redo, button("Done", "btn--accent", asks.close)],
  );

  const ready = READY_VOICES.map(({ id, name: called, settings }) => ({
    id,
    chip: button(called, "", () => asks.sound(settings)),
  }));
  const chips = make("div", "chips", ...ready.map(({ chip }) => chip));

  const lines = make("div", "lines");
  const sliders = SLIDERS.map(({ key, label, step, isTurned, change }) => {
    const { min, max } = VOICE_RANGES[key];
    const range = isTurned ? { min: -max, max: -min } : { min, max };
    const by = (value: number): VoiceSettings =>
      change(view!.voice, isTurned ? -value : value);
    const slider = sliderIn(
      lines,
      { label, step, ...range },
      {
        moved(value) {
          tried = by(value);
          drawVoice();
        },
        set(value) {
          tried = null;
          asks.sound(by(value));
          drawVoice();
        },
        left() {
          tried = null;
          drawVoice();
        },
      },
    );
    return { key, isTurned, slider };
  });

  const ways = WAYS.map((way) => ({
    way,
    chip: button(way, "", () => asks.way(way), `Way ${way}`),
  }));
  const wayRow = make(
    "div",
    "ways",
    make("span", "", "Way to change the voice"),
    ...ways.map(({ chip }) => chip),
  );
  wayRow.setAttribute("role", "group");
  wayRow.setAttribute("aria-label", "Way to change the voice");
  lines.append(wayRow);

  const drawSmooth = (): void => {
    const value = triedSmooth ?? view!.movement.smooth;
    smooth.show(value, wordsOf("smooth", value));
  };
  const smooth = sliderIn(
    lines,
    { label: "Smoothness", min: 0, max: 1, step: 0.05 },
    {
      moved(value) {
        triedSmooth = value;
        drawSmooth();
      },
      set(value) {
        triedSmooth = null;
        asks.move({ ...view!.movement, smooth: value });
        drawSmooth();
      },
      left() {
        triedSmooth = null;
        drawSmooth();
      },
    },
  );
  const upright = make("input", "");
  upright.type = "checkbox";
  upright.setAttribute("role", "switch");
  upright.addEventListener("change", () =>
    asks.move({ ...view!.movement, upright: upright.checked }),
  );
  const held = make("label", "switch prose", "Hold upright");
  held.prepend(upright, make("span", "switch-track"));

  const own = button("Hold to hear your own voice", "own", () => undefined);
  onHold(
    own,
    () => asks.own(true),
    () => asks.own(false),
  );
  const last = make("div", "last", held, own);
  const settings = make("div", "settings", chips, lines, last);
  root.replaceChildren(trouble, top, settings);

  function drawVoice(): void {
    const voice = tried ?? view!.voice;
    for (const { key, isTurned, slider } of sliders) {
      const value = voice[key];
      // Never -0, which reads as another number.
      slider.show(isTurned ? 0 - value : value, wordsOf(key, value));
    }
  }

  /** Brings the chosen one to the middle of the row, but does not take the row
   *  from a finger that swipes it. */
  function showReady(before: string | null, id: string | null): void {
    shownId = id;
    const chip = ready.find((r) => r.id === id)?.chip;
    if (chip === undefined || before === id) return;
    const middle = chip.offsetLeft + chip.offsetWidth / 2 - chips.offsetLeft;
    chips.scrollLeft = middle - chips.clientWidth / 2;
  }

  return {
    render(next) {
      root.hidden = next === null;
      const isAnother = next?.name !== view?.name;
      view = next;
      if (next === null || isAnother) {
        tried = triedSmooth = null;
        settings.scrollTop = 0;
      }
      if (next === null) return;
      name.textContent = calledFirst(next.name);
      making.hidden = !next.isMaking;
      trouble.hidden = next.trouble === "";
      if (trouble.textContent !== next.trouble) {
        trouble.textContent = next.trouble;
      }
      undo.disabled = !next.canUndo;
      redo.disabled = !next.canRedo;
      own.disabled = !next.canCompare;
      for (const { id, chip } of ready) {
        chip.setAttribute("aria-pressed", String(id === next.readyId));
      }
      for (const { way, chip } of ways) {
        chip.setAttribute("aria-pressed", String(way === next.way));
      }
      upright.checked = next.movement.upright;
      drawVoice();
      drawSmooth();
      showReady(isAnother ? null : shownId, next.readyId);
    },
  };
}
