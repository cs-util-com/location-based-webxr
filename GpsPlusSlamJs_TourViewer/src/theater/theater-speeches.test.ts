// @vitest-environment jsdom
/**
 * Why these tests matter: from a finger on the strip to the file on the disk
 * and the voice in the ear many parts have to fit, and each of them is tested
 * by itself. Here a finger moves a speech in the real page.
 */
import { Blob as NodeBlob, File as NodeFile } from "node:buffer";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  openLast,
  record,
  storedScene,
  theaterBed,
} from "../test-support/theater-bed";
import { theaterPhone, type TheaterPhone } from "../test-support/theater-phone";
import {
  NEW_SCENE,
  theaterDocumentActions as act,
  theaterDocumentReducer as reduce,
} from "../theater-document";
import { startTheaterPage } from "./theater-page";

// jsdom has no modal dialogs.
HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
  this.open = true;
};

const HERE = dirname(fileURLToPath(import.meta.url));
const HTML = readFileSync(resolve(HERE, "../../theater.html"), "utf8");
const [, BODY] = /<body>([\s\S]*)<script type="module">/.exec(HTML)!;
const RATE = 100;

let bed: ReturnType<typeof theaterBed>;
let phone: TheaterPhone;
let stopped: AbortController;
let sceneId: string;

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T =>
  document.querySelector<T>(selector)!;
const flow = () => $("#ar-overlay").dataset["flow"];
const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) =>
      b.closest("[hidden]") === null &&
      (b.getAttribute("aria-label") ?? b.textContent) === label,
  );
const tap = (label: string): void => {
  phone.wait(0.4);
  button(label)!.click();
};
const frame = () => phone.run(0.1);
const speeches = () => [...document.querySelectorAll<HTMLElement>(".speech")];
/** How many px a second is wide: the first speech is 1.2 s long, with its
 *  room. */
const at = (n: number) => Number.parseFloat(speeches()[n]!.style.left);
const wide = (n: number) => Number.parseFloat(speeches()[n]!.style.width);
const head = () => $(".time").textContent;
const sounding = () =>
  phone.context.started.filter((one) => one.stoppedAt === null).length;
const starts = async (): Promise<readonly number[]> => {
  const { takes } = await storedScene(bed.disk, sceneId);
  return takes.map((take) => take.startS);
};

const finger = (
  type: string,
  clientX: number,
  target: Element = $(".lanes"),
): void => {
  const event = new MouseEvent(type, { clientX, bubbles: true });
  target.dispatchEvent(Object.assign(event, { pointerId: 1, isPrimary: true }));
};
/** Pulls what is at `from` in the lane of speech `n` by `by` px. */
function pull(n: number, from: number, by: number): void {
  finger("pointerdown", from, speeches()[n]!.closest(".lane")!);
  finger("pointermove", from + Math.sign(by) * 5);
  finger("pointermove", from + Math.sign(by) * 5 + by);
  frame();
}
const plays = () =>
  vi.waitFor(() => {
    frame();
    expect(button("Pause")).toBeDefined();
  });

/** The king plays from 0 and the jester from 6 on, 10 s each. Each says
 *  something from 1 to 2 and from 4 to 6 of his take. */
async function store(): Promise<void> {
  const page = bed.page();
  const held = await openLast(page);
  let state = reduce(undefined, act.sceneOpened(NEW_SCENE));
  for (const [actorId, startS] of [
    ["king", 0],
    ["jester", 6],
  ] as const) {
    const take = await record(held, 10, { actorId, startS });
    await held.save(take.takeId);
    state = reduce(state, act.takeRecorded(take));
    state = reduce(state, act.takeKept(take));
  }
  await held.saveScene(state.scene);
  page.die();
  [sceneId] = (await bed.disk.list("")).folders as [string];
}

/** The page with that scene in AR, its takes open and read. */
async function openTakes(): Promise<void> {
  vi.stubGlobal("Blob", NodeBlob);
  vi.stubGlobal("File", NodeFile);
  HTMLElement.prototype.setPointerCapture = vi.fn();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 400, 40),
  );
  bed = theaterBed();
  await store();
  document.body.innerHTML = BODY!;
  phone = theaterPhone(bed.page());
  phone.context.decode = () => ({
    rate: RATE,
    samples: Float32Array.from({ length: 10 * RATE }, (_, i) => {
      const s = i / RATE;
      const isSaid = (s >= 1 && s < 2) || (s >= 4 && s < 6);
      return isSaid ? 0.5 * (-1) ** i : 0;
    }),
  });
  stopped = new AbortController();
  startTheaterPage(document, phone.device, "", stopped.signal);
  await vi.waitFor(() =>
    expect($("#status").textContent).toBe("The scene has 2 takes."),
  );
  await vi.waitFor(() =>
    expect($<HTMLButtonElement>("#start").disabled).toBe(false),
  );
  $("#start").click();
  await vi.waitFor(() => expect(flow()).toBe("placing"));
  frame();
  tap("Put the stage here");
  expect(flow()).toBe("takes");
  await vi.waitFor(() => {
    frame();
    expect(speeches()).toHaveLength(4);
  });
}
beforeEach(openTakes);
afterEach(() => {
  phone.leaveAr();
  stopped.abort();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("tidying up", () => {
  const places = () =>
    speeches().map((one) => Math.round(at(speeches().indexOf(one))));

  // Why this test matters: it changes the whole play at once. Whoever listens
  // to it must be able to leave it, and to take it back after that.
  it("is shown, left, kept, stored and undone", async () => {
    const before = places();
    const scene = JSON.stringify(await storedScene(bed.disk, sceneId));
    tap("Tidy up 3 pauses");
    await plays();
    expect(sounding()).toBeGreaterThan(0);
    const numbers = [...document.querySelectorAll(".short-numbers span")];
    expect(numbers.map((one) => one.textContent)).toEqual([
      "2.0\u00a0s0.4\u00a0s",
      "1.0\u00a0s0.4\u00a0s",
      "2.0\u00a0s0.4\u00a0s",
    ]);
    const short = places();
    expect(short[0]).toBe(before[0]);
    expect(short[3]).toBeLessThan(before[3]! - 100);
    expect($(".dock p").textContent).toContain("3 pauses get shorter");
    // A finger that slides on a speech moves the lanes, and not the play.
    pull(2, short[2]! + 20, -40);
    finger("pointerup", 0);
    tap("Leave it as it was");
    frame();
    expect(button("Pause")).toBeUndefined();
    expect(places()).toEqual(before);
    expect(JSON.stringify(await storedScene(bed.disk, sceneId))).toBe(scene);

    tap("Tidy up 3 pauses");
    await plays();
    tap("Keep");
    frame();
    expect(places()).toEqual(short);
    expect(button("Pause")).toBeDefined();
    expect(button("Tidy up 3 pauses")).toBeUndefined();
    await vi.waitFor(async () => {
      const [king, jester] = (await storedScene(bed.disk, sceneId)).takes;
      expect(king!.pauses).toHaveLength(1);
      // 1.6 s and 0.6 s of quiet are gone before his first word.
      expect(jester!.startS).toBeCloseTo(3.8, 1);
    });
    tap("Undo tidying up");
    await plays();
    expect(places()).toEqual(before);
    await vi.waitFor(async () =>
      expect(JSON.stringify(await storedScene(bed.disk, sceneId))).toBe(scene),
    );
  });
});

describe("a finger on a speech", () => {
  it("moves it with all behind it, stores that and plays the place", async () => {
    // 40 px a second: the jester's first word is at 6.9.
    const before = at(2);
    expect(before).toBeCloseTo(276, -1);
    pull(2, before + 20, -40);
    expect(at(2)).toBeCloseTo(before - 40, 0);
    expect(at(0)).toBeCloseTo(36, -1);
    // Nothing is stored or heard while the finger is down.
    expect(await starts()).toEqual([0, 6]);
    expect(sounding()).toBe(0);
    expect($(".pull").hidden).toBe(false);
    finger("pointerup", before);
    await plays();
    expect(sounding()).toBeGreaterThan(0);
    await vi.waitFor(async () => {
      const [king, jester] = await starts();
      expect(king).toBe(0);
      expect(jester).toBeCloseTo(5, 1);
    });
    // The king says his last word at 6, and the jester comes in there: it
    // plays from 2 s before the jester's first word.
    expect(head()).toMatch(/^0:0[34]/);
  });

  it("is undone, done again, and heard each time", async () => {
    pull(2, at(2) + 20, -40);
    finger("pointerup", 0);
    await plays();
    const moved = at(2);
    tap("Undo move Jester");
    await plays();
    expect(at(2)).toBeCloseTo(moved + 40, 0);
    expect(sounding()).toBeGreaterThan(0);
    await vi.waitFor(async () => expect((await starts())[1]).toBe(6));
    tap("Redo move Jester");
    await plays();
    expect(at(2)).toBeCloseTo(moved, 0);
    expect((await starts())[1]).toBeCloseTo(5, 1);
  });

  // Why this test matters: one voice that came too early is put right without
  // the talk behind it, and what is stored must say the same as the strip.
  it("moves only its character, stores that, and takes it back", async () => {
    const before = [0, 1, 2, 3].map(at);
    const lane = speeches()[1]!.closest(".lane")!;
    finger("pointerdown", at(1) + 30, lane);
    finger("pointerup", at(1) + 30);
    finger("click", at(1) + 30);
    await plays();
    button("Only this character")!.click();
    pull(1, at(1) + 30, 140);
    finger("pointerup", 0);
    await plays();
    const after = [0, 1, 2, 3].map(at);
    // He begins after the jester now, who stays with all he says.
    expect(after[1]! - before[1]!).toBeCloseTo(140, 0);
    const others = (all: readonly number[]) => [all[0], all[2], all[3]];
    expect(others(after)).toEqual(others(before));
    await vi.waitFor(async () => {
      const { takes } = await storedScene(bed.disk, sceneId);
      expect(takes[0]!.pauses![0]!.lengthS).toBeCloseTo(1.8 + 3.5, 1);
      expect(takes[1]!.startS).toBe(6);
      expect(takes[1]).not.toHaveProperty("pauses");
    });
    tap("Undo move King");
    await plays();
    expect([0, 1, 2, 3].map(at)).toEqual(before);
  });

  // Why this test matters: what the finger still held was made of the undone
  // play when it let go: at a place nobody was shown, and redo was gone.
  it("lets go of a speech that is held when a second hand undoes", async () => {
    pull(2, at(2) + 20, -40);
    finger("pointerup", 0);
    await plays();
    pull(2, at(2) + 20, 60);
    tap("Undo move Jester");
    finger("pointerup", 0);
    await plays();
    await vi.waitFor(async () => expect((await starts())[1]).toBe(6));
    expect(button("Redo move Jester")).toBeDefined();
  });

  it("crops an end after a tap, which is stored", async () => {
    const [left, full] = [at(1), wide(1)];
    const lane = speeches()[1]!.closest(".lane")!;
    finger("pointerdown", left + 30, lane);
    finger("pointerup", left + 30);
    finger("click", left + 30);
    await plays();
    expect(speeches()[1]!.classList).toContain("picked");
    pull(1, left + full + 13, -40);
    expect(button("Pause")).toBeUndefined();
    finger("pointerup", 0);
    await plays();
    expect(wide(1)).toBeCloseTo(full - 40, 0);
    expect(at(1)).toBe(left);
    const { takes } = await storedScene(bed.disk, sceneId);
    expect(takes[0]!.pauses).toHaveLength(1);
    // Outside of AR the person is told that the words are still in the file.
    phone.leaveAr();
    phone.wait(0.4);
    $("#dots").click();
    expect($("#crop-note").hidden).toBe(false);
    expect($("#crop-note").textContent).toMatch(/^Cropped words stay in/);
  });

  it("puts back what was cropped, and then nobody has to be told", async () => {
    const full = wide(1);
    finger("pointerdown", at(1) + 30, speeches()[1]!.closest(".lane")!);
    finger("pointerup", at(1) + 30);
    finger("click", at(1) + 30);
    await plays();
    pull(1, at(1) + full + 13, -40);
    finger("pointerup", 0);
    await plays();
    // As far as it was found, and no further.
    pull(1, at(1) + wide(1) + 13, 200);
    finger("pointerup", 0);
    await plays();
    expect(wide(1)).toBeCloseTo(full, 0);
    await vi.waitFor(async () => {
      const scene = await storedScene(bed.disk, sceneId);
      expect(scene.takes[0]!.pauses).toBeUndefined();
    });
    phone.leaveAr();
    phone.wait(0.4);
    $("#dots").click();
    expect($("#crop-note").hidden).toBe(true);
  });

  it("changes nothing once the page is busy with something else", async () => {
    // Why this test matters: a second hand can tap a button meanwhile. What
    // is on its way into the file must not change under it.
    const before = at(2);
    pull(2, before + 20, -40);
    let answer = (): void => undefined;
    phone.device.handOver.mockImplementationOnce(async () => {
      await new Promise<void>((go) => (answer = go));
      return true;
    });
    tap("Export the scene");
    expect(flow()).toBe("exporting");
    finger("pointermove", 100);
    finger("pointerup", 100);
    frame();
    expect(button("Pause")).toBeUndefined();
    await vi.waitFor(() => {
      answer();
      expect(flow()).toBe("exported");
    });
    tap("Done");
    frame();
    expect(at(2)).toBeCloseTo(before, 0);
    expect(await starts()).toEqual([0, 6]);
  });
});
