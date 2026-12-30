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
import type { ViewerOptions } from "./viewer-options.js";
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
  vi.restoreAllMocks();
  document.body.textContent = "";
  vi.unstubAllGlobals();
});

type Add = ViewerStage["layer"]["add"];

/** A stage that has everything in the picture at once. */
function fakeStage(
  add: Add = () => Promise.resolve({ kind: "loaded" }),
  appears = true,
) {
  const held = new Map<number, { shown: number }>();
  const stage: ViewerStage = {
    layer: {
      group: new Group(),
      add: async (number, stretch) => {
        const added = await add(number, stretch);
        if (added.kind === "loaded") held.set(number, { shown: 1 });
        return added;
      },
      setShown: () => undefined,
      setOpacity: (number, shown) => void held.set(number, { shown }),
      remove: (number) => void held.delete(number),
      drawn: () => Promise.resolve(true),
      settled: (number) => appears && held.has(number),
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
    drawnSize: () => ({ width: 618, height: 1373 }),
    resize: () => undefined,
    narrowFov: () => 1,
    halfView: () => ({ side: 0.5, up: 0.7 }),
    paint: vi.fn(),
    above: () => ({ position: [0, 30, 0], yaw: 0, pitch: -1 }),
    draw: vi.fn(),
    dispose: vi.fn(),
  };
  return stage;
}

function setup({
  canDraw = true,
  handOver = null,
  add,
  appears,
}: {
  canDraw?: boolean;
  /** Whether a loaded stretch gets into the picture. */
  appears?: boolean;
  handOver?: ViewerOptions["handOver"];
  add?: Add;
} = {}) {
  const root = document.createElement("div");
  document.body.append(root);
  const stages: ViewerStage[] = [];
  let lose = (): void => {};
  const log = createRunLog({ storage: null, now: () => 0 });
  mounted = mountSplatViewer(root, {
    win: window,
    options: { keep: 2, handOver },
    log,
    canDraw: () => canDraw,
    touch: true,
    makeStage: (_host, hooks) => {
      lose = hooks.onLost;
      const stage = fakeStage(add, appears);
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
/** Cut short: refused when it is read. */
const BAD = PLY.slice(0, -4);
const LINE: WalkedLine = [
  Array.from({ length: 61 }, (_, i) => ({
    atM: i,
    position: [0, 1.5, -i] as const,
    look: [0, 0, -1] as const,
  })),
];
const walk = () => tinyPackage([PLY, PLY], "gpu", LINE);

// Why this test matters: whoever comes here without a saved walk has nothing
// to open, and nothing else says where one is made.
it("leads whoever has no saved walk to the page that makes one", () => {
  const { q } = setup();
  expect(q("#open a").getAttribute("href")).toBe("../");
});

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
    // What is drawn, not the page's own pixels: it decides how slow it is.
    expect(log.text()).toContain("picture 618 x 1373 px");
    expect(log.text()).not.toContain("walk-splat");
  });

  // Why: a visitor made one splat of one walk; "stretch 1 of 1" names a part
  // of something they never saw parts of.
  it("never says stretch when the walk is one piece", async () => {
    for (const line of [LINE, null]) {
      const { root, q, choose, phase } = setup();
      choose(await tinyPackage([PLY], "gpu", line));
      await phase("view");
      expect(q("#here").textContent).toBe("Your walk: sharp");
      q("#here").click();
      await vi.waitFor(() =>
        expect(q("#card-title").textContent).toBe("Your walk: 0 to 30 m"),
      );
      expect(q("#card-long").textContent).toBe("Your walk turned out well.");
      const heard = [...root.querySelectorAll("*")].flatMap((e) =>
        [...e.attributes]
          .filter((a) => a.name.startsWith("aria-"))
          .map((a) => a.value),
      );
      expect(`${root.textContent ?? ""} ${heard.join(" ")}`).not.toMatch(
        /stretch/i,
      );
      mounted?.dispose();
      mounted = null;
    }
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
    const { q, choose, phase, stages } = setup({ canDraw: false });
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

  /** What a browser says when the page's policy refused something. */
  const refused = (violatedDirective: string, blockedURI: string): void =>
    void document.dispatchEvent(
      Object.assign(new Event("securitypolicyviolation"), {
        ...{ violatedDirective, blockedURI },
      }),
    );
  /** A picture that never comes. */
  const never: Add = () => new Promise(() => undefined);

  // Why: without it a person waits a whole minute before a cover, as the
  // renderer itself says nothing.
  it.each([
    ["the workers", "worker-src", "blob"],
    ["the WebAssembly", "script-src", "wasm-eval"],
  ])(
    "is told at once when the page's policy refuses %s",
    async (_what, ...of) => {
      const { q, choose, phase, log } = setup({ add: never });
      choose(await walk());
      await vi.waitFor(() => expect(log.text()).toContain("graphics card"));
      refused(...of);
      await phase("trouble");
      expect(q("#trouble-title").textContent).toBe(TROUBLES.stuck.title);
      expect(log.text()).toContain(`policy refused ${of[0]}`);
    },
  );

  // Why: an extension's script or a picture that is refused says nothing of
  // the renderer, and a view that is there works whatever is refused later.
  it("is not stopped by a refusal the picture does not need", async () => {
    const waiting = setup({ add: never });
    waiting.choose(await walk());
    await vi.waitFor(() =>
      expect(waiting.log.text()).toContain("graphics card"),
    );
    refused("script-src-elem", "https://example.com/x.js");
    refused("script-src", "inline");
    refused("worker-src", "https://example.com/x.js");
    refused("img-src", "blob");
    expect(waiting.root.dataset.phase).toBe("opening");
    expect(waiting.log.text()).toContain("policy refused img-src");
    mounted?.dispose();

    const working = setup();
    working.choose(await walk());
    await working.phase("view");
    refused("worker-src", "blob");
    refused("script-src", "wasm-eval");
    expect(working.root.dataset.phase).toBe("view");
    expect(working.log.text()).toContain("policy refused worker-src");
  });
});

// Why: a phone put away while a walk opens draws no frame. Taken for waiting,
// each time it was put away would bring "the picture does not come" nearer.
it("does not count the time in which the tab is hidden as waiting", async () => {
  let asked: FrameRequestCallback | null = null;
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => {
    asked = f;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {
    asked = null;
  });
  let now = 0;
  const frame = (ms: number): void => {
    now += ms;
    const f = asked;
    asked = null;
    f?.(now);
  };
  let hidden = false;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  const turn = (to: boolean): void => {
    hidden = to;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  const { root, choose, log } = setup({ appears: false });
  choose(await walk());
  await vi.waitFor(() => expect(log.text()).toContain("stretch 1:"));
  frame(16);
  for (let i = 0; i < 100; i++) {
    turn(true);
    // Some browsers still draw one now and then.
    frame(1000);
    turn(false);
    frame(60_000);
  }
  expect(root.dataset.phase).toBe("opening");
  // Seen time counts: the limit is a minute.
  for (let i = 0; i < 57; i++) frame(1000);
  expect(root.dataset.phase).toBe("opening");
  for (let i = 0; i < 4; i++) frame(1000);
  expect(root.dataset.phase).toBe("trouble");
});

// Why: the camera takes seconds for a long swipe. Words about the place it has
// not reached yet call a sharp picture foggy, or end a walk that still goes on.
it("speaks of the place in the picture, not of the one it is on its way to", async () => {
  const { q, choose, phase } = setup();
  choose(await walk());
  await phase("view");
  // As far as the walk goes, at once.
  q("#view").dispatchEvent(
    new WheelEvent("wheel", { deltaY: 9000, bubbles: true }),
  );
  const metre = (): number => parseInt(q("#metres").textContent, 10);
  await vi.waitFor(() => expect(metre()).toBeGreaterThan(0), {
    timeout: 2000,
    interval: 5,
  });
  expect(metre()).toBeLessThan(20);
  expect(q("#here").textContent).toBe("Stretch 1 of 2: sharp");
  expect(q("#line").getAttribute("aria-valuetext")).toContain("Stretch 1 of 2");
  expect(q("#say").textContent).toBe("");
});

describe("the picture of a walk", () => {
  /** Where the camera stood in each frame so far. */
  const places = (stage: ViewerStage | undefined) =>
    vi
      .mocked(stage!.draw)
      .mock.calls.map(([{ position }]) => position.map((x) => +x.toFixed(3)));

  /** Waits until the cover is closed ("1") or open ("0"). */
  const cover = (q: (sel: string) => HTMLElement, closed: "0" | "1") =>
    vi.waitFor(() => expect(q("#veil").style.opacity).toBe(closed), {
      timeout: 4000,
      interval: 5,
    });

  // Why: between two pieces nobody knows how the walk went. The person is
  // there at once behind the cover; a camera that glides there instead rushes
  // past places they left, or through a wall.
  it("never glides across a gap between two pieces of the line", async () => {
    const piece = (fromM: number, toM: number, x: number) =>
      Array.from({ length: toM - fromM + 1 }, (_, i) => ({
        atM: fromM + i,
        position: [x, 1.5, -fromM - i] as const,
        look: [0, 0, -1] as const,
      }));
    const line = [piece(0, 10, 0), piece(20, 60, 40)];
    const { q, choose, phase, stages } = setup();
    choose(await tinyPackage([PLY, PLY], "gpu", line));
    await phase("view");
    const press = (key: string) =>
      q("#line").dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true }),
      );
    for (let i = 0; i < 4; i++) press("ArrowRight");
    const left = [0, 1.5, -4];
    await vi.waitFor(() => expect(places(stages[0]).at(-1)).toEqual(left), {
      timeout: 4000,
    });
    const before = places(stages[0]).length;
    press("End");
    // The cover closes for the leap and opens again.
    for (const closed of ["1", "0"] as const) await cover(q, closed);
    const seen = new Set(places(stages[0]).slice(before).map(String));
    expect([...seen]).toEqual([String(left), String([40, 1.5, -60])]);
  });

  // Why: a stretch that is damaged is only found out when it is read, behind the
  // cover. The person then stands elsewhere, and a camera that glides there is
  // still under way when the cover opens.
  it.each([
    ["the goal of a leap", [0, 1.5, 0], [PLY, PLY, BAD], [0, 1.5, -59.8]],
    ["the first one", null, [BAD, PLY, PLY], [0, 1.5, -30]],
  ] as const)(
    "is at once where the person is put when a stretch is refused: %s",
    async (_what, from, plys, to) => {
      const line = Array.from({ length: 91 }, (_, atM) => ({
        atM,
        position: [0, 1.5, -atM] as const,
        look: [0, 0, -1] as const,
      }));
      const { q, choose, phase, stages } = setup();
      choose(await tinyPackage(plys, "gpu", [line]));
      await phase("view");
      if (from !== null) {
        q("#line").dispatchEvent(
          new KeyboardEvent("keydown", { key: "End", bubbles: true }),
        );
        await cover(q, "1");
      }
      await cover(q, "0");
      const seen = places(stages[0]).map(String);
      expect(seen.at(-1)).toBe(String(to));
      // Nothing between the places the person was put at.
      const put = [from ?? [0, 1.5, 0], [0, 1.5, -90], to].map(String);
      expect(seen.filter((x) => !put.includes(x))).toEqual([]);
    },
  );

  // Why: once the last stretch the line passes turns out to be damaged,
  // nobody stands on the line any more. A camera that stays on it looks from
  // there into nothing.
  it("leaves the line when what is left lies beside it", async () => {
    const line = [LINE[0]!.slice(0, 21)];
    const { q, choose, phase, stages } = setup();
    choose(await tinyPackage([PLY.slice(0, -4), PLY], "gpu", line));
    await phase("view");
    expect(q("#say").textContent).toMatch(/^The way you walked is damaged/);
    // The one that is left stands round 0, 0, 0 and is seen from before it.
    await vi.waitFor(() =>
      expect(places(stages[0]).at(-1)?.[2]).toBeGreaterThan(1),
    );
    expect(vi.mocked(stages[0]!.paint).mock.lastCall?.[0]).toEqual([]);
  });
});

// Why: on a phone nothing can be dropped, so without a button the saved file
// could not be opened from here.
it("offers the saved file when the page that made the walk is gone", async () => {
  vi.stubGlobal("BroadcastChannel", undefined);
  const { root, q, choose, phase } = setup({
    handOver: { from: "ab", stretch: null },
  });
  await phase("trouble");
  expect(q("#trouble-title").textContent).toBe(TROUBLES.gone.title);
  expect(q("#trouble-action").textContent).toBe("Try again");
  const dialog = vi.fn();
  q("#file").addEventListener("click", dialog);
  expect(q("#trouble-other").hidden).toBe(false);
  q("#trouble-other").click();
  expect(dialog).toHaveBeenCalledOnce();
  choose(new Blob(["no zip"]));
  await vi.waitFor(() =>
    expect(q("#trouble-title").textContent).toBe(TROUBLES["not-a-walk"].title),
  );
  expect(q("#trouble-other").hidden).toBe(true);
  expect(root.dataset.phase).toBe("trouble");
});

// Why: this is the only way off the line and back. A camera that jumps at
// either end makes a person lose where they are.
it("moves freely from the view there is, and goes back to the walk", async () => {
  const { root, q, choose, phase, stages, log } = setup();
  choose(await walk());
  await phase("view");
  const last = () => vi.mocked(stages[0]!.draw).mock.lastCall![0];
  const start = last().position;
  expect(q("#ways").hidden).toBe(true);
  q("#free").click();
  await vi.waitFor(() => expect(root.dataset.free).toBe("thumbs"));
  expect(q("#free").hidden).toBe(true);
  expect(q("#ways").hidden).toBe(false);
  expect(q("#act").textContent).toBe("Back to the walk");
  expect(q("#act").classList.contains("away")).toBe(false);
  expect(q("#say").textContent).toMatch(/^Left thumb moves/);
  expect(last().position).toEqual(start);

  q('[data-way="glide"]').click();
  await vi.waitFor(() =>
    expect(q('[data-way="glide"]').getAttribute("aria-pressed")).toBe("true"),
  );
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "e" }));
  await vi.waitFor(() =>
    expect(last().position[1]).toBeGreaterThan(start[1] + 0.2),
  );
  window.dispatchEvent(new KeyboardEvent("keyup", { key: "e" }));

  q("#act").click();
  await vi.waitFor(() => expect(last().position).toEqual(start), {
    timeout: 4000,
  });
  expect(root.dataset.free).toBe("");
  expect(q("#free").hidden).toBe(false);
  expect(log.text()).toContain("moves freely: glide");
  expect(log.text()).toContain("back on the walk");
});

// Why: a button that does nothing and says nothing looks broken.
it("moves freely also where no splat is solid", async () => {
  const { root, q, choose, phase } = setup();
  const haze = plyOf([
    { position: [0, 0, 0], colour: [1, 0, 0], radiusM: 1, opacity: 0.1 },
  ]);
  choose(await tinyPackage([haze, haze], "gpu", LINE));
  await phase("view");
  q("#free").click();
  await vi.waitFor(() => expect(root.dataset.free).toBe("thumbs"));
});
