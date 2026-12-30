// @vitest-environment jsdom
/**
 * Why these tests matter: nothing outside of the uppermost sheet can be tapped.
 * A note that stays behind, with the Undo of a delete, cannot be used.
 */
import { beforeEach, expect, it } from "vitest";

import { createPageSheets } from "./page-sheets";

// jsdom has no modal dialogs.
HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
HTMLDialogElement.prototype.close = function () {
  if (!this.open) return;
  this.open = false;
  this.dispatchEvent(new Event("close"));
};

beforeEach(() => {
  document.body.innerHTML = `
    <dialog id="low"><button class="close"></button></dialog>
    <dialog id="top"><button class="close"></button></dialog>
    <div id="notes"></div>`;
});
const one = <T extends HTMLElement>(id: string): T =>
  document.querySelector<T>(id)!;

it("the notes go into the sheet that opens, and back as each closes", () => {
  const notes = one("#notes");
  const [low, top] = [
    one<HTMLDialogElement>("#low"),
    one<HTMLDialogElement>("#top"),
  ];
  const sheets = createPageSheets([low, top], notes);
  sheets.open(low);
  expect(notes.parentElement).toBe(low);
  sheets.open(top);
  expect(notes.parentElement).toBe(top);
  top.querySelector("button")!.click();
  expect(notes.parentElement).toBe(low);
  sheets.closeAll();
  expect(notes.parentElement).toBe(document.body);
  expect(sheets.isAnyOpen()).toBe(false);
});
