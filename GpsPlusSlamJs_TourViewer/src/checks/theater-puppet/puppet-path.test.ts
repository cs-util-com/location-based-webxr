/**
 * Why these tests matter: the replay is half of what is judged. One that
 * begins at the wrong second or runs at another speed would show another
 * movement than the one that was led.
 */
import { describe, expect, it } from "vitest";
import { createPathKeeper } from "./puppet-path";
import type { PuppetState } from "../../theater/puppet-walk";

const stateAt = (x: number, yaw = 0): PuppetState => ({
  ...{ feet: [x, 0, 0], groundY: 0, isKnown: true, doing: "standing" },
  ...{ yaw, squash: 0, strayM: 0 },
});

describe("createPathKeeper", () => {
  it("has nothing before there are two moments", () => {
    const keeper = createPathKeeper();
    expect(keeper.path()).toBeNull();
    keeper.add(5, stateAt(0));
    expect(keeper.path()).toBeNull();
  });

  it("gives the last ten seconds, between the frames as well", () => {
    const keeper = createPathKeeper();
    for (let i = 0; i <= 60 * 25; i++) keeper.add(3 + i / 60, stateAt(i / 60));
    const path = keeper.path()!;
    expect(path.lastsS).toBeCloseTo(10, 1);
    expect(path.at(0).feet[0]).toBeCloseTo(15, 1);
    expect(path.at(4.321).feet[0]).toBeCloseTo(path.at(0).feet[0] + 4.321, 6);
    expect(path.at(99).feet[0]).toBeCloseTo(25, 6);
    expect(path.at(-1)).toEqual(path.at(0));
  });

  it("leaves a pause out", () => {
    const keeper = createPathKeeper();
    keeper.add(0, stateAt(0));
    keeper.add(0.1, stateAt(1));
    keeper.add(8, stateAt(2));
    keeper.add(8.1, stateAt(3));
    expect(keeper.path()!.lastsS).toBeCloseTo(0.2 + 1 / 60, 6);
  });

  it("turns the short way", () => {
    const keeper = createPathKeeper();
    keeper.add(0, stateAt(0, 3));
    keeper.add(0.1, stateAt(0, -3));
    expect(Math.abs(keeper.path()!.at(0.05).yaw)).toBeCloseTo(Math.PI, 6);
  });

  // The page may go on leading while it plays.
  it("is not changed by what comes after", () => {
    const keeper = createPathKeeper();
    keeper.add(0, stateAt(0));
    keeper.add(0.1, stateAt(1));
    const path = keeper.path()!;
    keeper.add(0.2, stateAt(2));
    keeper.clear();
    expect(path.lastsS).toBeCloseTo(0.1);
    expect(keeper.path()).toBeNull();
  });
});
