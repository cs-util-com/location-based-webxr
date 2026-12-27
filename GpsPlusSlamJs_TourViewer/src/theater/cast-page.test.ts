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
  expect($<HTMLButtonElement>("form button").disabled).toBe(true);
  name.value = called;
  name.dispatchEvent(new Event("input"));
  $("form").dispatchEvent(new Event("submit", { cancelable: true }));
  await vi.waitFor(() => expect(page().dataset["layer"]).toBe("figure"));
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
