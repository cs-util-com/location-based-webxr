/**
 * The page's sun follower: the store's sun and driver, the view's sun
 * step, the drivers' timers.
 *
 * WHY THESE TESTS MATTER. This wiring lived in `main.ts` closures, where
 * no test could reach it, and each rule here is one a mutation of those
 * closures broke silently: a hand that did not stop the driver (the
 * timelapse pulled the sun back from under the slider), a light that
 * ignored whether the drawn city is the blend (a fixed scheme lit as a
 * mix of looks), an inverted timelapse check (a sky rebuild on every
 * frame, or a slider that lagged 250 ms). The store, the drivers' rules
 * and the light mix are the real ones; only the view, the dialog and the
 * drivers' timers are fakes.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { timeAtElevation } from "gps-plus-slam-app-framework/geo/solar-position";
import { OLD_TOWN_LOOK } from "gps-plus-slam-app-framework/visualization/atmosphere/map-look";

import { AR_COLOUR_SCHEME } from "./colour-schemes.js";
import {
  DEFAULT_LIGHT_SETTINGS,
  lightDefaultsFor,
  type LightSettings,
} from "./light-settings.js";
import { TIME_OF_DAY, type LookChoice } from "./look-choice.js";
import { blendLookLight, lookLightSettings, rigLightOf } from "./look-light.js";
import {
  colourSchemeChanged,
  createDemoStore,
  selectLookWeights,
  selectPaintedWeight,
  selectSun,
  selectSunDriver,
  sunMoved,
} from "./osm-store.js";
import { paintedWeightAt } from "./painted-evening.js";
import { paintedLight } from "./painted-light.js";
import { relocate } from "./sun-clock.js";
import { clockInstant, type SunDriver } from "./sun-driver.js";
import {
  createSunFollow,
  SUN_STEP_TIMELAPSE_MS,
  type SunFollowView,
} from "./sun-follow.js";

const COLOGNE = { lat: 50.94, lng: 6.96 };
const TOKYO = { lat: 35.68, lng: 139.69 };
const DATE = { year: 2026, month: 9, day: 23 };
const at = (deg: number) =>
  timeAtElevation(DATE, COLOGNE.lat, COLOGNE.lng, deg, "setting")!;

function fakeView() {
  let drawn: string | undefined;
  const tasks: (() => void)[] = [];
  const view = {
    get drawsBlend() {
      return drawn === TIME_OF_DAY;
    },
    get drawnScheme() {
      return drawn;
    },
    setLookWeights: vi.fn<SunFollowView["setLookWeights"]>(),
    expectScheme: vi.fn<SunFollowView["expectScheme"]>(),
    followMeshScheme: vi.fn<SunFollowView["followMeshScheme"]>((scheme) => {
      drawn = scheme ?? AR_COLOUR_SCHEME;
    }),
    setSunAndLight: vi.fn<SunFollowView["setSunAndLight"]>(),
    atNextFrame: vi.fn<SunFollowView["atNextFrame"]>((task) => {
      tasks.push(task);
      return () => {
        const i = tasks.indexOf(task);
        if (i >= 0) tasks.splice(i, 1);
      };
    }),
  };
  /** Runs the tasks queued for the next frame, as the view's frame does. */
  const frame = () => {
    for (const task of tasks.splice(0)) task();
  };
  return { view, tasks, frame };
}

/** A driver whose timers are the test's: it hands out its dispatch and counts stops. */
function fakeDriver() {
  const stop = vi.fn();
  let dispatch: Parameters<SunDriver>[0] | undefined;
  const driver: SunDriver = (d) => {
    dispatch = d;
    return stop;
  };
  return { driver, stop, move: (ms: number) => dispatch!(sunMoved(ms)) };
}

function setup(
  options: {
    readonly nowMs?: number;
    readonly scheme?: LookChoice;
    readonly lookWeights?: readonly number[];
  } = {},
) {
  const { store } = createDemoStore({
    start: COLOGNE,
    category: "x",
    sun: { instantMs: at(20), place: COLOGNE },
    colourScheme: options.scheme ?? "today",
    lookWeightsOverride: options.lookWeights ?? null,
  });
  const { view, tasks, frame } = fakeView();
  const dialog = {
    settings: DEFAULT_LIGHT_SETTINGS,
    defaults: DEFAULT_LIGHT_SETTINGS,
    touched: new Set<keyof LightSettings>(),
    refresh: vi.fn(),
    showDrawn: vi.fn(),
  };
  const showSun = vi.fn();
  const showLight = vi.fn();
  const clock = fakeDriver();
  const timelapse = fakeDriver();
  const follow = createSunFollow({
    store,
    view,
    dialog: () => dialog,
    sunAngles: () => ({ elevationRad: 0.1, azimuthRad: 4 }),
    showSun,
    showLight,
    drivers: { clock: () => clock.driver, timelapse: () => timelapse.driver },
    now: () => options.nowMs ?? at(3),
  });
  return {
    store,
    view,
    tasks,
    frame,
    dialog,
    showSun,
    showLight,
    clock,
    timelapse,
    follow,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the sun follower's light", () => {
  // WHY: the blend's light belongs to a blend build only; a fixed scheme
  // (or AR's, always `today`) lit as a mix of looks is wrong at every sun.
  it("is the dialog's light for a fixed build and the looks' mix for the blend", () => {
    const { store, view, follow } = setup();
    store.dispatch(sunMoved(at(1)));
    const settings = DEFAULT_LIGHT_SETTINGS;
    expect(follow.viewLight(settings)).toEqual({
      settings,
      light: rigLightOf(settings),
    });
    view.followMeshScheme(TIME_OF_DAY, []);
    const blended = blendLookLight(
      lookLightSettings(settings, DEFAULT_LIGHT_SETTINGS, new Set()),
      selectLookWeights(store.getState()),
    );
    expect(follow.viewLight(settings)).toEqual(blended);
    expect(blended.light).not.toEqual(rigLightOf(settings));
  });
});

describe("the city that is still to come", () => {
  // WHY: the ground shows seconds before the city. It opens in the chosen
  // scheme's colour, and a sun or a choice that moves meanwhile moves it.
  it("is announced at the start, and again when the choice or the blend changes", () => {
    const { store, view, follow } = setup({ scheme: TIME_OF_DAY });
    follow.start({ kind: "none" });
    expect(view.expectScheme.mock.calls).toEqual([
      [TIME_OF_DAY, selectLookWeights(store.getState())],
    ]);
    store.dispatch(sunMoved(at(1)));
    expect(view.expectScheme).toHaveBeenLastCalledWith(
      TIME_OF_DAY,
      selectLookWeights(store.getState()),
    );
    store.dispatch(colourSchemeChanged("painted"));
    expect(view.expectScheme).toHaveBeenLastCalledWith(
      "painted",
      selectLookWeights(store.getState()),
    );
    expect(view.expectScheme).toHaveBeenCalledTimes(3);
  });
});

describe("the sun follower's painted light", () => {
  const PAINTED = lightDefaultsFor("painted");
  const NONE = new Set<keyof LightSettings>();

  // WHY: painted under today's light is nearly black by day, and under its
  // own light glaring at night; the weight is painted's own range of sun
  // heights, which is wider than the day look's.
  it("lights the painted city by its own weight over the sun's height", () => {
    const { store, dialog, follow } = setup({ scheme: "painted" });
    dialog.settings = dialog.defaults = PAINTED;
    follow.followMeshScheme("painted");
    for (const deg of [20, 7.5, 5, -9]) {
      store.dispatch(sunMoved(at(deg)));
      const got = follow.viewLight(PAINTED);
      expect(got.light.mapLook?.weight ?? 0).toBeCloseTo(
        paintedWeightAt(deg),
        2,
      );
      expect(got).toEqual(
        paintedLight(
          PAINTED,
          PAINTED,
          NONE,
          selectPaintedWeight(store.getState()),
        ),
      );
    }
  });

  // WHY: pinned links and the screenshots taken with them were made with
  // the day look's weight as the painted one, whatever the sun.
  it("takes the day look's weight where the link pins the look weights", () => {
    const { dialog, follow } = setup({
      scheme: "painted",
      lookWeights: [0.25, 0.75, 0, 0],
    });
    dialog.settings = dialog.defaults = PAINTED;
    follow.followMeshScheme("painted");
    expect(follow.viewLight(PAINTED)).toEqual(
      paintedLight(PAINTED, PAINTED, NONE, 0.25),
    );
  });

  // WHY: the light belongs to the drawn city. AR's session and a switch
  // still building draw another scheme's city while painted is chosen, and
  // it must not stand in the painted light, or wear its fog or fill.
  it("is the drawn scheme's light while another city is drawn", () => {
    const { dialog, follow } = setup({ scheme: "painted" });
    dialog.settings = dialog.defaults = PAINTED;
    follow.followMeshScheme(undefined);
    expect(follow.viewLight(PAINTED)).toEqual({
      settings: DEFAULT_LIGHT_SETTINGS,
      light: rigLightOf(DEFAULT_LIGHT_SETTINGS),
    });
    follow.followMeshScheme("urban");
    expect(follow.viewLight(PAINTED).light).toEqual(
      rigLightOf(lightDefaultsFor("urban")),
    );
  });

  // WHY: both bright looks go by the city on screen. Chosen over the painted
  // city, the old town must not light it early, and it takes its own light,
  // by the same sun weight, once its city is drawn.
  it("lights the old town with its own look once its city is drawn", () => {
    const { store, dialog, follow, view } = setup({ scheme: "oldtown" });
    const town = lightDefaultsFor("oldtown");
    dialog.settings = dialog.defaults = town;
    follow.followMeshScheme("painted");
    expect(follow.viewLight(town)).toEqual(paintedLight(town, town, NONE, 1));
    view.setSunAndLight.mockClear();
    follow.followMeshScheme("oldtown");
    expect(view.setSunAndLight).toHaveBeenCalledTimes(1);
    for (const deg of [20, 7, 1]) {
      store.dispatch(sunMoved(at(deg)));
      expect(follow.viewLight(town)).toEqual(
        paintedLight(
          town,
          town,
          NONE,
          selectPaintedWeight(store.getState()),
          OLD_TOWN_LOOK,
        ),
      );
    }
  });

  // WHY: the painted city stays drawn until the new scheme's mesh arrives;
  // in between it would flash dark.
  it("stays while the painted city is still drawn after a switch away", () => {
    const { follow } = setup({ scheme: "today" });
    follow.followMeshScheme("painted");
    expect(follow.viewLight(DEFAULT_LIGHT_SETTINGS)).toEqual(
      paintedLight(PAINTED, PAINTED, NONE, 1),
    );
  });

  // WHY: the light changes with the drawn scheme, so one step re-lights the
  // city when painted arrives or leaves, and none when it is drawn again.
  it("steps once when the drawn city turns painted or back", () => {
    const { view, follow } = setup({ scheme: "today" });
    follow.followMeshScheme("today");
    expect(view.setSunAndLight).not.toHaveBeenCalled();
    follow.followMeshScheme("painted");
    expect(view.setSunAndLight).toHaveBeenCalledTimes(1);
    follow.followMeshScheme("painted");
    expect(view.setSunAndLight).toHaveBeenCalledTimes(1);
    follow.followMeshScheme("today");
    expect(view.setSunAndLight).toHaveBeenCalledTimes(2);
  });

  // WHY: the boot applies a scheme's light before the sun's weight is known,
  // so a painted link opened at night would glare until its city arrived.
  // Other schemes' boots must not pay a second sky render.
  it("lights a painted link at its start, and no other scheme's", () => {
    const painted = setup({ scheme: "painted" });
    painted.dialog.settings = painted.dialog.defaults = PAINTED;
    painted.store.dispatch(sunMoved(at(-9)));
    painted.view.setSunAndLight.mockClear();
    painted.follow.start({ kind: "none" });
    expect(painted.view.setSunAndLight).toHaveBeenCalledTimes(1);
    expect(painted.view.setSunAndLight.mock.calls[0]![2]).toEqual(
      rigLightOf(DEFAULT_LIGHT_SETTINGS),
    );
    const today = setup();
    today.follow.start({ kind: "none" });
    expect(today.view.setSunAndLight).not.toHaveBeenCalled();
  });
});

describe("the sun follower's step", () => {
  // WHY: without a driver every move is a hand or a link, and the view must
  // show it at once, the dialog's brightness included.
  it("steps at once, with the dialog's readout, when no driver runs", () => {
    const { store, view, dialog, showSun } = setup();
    store.dispatch(sunMoved(at(5)));
    expect(view.setSunAndLight).toHaveBeenCalledTimes(1);
    expect(showSun).toHaveBeenCalledTimes(1);
    expect(dialog.refresh).toHaveBeenCalledTimes(1);
  });

  // WHY: the drawer names the distance where the haze starts, and the
  // painted light moves it with the sun and arrives with its mesh. A readout
  // told before the view has the light would repaint the old distance.
  // The dialog shows the drawn values, so it is told at the same steps; that
  // is a few DOM writes, unlike its brightness readback.
  it("says the view has a new light after every step, the timelapse's too", () => {
    const { store, view, frame, dialog, timelapse, follow, showLight } =
      setup();
    showLight.mockImplementation(() => {
      expect(view.setSunAndLight).toHaveBeenCalledTimes(
        showLight.mock.calls.length,
      );
    });
    store.dispatch(sunMoved(at(5)));
    expect(showLight).toHaveBeenCalledTimes(1);
    follow.followMeshScheme("painted");
    expect(showLight).toHaveBeenCalledTimes(2);
    follow.start({ kind: "timelapse", seconds: 10 });
    const before = showLight.mock.calls.length;
    timelapse.move(at(4));
    vi.advanceTimersByTime(SUN_STEP_TIMELAPSE_MS);
    frame();
    expect(showLight).toHaveBeenCalledTimes(before + 1);
    expect(dialog.showDrawn).toHaveBeenCalledTimes(before + 1);
  });

  // WHY: the timelapse moves the sun every frame; a sky rebuild per frame
  // is about 17 ms on the measured phone. The step is sampled, runs at
  // the start of a frame (where the GPU has finished the last one), and
  // skips the dialog's readback.
  it("samples the step into the next frame while the timelapse plays", () => {
    const { store, view, frame, dialog, timelapse, follow } = setup();
    follow.start({ kind: "timelapse", seconds: 10 });
    expect(selectSunDriver(store.getState())).toBe("timelapse");
    timelapse.move(at(6));
    timelapse.move(at(5.9));
    expect(view.setSunAndLight).not.toHaveBeenCalled();
    vi.advanceTimersByTime(SUN_STEP_TIMELAPSE_MS);
    expect(view.setSunAndLight).not.toHaveBeenCalled();
    frame();
    expect(view.setSunAndLight).toHaveBeenCalledTimes(1);
    expect(dialog.refresh).not.toHaveBeenCalled();
  });

  // WHY: the weights are uniform writes and follow every move, but only a
  // blend build wears them; a fixed build must not be recoloured.
  it("hands the look weights to the view only while the blend is drawn", () => {
    const { store, view, follow } = setup();
    store.dispatch(sunMoved(at(4)));
    expect(view.setLookWeights).not.toHaveBeenCalled();
    follow.followMeshScheme(TIME_OF_DAY);
    store.dispatch(sunMoved(at(1)));
    expect(view.setLookWeights).toHaveBeenLastCalledWith(
      selectLookWeights(store.getState()),
    );
  });

  // WHY: the light changes with the drawn scheme, so a blend build arriving
  // (or leaving) steps the sun once; another build of the same kind does not.
  it("steps once when the drawn city turns into the blend or back", () => {
    const { view, follow } = setup();
    follow.followMeshScheme(TIME_OF_DAY);
    expect(view.followMeshScheme).toHaveBeenCalledWith(
      TIME_OF_DAY,
      expect.any(Array),
    );
    expect(view.setSunAndLight).toHaveBeenCalledTimes(1);
    follow.followMeshScheme(TIME_OF_DAY);
    expect(view.setSunAndLight).toHaveBeenCalledTimes(1);
    follow.followMeshScheme("urban");
    expect(view.setSunAndLight).toHaveBeenCalledTimes(2);
  });
});

describe("a hand and a re-anchor", () => {
  // WHY: a running driver would pull the sun back from under the slider.
  it("a hand stops the driver and steps at once", () => {
    const { store, view, timelapse, follow } = setup();
    follow.start({ kind: "timelapse", seconds: 10 });
    follow.moveSun(at(2));
    expect(timelapse.stop).toHaveBeenCalledTimes(1);
    expect(selectSunDriver(store.getState())).toBe("none");
    expect(selectSun(store.getState()).instantMs).toBe(at(2));
    expect(view.setSunAndLight).toHaveBeenCalledTimes(1);
  });

  // WHY: a sampled step pending from the driver would rebuild the sky a
  // second time, up to 250 ms after the hand's own step.
  it("a hand drops the driver's pending sampled step", () => {
    const { view, tasks, frame, timelapse, follow } = setup();
    follow.start({ kind: "timelapse", seconds: 10 });
    timelapse.move(at(6));
    vi.advanceTimersByTime(SUN_STEP_TIMELAPSE_MS);
    expect(tasks).toHaveLength(1);
    timelapse.move(at(5.9));
    follow.moveSun(at(2));
    expect(tasks).toHaveLength(0);
    vi.advanceTimersByTime(4 * SUN_STEP_TIMELAPSE_MS);
    frame();
    expect(view.setSunAndLight).toHaveBeenCalledTimes(1);
  });

  // WHY: a re-anchor is not a hand: the driver keeps running at the new
  // place, and the sun keeps its phase there.
  it("a re-anchor keeps the driver and the sun's phase", () => {
    const { store, timelapse, follow } = setup();
    follow.start({ kind: "timelapse", seconds: 10 });
    const before = selectSun(store.getState());
    follow.placeMoved(TOKYO);
    expect(timelapse.stop).not.toHaveBeenCalled();
    expect(selectSunDriver(store.getState())).toBe("timelapse");
    expect(selectSun(store.getState())).toEqual({
      instantMs: relocate(before.instantMs, before.place, TOKYO),
      place: TOKYO,
    });
  });

  // WHY: under the real clock a phase-kept sun is not the clock's, and it
  // showed for up to a clock step (10 s) before jumping.
  it("a re-anchor under the clock goes straight to the clock there", () => {
    const nowMs = at(3);
    const { store, clock, follow } = setup({ nowMs });
    follow.start({ kind: "clock" });
    follow.placeMoved(TOKYO);
    expect(clock.stop).not.toHaveBeenCalled();
    expect(selectSun(store.getState())).toEqual({
      instantMs: clockInstant(nowMs, TOKYO),
      place: TOKYO,
    });
  });

  // WHY: a link with no driver must leave none running and nothing in the
  // store saying otherwise.
  it("starts nothing for no driver, and dispose stops a running one", () => {
    const { store, clock, follow } = setup();
    follow.start({ kind: "none" });
    expect(selectSunDriver(store.getState())).toBe("none");
    follow.start({ kind: "clock" });
    expect(selectSunDriver(store.getState())).toBe("clock");
    follow.dispose();
    expect(clock.stop).toHaveBeenCalledTimes(1);
  });
});
