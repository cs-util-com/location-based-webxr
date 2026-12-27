// @vitest-environment jsdom
/**
 * Why these tests matter: the page is worked with a thumb. A slider that
 * makes a step of each pixel fills the undo, a back gesture that leaves the
 * page loses the place, and a button that can be pressed twice adds somebody
 * twice.
 */
import { Blob as NodeBlob } from "node:buffer";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { theaterBed } from "../test-support/theater-bed";
import { theaterPhone, type TheaterPhone } from "../test-support/theater-phone";
import { MOST_FIGURES } from "./own-figure";
import { startTheaterPage } from "./theater-page";

HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
  if (!this.open) return;
  this.open = false;
  this.dispatchEvent(new Event("close"));
};
const HERE = dirname(fileURLToPath(import.meta.url));
const HTML = readFileSync(resolve(HERE, "../../theater.html"), "utf8");
const [, BODY] = /<body>([\s\S]*)<script type="module">/.exec(HTML)!;

let phone: TheaterPhone;
let stopped: AbortController;
const page = () => document.querySelector<HTMLElement>("#cast-page")!;
const $ = <T extends HTMLElement = HTMLElement>(selector: string): T =>
  page().querySelector<T>(selector)!;
const seen = () =>
  [...page().querySelectorAll<HTMLElement>(".who .stands span")].map(
    (one) => one.textContent,
  );
const click = (button: HTMLElement): void => {
  phone.wait(0.4);
  button.click();
};
const undoLabel = () => $('[data-does="undo"]').getAttribute("aria-label");
const isSheet = (is: string) =>
  vi.waitFor(() =>
    expect([
      $("dialog").dataset["is"],
      $("dialog").hasAttribute("open"),
    ]).toEqual([is, true]),
  );
async function pickFile(): Promise<void> {
  const input = $<HTMLInputElement>("#cast-file");
  const picture = new NodeBlob(["a picture"]);
  Object.defineProperty(input, "files", {
    ...{ value: [picture], configurable: true },
  });
  input.dispatchEvent(new Event("change"));
  await isSheet("name");
}
async function addAda(called = "Ada"): Promise<void> {
  await pickFile();
  const name = $<HTMLInputElement>("#cast-name");
  expect($<HTMLButtonElement>('form [type="submit"]').disabled).toBe(true);
  name.value = called;
  name.dispatchEvent(new Event("input"));
  $("form").dispatchEvent(new Event("submit", { cancelable: true }));
  await vi.waitFor(() => expect(page().dataset["layer"]).toBe("figure"));
  // The browser is there as well: jsdom loses a gesture that comes before.
  await vi.waitFor(() => expect(history.state).toEqual({ theaterLayer: 2 }));
}

async function openNewPlay(): Promise<void> {
  const begin = document.querySelector<HTMLButtonElement>("#begin")!;
  await vi.waitFor(() => expect(begin.disabled).toBe(false));
  await vi.waitFor(() =>
    expect(document.querySelector("#start-page")).toHaveProperty(
      "dataset.card",
      "welcome",
    ),
  );
  click(begin);
  await vi.waitFor(() => expect(page().hidden).toBe(false));
}

beforeEach(async () => {
  // Those of jsdom cannot be read.
  vi.stubGlobal("Blob", NodeBlob);
  history.replaceState(null, "");
  document.body.innerHTML = BODY!;
  phone = theaterPhone(theaterBed().page());
  stopped = new AbortController();
  startTheaterPage(document, phone.device, "", stopped.signal);
  await openNewPlay();
});
afterEach(() => {
  phone.leaveAr();
  stopped.abort();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("begins with one main button, and puts somebody on the stage", async () => {
  expect($(".main").textContent).toBe("Add somebody");
  expect(document.querySelector<HTMLElement>("#start-page")!.hidden).toBe(true);
  click($(".main"));
  await isSheet("add");
  await addAda();
  await vi.waitFor(() => expect(phone.large.prove).toHaveBeenCalled());
  expect($<HTMLInputElement>("#figure-name").value).toBe("Ada");
  click($('[data-does="back"]'));
  expect(seen()).toEqual(["Ada"]);
  expect($(".main").textContent).toBe("Act it");
  expect(phone.large.dispose).toHaveBeenCalledTimes(1);
});

it("closes one layer with each back gesture", async () => {
  click($(".main"));
  await isSheet("add");
  await pickFile();
  history.back();
  await isSheet("add");
  history.back();
  await vi.waitFor(() => expect($("dialog").hasAttribute("open")).toBe(false));
  expect(page().hidden).toBe(false);
  history.back();
  await vi.waitFor(() => expect(page().hidden).toBe(true));
});

it("has the focus where the person goes on, on each layer", async () => {
  // Why this test matters: a layer that takes the button with the focus away
  // sends a keyboard and a screen reader back to the top of the document.
  const at = () => document.activeElement;
  expect(at()).toBe($("h1"));
  click($(".main"));
  await isSheet("add");
  expect(at()).toBe($("#cast-asks"));
  await addAda();
  expect(at()).toBe($(".one"));
  expect($(".one").getAttribute("aria-label")).toBe("Ada");
  click($('[data-does="back"]'));
  expect(at()?.textContent).toBe("Ada");
  // Undo stays under the finger that taps it again.
  click($(".who .stands"));
  $('[data-does="undo"]').focus();
  click($('[data-does="undo"]'));
  expect(page().dataset["layer"]).toBe("stage");
  expect(at()).toBe($("h1"));
  click($('[data-does="redo"]'));
  click($(".who .stands"));
  click($(".remove"));
  expect(at()).toBe($("h1"));
  click($('[data-does="undo"]'));
  click($('[data-does="back"]'));
  expect(page().hidden).toBe(true);
  expect(at()).toBe(document.querySelector("#card-cast"));
});

it("has tabs that are worked with arrow keys, and name their panels", async () => {
  click($(".main"));
  await addAda();
  const tabs = () => [...page().querySelectorAll<HTMLElement>("[role=tab]")];
  const [picture, head, height] = tabs();
  const press = (key: string): void => {
    const event = new KeyboardEvent("keydown", {
      ...{ key, bubbles: true, cancelable: true },
    });
    document.activeElement!.dispatchEvent(event);
  };
  picture!.focus();
  for (const [key, there] of [
    ["ArrowRight", head],
    ["End", height],
    ["ArrowRight", picture],
    ["ArrowLeft", height],
    ["Home", picture],
  ] as const) {
    press(key);
    expect(document.activeElement).toBe(there);
    expect(there!.getAttribute("aria-selected")).toBe("true");
    expect(tabs().filter((tab) => tab.tabIndex === 0)).toEqual([there]);
    const panel = document.getElementById(
      there!.getAttribute("aria-controls")!,
    );
    expect(panel?.hidden).toBe(false);
    expect(panel?.getAttribute("role")).toBe("tabpanel");
    expect(panel?.getAttribute("aria-labelledby")).toBe(there!.id);
  }
  // One that the page paints has no tabs, and nothing that belongs to one.
  click($('[data-does="back"]'));
  click($(".more"));
  await isSheet("add");
  click(
    [...page().querySelectorAll<HTMLElement>(".tiles .choice")].find(
      (tile) => tile.textContent === "King",
    )!,
  );
  await isSheet("name");
  $("form").dispatchEvent(new Event("submit", { cancelable: true }));
  await vi.waitFor(() =>
    expect($<HTMLInputElement>("#figure-name").value).toBe("King"),
  );
  expect(page().querySelector("[role=tabpanel]")).toBeNull();
});

it("offers only those who still fit", async () => {
  click($(".main"));
  for (let i = 0; i < MOST_FIGURES; i++) {
    await isSheet("add");
    await addAda(`Ada ${i}`);
    click($('[data-does="back"]'));
    click($(".more"));
  }
  await isSheet("add");
  const tiles = [
    ...page().querySelectorAll<HTMLElement>(".tiles .choice"),
  ].filter((tile) => !tile.matches(":disabled, [inert]"));
  expect(tiles.map((tile) => tile.textContent?.trim())).toEqual([
    ...["King", "Jester", "Squirrel"],
  ]);
  expect($('[data-sheet="add"] .trouble').textContent).toBe(
    `A play can have ${MOST_FIGURES} figures of its own. King, Jester, and Squirrel still fit.`,
  );
});

it("takes the name from the field with a back gesture", async () => {
  click($(".main"));
  await addAda();
  const name = $<HTMLInputElement>("#figure-name");
  const write = (text: string): void => {
    name.focus();
    name.value = text;
    name.dispatchEvent(new Event("input"));
  };
  write("Cleo");
  name.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  expect(name.value).toBe("Ada");
  write("Bea");
  history.back();
  await vi.waitFor(() => expect(page().dataset["layer"]).toBe("stage"));
  expect(seen()).toEqual(["Bea"]);
});

it("makes one step of a slider, when the finger lets go", async () => {
  click($(".main"));
  await addAda();
  $('[data-is="height"]').click();
  const slider = $<HTMLInputElement>(".slider");
  for (const value of ["1.5", "1.2", "0.9"]) {
    slider.value = value;
    slider.dispatchEvent(new Event("input"));
  }
  expect($("output").textContent).toBe("0.90\u00a0m");
  expect(undoLabel()).toBe("Undo adding Ada");
  slider.dispatchEvent(new Event("change"));
  expect(undoLabel()).toBe("Undo the height of Ada");
  click($('[data-does="undo"]'));
  expect(undoLabel()).toBe("Undo adding Ada");
  expect($("output").textContent).toBe("1.70\u00a0m");
});

it("shows the height that is stored after a finger that chose none", async () => {
  // Why this test matters: a browser tells of no change when a slider ends
  // where it began. The page waited for it, and showed no other height again.
  click($(".main"));
  await addAda();
  $('[data-is="height"]').click();
  const slider = $<HTMLInputElement>(".slider");
  const drag = (...values: string[]): void => {
    for (const value of values) {
      slider.value = value;
      slider.dispatchEvent(new Event("input"));
    }
  };
  drag("1.2");
  slider.dispatchEvent(new Event("change"));
  drag("1.5", "1.2");
  click($('[data-does="undo"]'));
  expect($("output").textContent).toBe("1.70\u00a0m");
  expect(slider.valueAsNumber).toBe(1.7);

  // It is closed under the finger.
  drag("1.5");
  click($('[data-does="back"]'));
  click($(".who .stands"));
  expect($("output").textContent).toBe("1.70\u00a0m");
  expect(slider.valueAsNumber).toBe(1.7);
});

it("puts the slider back when the height cannot be changed now", async () => {
  const { behind, withoutBehind } = phone.device.castPictures;
  behind.mockResolvedValue("plain");
  withoutBehind.mockReturnValueOnce(new Promise(() => undefined));
  click($(".main"));
  await addAda();
  const cut = $<HTMLButtonElement>(".notice button");
  await vi.waitFor(() => expect($(".notice").hidden).toBe(false));
  click(cut);
  expect(cut.textContent).toBe("Taking it away");
  $('[data-is="height"]').click();
  const slider = $<HTMLInputElement>(".slider");
  slider.value = "1.2";
  slider.dispatchEvent(new Event("input"));
  slider.dispatchEvent(new Event("change"));
  expect($("output").textContent).toBe("1.70\u00a0m");
  expect(slider.valueAsNumber).toBe(1.7);
});

it("moves the neck with a finger anywhere, and makes one step of it", async () => {
  click($(".main"));
  await addAda();
  $('[data-is="head"]').click();
  await vi.waitFor(() => expect(phone.large.show).toHaveBeenCalled());
  const large = $(".large");
  large.setPointerCapture = () => undefined;
  const finger = (type: string, clientY: number): void => {
    const event = new MouseEvent(type, { clientY, bubbles: true });
    Object.assign(event, { pointerId: 1 });
    Object.defineProperty(event, "isPrimary", { value: true });
    large.dispatchEvent(event);
  };
  const before = Number.parseFloat($(".neck").style.top);
  finger("pointerdown", 200);
  finger("pointermove", 217);
  expect(Number.parseFloat($(".neck").style.top)).toBeCloseTo(before + 17);
  expect(undoLabel()).toBe("Undo adding Ada");
  finger("pointerup", 217);
  expect(undoLabel()).toBe("Undo the neck of Ada");
  expect(Number.parseFloat($(".neck").style.top)).toBeCloseTo(before + 17);
  // The browser takes the finger away.
  finger("pointerdown", 200);
  finger("pointermove", 260);
  finger("pointercancel", 260);
  expect(Number.parseFloat($(".neck").style.top)).toBeCloseTo(before + 17);
});

it("shows the picture itself where no 3D can be drawn", async () => {
  phone.device.showFigure.mockImplementation(() => {
    throw new Error("no WebGL");
  });
  click($(".main"));
  await addAda();
  expect($(".large .standing").hidden).toBe(false);
  expect($(".large .stands span").textContent).toBe("Ada");
});

it("draws an outline again when its name changes", async () => {
  // Why this test matters: the outline of a picture that is lost has the name
  // on it, large, right above the field in which it was just changed.
  phone.device.readFigure.mockRejectedValue(new Error("the disk is busy"));
  click($(".main"));
  await addAda();
  const { show } = phone.large;
  await vi.waitFor(() => expect(show).toHaveBeenCalledTimes(1));
  const name = $<HTMLInputElement>("#figure-name");
  name.value = "Bea";
  name.dispatchEvent(new Event("change"));
  await vi.waitFor(() => expect(show).toHaveBeenCalledTimes(2));
});

it("offers no way out while a change is written", async () => {
  // Why this test matters: a "Cancel" that can be tapped and does nothing
  // looks like a page that hangs.
  const close = $<HTMLButtonElement>(".close");
  const back = $<HTMLButtonElement>('[data-does="back"]');
  click($(".main"));
  let read: () => void = () => undefined;
  const { make } = phone.device.castPictures;
  const picture = await make({ picture: new NodeBlob(["a"]) as Blob });
  make.mockReturnValueOnce(new Promise((ok) => (read = () => ok(picture))));
  const picking = pickFile();
  await vi.waitFor(() =>
    expect($("dialog > .said").textContent).toBe("Reading the picture"),
  );
  // Nothing is written yet.
  expect(close.disabled).toBe(false);
  read();
  await picking;
  const name = $<HTMLInputElement>("#cast-name");
  name.value = "Ada";
  name.dispatchEvent(new Event("input"));
  phone.page.holdOf = /figure-/;
  $("form").dispatchEvent(new Event("submit", { cancelable: true }));
  expect(close.disabled).toBe(true);
  expect(back.disabled).toBe(true);
  await vi.waitFor(() => {
    phone.page.release();
    expect(page().dataset["layer"]).toBe("figure");
  });
  expect(back.disabled).toBe(false);
});

it("says what it cut, and has a way back to the whole picture", async () => {
  const { ofSheet, make } = phone.device.castPictures;
  const made = await make({ picture: new NodeBlob(["one"]) as Blob });
  make.mockClear();
  const look = { ...made.look, hasMouths: true as const };
  const figure = { poses: 8 as const, made: { ...made, look } };
  let cut: () => void = () => undefined;
  ofSheet.mockImplementationOnce((_, { onFound }) => {
    onFound();
    return new Promise((resolve) => (cut = () => resolve(figure)));
  });
  click($(".main"));
  await isSheet("add");
  expect($(".cut-from").hidden).toBe(true);
  const picking = pickFile();
  const line = $("dialog > .said");
  expect(line.textContent).toBe("Cutting the poses");
  expect(line.getAttribute("aria-busy")).toBe("true");
  expect($<HTMLButtonElement>(".close").disabled).toBe(false);
  cut();
  await picking;
  const inForm = $("form .cut-from");
  expect(inForm.hidden).toBe(false);
  expect(inForm.querySelector("p")!.textContent).toBe(
    "Cut from a sheet of 8 poses.",
  );
  // The key that ends the name must not take the cut back.
  const back = inForm.querySelector("button")!;
  expect(back.type).toBe("button");
  click(back);
  await vi.waitFor(() => expect(inForm.hidden).toBe(true));
  expect(make).toHaveBeenCalledTimes(1);
  expect($("dialog").dataset["is"]).toBe("name");
  click($(".close"));
  await isSheet("add");
  ofSheet.mockResolvedValueOnce(figure);
  await addAda();
  const atFigure = $(".panel .cut-from");
  expect(atFigure.hidden).toBe(false);
  click(atFigure.querySelector("button")!);
  await vi.waitFor(() => expect(atFigure.hidden).toBe(true));
  expect(undoLabel()).toBe("Undo the picture of Ada");
});

it("asks again for a picture that did not come, when its layer opens", async () => {
  const { pictureOf, readFigure, characters } = phone.device;
  const { paintFace } = characters;
  const facesOf = (id: string) =>
    paintFace.mock.calls.filter(([one]) => one === id).length;
  const image = () => $<HTMLImageElement>(".who img");
  const back = (): void => click($('[data-does="back"]'));
  const away = (): void => click($(".who .stands"));
  paintFace.mockRejectedValueOnce(new Error("no memory"));
  click($(".main"));
  await isSheet("add");
  const [failed] = paintFace.mock.calls[0]!;
  expect(facesOf(failed)).toBe(1);
  pictureOf.mockClear();
  pictureOf.mockRejectedValueOnce(new Error("no memory"));
  await addAda();
  back();
  await vi.waitFor(() => expect(pictureOf).toHaveBeenCalledTimes(1));
  expect(image().hasAttribute("src")).toBe(false);
  away();
  back();
  await vi.waitFor(() => expect(image().hasAttribute("src")).toBe(true));
  // It is there now, and is not asked for again.
  away();
  back();
  expect(pictureOf).toHaveBeenCalledTimes(2);

  click($(".more"));
  await isSheet("add");
  expect(facesOf(failed)).toBe(2);
  // One whose file could not be read stands there as an outline until then.
  readFigure.mockRejectedValue(new Error("the disk is busy"));
  await addAda("Bea");
  back();
  await vi.waitFor(() => expect(pictureOf).toHaveBeenCalledTimes(3));
  const outline = pictureOf.mock.calls.at(-1)![1];
  expect(outline?.instead).toBeUndefined();
  readFigure.mockResolvedValue({ idle: document.createElement("canvas") });
  away();
  back();
  await vi.waitFor(() => expect(pictureOf).toHaveBeenCalledTimes(4));
  expect(pictureOf.mock.calls.at(-1)![1]?.instead).toBeDefined();
  click($(".more"));
  await isSheet("add");
  expect(facesOf(failed)).toBe(2);
});

it("says on the page why AR did not start", async () => {
  click($(".main"));
  await addAda();
  click($('[data-does="back"]'));
  phone.device.openAr.mockRejectedValueOnce(new Error("no AR"));
  click($(".main"));
  await vi.waitFor(() =>
    expect($("footer .said").textContent).toBe(
      "AR did not start. Tap Act it to try again.",
    ),
  );
  expect($("footer .said").classList).toContain("bad");
});
