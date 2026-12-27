// @vitest-environment jsdom
/**
 * Why these tests matter: while an older unsaved draft is undecided nothing
 * of the tour may change, and the creator must see the question before a
 * character is typed, an item is dragged or a file is read. One control
 * without the check would lose what was typed or read into it. The page's
 * controls are held by default here, so the tests also cover controls that
 * do not exist yet.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { askFirst, guardPageControls, PASSES } from "./edit-lock.js";
import { LOOK_ONLY_ATTR } from "./look-only.js";

describe("askFirst", () => {
  // Why: a held command must not run at all, not even its first half: some
  // write a file to the draft before the tour changes.
  it("runs nothing of a held command, and answers as named", async () => {
    let may = false;
    const mayEdit = vi.fn(() => may);
    const ran: string[] = [];
    const commands = askFirst(
      mayEdit,
      {
        rename: (to: string) => {
          ran.push(to);
          return "written";
        },
        read: (file: string) => {
          ran.push(file);
          return Promise.resolve(file);
        },
        look: () => "seen",
        cap: 3,
      },
      {
        rename: () => "refused",
        read: () => Promise.resolve("none"),
        look: PASSES,
        cap: PASSES,
      },
    );
    expect(commands.rename("a")).toBe("refused");
    expect(await commands.read("f")).toBe("none");
    expect(ran).toEqual([]);
    expect(mayEdit).toHaveBeenCalledTimes(2);
    expect([commands.look(), commands.cap]).toEqual(["seen", 3]);
    expect(mayEdit).toHaveBeenCalledTimes(2);
    may = true;
    expect(commands.rename("a")).toBe("written");
    expect(await commands.read("f")).toBe("f");
    expect(ran).toEqual(["a", "f"]);
  });
});

describe("guardPageControls", () => {
  let holding = true;
  let asked = 0;
  /** What reached the page's own listeners. */
  let reached: string[] = [];
  let end: () => void = () => undefined;

  beforeEach(() => {
    holding = true;
    asked = 0;
    reached = [];
    document.body.innerHTML = `
      <input id="line" type="text" value="Gate" />
      <textarea id="prose">Gate</textarea>
      <input id="fixed" type="text" value="1" readonly />
      <select id="pick"><option>a</option><option>b</option></select>
      <label id="tag"><input id="tick" type="checkbox" /></label>
      <input id="level" type="range" />
      <input id="files" type="file" hidden />
      <span class="grip" id="grip"></span>
      <span data-move="x" id="move"></span>
      <button id="play" type="button">Play</button>
      <div ${LOOK_ONLY_ATTR}><input id="search" type="text" /><input
        id="scrub" type="range" /></div>`;
    end = guardPageControls(document, {
      holding: () => holding,
      mayEdit: () => {
        if (holding) asked += 1;
        return !holding;
      },
    });
    for (const type of ["keydown", "pointerdown", "click", "drop"]) {
      document.body.addEventListener(type, (e) => {
        reached.push(`${type}:${(e.target as Element).id}`);
      });
    }
  });
  afterEach(() => {
    end();
    document.body.replaceChildren();
  });

  const at = <T extends HTMLElement = HTMLInputElement>(id: string): T =>
    document.getElementById(id) as T;
  /** `event` on the element; true when it was taken from it. */
  const send = (id: string, event: Event): boolean => {
    at(id).dispatchEvent(event);
    return event.defaultPrevented;
  };
  const key = (id: string, k: string, more: KeyboardEventInit = {}) =>
    send(
      id,
      new KeyboardEvent("keydown", {
        key: k,
        bubbles: true,
        cancelable: true,
        ...more,
      }),
    );
  const mouse = (id: string, type: string, pointerType?: string) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true });
    if (pointerType !== undefined) {
      Object.defineProperty(event, "pointerType", { value: pointerType });
    }
    return send(id, event);
  };
  const dropped = (id: string, types: string[]) => {
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: { types } });
    return send(id, event);
  };

  // Why: the first character must bring the question, not land in a field
  // whose text is then in no tour and no draft.
  it("a text field takes no character: read-only once entered, and the first key asks", () => {
    for (const id of ["line", "prose"]) {
      asked = 0;
      at(id).focus();
      expect(at(id).readOnly, id).toBe(true);
      expect(asked, id).toBe(0);
      for (const k of ["a", " ", "Backspace", "Delete", "Enter"]) {
        expect(key(id, k), `${id} ${k}`).toBe(true);
      }
      expect(key(id, "v", { ctrlKey: true })).toBe(true);
      expect(key(id, "x", { metaKey: true })).toBe(true);
      // AltGr+Q types a character.
      expect(key(id, "@", { ctrlKey: true, altKey: true })).toBe(true);
      expect(asked, id).toBe(8);
    }
    expect(reached).toEqual([]);
  });

  // Why: "Just look" has to let a person look: read a long field to its
  // end, copy from it, leave it.
  it("moving in a field, copying from it and leaving it ask nothing", () => {
    at("line").focus();
    for (const k of ["Tab", "Escape", "ArrowLeft", "End", "Shift", "F2"]) {
      expect(key("line", k), k).toBe(false);
    }
    expect(key("line", "c", { ctrlKey: true })).toBe(false);
    expect(key("prose", "ArrowDown")).toBe(false);
    expect(mouse("line", "pointerdown", "mouse")).toBe(false);
    expect(mouse("line", "click", "mouse")).toBe(false);
    expect(mouse("play", "click")).toBe(false);
    expect(asked).toBe(0);
    // In a one-line field up and down step its number.
    expect(key("line", "ArrowDown")).toBe(true);
    expect(asked).toBe(1);
  });

  // Why: on a touch screen a read-only field opens no keyboard, so no key
  // ever comes: without this a tap would do nothing and say nothing.
  it("a tap into a text field asks", () => {
    expect(mouse("line", "click", "touch")).toBe(true);
    expect(asked).toBe(1);
  });

  // Why: these change the tour with the press itself, and a picker opened
  // for a file that is then refused wastes the person's choice.
  it("a switch, a list, a slider, a file picker and a grip ask at the press", () => {
    for (const id of ["pick", "tick", "level", "grip", "move"]) {
      asked = 0;
      expect(mouse(id, "pointerdown"), id).toBe(true);
      expect(mouse(id, "mousedown"), id).toBe(true);
      expect(key(id, "ArrowDown"), id).toBe(true);
      expect(asked, id).toBe(3);
    }
    // A label's press is a click on its box.
    at("tag").click();
    expect(at("tick").checked).toBe(false);
    asked = 0;
    at("files").click();
    expect(asked).toBe(1);
    expect(reached.filter((r) => !r.endsWith(":tag"))).toEqual([]);
  });

  // Why: a dropped file is read, and written to the draft, before the tour
  // changes; a text dropped into a field nobody entered is not read-only yet.
  it("a dropped file asks and goes no further, and a text into a field too", () => {
    expect(dropped("play", ["Files"])).toBe(true);
    expect(dropped("line", ["text/plain"])).toBe(true);
    expect(asked).toBe(2);
    expect(reached).toEqual([]);
    expect(dropped("play", ["text/plain"])).toBe(false);
  });

  // Why: the search, the start card and a player change no tour. Holding
  // them would leave "Just look" without them.
  it("controls marked as look only are left alone", () => {
    at("search").focus();
    expect(at("search").readOnly).toBe(false);
    expect(key("search", "a")).toBe(false);
    expect(mouse("scrub", "pointerdown")).toBe(false);
    expect(dropped("search", ["Files"])).toBe(false);
    expect(asked).toBe(0);
  });

  // Why: once answered, the field a person comes back to has to take their
  // words at the first key; a field the page itself locked has to stay so.
  it("after the answer a field held here opens again, one the page locked does not", () => {
    at("line").focus();
    key("fixed", "a");
    expect(asked).toBe(0);
    expect(at("line").readOnly).toBe(true);
    holding = false;
    expect(key("line", "a")).toBe(false);
    expect(at("line").readOnly).toBe(false);
    at("fixed").focus();
    key("fixed", "a");
    expect(at("fixed").readOnly).toBe(true);
    expect(mouse("tick", "pointerdown")).toBe(false);
    expect(asked).toBe(0);
  });
});
