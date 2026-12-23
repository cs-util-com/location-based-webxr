// @vitest-environment jsdom
/**
 * Why these tests matter: a file that is wrong, a browser that cannot draw
 * and a picture that stops each need their own words and one way on. Whatever
 * is refused here comes from real files through the real reader; only the
 * picture is a stand-in, as jsdom draws nothing.
 */
import { Blob as NodeBlob, File as NodeFile } from "node:buffer";

import { packFilesAsZip } from "gps-plus-slam-app-framework/storage";
import { Group } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { plyOf, tinyPackage } from "../checks/splat-view/tiny-package.js";
import { createRunLog } from "../splat-trainer/run-log.js";
import type { WalkedLine } from "../splat-view/splat-package-format.js";
import { type MountedViewer, mountSplatViewer } from "./viewer-page.js";
import type { ViewerStage } from "./viewer-stage.js";
import { TROUBLES } from "./viewer-words.js";

let mounted: MountedViewer | null = null;

beforeEach(() => {
  // jsdom's own cannot be read as a stream, which the zip needs.
  vi.stubGlobal("Blob", NodeBlob);
  vi.stubGlobal("File", NodeFile);
  vi.stubGlobal("matchMedia", () =>
    Object.assign(new EventTarget(), { matches: false }),
  );
  Element.prototype.setPointerCapture = () => undefined;
});
afterEach(() => {
  mounted?.dispose();
  mounted = null;
  document.body.textContent = "";
  vi.unstubAllGlobals();
});

/** A stage that has everything in the picture at once. */
function fakeStage() {
  const held = new Map<number, { shown: number }>();
  const stage: ViewerStage = {
    layer: {
      group: new Group(),
      add: (number) => {
        held.set(number, { shown: 1 });
        return Promise.resolve({ kind: "loaded" });
      },
      setShown: () => undefined,
      setOpacity: (number, shown) => void held.set(number, { shown }),
      remove: (number) => void held.delete(number),
      drawn: () => Promise.resolve(true),
      settled: (number) => held.has(number),
      stats: () => ({
        stretches: [...held.keys()].map((number) => ({
          number,
          splats: 1,
          shown: true,
          bounds: { min: [0, 0, 0], max: [1, 1, 1] },
        })),
        splatsShown: held.size,
        bounds: null,
      }),
      dispose: () => held.clear(),
    },
    graphics: "a stand-in",
    resize: () => undefined,
    narrowFov: () => 1,
    paint: () => undefined,
    above: () => ({ position: [0, 30, 0], yaw: 0, pitch: -1 }),
    draw: vi.fn(),
    dispose: vi.fn(),
  };
  return stage;
}

function setup(canDraw = true) {
  const root = document.createElement("div");
  document.body.append(root);
  const stages: ViewerStage[] = [];
  let lose = (): void => {};
  const log = createRunLog({ storage: null, now: () => 0 });
  mounted = mountSplatViewer(root, {
    win: window,
    options: { keep: 2, handOver: null },
    log,
    canDraw: () => canDraw,
    touch: true,
    makeStage: (_host, hooks) => {
      lose = hooks.onLost;
      const stage = fakeStage();
      stages.push(stage);
      return stage;
    },
  });
  const q = (sel: string): HTMLElement => {
    const el = root.querySelector<HTMLElement>(sel);
    if (el === null) throw new Error(`no ${sel}`);
    return el;
  };
  const choose = (blob: Blob, name = "walk-splat.zip"): void => {
    const input = q("#file") as HTMLInputElement;
    Object.defineProperty(input, "files", {
      configurable: true,
      value: [new File([blob], name)],
    });
    input.dispatchEvent(new Event("change"));
  };
  const phase = (name: string) =>
    vi.waitFor(() => expect(root.dataset.phase).toBe(name), {
      timeout: 4000,
      interval: 5,
    });
  return { root, q, choose, phase, stages, log, lose: () => lose() };
}

const PLY = plyOf([{ position: [0, 0, 0], colour: [1, 0, 0], radiusM: 1 }]);
const LINE: WalkedLine = [
  Array.from({ length: 61 }, (_, i) => ({
    atM: i,
    position: [0, 1.5, -i] as const,
    look: [0, 0, -1] as const,
  })),
];
const walk = () => tinyPackage([PLY, PLY], "gpu", LINE);

describe("a file that is opened", () => {
  it("is shown on its line, with where one is and what to do", async () => {
    const { q, choose, phase, log } = setup();
    expect(q("#log").hidden).toBe(true);
    choose(await walk());
    await phase("view");
    expect(q("#here").textContent).toBe("Stretch 1 of 2: sharp");
    expect(q("#metres").textContent).toBe("0 m of 60 m");
    expect(q("#act").textContent).toBe("Walk");
    expect(q("#say").textContent).toMatch(/^Swipe up/);
    expect(q("#log").hidden).toBe(false);
    // What comes back from a phone must not say whose walk it is.
    expect(log.text()).toContain("opening a file of");
    expect(log.text()).not.toContain("walk-splat");
  });

  it("says why it is only looked at when it has no line", async () => {
    const { q, choose, phase } = setup();
    choose(await tinyPackage([PLY, PLY]));
    await phase("view");
    expect(q("#say").textContent).toMatch(/does not say where you walked/);
    expect(q("#dot").hidden).toBe(true);
    expect(q("#act").textContent).toBe("Next stretch");
  });

  it("opens the card with the numbers one tap further", async () => {
    const { q, choose, phase } = setup();
    choose(await walk());
    await phase("view");
    q("#here").click();
    await vi.waitFor(() => expect(q("#card").hidden).toBe(false));
    expect(q("#card-long").textContent).toBe("This stretch turned out well.");
    expect((q("#card details") as HTMLDetailsElement).open).toBe(false);
    expect(q("#card-numbers").textContent).toContain("24.0 dB");
  });

  it("gives way to the next one", async () => {
    const { q, choose, phase, stages } = setup();
    choose(await walk());
    await phase("view");
    choose(new Blob(["no zip"]), "holiday.jpg");
    await phase("trouble");
    expect(stages[0]?.dispose).toHaveBeenCalled();
    choose(await walk());
    await phase("view");
    expect(q("#trouble").hidden).toBe(true);
  });
});

describe("a file that is refused", () => {
  const manifest = (change: object) =>
    packFilesAsZip([
      {
        path: "splat-package.json",
        data: JSON.stringify({
          format: "splat-package",
          version: 1,
          trainer: "gpu",
          placeholder: false,
          walk: null,
          line: null,
          stretches: [],
          ...change,
        }),
      },
    ]);
  it.each<[keyof typeof TROUBLES, () => Promise<Blob>]>([
    ["not-a-walk", () => Promise.resolve(new Blob(["no zip"]))],
    ["not-a-walk", () => packFilesAsZip([{ path: "a", data: "a" }])],
    ["practice", () => tinyPackage([null], "practice")],
    ["newer", () => manifest({ version: 9 })],
    ["damaged", async () => (await walk()).slice(0, 200)],
    ["damaged", () => manifest({ stretches: "none" })],
    ["damaged", () => tinyPackage([PLY.slice(0, -4)], "gpu", LINE)],
    ["unfinished", () => tinyPackage([null, null])],
  ])("is %s, with its name and one way on", async (kind, file) => {
    const { q, choose, phase } = setup();
    choose(await file(), "some-file.zip");
    await phase("trouble");
    expect(q("#trouble-title").textContent).toBe(TROUBLES[kind].title);
    expect(q("#trouble-file").textContent).toBe("some-file.zip");
    expect(q("#trouble-action").textContent).toBe(TROUBLES[kind].action?.label);
    expect(q("#trouble").hidden).toBe(false);
  });
});

describe("a browser that cannot", () => {
  it("is told before anything is read", async () => {
    const { q, choose, phase, stages } = setup(false);
    choose(await walk());
    await phase("trouble");
    expect(q("#trouble-title").textContent).toBe(TROUBLES["no-webgl"].title);
    expect(q("#trouble-action").hidden).toBe(true);
    expect(stages).toHaveLength(0);
  });

  it("goes on where the person was after the picture was lost", async () => {
    const page = setup();
    page.choose(await walk());
    await page.phase("view");
    page
      .q("#line")
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      );
    page.lose();
    await page.phase("trouble");
    page.q("#trouble-action").click();
    await page.phase("view");
    expect(page.stages).toHaveLength(2);
    expect(page.stages[0]?.dispose).toHaveBeenCalled();
    expect(page.q("#metres").textContent).toBe("1 m of 60 m");
  });

  // Why: without it a person waits a whole minute before a cover, as the
  // renderer itself says nothing.
  it("is told at once when the page's policy refuses the workers", async () => {
    const { q, choose, phase, log } = setup();
    choose(await walk());
    await phase("view");
    document.dispatchEvent(
      Object.assign(new Event("securitypolicyviolation"), {
        violatedDirective: "worker-src",
        blockedURI: "blob",
      }),
    );
    await phase("trouble");
    expect(q("#trouble-title").textContent).toBe(TROUBLES.stuck.title);
    expect(log.text()).toContain("policy refused worker-src");
  });
});
