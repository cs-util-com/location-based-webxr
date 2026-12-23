// @vitest-environment jsdom
/**
 * Why these tests matter: the draft question stands between the creator and
 * every edit, so it must be answerable by keyboard, must hold the page
 * behind it, and "Delete it" - storage work that cannot be taken back -
 * must show that it runs and say when it failed, with every answer offered
 * again.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { beforeEach, describe, expect, it } from "vitest";

import { wireDraftDialog, type DraftDialog } from "./draft-dialog.js";
import type { DraftOfferView } from "./draft-offer.js";

const PAGE = new DOMParser().parseFromString(
  readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), "../../edit.html"),
    "utf8",
  ),
  "text/html",
);

const byId = <T extends HTMLElement = HTMLButtonElement>(id: string): T => {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`no #${id}`);
  return found as T;
};

const VIEW: DraftOfferView = {
  text: "Unsaved work is still on this device: 2 changes.",
  deleting: false,
  failed: null,
};

let dialog: DraftDialog;
let given: string[];
const show = (view: DraftOfferView | null) => {
  dialog.render(view, () => ({
    restore: () => void given.push("restore"),
    justLook: () => void given.push("look"),
    deleteIt: () => {
      given.push("delete");
      return Promise.resolve();
    },
  }));
};

beforeEach(() => {
  document.body.replaceChildren(
    ...[...PAGE.body.childNodes].map((n) => document.importNode(n, true)),
  );
  byId("topbar").hidden = false;
  given = [];
  dialog = wireDraftDialog({
    backdrop: byId("draft-modal"),
    box: byId("draft-box"),
    text: byId("draft-text"),
    error: byId("draft-error"),
    restore: byId("draft-restore"),
    look: byId("draft-look"),
    remove: byId("draft-delete"),
  });
});

describe("the draft dialog", () => {
  // Why: the page behind it must take no key and no click, and the answer
  // that keeps the work is the one Enter gives.
  it("holds the page, focuses Restore, and gives both back when answered", () => {
    byId("tour-name").focus();
    expect(dialog.isOpen()).toBe(false);
    show(VIEW);
    expect(dialog.isOpen()).toBe(true);
    expect(byId("draft-text").textContent).toBe(VIEW.text);
    expect(document.activeElement?.id).toBe("draft-restore");
    expect(byId("draft-restore").classList.contains("primary")).toBe(true);
    expect(byId("topbar").inert).toBe(true);
    expect(byId("draft-modal").inert).not.toBe(true);
    show(null);
    expect(dialog.isOpen()).toBe(false);
    expect(byId("topbar").inert).toBe(false);
    expect(document.activeElement?.id).toBe("tour-name");
  });

  // Why: each button is one of three answers with very different ends.
  it("gives the answer pressed; Escape is Just look", () => {
    show(VIEW);
    byId("draft-restore").click();
    byId("draft-look").click();
    byId("draft-delete").click();
    dialog.escape();
    expect(given).toEqual(["restore", "look", "delete", "look"]);
  });

  // Why (async UI): "Delete it" is durable work. While it runs no second
  // answer may race it, and the focus must not fall out of the dialog.
  it("shows Delete it running with every answer off", () => {
    show(VIEW);
    byId("draft-delete").focus();
    show({ ...VIEW, deleting: true });
    expect(byId("draft-delete").textContent).toBe("Deleting...");
    for (const id of ["draft-restore", "draft-look", "draft-delete"]) {
      expect(byId(id).disabled, id).toBe(true);
    }
    expect(document.activeElement?.id).toBe("draft-box");
    dialog.escape();
    expect(given).toEqual([]);
  });

  // Why (async UI): a failed delete left the work where it was; said only
  // in a toast behind the dialog it would read as done.
  it("says a failed Delete it in the dialog and offers every answer again", () => {
    show(VIEW);
    show({ ...VIEW, deleting: true });
    show({ ...VIEW, failed: "It could not be deleted." });
    expect(byId("draft-error").hidden).toBe(false);
    expect(byId("draft-error").textContent).toBe("It could not be deleted.");
    expect(byId("draft-delete").textContent).toBe("Delete it");
    for (const id of ["draft-restore", "draft-look", "draft-delete"]) {
      expect(byId(id).disabled, id).toBe(false);
    }
    expect(document.activeElement?.id).toBe("draft-delete");
    show(VIEW);
    expect(byId("draft-error").hidden).toBe(true);
  });
});
