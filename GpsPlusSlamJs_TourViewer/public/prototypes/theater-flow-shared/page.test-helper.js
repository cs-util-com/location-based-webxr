// Opens a variant's page in a test: its real index.html and flow, with a room
// that draws nothing and a clock the test turns.
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { vi } from "vitest";

import { reviewSpot } from "./room-plan.js";

const STEP_S = 0.05;
let frames = [];
let at = {};
let ground = null;

/** The room without its picture: it only knows where the phone is. */
const mountRoom = () => {
  at = { x: 0, z: 2.4, yaw: 0, eye: 1.5 };
  ground = { x: 0, y: 0, z: -0.8 };
  return {
    camera: { position: null },
    onFrame: (run) => void frames.push(run),
    groundAhead: () => ground,
    phone: () => ({ x: at.x, y: 0, z: at.z, yaw: at.yaw }),
    setEye: (eye) => (at.eye = eye),
    setReticle() {},
    setStage() {},
    standAt: (place) => Object.assign(at, { x: place.x, z: place.z, yaw: place.yaw }),
    watch: (frame) => Object.assign(at, reviewSpot(frame, 360 / 670)),
    look: (dx) => (at.yaw += dx * 0.005),
    useTilt: async () => {},
  };
};

/** For `vi.mock` of `fake-room.js` and of `cast.js`. */
export const roomWithoutPicture = async (actual) => ({ ...(await actual()), mountRoom });
export const castWithoutPicture = () => ({ createCast: () => ({ prepare() {}, show() {} }) });

/** Lets `seconds` go by, a picture at a time. */
export async function pass(seconds) {
  for (let s = 0; s < seconds; s += STEP_S) {
    vi.advanceTimersByTime(STEP_S * 1000);
    await null; // lets a save or an export that has ended go on
    for (const run of frames) run(STEP_S);
  }
}

/**
 * @param {URL} html the page's `index.html`
 * @param {() => Promise<unknown>} load imports the page's script
 */
export async function openPage(html, load, search = "") {
  vi.resetModules();
  vi.useFakeTimers();
  frames = [];
  const { window } = new JSDOM(readFileSync(html, "utf8"), { url: `https://example.org/${search}` });
  window.HTMLElement.prototype.setPointerCapture = () => {};
  const { document } = window;
  for (const name of ["window", "document", "location", "navigator", "FormData", "innerWidth", "innerHeight"]) {
    vi.stubGlobal(name, window[name]);
  }
  vi.stubGlobal("addEventListener", window.addEventListener.bind(window));
  await load();
  await pass(0.5);

  const find = (label) =>
    [...document.querySelectorAll("button")].find(
      (b) => !b.closest("[hidden]") && `${b.getAttribute("aria-label") ?? b.ariaLabel ?? ""} ${b.textContent}`.includes(label),
    );
  const page = {
    document,
    state: () => document.body.dataset.flow,
    phone: () => ({ x: at.x, z: at.z, yaw: at.yaw }),
    /** What the phone points at from now on: a point, or null. */
    pointAt: (point) => (ground = point),
    has: (label) => Boolean(find(label)),
    /** Taps the button in sight that says `label`, without a pause after it. */
    tap(label) {
      const button = find(label);
      if (!button) throw new Error(`No button "${label}" in ${page.state()}`);
      button.click();
    },
    /** Taps one after the other, as slowly as a person does. */
    async press(...labels) {
      for (const label of labels) {
        page.tap(label);
        await pass(0.5);
      }
    },
    /** Moves a setting's slider. */
    set(name, value) {
      const input = document.querySelector(`input[name="${name}"]`);
      input.value = String(value);
      input.dispatchEvent(new window.Event("input"));
    },
    /** A finger on the stop area: `down`, `move` or `up`, at `x` px. */
    finger(kind, x = 100) {
      const area = document.querySelector("#stop, .zone, .cut");
      area.dispatchEvent(new window.PointerEvent(`pointer${kind}`, { pointerId: 1, clientX: x, clientY: 500, bubbles: true }));
    },
    /** A key on the element `selector` finds: `down` or `up`. */
    key(kind, key, selector, repeat = false) {
      const event = new window.KeyboardEvent(`key${kind}`, { key, repeat, bubbles: true, cancelable: true });
      document.querySelector(selector).dispatchEvent(event);
    },
    /** Another app comes to the front, as when the phone rings. */
    interrupt() {
      for (const [key, value] of [["hidden", true], ["visibilityState", "hidden"]]) {
        Object.defineProperty(document, key, { configurable: true, value });
      }
      document.dispatchEvent(new window.Event("visibilitychange"));
      delete document.hidden;
      delete document.visibilityState;
    },
  };
  return page;
}

/** For `afterEach`. */
export function closePage() {
  vi.useRealTimers();
  vi.unstubAllGlobals();
}

/** While a take runs: a finger that slides away turns the view and does not end
 *  it, a resting one ends it, at each length of the hold in `holds`. `again`
 *  gets back to recording. `turned` is the view's turn, radians. */
export async function checkHold(page, holds, again) {
  const seen = [];
  for (const holdS of holds) {
    page.set("holdS", holdS);
    const { yaw } = page.phone();
    page.finger("down", 100);
    page.finger("move", 145);
    page.finger("move", 200);
    await pass(holdS + 0.2);
    const slid = page.state();
    const turned = page.phone().yaw - yaw;
    page.finger("up", 200);
    page.finger("down", 100);
    page.finger("move", 135);
    await pass(holdS + 0.2);
    seen.push({ holdS, slid, turned, rested: page.state() });
    page.finger("up", 135);
    await pass(0.5);
    await again();
  }
  return seen;
}

/** While a take runs: `key` on `selector` let go halfway does not end it, one
 *  held on does, at each length of the hold in `holds`. */
export async function checkKey(page, key, selector, holds, again) {
  const seen = [];
  for (const holdS of holds) {
    page.set("holdS", holdS);
    page.key("down", key, selector);
    await pass(holdS / 2);
    page.key("up", key, selector);
    await pass(holdS);
    const brief = page.state();
    page.key("down", key, selector);
    await pass(holdS / 2);
    page.key("down", key, selector, true);
    await pass(holdS / 2 + 0.1);
    seen.push({ holdS, brief, held: page.state() });
    page.key("up", key, selector);
    await pass(0.5);
    await again();
  }
  return seen;
}
