// @vitest-environment jsdom
/**
 * Why these tests matter: somebody types here with a thumb. A field that is
 * filled anew while they type moves the caret, a back gesture that skips the
 * text loses their place, and a button that means another thing under the
 * finger uses a text that is not ready.
 */
import { Blob as NodeBlob } from "node:buffer";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { theaterBed } from "../test-support/theater-bed";
import { theaterPhone, type TheaterPhone } from "../test-support/theater-phone";
import { startTheaterPage } from "./theater-page";

HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
  if (!this.open) return;
  this.open = false;
  this.dispatchEvent(new Event("close"));
};
const HTML = readFileSync("theater.html", "utf8");
const [, BODY] = /<body>([\s\S]*)<script type="module">/.exec(HTML)!;

let phone: TheaterPhone;
let stopped: AbortController;
const $ = <T extends HTMLElement = HTMLElement>(selector: string): T =>
  document.querySelector<T>(`#cast-page ${selector}`)!;
const paper = () => $<HTMLTextAreaElement>("#cast-text");
const layer = () =>
  document.querySelector<HTMLElement>("#cast-page")!.dataset["layer"];
const click = (selector: string): void => {
  phone.wait(0.4);
  $(selector).click();
};
function type(text: string): void {
  paper().value = text;
  paper().dispatchEvent(new Event("input"));
}

async function openTextPage(): Promise<void> {
  vi.stubGlobal("Blob", NodeBlob);
  history.replaceState(null, "");
  document.body.innerHTML = BODY!;
  phone = theaterPhone(theaterBed().page());
  stopped = new AbortController();
  startTheaterPage(document, phone.device, "", stopped.signal);
  const begin = document.querySelector<HTMLButtonElement>("#begin")!;
  await vi.waitFor(() => expect(begin.disabled).toBe(false));
  await vi.waitFor(() =>
    expect(document.querySelector("#start-page")).toHaveProperty(
      ...(["dataset.card", "welcome"] as const),
    ),
  );
  phone.wait(0.4);
  begin.click();
  await vi.waitFor(() => expect(layer()).toBe("stage"));
  click(".entry");
  await vi.waitFor(() => expect(history.state).toEqual({ theaterLayer: 2 }));
}
beforeEach(openTextPage);
afterEach(() => {
  phone.leaveAr();
  stopped.abort();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("is a layer of its own, which the back gesture closes with the text", async () => {
  expect(layer()).toBe("text");
  expect(document.activeElement).toBe($("h1"));
  type("King: Who?");
  history.back();
  await vi.waitFor(() => expect(layer()).toBe("stage"));
  expect($(".entry").textContent).toContain("King: Who?");
  expect(document.activeElement).toBe($(".entry"));
});

it("leaves the field alone while somebody types", () => {
  const set = vi.spyOn(paper(), "setSelectionRange");
  type("Ada: M");
  type("Ada: Me");
  expect(set).not.toHaveBeenCalled();
  expect($(".done").textContent).toBe("Done");
  expect($(".paper-ways").hidden).toBe(true);
});

it("pastes once, and shows that it waits", async () => {
  let give = (_text: string): void => undefined;
  phone.device.clipboard.read.mockReturnValueOnce(
    new Promise((done) => (give = done)),
  );
  click(".done");
  click(".done");
  expect($(".done").getAttribute("aria-busy")).toBe("true");
  expect(paper().readOnly).toBe(true);
  expect(phone.device.clipboard.read).toHaveBeenCalledTimes(1);
  give("King: Who?");
  await vi.waitFor(() => expect(paper().value).toBe("King: Who?"));
  // A second tap was meant for the paste.
  $(".done").click();
  expect(layer()).toBe("text");
});

// Why this test matters: a field changes the line ends of a text that Windows
// wrote. Compared with that text it is another one with each step of the page,
// and the paper jumps to its top under whoever reads it.
it("stays where it was with a text that Windows wrote", async () => {
  phone.device.clipboard.read.mockResolvedValueOnce(
    "King: One.\r\nJester: Two.\rKing: Three.",
  );
  click(".done");
  const text = "King: One.\nJester: Two.\nKing: Three.";
  await vi.waitFor(() => expect(paper().value).toBe(text));
  await vi.waitFor(() => expect(paper().readOnly).toBe(false));
  paper().setSelectionRange(12, 12);
  click(".copy-prompt");
  await vi.waitFor(() =>
    expect($(".script-state p").textContent).toContain("Copied"),
  );
  expect(paper().selectionStart).toBe(12);
});

it("asks who speaks, and closes both layers with the answer", async () => {
  type("Ada: Me.\nBob: No.");
  click(".done");
  await vi.waitFor(() => expect($("dialog").dataset["is"]).toBe("speakers"));
  const [ada, bob] = document.querySelectorAll("select");
  expect([ada!.value, bob!.value]).toEqual(["new", "new"]);
  bob!.value = "";
  bob!.dispatchEvent(new Event("change"));
  const use = '[data-sheet="speakers"] button';
  expect($<HTMLButtonElement>(use).disabled).toBe(true);
  // The list under the finger is still the same one.
  expect(bob!.isConnected).toBe(true);
  bob!.value = "new";
  bob!.dispatchEvent(new Event("change"));
  click(use);
  expect(layer()).toBe("stage");
  expect($("dialog").hasAttribute("open")).toBe(false);
  const names = [...document.querySelectorAll("#cast-page .who .stands span")];
  expect(names.map((one) => one.textContent)).toEqual(["Ada", "Bob"]);
  await vi.waitFor(() => expect(history.state).toEqual({ theaterLayer: 1 }));
});
