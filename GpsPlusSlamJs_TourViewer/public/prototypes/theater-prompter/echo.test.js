import { describe, expect, it } from "vitest";

import { echoOf, levelOf } from "./echo.js";

const measured = (more) => ({ echoDb: -50, roomDb: -70, ownDb: -25, isCancelled: true, ...more });

describe("the other figure's voice in the microphone", () => {
  // Why this test matters: a voice is silent half of the time; the mean of all
  // would say "quiet" of a voice that is loud whenever it speaks.
  it("goes by the loud parts of a stretch", () => {
    const db = [...Array(50).fill(-80), ...Array(50).fill(-30)];
    expect(levelOf(db)).toBe(-30);
    expect(levelOf([])).toBeNull();
  });

  it("says in words how much of it comes back", () => {
    expect(echoOf(measured({ echoDb: -68 })).verdict).toBe("none");
    expect(echoOf(measured({ echoDb: -50 })).verdict).toBe("faint");
    expect(echoOf(measured({ echoDb: -30 })).verdict).toBe("clear");
  });

  it("gives the numbers that the words rest on", () => {
    expect(echoOf(measured())).toMatchObject({ overRoomDb: 20, belowOwnDb: 25 });
  });

  // Why this test matters: before the person has said anything there is no own
  // voice to compare with, and "louder than you" would be made up.
  it("compares with the room alone while no own voice was heard", () => {
    expect(echoOf(measured({ ownDb: null }))).toMatchObject({ verdict: "clear", belowOwnDb: null });
    expect(echoOf(measured({ ownDb: null, echoDb: -67 })).verdict).toBe("none");
    expect(echoOf(measured({ echoDb: null }))).toBeNull();
  });
});
