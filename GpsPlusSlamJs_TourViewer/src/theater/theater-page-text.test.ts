// @vitest-environment jsdom
/**
 * Why these tests matter: with a text the page asks for another tap than
 * without one. Whoever acts has it in one hand and looks at the stage: what is
 * told before the take, and what the thumb does in it, has to be true.
 */
import { Blob as NodeBlob, File as NodeFile } from "node:buffer";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  storedScene,
  theaterBed,
  writeScene,
} from "../test-support/theater-bed";
import { theaterPhone, type TheaterPhone } from "../test-support/theater-phone";
import { NEW_SCENE, type TheaterScene } from "../theater-document";
import { startTheaterPage } from "./theater-page";

const HERE = dirname(fileURLToPath(import.meta.url));
const HTML = readFileSync(resolve(HERE, "../../theater.html"), "utf8");
const [, BODY] = /<body>([\s\S]*)<script type="module">/.exec(HTML)!;
const SCENE = "00play000-text";
/** King, jester, king. */
const PARTS: TheaterScene["parts"] = [
  {
    lines: ["king", "jester", "king"].map((actorId, i) => ({
      ...{ id: `l${i}`, actorId, text: `Line ${i}.` },
    })),
  },
];

let bed: ReturnType<typeof theaterBed>;
let phone: TheaterPhone;
let stopped: AbortController;

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T =>
  document.querySelector<T>(`#ar-overlay ${selector}`)!;
const overlay = () => document.querySelector<HTMLElement>("#ar-overlay")!;
const flow = () => overlay().dataset["flow"];
const until = (wanted: string) => vi.waitFor(() => expect(flow()).toBe(wanted));
const words = () => $(".dock p").textContent;
const acts = () =>
  [...overlay().querySelectorAll<HTMLButtonElement>(".acts button")].map(
    (button) => button.textContent,
  );
const isSeen = (selector: string) => $(selector).closest("[hidden]") === null;
function tap(label: string): void {
  phone.wait(0.4);
  const all = [...overlay().querySelectorAll<HTMLButtonElement>("button")];
  const named = (b: HTMLElement) =>
    b.closest("[hidden]") === null &&
    (b.getAttribute("aria-label") ?? b.textContent.trim()) === label;
  const button = all.find(named);
  if (!button) throw new Error(`no button ${label}`);
  button.click();
}
/** The thumb comes down on its place. */
function touch(): void {
  phone.wait(0.4);
  $(".thumb").dispatchEvent(new Event("pointerdown"));
}

/** 5 s in which somebody speaks in the first and in the fourth. */
const twoSpeeches = () => {
  const samples = new Float32Array(500);
  samples.fill(0.5, 0, 100).fill(0.5, 300, 400);
  return { samples, rate: 100 };
};

async function openPage(search = ""): Promise<void> {
  // Another page has the scene as long as it lives.
  stopped?.abort();
  phone?.page.die();
  stopped = new AbortController();
  document.body.innerHTML = BODY!;
  phone = theaterPhone(bed.page());
  phone.context.decode = twoSpeeches;
  startTheaterPage(document, phone.device, search, stopped.signal);
  await vi.waitFor(() =>
    expect(
      document.querySelector<HTMLButtonElement>("#open-file")!.disabled,
    ).toBe(false),
  );
  document.querySelector<HTMLElement>("#start")!.click();
  await until("placing");
  phone.run(0.1);
  tap("Put the stage here");
}
/** `lane` is the name on the strip. */
function choose(lane: string): void {
  phone.wait(0.4);
  const names = [...overlay().querySelectorAll<HTMLElement>(".strip .name")];
  names.find((name) => name.textContent.includes(lane))!.click();
}
async function record(name: string): Promise<void> {
  tap(`Record the ${name}`);
  await until("countdown");
  phone.run(3);
  await until("recording");
}

beforeEach(() => {
  // Those of jsdom cannot be read.
  vi.stubGlobal("Blob", NodeBlob);
  vi.stubGlobal("File", NodeFile);
  HTMLElement.prototype.setPointerCapture = vi.fn();
  bed = theaterBed();
});
afterEach(() => {
  phone.leaveAr();
  phone.page.die();
  stopped.abort();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a take without a text", () => {
  // Why this test matters: most plays have none. Nothing of all this may be
  // seen in them, not even as an empty place.
  it("shows nothing of a text, before, while and after it is made", async () => {
    await writeScene(bed.disk, SCENE, NEW_SCENE);
    await openPage();
    const nothing = () => {
      expect(isSeen(".acting")).toBe(false);
      expect(isSeen(".pairs")).toBe(false);
      expect(overlay().hasAttribute("data-text")).toBe(false);
      expect(words()).not.toMatch(/text|line/i);
    };
    choose("King");
    expect(flow()).toBe("ready");
    nothing();
    tap("Record the King");
    await until("countdown");
    nothing();
    phone.run(3);
    await until("recording");
    nothing();
    expect(isSeen(".zone")).toBe(true);
    expect($(".zone span").textContent).toBe("Hold to end");
    expect(isSeen(".rec")).toBe(true);
  });
});

describe("a take with the text", () => {
  beforeEach(() => writeScene(bed.disk, SCENE, { ...NEW_SCENE, parts: PARTS }));

  // Why this test matters: this is the whole of it, as somebody goes through
  // it. There is one place for the thumb and not two.
  it("is acted with one place for the thumb, and ends by itself", async () => {
    await openPage();
    choose("King");
    expect(words()).toMatch(/^The text runs along, about 0:0\d\.$/);
    expect(acts()).toEqual(["Record the King"]);
    tap("Record the King");
    await until("countdown");
    // The first line can be read while it is counted.
    expect($(".play-text .now").textContent).toContain("Line 0.");
    expect(isSeen(".zone")).toBe(true);
    phone.run(3);
    await until("recording");
    expect(isSeen(".zone")).toBe(false);
    expect(isSeen(".rec")).toBe(false);
    phone.run(2);
    phone.speak();
    expect($(".thumb b").textContent).toBe("Done");
    touch();
    expect($(".play-text .now").textContent).toContain("Line 1.");
    expect($(".thumb").dataset["is"]).toBe("wait");
    while ($(".thumb").dataset["is"] === "wait") phone.run(0.1);
    expect($(".play-text .now").textContent).toContain("Line 2.");
    phone.run(2);
    phone.speak();
    touch();
    phone.run(0.1);
    await until("reviewing");
    expect(isSeen(".acting")).toBe(false);
    expect(words()).toMatch(/^The King's take, 0:0\d\. Not kept yet\. Step/);
  });

  // Why this test matters: who stops early must not find out later that half
  // of their part is missing.
  it("says how many lines are in a take that was stopped", async () => {
    await openPage();
    choose("King");
    await record("King");
    phone.run(2);
    phone.speak();
    touch();
    phone.run(1);
    tap("Stop");
    await until("reviewing");
    expect(words()).toContain("1 of 2 lines are in it.");
  });

  // Why this test matters: a take that is acted with the text begins with its
  // first line. A button that promises something else is a trap.
  it("offers no way to go on from an older take", async () => {
    await openPage();
    choose("King");
    await record("King");
    phone.run(2);
    phone.speak();
    touch();
    tap("Stop");
    await until("reviewing");
    tap("Keep");
    await until("kept");
    tap("Next character");
    await until("choosing");
    phone.wait(0.4);
    overlay().querySelector<HTMLElement>(".strip .block")!.click();
    await vi.waitFor(() => expect(acts()).toContain("Retake"));
    expect(acts()).not.toContain("Continue here");
    expect(words()).not.toContain("go on from there");
  });

  // Why this test matters: glass is weaker in the sun. It is there only for
  // who asks for it.
  it("is on paper unless the address asks for glass", async () => {
    await openPage();
    expect(overlay().dataset["script"]).toBeUndefined();
    phone.leaveAr();
    await openPage("?script=glass");
    expect(overlay().dataset["script"]).toBe("glass");
  });
});

describe("somebody who was recorded before the text came", () => {
  beforeEach(async () => {
    await writeScene(bed.disk, SCENE, NEW_SCENE);
    await openPage();
    choose("King");
    await record("King");
    for (let i = 0; i < 5; i++) {
      phone.run(1);
      phone.speak();
    }
    $(".zone").dispatchEvent(
      Object.assign(new MouseEvent("pointerdown"), { pointerId: 1 }),
    );
    phone.run(0.6);
    await until("reviewing");
    tap("Keep");
    await until("kept");
    phone.leaveAr();
    await vi.waitUntil(() => flow() === "not-in-ar");
    const stored = await storedScene(bed.disk, SCENE);
    await writeScene(bed.disk, SCENE, { ...stored, parts: PARTS });
    await openPage();
    choose("Jester");
  });

  // Why this test matters: nothing but a person knows whether two speeches are
  // those two lines. Until they say so the king is silent, and that is said.
  it("counts only after somebody has looked at it, and can be undone", async () => {
    await vi.waitFor(() =>
      expect(acts()).toEqual(["Record the Jester", "Match the King's lines"]),
    );
    expect(words()).toContain("stays silent in this take");
    tap("Match the King's lines");
    expect(isSeen(".pairs")).toBe(true);
    expect(words()).toContain("2 speeches for 2 lines.");
    const rows = [...overlay().querySelectorAll(".pairs button")];
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringMatching(/^0:0\d Line 0\.$/),
      expect.stringMatching(/^0:0\d Line 2\.$/),
    ]);
    tap("No");
    expect(isSeen(".pairs")).toBe(false);
    expect(words()).toContain("stays silent");
    tap("Match the King's lines");
    tap("Yes, they do");
    expect(isSeen(".pairs")).toBe(false);
    expect(words()).not.toContain("silent");
    expect(acts()).toEqual(["Record the Jester"]);
    await vi.waitFor(async () => {
      const { takes } = await storedScene(bed.disk, SCENE);
      expect(takes[0]!.lines).toHaveLength(2);
    });
  });
});
