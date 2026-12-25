import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { canBegin, createShelf, openOf, othersOf } from "./shelf.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const idsOf = (scenes) => scenes.map((scene) => scene.id);

describe("the scenes on the phone", () => {
  it("puts the scene that was open back in its place", () => {
    // Why this test matters: a list whose order changes with every tap has to
    // be searched anew each time.
    const shelf = createShelf("four");
    shelf.open("crown");
    expect(idsOf(othersOf(shelf.state))).toEqual(["nut", "dusk", "winter"]);
  });

  it("makes no second empty scene, and leaves none behind", () => {
    const shelf = createShelf("four");
    shelf.begin();
    const { openId } = shelf.state;
    expect(canBegin(shelf.state)).toBe(false);
    shelf.begin();
    expect(shelf.state.openId).toBe(openId);
    shelf.open("nut");
    expect(shelf.state.scenes).toHaveLength(4);
  });

  it("keeps a name that is being written when something else is tapped", () => {
    // Why this test matters: on a phone the next tap often comes without
    // "Done", and the name would be lost in silence.
    const shelf = createShelf("four");
    shelf.startNaming();
    shelf.write("  The  found nut ");
    shelf.open("dusk");
    expect(shelf.state.scenes.find((scene) => scene.id === "nut").name).toBe("The found nut");
    expect(shelf.state.draft).toBeNull();
  });

  it("opens none by itself after the open one is deleted", () => {
    const shelf = createShelf("delete");
    shelf.remove();
    expect(openOf(shelf.state)).toBeNull();
    expect(idsOf(othersOf(shelf.state))).toEqual(["dusk", "crown", "winter"]);
  });
});

describe("a file", () => {
  it("never touches a scene that is there", () => {
    // Why this test matters: a file of a scene that was played on since would
    // take the newer takes away.
    const shelf = createShelf("four");
    const before = shelf.state.scenes;
    for (const file of ["mine", "mine"]) {
      shelf.openFile(file, 1);
      vi.advanceTimersByTime(1000);
    }
    expect(shelf.state.scenes.slice(0, 4)).toEqual(before);
    expect(shelf.state.scenes).toHaveLength(6);
    expect(shelf.state.notice.text).toBe("You had this scene already. This is a third copy.");
  });

  it.each(["other", "voiceless", "large"])("that is refused (%s) leaves the open scene open", (state) => {
    const shelf = createShelf(state);
    vi.runAllTimers();
    expect(shelf.state.notice.isBad).toBe(true);
    expect(openOf(shelf.state).id).toBe("nut");
    expect(shelf.state.scenes).toHaveLength(4);
  });

  it("that is called off never arrives", () => {
    const shelf = createShelf("opening");
    vi.advanceTimersByTime(6000);
    shelf.callOff();
    vi.runAllTimers();
    expect(shelf.state.scenes).toHaveLength(4);
    expect(openOf(shelf.state).id).toBe("nut");
  });

  it("does not arrive in the state that was chosen after it", () => {
    const shelf = createShelf("opened");
    shelf.load("first");
    vi.runAllTimers();
    expect(shelf.state.scenes).toEqual([]);
  });
});
