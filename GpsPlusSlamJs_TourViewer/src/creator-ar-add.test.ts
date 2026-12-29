/**
 * Why these tests matter: "Add" is pressed outdoors, where the list's code
 * can take seconds to come or not come at all. The creator has to see that
 * it is on its way and that it failed, and a list they gave up must not
 * cover the scene later.
 */
import { describe, expect, it, vi } from "vitest";

import type { ArAddHost, ArAddList } from "./ar-add-host.js";
import { HostOutOfReach } from "./ar-edit-loader.js";
import type { ArEditPart } from "./ar-gesture-host.js";
import {
  creatorAddActions,
  selectCreatorAddList,
} from "./creator-add-slice.js";
import {
  ADD_BROKEN,
  ADD_NOT_LOADED,
  wireCreatorArAdd,
} from "./creator-ar-add.js";
import {
  createTourViewerSession,
  createTourViewerStore,
} from "./tour-viewer-session.js";

function setUp() {
  const store = createTourViewerStore();
  const ctx = createTourViewerSession(store);
  let press = (): void => undefined;
  const attributes = new Map<string, string>();
  const button = {
    disabled: false,
    setAttribute: (name: string, value: string) => attributes.set(name, value),
    addEventListener: (_type: string, run: () => void) => {
      press = run;
    },
  };
  const label = { textContent: "Add" };
  const say = vi.fn<(text: string) => void>();
  const page = { allowed: true };
  const pressed = vi.fn<() => void>();
  const list: ArAddList = { follow: vi.fn() };
  const createArAddList = vi.fn(() => list);
  const loads: { land: () => void; fail: (why: Error) => void }[] = [];
  const add = wireCreatorArAdd({
    host: { ctx, say } as unknown as ArAddHost,
    button: button as unknown as HTMLButtonElement,
    label,
    allowed: () => page.allowed,
    pressed,
    loader: {
      load: () =>
        new Promise((resolve, reject) => {
          loads.push({
            land: () => {
              resolve({ createArAddList } as unknown as ArEditPart);
            },
            fail: reject,
          });
        }),
      ahead: vi.fn(),
    },
  });
  store.subscribe(() => {
    // The page draws its buttons first.
    button.disabled = false;
    add.follow();
  });
  return {
    ...{ add, store, page, button, label, say, loads, createArAddList },
    pressed,
    busy: () => attributes.get("aria-busy"),
    press: () => {
      press();
    },
    now: () => selectCreatorAddList(store.getState()),
  };
}
const settled = () => new Promise((done) => setTimeout(done));

describe("pressing Add in AR", () => {
  // Why: a station's sheet can be long on its way. Come later it lay over the
  // list, and stayed open for the item the list placed.
  it("tells the page at once, so that a sheet on its way is given up; not while placing is locked", () => {
    const page = setUp();
    page.page.allowed = false;
    page.press();
    expect(page.pressed).not.toHaveBeenCalled();
    page.page.allowed = true;
    page.press();
    expect(page.pressed).toHaveBeenCalledOnce();
    expect(page.now()).toBe("opening");
  });

  it("shows that the list is on its way, then opens it, made once", async () => {
    const page = setUp();
    for (let i = 0; i < 2; i++) {
      page.press();
      expect(page.now()).toBe("opening");
      expect(page.label.textContent).toBe("Opening…");
      expect(page.button.disabled).toBe(true);
      expect(page.busy()).toBe("true");
      page.loads[i]?.land();
      await settled();
      expect(page.now()).toBe("open");
      expect(page.label.textContent).toBe("Add");
      expect(page.busy()).toBe("false");
      page.store.dispatch(creatorAddActions.listClosed());
    }
    expect(page.createArAddList).toHaveBeenCalledOnce();
    expect(page.say).not.toHaveBeenCalled();
  });

  it.each([
    ["no connection", new HostOutOfReach(), ADD_NOT_LOADED],
    ["code that broke off", new TypeError("Failed to fetch"), ADD_BROKEN],
  ])("says %s and can be pressed again", async (_what, why, words) => {
    const page = setUp();
    page.press();
    page.loads[0]?.fail(why);
    await settled();
    expect(page.now()).toBe("closed");
    expect(page.label.textContent).toBe("Add");
    expect(page.say.mock.calls).toEqual([[words]]);
    page.press();
    expect(page.now()).toBe("opening");
  });

  it.each(["land", "fail"] as const)(
    "stays closed when the visit ended meanwhile (%s)",
    async (end) => {
      const page = setUp();
      page.press();
      page.add.endVisit();
      page.loads[0]?.[end](new HostOutOfReach());
      await settled();
      expect(page.now()).toBe("closed");
      expect(page.say).not.toHaveBeenCalled();
    },
  );

  it("shows that a chosen file is being read, and opens nothing meanwhile", () => {
    const page = setUp();
    page.store.dispatch(creatorAddActions.fileReading());
    expect(page.label.textContent).toBe("Reading…");
    expect(page.button.disabled).toBe(true);
    page.press();
    expect(page.now()).toBe("closed");
    page.store.dispatch(creatorAddActions.fileRead());
    expect(page.label.textContent).toBe("Add");
    expect(page.button.disabled).toBe(false);
  });

  it("does nothing while placing is locked", () => {
    const page = setUp();
    page.page.allowed = false;
    page.press();
    expect(page.now()).toBe("closed");
    expect(page.loads).toEqual([]);
  });
});
