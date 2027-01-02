/**
 * OsmDemo's light dialog: tunes the lighting live, reads the lit-surface
 * brightness and the heat-grid margin, and copies the result to paste back.
 * A DOM panel with its dependencies passed in, so it is tested without WebGL.
 *
 * TWO SETS OF SETTINGS. The HELD ones are the scheme's light plus what the
 * viewer set: they are applied, linked and reset. The SHOWN ones are what the
 * view draws of them (`LightDialogDeps.drawn`), which at a low sun can be
 * another light; a field the viewer set is shown as set.
 *
 * @see light-dialog.ts.md
 */

import { veilLightnessBounds } from "./haze-veil.js";
import {
  DEFAULT_LIGHT_SETTINGS,
  LIGHT_SETTING_RANGES,
  rebaseLightSettings,
  skyBalanceOf,
  veilOf,
  type LightSettings,
} from "./light-settings.js";

/**
 * Why the veil is drawn at another lightness than the slider's: above its
 * colour's run, below it, or inside it but off the 0.1 grid the run is
 * checked on (`clampHazeVeil`). Only called for a held veil, whose colour
 * has bounds.
 */
function heldBecause(s: LightSettings): string {
  const { min, max } = veilLightnessBounds(s.hazeVeilTintA, s.hazeVeilTint)!;
  if (s.hazeVeilLightness > max) {
    return "brighter, this colour would pass the tone curve's knee or leave the screen's colours.";
  }
  if (s.hazeVeilLightness < min) {
    return "darker, this colour is outside the screen's colours.";
  }
  return "the nearest lightness the screen shows exactly in this colour.";
}

/** The heat grid must add at least this much mean chroma (DEC-R4-5). */
export const HEAT_GRID_MARGIN_BOUND = 5;

/** The sliders' labels, in the order they are shown. */
const LABELS: { readonly [K in keyof LightSettings]: string } = {
  gainMax: "Sunlit buildings and roads (gain at a high sun)",
  gainFromDeg: "Gain starts at sun elevation (°)",
  gainFullDeg: "Gain full at sun elevation (°)",
  buildingSkyLight: "Sky light on buildings",
  exposureEv: "Overall exposure (EV)",
  exposureAdaptation: "Auto-exposure strength (mostly dawn and dusk darkness)",
  hazeVisibilityKm: "Haze: visibility (km, lower is hazier)",
  hazeStartRatio: "Haze: fade starts at (share of the draw distance)",
  hazeVeilLightness:
    "Haze: veil lightness (L* on screen, 0 = the sky's colour)",
  hazeVeilTint:
    "Haze: veil blue-yellow (b* on screen, below 0 bluer, above 0 yellower)",
  hazeVeilTintA:
    "Haze: veil green-red (a* on screen, below 0 greener, above 0 redder)",
  hazeVeilRiseDeg: "Haze: veil up the sky (° above the horizon, 0 = none)",
  skyBalanceA:
    "Sky colour green-red (a* cast on the sky and its light, 0 = the model's)",
  skyBalanceB:
    "Sky colour blue-yellow (b* cast on the sky and its light, below 0 bluer)",
};

/**
 * The values applied when the slider is released, not while it is dragged:
 * a new haze visibility rebuilds the sky's tables, and a new sky balance
 * re-bakes the environment (six cube faces and a PMREM pass) at once, which
 * a drag would do at every input event, several a frame. Their readout
 * still follows the thumb.
 */
const APPLIED_ON_RELEASE: ReadonlySet<keyof LightSettings> = new Set([
  "hazeVisibilityKm",
  "skyBalanceA",
  "skyBalanceB",
]);

/** One measurement of the view as it stands. */
interface LightReadout {
  readonly litLuma: number;
  /** The chroma the heat grid adds; `null` when no grid is drawn. */
  readonly margin: number | null;
  /** What the margin was measured in (the ground mode's label). */
  readonly view: string;
}

export interface LightDialogDeps {
  /** Where the panel is added (the 3D view's container). */
  readonly parent: HTMLElement;
  /** The button that opens it: told whether it is expanded, and focused again on close. */
  readonly opener?: HTMLElement;
  readonly initial: LightSettings;
  /**
   * What Reset returns to: the colour scheme's light (`lightDefaultsFor`),
   * the shipped look when left out. `setDefaults` moves it later.
   */
  readonly defaults?: LightSettings;
  /**
   * The fields the page's link stated (`parseLightLink`): a scheme switch
   * keeps them, even where a value equals the scheme's default.
   */
  readonly stated?: ReadonlySet<keyof LightSettings>;
  /**
   * What the view draws for the held settings: shown for every field the
   * viewer did not set. The held settings when left out. Not called while
   * the dialog is created.
   */
  readonly drawn?: (settings: LightSettings) => LightSettings;
  /** Applies a setting live (the view, the URL). */
  readonly onChange: (settings: LightSettings) => void;
  /**
   * Renders and measures the view as it stands; the margin's second render
   * only when `withMargin`. May throw (no GL, a grid still building).
   */
  readonly measure: (withMargin: boolean) => LightReadout;
  /** The Copy text for the current settings. */
  readonly copyText: (settings: LightSettings) => string;
  readonly writeClipboard: (text: string) => Promise<void>;
  /** The page's error channel, for a failed copy. */
  readonly showError: (message: string) => void;
  /** Runs `callback` once the in-progress state has painted. */
  readonly nextFrame?: (callback: () => void) => void;
  /**
   * The ambient occlusion switch, when the page offers one. Not a light
   * setting: Copy, Reset and the light link never carry it.
   */
  readonly ambientOcclusion?: {
    readonly initial: boolean;
    readonly onChange: (on: boolean) => void;
  };
  /** The noon look's switch, when the page offers one; as the one above. */
  readonly noonLook?: {
    readonly initial: boolean;
    readonly onChange: (on: boolean) => void;
  };
  /**
   * The building shadows switch, when the page offers one. Not a light
   * setting either. `onChange` switches them and resolves once the view
   * drew with the new programs, or rejects when they did not link (the view
   * is then back as it was). `available` false: the device's tier is off,
   * and the switch is shown disabled with the reason.
   */
  readonly buildingShadows?: {
    readonly initial: boolean;
    readonly available: boolean;
    readonly onChange: (on: boolean) => Promise<void>;
  };
}

export interface LightDialog {
  readonly open: boolean;
  toggle(): void;
  close(): void;
  /** Re-reads the brightness when open (the page calls it on a sun move). */
  refresh(): void;
  /**
   * Repaints the sliders with what the view draws now (the page calls it
   * when its light changed). Leaves a thumb being dragged alone.
   */
  showDrawn(): void;
  readonly settings: LightSettings;
  /** The defaults Reset returns to and the light link is written against. */
  readonly defaults: LightSettings;
  /**
   * The fields the viewer set (by the link or a slider), a fresh copy; the
   * time-of-day blend keeps these and lets the others follow each look.
   */
  readonly touched: ReadonlySet<keyof LightSettings>;
  /**
   * Moves onto new defaults (the page calls it on a colour scheme switch):
   * a value still at the old default takes the new one, a value the viewer
   * set keeps it (`rebaseLightSettings`), and the result is applied.
   */
  setDefaults(next: LightSettings): void;
  dispose(): void;
}

const formatLuma = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : "n/a");

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * A frame, then a task: an animation-frame callback runs BEFORE that frame's
 * paint, so synchronous work inside it would hide the in-progress state it
 * follows.
 */
const afterPaint = (callback: () => void) => {
  requestAnimationFrame(() => setTimeout(callback, 0));
};

/**
 * The building shadows switch and its note. The recompile can take long on
 * a phone: the in-progress state paints first, the switch stays disabled
 * until the view drew with the new programs, and a failure puts it back and
 * says why. `settled` runs after either. No elements without a config.
 */
function shadowsSwitch(
  config: LightDialogDeps["buildingShadows"],
  nextFrame: (callback: () => void) => void,
  showError: (message: string) => void,
  settled: () => void,
): HTMLElement[] {
  if (config === undefined) return [];
  const label = document.createElement("label");
  label.className = "light-row";
  const box = document.createElement("input");
  box.type = "checkbox";
  box.id = "light-shadows";
  // Unavailable is never shown on: the view draws no shadow there.
  box.checked = config.initial && config.available;
  box.disabled = !config.available;
  const text = document.createElement("span");
  text.textContent = "Building shadows";
  label.append(box, text);
  const note = document.createElement("p");
  note.id = "light-shadows-note";
  note.className = "light-note";
  note.setAttribute("aria-live", "polite");
  note.hidden = config.available;
  note.textContent = "Not available on this device";
  box.addEventListener("change", () => {
    const wanted = box.checked;
    box.disabled = true;
    note.textContent = "Compiling shaders…";
    note.hidden = false;
    nextFrame(() => {
      // Called at once; a throw before any promise exists still reverts.
      new Promise<void>((resolve) => resolve(config.onChange(wanted)))
        .then(
          () => {
            box.checked = wanted;
          },
          (error: unknown) => {
            box.checked = !wanted;
            showError(
              `Could not switch the building shadows: ${messageOf(error)}`,
            );
          },
        )
        .finally(() => {
          box.disabled = false;
          note.hidden = true;
          settled();
        });
    });
  });
  return [label, note];
}

/** Builds the (hidden) panel and returns its handle. */
export function createLightDialog(deps: LightDialogDeps): LightDialog {
  const nextFrame = deps.nextFrame ?? afterPaint;
  let settings = deps.initial;
  let defaults = deps.defaults ?? DEFAULT_LIGHT_SETTINGS;
  // The fields the viewer set (by the link or a slider), so a scheme switch
  // keeps them even where a value equals the next scheme's default; Reset
  // clears it. A link's value equal to the default is known only by its key.
  const touched = new Set<keyof LightSettings>([
    ...(deps.stated ?? []),
    ...(Object.keys(settings) as (keyof LightSettings)[]).filter(
      (f) => settings[f] !== defaults[f],
    ),
  ]);

  const panel = document.createElement("section");
  panel.id = "light-dialog";
  panel.className = "plate prose";
  panel.hidden = true;
  panel.setAttribute("aria-label", "Light settings");
  // THE BACK ARROW: the dialog stacks over the settings drawer it is opened
  // from, and going back closes it and leaves the drawer as it was.
  const head = document.createElement("div");
  head.className = "light-head";
  const back = document.createElement("button");
  back.type = "button";
  back.id = "light-back";
  back.className = "light-back";
  back.setAttribute("aria-label", "Back to settings");
  back.textContent = "‹";
  const heading = document.createElement("h2");
  heading.textContent = "Light";
  head.append(back, heading);
  panel.append(head);

  // Says when the veil's lightness is held for its colour (`veilOf`), so a
  // slider never silently draws a colour other than the one it names.
  const veilNote = document.createElement("p");
  veilNote.id = "light-veil-note";
  veilNote.className = "light-note";
  veilNote.hidden = true;
  veilNote.setAttribute("aria-live", "polite");

  // Says when the sky balance's cast leaves the screen's colours and a
  // channel is clipped to 0 (in the sliders' cool corner, the red), for the
  // same reason as the veil's note.
  const skyNote = document.createElement("p");
  skyNote.id = "light-sky-note";
  skyNote.className = "light-note";
  skyNote.hidden = true;
  skyNote.setAttribute("aria-live", "polite");
  skyNote.textContent =
    "Sky colour shown less cool than named: this cast is outside the screen's colours, so its red is dropped.";

  const inputs = new Map<keyof LightSettings, HTMLInputElement>();
  const values = new Map<keyof LightSettings, HTMLOutputElement>();
  for (const field of Object.keys(LABELS) as (keyof LightSettings)[]) {
    const range = LIGHT_SETTING_RANGES[field];
    const label = document.createElement("label");
    label.className = "light-row";
    const text = document.createElement("span");
    text.textContent = LABELS[field];
    const input = document.createElement("input");
    input.type = "range";
    input.id = `light-${field}`;
    input.min = String(range.min);
    input.max = String(range.max);
    input.step = String(range.step);
    const value = document.createElement("output");
    value.htmlFor.add(input.id);
    label.append(text, input, value);
    panel.append(label);
    inputs.set(field, input);
    values.set(field, value);
    if (field === "hazeVeilTintA") panel.append(veilNote);
    if (field === "skyBalanceB") panel.append(skyNote);
  }

  const addBox = (
    id: string,
    name: string,
    initial: boolean | undefined,
  ): HTMLInputElement | undefined => {
    if (initial === undefined) return undefined;
    const label = document.createElement("label");
    label.className = "light-row";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.id = id;
    box.checked = initial;
    const text = document.createElement("span");
    text.textContent = name;
    label.append(box, text);
    panel.append(label);
    return box;
  };
  const aoBox = addBox(
    "light-ao",
    "Ambient occlusion",
    deps.ambientOcclusion?.initial,
  );
  const noonBox = addBox(
    "light-noon",
    "Calm midday light",
    deps.noonLook?.initial,
  );

  const readout = document.createElement("p");
  readout.id = "light-readout";
  readout.setAttribute("aria-live", "polite");
  const buttons = document.createElement("div");
  buttons.className = "light-buttons";
  const button = (id: string, text: string) => {
    const b = document.createElement("button");
    b.type = "button";
    b.id = id;
    b.className = "btn";
    b.textContent = text;
    buttons.append(b);
    return b;
  };
  const check = button("light-check", "Check heat grid");
  const copy = button("light-copy", "Copy");
  const reset = button("light-reset", "Reset");
  const closeButton = button("light-close", "Close");
  panel.append(readout, buttons);
  deps.parent.append(panel);

  /** The thumbs as last painted: one that differs holds a drag's value. */
  const painted = new Map<keyof LightSettings, string>();
  /** The slider a pointer holds down, wherever its thumb stands. */
  let pressed: keyof LightSettings | undefined;
  /** Whether that press is a touch, which ends with its own event. */
  let pressIsTouch = false;
  const paint = (field: keyof LightSettings, text: string) => {
    const input = inputs.get(field)!;
    input.value = text;
    values.get(field)!.value = text;
    painted.set(field, input.value);
  };
  const show = (
    drawn: LightSettings,
    { keepDragged = false }: { readonly keepDragged?: boolean } = {},
  ) => {
    const s = { ...drawn };
    for (const [field, input] of inputs) {
      if (touched.has(field)) s[field] = settings[field];
      const dragged = field === pressed || input.value !== painted.get(field);
      if (keepDragged && dragged) continue;
      // A drawn value can lie anywhere between two steps.
      const value = touched.has(field) ? s[field] : Number(s[field].toFixed(2));
      paint(field, String(value));
    }
    const veil = veilOf(s)?.lightness;
    veilNote.hidden = veil === undefined || veil === s.hazeVeilLightness;
    if (veil !== undefined && veil !== s.hazeVeilLightness) {
      veilNote.textContent = `Veil shown at L* ${veil}: ${heldBecause(s)}`;
    }
    skyNote.hidden = !(skyBalanceOf(s)?.some((c) => c === 0) ?? false);
  };
  const drawnNow = () => deps.drawn?.(settings) ?? settings;
  const showDrawn = () => {
    // Nobody sees a closed panel, and opening it paints the light drawn then.
    if (!panel.hidden) show(drawnNow(), { keepDragged: true });
  };
  // On the window: a drag may end outside the slider. A moved thumb still
  // differs from its painted place here, so it waits for its `change`.
  const release = () => {
    window.removeEventListener("pointerup", release);
    window.removeEventListener("pointercancel", cancelled);
    pressed = undefined;
    showDrawn();
  };
  // A touch that became a scroll is not over yet: the page's scroll guard
  // writes the old value back once more when the touch ends, over whatever a
  // repaint put there. The press ends with the touch then.
  const cancelled = () => {
    if (!pressIsTouch) release();
  };
  const failed = (error: unknown) => `Could not measure: ${messageOf(error)}`;
  const brightness = () => {
    try {
      const { litLuma } = deps.measure(false);
      readout.textContent = `Lit surfaces ${formatLuma(litLuma)}`;
    } catch (error) {
      readout.textContent = failed(error);
    }
  };
  const apply = (next: LightSettings) => {
    settings = next;
    show(drawnNow());
    // "Copied" was said of the settings before this change.
    copy.textContent = "Copy";
    deps.onChange(settings);
  };

  const applyField = (field: keyof LightSettings, input: HTMLInputElement) => {
    let next: LightSettings = { ...settings, [field]: Number(input.value) };
    // The ramp must rise: a start dragged past the end moves the end.
    if (!(next.gainFullDeg > next.gainFromDeg)) {
      next =
        field === "gainFromDeg"
          ? { ...next, gainFullDeg: next.gainFromDeg + 1 }
          : { ...next, gainFromDeg: next.gainFullDeg - 1 };
    }
    for (const f of Object.keys(next) as (keyof LightSettings)[]) {
      if (f === field || next[f] !== settings[f]) touched.add(f);
    }
    apply(next);
  };
  for (const [field, input] of inputs) {
    const onRelease = APPLIED_ON_RELEASE.has(field);
    input.addEventListener("pointerdown", () => {
      pressed = field;
      pressIsTouch = false; // its `touchstart` follows
      window.addEventListener("pointerup", release);
      window.addEventListener("pointercancel", cancelled);
    });
    input.addEventListener(
      "touchstart",
      () => {
        pressIsTouch = true;
      },
      { passive: true },
    );
    for (const end of ["touchend", "touchcancel"]) {
      input.addEventListener(end, () => {
        if (field === pressed) release();
      });
    }
    input.addEventListener("input", () => {
      if (onRelease) values.get(field)!.value = input.value;
      else applyField(field, input);
    });
    // The brightness on release, not on every drag event: each reading is a
    // full-frame readback.
    input.addEventListener("change", () => {
      if (onRelease) applyField(field, input);
      brightness();
    });
  }

  // Applied at once (the view redraws one frame); the brightness it now
  // gives is read back while the panel is open.
  aoBox?.addEventListener("change", () => {
    deps.ambientOcclusion?.onChange(aoBox.checked);
    if (!panel.hidden) brightness();
  });
  noonBox?.addEventListener("change", () => {
    deps.noonLook?.onChange(noonBox.checked);
    if (!panel.hidden) brightness();
  });

  readout.before(
    ...shadowsSwitch(deps.buildingShadows, nextFrame, deps.showError, () => {
      if (!panel.hidden) brightness();
    }),
  );

  reset.addEventListener("click", () => {
    touched.clear();
    apply(defaults);
    brightness();
  });

  check.addEventListener("click", () => {
    check.disabled = true;
    check.textContent = "Measuring…";
    nextFrame(() => {
      try {
        const { litLuma, margin, view } = deps.measure(true);
        readout.textContent =
          margin === null
            ? `Lit surfaces ${formatLuma(litLuma)}. Turn on the heat grid (Cells) to check it.`
            : `Lit surfaces ${formatLuma(litLuma)}. Heat grid adds ${margin.toFixed(2)} ` +
              `(bound ${HEAT_GRID_MARGIN_BOUND}, at this view in ${view}): ` +
              (margin >= HEAT_GRID_MARGIN_BOUND ? "ok" : "below the bound");
      } catch (error) {
        readout.textContent = failed(error);
      } finally {
        check.disabled = false;
        check.textContent = "Check heat grid";
      }
    });
  });

  copy.addEventListener("click", () => {
    copy.disabled = true;
    copy.textContent = "Copying…";
    // Inside the chain, so a write that throws before any promise exists
    // (no clipboard on an insecure origin) still ends in "Copy failed".
    Promise.resolve()
      .then(() => deps.writeClipboard(deps.copyText(settings)))
      .then(
        () => {
          copy.textContent = "Copied";
        },
        (error: unknown) => {
          copy.textContent = "Copy failed";
          deps.showError(`Could not copy: ${messageOf(error)}`);
        },
      )
      .finally(() => {
        copy.disabled = false;
      });
  });

  // Escape from anywhere while open: the dialog is opened by its button or
  // the l key, so focus starts outside it. The key is marked handled, so a
  // panel under the dialog (the settings drawer) stays open: one Escape
  // closes one layer.
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    close();
  };
  const setExpanded = (expanded: boolean) =>
    deps.opener?.setAttribute("aria-expanded", String(expanded));
  deps.opener?.setAttribute("aria-controls", panel.id);
  setExpanded(false);

  const open = () => {
    panel.hidden = false;
    document.addEventListener("keydown", onKey);
    setExpanded(true);
    // A release-applied thumb may hold a value never committed (dragged,
    // then closed before the release); the panel opens on the settings in
    // force.
    show(drawnNow());
    copy.textContent = "Copy";
    brightness();
    inputs.get("gainMax")?.focus();
  };
  const close = () => {
    if (panel.hidden) return;
    const hadFocus = panel.contains(document.activeElement);
    panel.hidden = true;
    document.removeEventListener("keydown", onKey);
    setExpanded(false);
    if (hadFocus) deps.opener?.focus();
  };
  closeButton.addEventListener("click", close);
  back.addEventListener("click", close);

  // The held settings: what computes the drawn ones may not exist yet.
  show(settings);
  return {
    get open() {
      return !panel.hidden;
    },
    toggle() {
      if (panel.hidden) open();
      else close();
    },
    close,
    refresh() {
      if (!panel.hidden) brightness();
    },
    showDrawn,
    get settings() {
      return settings;
    },
    get defaults() {
      return defaults;
    },
    get touched() {
      return new Set(touched);
    },
    setDefaults(next) {
      const from = defaults;
      defaults = next;
      apply(rebaseLightSettings(settings, from, next, touched));
    },
    dispose() {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", cancelled);
      panel.remove();
    },
  };
}
