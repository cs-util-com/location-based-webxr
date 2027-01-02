// @vitest-environment jsdom
/**
 * Tests for the light dialog.
 *
 * Why this file matters: the light is tuned by it. A slider that did not
 * reach the view, a Reset that left a value behind, a check that never left
 * "Measuring…", or a Copy that claimed success on a failure would each
 * mislead while the page looked fine. The UI rule (async actions show an
 * in-progress state and end in the durable result) is asserted for both the
 * check and the copy, on success and on failure.
 */
import { guardSlidersIn } from "gps-plus-slam-app-framework/utils/slider-scroll-guard";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  HEAT_GRID_MARGIN_BOUND,
  createLightDialog,
  type LightDialogDeps,
} from "./light-dialog.js";
import { veilLightnessBounds } from "./haze-veil.js";
import {
  DEFAULT_LIGHT_SETTINGS,
  lightDefaultsFor,
  parseLightLink,
  type LightSettings,
} from "./light-settings.js";

// Each test leaves no panel behind: jsdom resolves "#id" through the
// document, so a duplicate id from an earlier test would hide this one's.
afterEach(() => document.body.replaceChildren());

/** `defaultFrame` leaves `nextFrame` out, so the dialog uses its own. */
function setup(
  overrides: Partial<LightDialogDeps> = {},
  { defaultFrame = false } = {},
) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const onChange = vi.fn<(s: LightSettings) => void>();
  const measure = vi.fn<LightDialogDeps["measure"]>(() => ({
    litLuma: 64.8,
    margin: 5.5,
    view: "height analysis (slope)",
  }));
  const showError = vi.fn<(message: string) => void>();
  const opener = document.createElement("button");
  document.body.append(opener);
  const frames: (() => void)[] = [];
  const dialog = createLightDialog({
    parent,
    opener,
    initial: DEFAULT_LIGHT_SETTINGS,
    onChange,
    measure,
    copyText: (s) => `light: gain ${s.gainMax}`,
    writeClipboard: () => Promise.resolve(),
    showError,
    ...(defaultFrame
      ? {}
      : { nextFrame: (callback: () => void) => frames.push(callback) }),
    ...overrides,
  });
  const $ = <T extends HTMLElement>(id: string) =>
    parent.querySelector<T>(`#${id}`)!;
  const slide = (field: keyof LightSettings, value: number) => {
    const input = $<HTMLInputElement>(`light-${field}`);
    input.value = String(value);
    input.dispatchEvent(new Event("input"));
    input.dispatchEvent(new Event("change"));
  };
  return {
    dialog,
    parent,
    opener,
    onChange,
    measure,
    showError,
    frames,
    $,
    slide,
  };
}

describe("createLightDialog", () => {
  it("starts hidden, opens with the brightness, and closes on Escape", () => {
    const { dialog, $, measure } = setup();
    expect(dialog.open).toBe(false);
    dialog.toggle();
    expect(dialog.open).toBe(true);
    expect(measure).toHaveBeenCalledTimes(1);
    expect($("light-readout").textContent).toBe("Lit surfaces 64.8");
    // Bubbling, as a real key press is.
    $("light-dialog").dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(dialog.open).toBe(false);
  });

  // WHY (city look, haze inside the city): the two haze values are tuned
  // here like every other light value, within the URL's bounds, and an
  // untouched dialog shows today's haze.
  it("offers the haze visibility and start, at today's values", () => {
    const { $, slide, onChange } = setup();
    const vis = $<HTMLInputElement>("light-hazeVisibilityKm");
    const start = $<HTMLInputElement>("light-hazeStartRatio");
    expect([vis.min, vis.max, vis.value]).toEqual(["9", "60", "45"]);
    expect([start.min, start.max, start.value]).toEqual(["0", "0.9", "0.66"]);
    slide("hazeVisibilityKm", 15);
    slide("hazeStartRatio", 0.2);
    expect(onChange).toHaveBeenLastCalledWith({
      ...DEFAULT_LIGHT_SETTINGS,
      hazeVisibilityKm: 15,
      hazeStartRatio: 0.2,
    });
  });

  // WHY: the veil is tuned here like the haze; at its default (lightness 0)
  // the haze keeps the sky's colour, so an untouched dialog changes nothing.
  it("offers the haze veil, off by default, and applies it live", () => {
    const { $, slide, onChange } = setup();
    const l = $<HTMLInputElement>("light-hazeVeilLightness");
    const t = $<HTMLInputElement>("light-hazeVeilTint");
    const a = $<HTMLInputElement>("light-hazeVeilTintA");
    expect([l.min, l.max, l.value]).toEqual(["0", "90", "0"]);
    expect([t.min, t.max, t.value]).toEqual(["-24", "40", "-4"]);
    expect([a.min, a.max, a.value]).toEqual(["-10", "10", "0"]);
    expect(l.parentElement!.textContent).toContain("0 = the sky");
    expect(a.parentElement!.textContent).toContain("a*");
    slide("hazeVeilLightness", 76);
    slide("hazeVeilTint", -6);
    slide("hazeVeilTintA", 2);
    expect(onChange).toHaveBeenLastCalledWith({
      ...DEFAULT_LIGHT_SETTINGS,
      hazeVeilLightness: 76,
      hazeVeilTint: -6,
      hazeVeilTintA: 2,
    });
  });

  // WHY: a colour can only be shown up to a lightness that stays below the
  // tone curve's knee. A slider asking for more must never silently draw
  // something else: the dialog says the veil is held, and at which L*, and
  // the note goes once the colour can be shown as asked. Reset clears it.
  it("says when the veil's lightness is held for its colour", () => {
    const { $, slide } = setup();
    const note = $<HTMLElement>("light-veil-note");
    expect(note.hidden).toBe(true);
    slide("hazeVeilLightness", 90);
    slide("hazeVeilTint", 40);
    const max = veilLightnessBounds(0, 40)!.max;
    expect(note.hidden).toBe(false);
    expect(note.textContent).toContain(`L* ${max}`);
    expect(note.textContent).toContain("knee");
    slide("hazeVeilLightness", 60);
    expect(note.hidden).toBe(true);
    // Too dark for a strong yellow: held at the colour's floor.
    slide("hazeVeilLightness", 10);
    expect(note.hidden).toBe(false);
    expect(note.textContent).toContain(`L* ${veilLightnessBounds(0, 40)!.min}`);
    $("light-reset").click();
    expect(note.hidden).toBe(true);
  });

  // WHY: a hand-written link may state a lightness off the 0.1 grid that the
  // screen does not show exactly; the view draws the nearest grid point, and
  // the note must name that cause rather than the knee or the gamut.
  it("names the grid when an off-grid lightness is drawn at its nearest tenth", () => {
    const { $ } = setup({
      initial: {
        ...DEFAULT_LIGHT_SETTINGS,
        hazeVeilLightness: 28.22,
        hazeVeilTint: -21,
        hazeVeilTintA: -10,
      },
    });
    const note = $<HTMLElement>("light-veil-note");
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe(
      "Veil shown at L* 28.2: the nearest lightness the screen shows exactly in this colour.",
    );
  });

  // WHY: a new visibility rebuilds the sky's tables, so a drag that applied
  // every step rebuilt them at every whole km. The value is applied once, on
  // release; its readout still follows the thumb while it moves.
  it("applies the haze visibility on release, its readout live", () => {
    const { $, onChange } = setup();
    const vis = $<HTMLInputElement>("light-hazeVisibilityKm");
    const out = vis.parentElement!.querySelector("output")!;
    vis.value = "20";
    vis.dispatchEvent(new Event("input"));
    expect(out.value).toBe("20");
    expect(onChange).not.toHaveBeenCalled();
    vis.value = "15";
    vis.dispatchEvent(new Event("input"));
    vis.dispatchEvent(new Event("change"));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith({
      ...DEFAULT_LIGHT_SETTINGS,
      hazeVisibilityKm: 15,
    });
  });

  // WHY: the sky balance re-bakes the environment (six cube faces and a
  // PMREM pass) at each apply, and an input event can fire several times a
  // frame while dragging. Both sliders apply once, on release; their
  // readouts still follow the thumb.
  it.each(["skyBalanceA", "skyBalanceB"] as const)(
    "applies the sky balance %s on release, its readout live",
    (field) => {
      const { $, onChange } = setup();
      const slider = $<HTMLInputElement>(`light-${field}`);
      const out = slider.parentElement!.querySelector("output")!;
      slider.value = "-4";
      slider.dispatchEvent(new Event("input"));
      expect(out.value).toBe("-4");
      slider.value = "-6.5";
      slider.dispatchEvent(new Event("input"));
      expect(out.value).toBe("-6.5");
      expect(onChange).not.toHaveBeenCalled();
      slider.dispatchEvent(new Event("change"));
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenLastCalledWith({
        ...DEFAULT_LIGHT_SETTINGS,
        [field]: -6.5,
      });
    },
  );

  // WHY: a release-applied slider's thumb can hold a value that was never
  // committed (dragged, then the dialog closed before the release). On the
  // next open every slider and readout must show the settings in force, or
  // the dialog names a light the view does not draw.
  it("shows the committed settings on open, not a thumb left uncommitted", () => {
    const { dialog, $, onChange } = setup();
    dialog.toggle();
    const slider = $<HTMLInputElement>("light-skyBalanceA");
    const out = slider.parentElement!.querySelector("output")!;
    slider.value = "-4";
    slider.dispatchEvent(new Event("input"));
    dialog.close();
    dialog.toggle();
    expect(onChange).not.toHaveBeenCalled();
    expect(slider.value).toBe("0");
    expect(out.value).toBe("0");
  });

  describe("with a view that draws another light than the one held", () => {
    // The drawn light of a low sun: the evening's exposure and haze start
    // under a scheme whose own light is the bright day's, with what the
    // viewer stated kept, as the sun follower gives it.
    const DAY = lightDefaultsFor("painted");
    function evening(overrides: Partial<LightDialogDeps> = {}) {
      let drawnEv = -2.071875;
      const kit = setup({
        initial: DAY,
        defaults: DAY,
        drawn: (s) => ({
          ...s,
          exposureEv: kit.dialog.touched.has("exposureEv")
            ? s.exposureEv
            : drawnEv,
          hazeStartRatio: kit.dialog.touched.has("hazeStartRatio")
            ? s.hazeStartRatio
            : 0.62,
        }),
        ...overrides,
      });
      const field = (name: keyof LightSettings) => {
        const input = kit.$<HTMLInputElement>(`light-${name}`);
        return {
          input,
          out: input.parentElement!.querySelector("output")!,
        };
      };
      return { ...kit, field, sinkTo: (ev: number) => (drawnEv = ev) };
    }

    // WHY: at a low sun the dialog named the day's exposure while the
    // evening's was drawn, so the first touch of the slider jumped the
    // picture by two stops. A drawn value between two steps is shown at two
    // decimals, not at a float's fifteen.
    it("shows the drawn values of the fields nobody set, and follows the sun", () => {
      const { dialog, field, sinkTo, onChange } = evening();
      dialog.toggle();
      const ev = field("exposureEv");
      expect(ev.out.value).toBe("-2.07");
      expect(Number(ev.input.value)).toBeCloseTo(-2.05, 1);
      expect(field("hazeStartRatio").out.value).toBe("0.62");
      sinkTo(-3.15);
      dialog.showDrawn();
      expect(ev.out.value).toBe("-3.15");
      expect(ev.input.value).toBe("-3.15");
      expect(onChange).not.toHaveBeenCalled();
    });

    // WHY: what is held, linked and reset must stay the scheme's light plus
    // the viewer's values. Holding a shown evening value would write it into
    // the link and keep it at noon.
    it("takes only the moved field from the sliders", () => {
      const { dialog, slide, onChange } = evening();
      dialog.toggle();
      slide("hazeStartRatio", 0.4);
      expect(onChange).toHaveBeenLastCalledWith({
        ...DAY,
        hazeStartRatio: 0.4,
      });
      expect(dialog.settings.exposureEv).toBe(DAY.exposureEv);
      expect([...dialog.touched]).toEqual(["hazeStartRatio"]);
    });

    // WHY: a value the viewer states is theirs at every sun height, shown as
    // stated; Reset gives the field back to the sun.
    it("shows a stated value as stated whatever is drawn, until Reset", () => {
      const { dialog, $, slide, field, sinkTo } = evening();
      dialog.toggle();
      slide("exposureEv", -2);
      sinkTo(-3.15);
      dialog.showDrawn();
      expect(field("exposureEv").out.value).toBe("-2");
      $("light-reset").click();
      expect(field("exposureEv").out.value).toBe("-3.15");
      expect(dialog.settings).toEqual(DAY);
    });

    // WHY: the sun moves while a hand holds a thumb that applies on release
    // (the clock, a timelapse). Repainting it would pull it back and the
    // release would commit a value nobody chose.
    it("leaves a thumb being dragged alone while the sun moves", () => {
      const { dialog, field, onChange } = evening();
      dialog.toggle();
      const { input, out } = field("hazeVisibilityKm");
      input.value = "20";
      input.dispatchEvent(new Event("input"));
      dialog.showDrawn();
      expect([input.value, out.value]).toEqual(["20", "20"]);
      input.dispatchEvent(new Event("change"));
      expect(onChange).toHaveBeenLastCalledWith({
        ...DAY,
        hazeVisibilityKm: 20,
      });
    });

    // WHY: a thumb dragged out and back stands where it was last painted, so
    // its position alone does not show that a hand still holds it. An idle
    // slider keeps following, and a press that ends without a change lets go.
    it.each(["pointerup", "pointercancel"])(
      "leaves a pressed thumb alone at its old position until %s",
      (release) => {
        const { dialog, field, sinkTo } = evening();
        dialog.toggle();
        const { input, out } = field("exposureEv");
        const held = [input.value, out.value];
        input.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        sinkTo(-3.15);
        dialog.showDrawn();
        expect([input.value, out.value]).toEqual(held);
        window.dispatchEvent(new Event(release));
        expect(out.value).toBe("-3.15");
      },
    );

    // WHY: a swipe over a slider that scrolls the page ends in a cancelled
    // pointer, and the page's scroll guard puts the old value back once more
    // when the touch itself ends. A repaint between the two left the thumb at
    // the old value and its number at the new one, and every later sun step
    // then took the thumb for one still dragged.
    it.each(["touchend", "touchcancel"])(
      "follows the sun again after a scroll over a slider, from %s on",
      (end) => {
        const unguard = guardSlidersIn(document);
        try {
          const { dialog, field, sinkTo } = evening();
          dialog.toggle();
          const { input, out } = field("exposureEv");
          const send = (type: string) =>
            input.dispatchEvent(new Event(type, { bubbles: true }));
          send("pointerdown");
          send("touchstart");
          sinkTo(-3.15);
          dialog.showDrawn();
          send("pointercancel");
          send(end);
          expect([input.value, out.value]).toEqual(["-3.15", "-3.15"]);
          sinkTo(-3.4);
          dialog.showDrawn();
          expect([input.value, out.value]).toEqual(["-3.4", "-3.4"]);
        } finally {
          unguard();
        }
      },
    );

    // WHY: the page creates the dialog before what computes the drawn light,
    // so asking during the creation would stop the boot.
    it("does not ask for the drawn light while it is created", () => {
      const drawn = vi.fn((s: LightSettings) => s);
      const { dialog } = setup({ drawn });
      expect(drawn).not.toHaveBeenCalled();
      dialog.toggle();
      expect(drawn).toHaveBeenCalledTimes(1);
    });

    // WHY: the sun's every step calls this, under a timelapse many times a
    // second. Nobody sees a closed dialog, and opening it paints the light
    // drawn then, so a closed one must do no work and still open right.
    it("repaints nothing while closed, and opens on the light drawn then", () => {
      const { dialog, field, sinkTo } = evening();
      const ev = field("exposureEv");
      const before = ev.out.value;
      sinkTo(-3.15);
      dialog.showDrawn();
      expect(ev.out.value).toBe(before);
      dialog.toggle();
      expect(ev.out.value).toBe("-3.15");
    });
  });

  // WHY: in the sliders' cool corner the cast leaves the screen's colours
  // and its red is clipped to 0, so the sky drawn is less cool than the
  // sliders name. As for the held veil, a slider must never silently draw
  // another colour than the one it names: a note says so, and goes once
  // the cast is inside the screen's colours again.
  it("says when the sky balance's cast is clipped to the screen's colours", () => {
    const { $, slide } = setup();
    const note = $<HTMLElement>("light-sky-note");
    expect(note.hidden).toBe(true);
    slide("skyBalanceA", -20);
    slide("skyBalanceB", -30);
    expect(note.hidden).toBe(false);
    expect(note.textContent).toContain("red");
    slide("skyBalanceB", -8);
    expect(note.hidden).toBe(true);
    slide("skyBalanceB", -30);
    $("light-reset").click();
    expect(note.hidden).toBe(true);
  });

  // WHY: every other value is cheap to apply, so it stays live on the drag.
  it("applies the other values while they are dragged", () => {
    const { $, onChange } = setup();
    const start = $<HTMLInputElement>("light-hazeStartRatio");
    start.value = "0.3";
    start.dispatchEvent(new Event("input"));
    expect(onChange).toHaveBeenLastCalledWith({
      ...DEFAULT_LIGHT_SETTINGS,
      hazeStartRatio: 0.3,
    });
  });

  // WHY (review, 2026-09-24): the dialog opens by its button or the l key, so
  // focus is OUTSIDE it and a panel-only Escape did nothing. Focus moves in on
  // open and back to the opener on close, and the opener says whether it is
  // expanded.
  it("closes on Escape from anywhere, and moves focus in and back out", () => {
    const { dialog, opener, $ } = setup();
    expect(opener.getAttribute("aria-expanded")).toBe("false");
    expect(opener.getAttribute("aria-controls")).toBe("light-dialog");
    opener.focus();
    dialog.toggle();
    expect(opener.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe($("light-gainMax"));
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(dialog.open).toBe(false);
    expect(opener.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(opener);
    // Closed, Escape is no longer the dialog's: it must not reopen or throw.
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(dialog.open).toBe(false);
  });

  // WHY: the dialog stacks over the settings drawer, whose own Escape
  // listener sits on `window` and skips a key already handled. If the
  // dialog did not mark its Escape handled, one press would close both
  // layers and focus would go back to a button in a hidden drawer.
  it("marks its Escape handled, so the panel under it stays open", () => {
    const { dialog } = setup();
    dialog.toggle();
    const key = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    document.body.dispatchEvent(key);
    expect(dialog.open).toBe(false);
    expect(key.defaultPrevented).toBe(true);
    // Closed, the key is not the dialog's to take.
    const later = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    document.body.dispatchEvent(later);
    expect(later.defaultPrevented).toBe(false);
  });

  // WHY: the back arrow is how a touch user leaves the dialog for the
  // drawer it covers; it must close the dialog and hand focus back.
  it("closes from its back arrow and returns focus to the opener", () => {
    const { dialog, opener, $ } = setup();
    opener.focus();
    dialog.toggle();
    const back = $<HTMLButtonElement>("light-back");
    expect(back.getAttribute("aria-label")).toBe("Back to settings");
    back.focus();
    back.click();
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  // WHY: the brightness on a slider release is a readback of its own; the
  // margin's second render is only for the check (review finding 13).
  it("measures the brightness alone on release, and the margin only on the check", () => {
    const { measure, slide, $, frames } = setup();
    slide("gainMax", 2);
    expect(measure).toHaveBeenLastCalledWith(false);
    $("light-check").click();
    frames.shift()!();
    expect(measure).toHaveBeenLastCalledWith(true);
  });

  // WHY (review finding 2): DEC-LIGHT-5's comparison is made by moving the
  // sun and reading the number, so a readout left from the previous sun
  // would mislead. The page calls refresh() on every sun move.
  it("refreshes the brightness while open, and does nothing while closed", () => {
    const { dialog, measure, $ } = setup();
    dialog.refresh();
    expect(measure).not.toHaveBeenCalled();
    dialog.toggle();
    measure.mockReturnValue({ litLuma: 82.3, margin: null, view: "x" });
    dialog.refresh();
    expect($("light-readout").textContent).toBe("Lit surfaces 82.3");
  });

  // WHY: every slider must reach the view live, and show its value.
  it("applies a slider live and shows its value", () => {
    const { onChange, $, slide } = setup();
    slide("gainMax", 2);
    expect(onChange).toHaveBeenLastCalledWith({
      ...DEFAULT_LIGHT_SETTINGS,
      gainMax: 2,
    });
    expect(
      $<HTMLOutputElement>("light-gainMax").nextElementSibling!.textContent,
    ).toBe("2");
    slide("exposureEv", -2.5);
    expect(onChange).toHaveBeenLastCalledWith({
      ...DEFAULT_LIGHT_SETTINGS,
      gainMax: 2,
      exposureEv: -2.5,
    });
  });

  // WHY: the gain ramp must rise; a start dragged past the end moves the end.
  it("keeps the ramp rising", () => {
    const { onChange, slide } = setup();
    slide("gainFromDeg", 50);
    const last = onChange.mock.calls.at(-1)![0];
    expect(last.gainFromDeg).toBe(50);
    expect(last.gainFullDeg).toBe(51);
    // And the other way round: an end dragged below the start moves the start.
    slide("gainFullDeg", 10);
    const back = onChange.mock.calls.at(-1)![0];
    expect(back.gainFullDeg).toBe(10);
    expect(back.gainFromDeg).toBe(9);
  });

  it("resets to the scheme's defaults, and moves onto a new scheme's", () => {
    // Why this test matters: urban is tuned with its own light, so Reset
    // must land on urban's light while urban is shown, and a scheme switch
    // must carry what the viewer set while the untouched rest follows.
    const urban = lightDefaultsFor("urban");
    const { dialog, onChange, slide, $ } = setup({
      initial: urban,
      defaults: urban,
    });
    expect(dialog.defaults).toBe(urban);
    slide("gainMax", 2);
    $("light-reset").click();
    expect(onChange).toHaveBeenLastCalledWith(urban);
    slide("hazeVisibilityKm", 15);
    dialog.setDefaults(DEFAULT_LIGHT_SETTINGS);
    expect(dialog.defaults).toBe(DEFAULT_LIGHT_SETTINGS);
    const moved = { ...DEFAULT_LIGHT_SETTINGS, hazeVisibilityKm: 15 };
    expect(dialog.settings).toEqual(moved);
    expect(onChange).toHaveBeenLastCalledWith(moved);
    expect($<HTMLInputElement>("light-hazeVeilLightness").value).toBe("0");
  });

  it("keeps a veil switched off on urban across urban, today and back to urban", () => {
    // Why this test matters: 0 is today's default, so the value alone reads
    // as untouched under today and the way back to urban would bring the veil
    // again; the dialog remembers that the viewer set it, by the link or the
    // slider, until Reset.
    const urban = lightDefaultsFor("urban");
    const off = { ...urban, hazeVeilLightness: 0 };
    const fromLink = setup({ initial: off, defaults: urban });
    fromLink.dialog.setDefaults(DEFAULT_LIGHT_SETTINGS);
    fromLink.dialog.setDefaults(urban);
    expect(fromLink.dialog.settings).toEqual(off);
    fromLink.dialog.dispose();

    const bySlider = setup({ initial: urban, defaults: urban });
    bySlider.slide("hazeVeilLightness", 0);
    bySlider.dialog.setDefaults(DEFAULT_LIGHT_SETTINGS);
    bySlider.dialog.setDefaults(urban);
    expect(bySlider.dialog.settings).toEqual(off);
    // Reset forgets it: the next switch moves every value again.
    bySlider.$("light-reset").click();
    bySlider.dialog.setDefaults(DEFAULT_LIGHT_SETTINGS);
    expect(bySlider.dialog.settings).toEqual(DEFAULT_LIGHT_SETTINGS);
  });

  it("keeps a link-stated value that equals the scheme's default across a switch", () => {
    // Why this test matters: `veil=0` under today equals today's default, so
    // the value alone reads as untouched and a switch to urban would bring
    // urban's veil back over what the link stated. The link's own key list
    // says it was set.
    const link = parseLightLink("?light=v1:veil=0", DEFAULT_LIGHT_SETTINGS);
    const { dialog } = setup({
      initial: link.settings,
      defaults: DEFAULT_LIGHT_SETTINGS,
      stated: link.stated,
    });
    const urban = lightDefaultsFor("urban");
    dialog.setDefaults(urban);
    expect(dialog.settings).toEqual({ ...urban, hazeVeilLightness: 0 });
  });

  // WHY: the time-of-day blend lets every field the viewer did NOT set
  // follow each look's light, so the dialog must say which ones were set;
  // a copy, so the page cannot change the dialog's memory.
  it("names the fields the viewer set, and forgets them on Reset", () => {
    const link = parseLightLink("?light=v1:veil=0", DEFAULT_LIGHT_SETTINGS);
    const { dialog, slide, $ } = setup({
      initial: link.settings,
      defaults: DEFAULT_LIGHT_SETTINGS,
      stated: link.stated,
    });
    slide("gainMax", 2);
    expect([...dialog.touched].sort()).toEqual(
      ["gainMax", "hazeVeilLightness"].sort(),
    );
    (dialog.touched as Set<keyof LightSettings>).clear();
    expect(dialog.touched.size).toBe(2);
    $("light-reset").click();
    expect(dialog.touched.size).toBe(0);
  });

  it("resets every value to the shipped look", () => {
    const { dialog, onChange, slide, $ } = setup();
    slide("gainMax", 2);
    slide("buildingSkyLight", 2);
    $("light-reset").click();
    expect(onChange).toHaveBeenLastCalledWith(DEFAULT_LIGHT_SETTINGS);
    expect(dialog.settings).toEqual(DEFAULT_LIGHT_SETTINGS);
    expect($<HTMLInputElement>("light-gainMax").value).toBe(
      String(DEFAULT_LIGHT_SETTINGS.gainMax),
    );
  });

  // WHY (UI rule): the check shows "Measuring…" until the measurement ends,
  // and ends in the result; pass and fail are both named.
  it("checks the heat grid through an in-progress state to the result", () => {
    const { $, frames, measure } = setup();
    const check = $<HTMLButtonElement>("light-check");
    check.click();
    expect(check.textContent).toBe("Measuring…");
    expect(check.disabled).toBe(true);
    frames.shift()!();
    expect(check.textContent).toBe("Check heat grid");
    expect(check.disabled).toBe(false);
    expect($("light-readout").textContent).toContain("adds 5.50");
    expect($("light-readout").textContent).toContain("ok");
    // The margin is for this view only, and the ground mode is part of it.
    expect($("light-readout").textContent).toContain("height analysis (slope)");
    measure.mockReturnValue({
      litLuma: 80,
      margin: HEAT_GRID_MARGIN_BOUND - 0.1,
      view: "x",
    });
    check.click();
    frames.shift()!();
    expect($("light-readout").textContent).toContain("below the bound");
    measure.mockReturnValue({ litLuma: 80, margin: null, view: "x" });
    check.click();
    frames.shift()!();
    expect($("light-readout").textContent).toContain("Turn on the heat grid");
  });

  it("ends the check in an error message when the measurement throws", () => {
    const { $, frames, measure } = setup();
    measure.mockImplementation(() => {
      throw new Error("no GL");
    });
    const check = $<HTMLButtonElement>("light-check");
    check.click();
    frames.shift()!();
    expect($("light-readout").textContent).toContain(
      "Could not measure: no GL",
    );
    expect(check.disabled).toBe(false);
  });

  // WHY (review finding 4): an animation frame callback runs BEFORE that
  // frame's paint, so doing the synchronous renders inside it meant
  // "Measuring…" was never on screen. The default waits for a frame and then
  // a task, which runs after the paint.
  it("by default measures only after a frame has painted", () => {
    vi.useFakeTimers();
    const rafs: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafs.push(cb);
      return rafs.length;
    });
    try {
      const { $, measure } = setup({}, { defaultFrame: true });
      $("light-check").click();
      expect(rafs).toHaveLength(1);
      rafs[0]!(0);
      expect(measure).not.toHaveBeenCalled();
      vi.runAllTimers();
      expect(measure).toHaveBeenCalledWith(true);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  // WHY (UI rule): Copy ends in "Copied" or "Copy failed", never silently.
  it("copies the settings, and says so on success and on failure", async () => {
    const writes: string[] = [];
    const ok = setup({
      writeClipboard: (text) => {
        writes.push(text);
        return Promise.resolve();
      },
    });
    ok.slide("gainMax", 1.8);
    const copy = ok.$<HTMLButtonElement>("light-copy");
    copy.click();
    expect(copy.textContent).toBe("Copying…");
    await vi.waitFor(() => expect(copy.textContent).toBe("Copied"));
    expect(writes).toEqual(["light: gain 1.8"]);
    ok.dialog.dispose();
    const bad = setup({
      writeClipboard: () => Promise.reject(new Error("denied")),
    });
    const copyBad = bad.$<HTMLButtonElement>("light-copy");
    copyBad.click();
    await vi.waitFor(() => expect(copyBad.textContent).toBe("Copy failed"));
    expect(copyBad.disabled).toBe(false);
    // The reason goes to the page's error channel (the root CLAUDE.md rule).
    expect(bad.showError).toHaveBeenCalledWith("Could not copy: denied");
  });

  // WHY (review finding 5): navigator.clipboard is undefined on an insecure
  // origin, so the write can throw BEFORE any promise exists; the button
  // must still come back. And "Copied" is a claim about the settings copied,
  // so a later change takes it back.
  it("recovers from a copy that throws at once, and drops a stale Copied", async () => {
    const thrown = setup({
      writeClipboard: () => {
        throw new TypeError("no clipboard");
      },
    });
    const copy = thrown.$<HTMLButtonElement>("light-copy");
    copy.click();
    await vi.waitFor(() => expect(copy.textContent).toBe("Copy failed"));
    expect(copy.disabled).toBe(false);
    expect(thrown.showError).toHaveBeenCalledWith(
      "Could not copy: no clipboard",
    );
    thrown.dialog.dispose();
    const ok = setup();
    const copyOk = ok.$<HTMLButtonElement>("light-copy");
    copyOk.click();
    await vi.waitFor(() => expect(copyOk.textContent).toBe("Copied"));
    ok.slide("gainMax", 2);
    expect(copyOk.textContent).toBe("Copy");
  });

  // Why this test matters: the ambient occlusion switch is the one control
  // here that is not a light setting. It must reach the view at once, show
  // the brightness it now gives (the AO darkens the lit surfaces the readout
  // measures), and stay out of the light settings, so Copy, Reset and the
  // link never carry it.
  it("switches the ambient occlusion at once and re-reads the brightness", () => {
    const onAo = vi.fn<(on: boolean) => void>();
    const { dialog, onChange, measure, $ } = setup({
      ambientOcclusion: { initial: true, onChange: onAo },
    });
    const box = $<HTMLInputElement>("light-ao");
    expect(box.type).toBe("checkbox");
    expect(box.checked).toBe(true);
    expect(box.closest("label")?.textContent).toContain("Ambient occlusion");
    dialog.toggle();
    measure.mockClear();
    box.click();
    expect(onAo).toHaveBeenCalledWith(false);
    expect(box.checked).toBe(false);
    expect(measure).toHaveBeenCalledWith(false);
    $<HTMLButtonElement>("light-reset").click();
    expect(box.checked).toBe(false);
    expect(onAo).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls.every(([s]) => !("ambientOcclusion" in s))).toBe(
      true,
    );
  });

  // Why this test matters: the box is the way back to the bright noon without
  // a link, and Reset resets the light's numbers, not this choice.
  it("switches the noon look at once and re-reads the brightness", () => {
    const onNoon = vi.fn<(on: boolean) => void>();
    const { dialog, measure, $ } = setup({
      noonLook: { initial: true, onChange: onNoon },
    });
    const box = $<HTMLInputElement>("light-noon");
    expect(box.checked).toBe(true);
    dialog.toggle();
    measure.mockClear();
    box.click();
    $<HTMLButtonElement>("light-reset").click();
    expect(onNoon.mock.calls).toEqual([[false]]);
    expect(box.checked).toBe(false);
    expect(measure).toHaveBeenCalledWith(false);
  });

  it("has neither switch when the page offers none", () => {
    const { $ } = setup();
    expect($("light-ao")).toBeNull();
    expect($("light-noon")).toBeNull();
  });

  // Why this test matters (the async-UI rule): turning the building shadows
  // on or off recompiles every lit program, which can take long on a phone.
  // The switch must paint its in-progress state BEFORE that work starts,
  // stay disabled while it runs, and end in the state the view really has.
  it("paints the pending state first, then ends switched on a success", async () => {
    let finish!: () => void;
    const onShadows = vi.fn<(on: boolean) => Promise<void>>(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    const { frames, showError, $ } = setup({
      buildingShadows: { initial: false, available: true, onChange: onShadows },
    });
    const box = $<HTMLInputElement>("light-shadows");
    const note = $<HTMLElement>("light-shadows-note");
    expect(box.closest("label")?.textContent).toContain("Building shadows");
    expect(box.checked).toBe(false);
    box.click();
    expect(box.disabled).toBe(true);
    expect(note.textContent).toBe("Compiling shaders…");
    expect(onShadows).not.toHaveBeenCalled();
    frames.shift()!();
    expect(onShadows).toHaveBeenCalledWith(true);
    expect(box.disabled).toBe(true);
    finish();
    await vi.waitFor(() => expect(box.disabled).toBe(false));
    expect(box.checked).toBe(true);
    expect(note.hidden).toBe(true);
    expect(showError).not.toHaveBeenCalled();
  });

  // Why this test matters: three reports a failed link without rejecting,
  // so the page turns it into a rejection; the switch must then go back to
  // the state the view returned to and say why on the error channel, never
  // show "on" for shadows that are not drawn.
  it("reverts and reports when the switch fails", async () => {
    const onShadows = vi.fn<(on: boolean) => Promise<void>>(() =>
      Promise.reject(new Error("the MeshStandardMaterial shader did not link")),
    );
    const { frames, showError, $ } = setup({
      buildingShadows: { initial: true, available: true, onChange: onShadows },
    });
    const box = $<HTMLInputElement>("light-shadows");
    box.click();
    expect(box.checked).toBe(false);
    frames.shift()!();
    await vi.waitFor(() => expect(box.disabled).toBe(false));
    expect(onShadows).toHaveBeenCalledWith(false);
    expect(box.checked).toBe(true);
    expect($<HTMLElement>("light-shadows-note").hidden).toBe(true);
    expect(showError).toHaveBeenCalledWith(
      "Could not switch the building shadows: the MeshStandardMaterial shader did not link",
    );
  });

  // Why this test matters: on a device whose tier is off the switch would
  // promise shadows the view never draws; it is shown, disabled, with the
  // reason, and unchecked even when the link asked for shadows (a checked
  // disabled box would claim shadows the view does not draw).
  it("is disabled with its reason where the device has no tier", () => {
    const onShadows = vi.fn<(on: boolean) => Promise<void>>();
    const { $ } = setup({
      buildingShadows: {
        initial: true,
        available: false,
        onChange: onShadows,
      },
    });
    const box = $<HTMLInputElement>("light-shadows");
    expect(box.disabled).toBe(true);
    expect(box.checked).toBe(false);
    const note = $<HTMLElement>("light-shadows-note");
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe("Not available on this device");
  });

  it("has no building shadows switch when the page offers none", () => {
    const { $ } = setup();
    expect($("light-shadows")).toBeNull();
  });
});
