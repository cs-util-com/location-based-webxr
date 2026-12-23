import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createMover } from "./motion";
import type { PhoneScreen } from "./phone";
import { SOUTH } from "./places";
import type { Stage } from "./stage";
import { createStory } from "./story";
import { aimAtCode, lookFrom, type Pose } from "./view";

// Why these tests matter: the scenes act out what the article says. If the
// sculpture were corrected in plain sight, or a scene left early went on in the
// next one, the picture would contradict the text beside it.

const SIZE = { w: 390, h: 456, wide: false, text: 390 };

/** @param isMoving scenes play by themselves, with a picture every 16 ms */
function setUp({ isMoving = false } = {}) {
  const classes = new Set<string>();
  const list = {
    add: (name: string) => classes.add(name),
    remove: (name: string) => classes.delete(name),
  };
  vi.stubGlobal("document", {
    documentElement: { classList: list, dataset: {} },
  });
  const pose: Pose = {
    az: SOUTH,
    rho: 4.1,
    aim: 0,
    slipX: 0,
    slipY: 0,
    fitX: 0,
    fitY: 0,
    fitR: 0,
    size: 1,
    red: 0,
    blue: 0,
    blur: 0,
    turn: 0,
    bob: 0,
    scan: 0,
  };
  // Without motion every move ends at once and no scene plays by itself.
  const isStill = () => !isMoving;
  const mover = createMover(pose, { wake: () => {}, still: isStill });
  let everyPicture: Parameters<Stage["onPicture"]>[0] = null;
  if (isMoving) {
    setInterval(() => {
      mover.step(Date.now());
      everyPicture?.(Date.now());
    }, 16);
  }
  const look = () => lookFrom(SIZE, pose);
  const stage: Stage = {
    pose,
    move: mover.move,
    drop: mover.drop,
    look,
    touch: () => {},
    onPicture: (run) => {
      everyPicture = run;
    },
    start: () => {},
  };
  const said: string[] = [];
  let hold = false;
  const phone: PhoneScreen = {
    frame: {} as HTMLElement,
    button: { classList: list } as unknown as HTMLButtonElement,
    say: (words) => said.push(words),
    offer: (_icon, _words, options) => {
      hold = options?.hold ?? false;
    },
    offerNothing: () => {},
    isHold: () => hold,
    invite: () => {},
    lock: () => {},
    frameCode: () => {},
  };
  const story = createStory({ stage, phone, isStill });
  /** Turns the phone to an angle by a way of the finger. */
  const turnTo = (aim: number) =>
    story.turn(((aim - pose.aim) * look().f) / 1.25);
  const fitError = () => Math.hypot(pose.fitX, pose.fitY);
  const slipped = () => Math.hypot(pose.slipX, pose.slipY);
  return { pose, look, said, story, turnTo, fitError, slipped };
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the scene of a correction", () => {
  it("does not move the sculpture while the reader can see it", async () => {
    const { story, turnTo, fitError } = setUp();
    story.enter("away");
    await pass(10);
    const before = fitError();
    turnTo(0.1);
    await pass(5000);

    expect(before).toBeGreaterThan(1);
    expect(fitError()).toBe(before);
  });

  it("moves it once the reader has turned away", async () => {
    const { story, said, turnTo, fitError } = setUp();
    story.enter("away");
    await pass(10);
    turnTo(-0.92);
    await pass(1000);

    expect(fitError()).toBe(0);
    expect(said.at(-1)).toBe("Moved, out of sight");
  });

  it("leaves it when the reader looks back too soon", async () => {
    const { story, turnTo, fitError } = setUp();
    story.enter("away");
    await pass(10);
    turnTo(-0.92);
    await pass(100);
    turnTo(0);
    await pass(5000);

    expect(fitError()).toBeGreaterThan(1);
  });

  it("does nothing any more after the reader has scrolled on", async () => {
    const { story, said, turnTo } = setUp();
    story.enter("away");
    await pass(10);
    turnTo(-0.92);
    story.enter("walk");
    await pass(5000);

    expect(said).not.toContain("Moved, out of sight");
  });
});

describe("the scene of the printed code", () => {
  it("shows the sculpture only after the code was read", async () => {
    const { story, said, pose, look, turnTo, fitError } = setUp();
    story.enter("code");
    await pass(1000);

    expect(pose.size).toBe(0);
    turnTo(aimAtCode(look()));
    await pass(1000);

    expect(pose.size).toBe(1);
    expect(fitError()).toBe(0);
    expect(said).toContain("Code read");
    expect(said.at(-1)).toBe("Placed by the code");
  });
});

describe("a jerk of the phone", () => {
  it("makes the tracking slip where that is the subject", async () => {
    const { story, slipped } = setUp();
    story.enter("slip");
    await pass(1000);
    const before = slipped();
    story.jerk();
    await pass(1000);

    expect(slipped()).toBeGreaterThan(0.3);
    expect(slipped()).not.toBe(before);
  });

  it("does nothing in another scene", async () => {
    const { story, slipped } = setUp();
    story.enter("end");
    story.jerk();
    await pass(1000);

    expect(slipped()).toBe(0);
  });
});

describe("the walk without motion", () => {
  it("is over with one press and leaves a smaller error", async () => {
    const { story, said, fitError } = setUp();
    story.enter("walk");
    await pass(10);
    const before = fitError();

    expect(story.startWalking()).toBe(false);
    story.act();
    await pass(10);

    expect(fitError()).toBeLessThan(before / 2);
    expect(fitError()).toBeGreaterThan(0);
    expect(said.at(-1)).toBe("Closer than before");
  });
});

describe("with motion", () => {
  it("a scene plays by itself", async () => {
    const { story, said, slipped } = setUp({ isMoving: true });
    story.enter("start");
    await pass(2000);
    expect(slipped()).toBe(0);
    await pass(2000);

    expect(slipped()).toBeGreaterThan(0.3);
    expect(said.at(-1)).toBe("It moved. Why?");
  });

  it.each(["start", "slip", "walk", "away", "code"] as const)(
    "the scene %s stops when the reader takes over",
    async (name) => {
      const { story, said, pose, slipped } = setUp({ isMoving: true });
      story.enter(name);
      await pass(1400);
      story.turn(1);
      const before = { ...pose, words: said.at(-1), slip: slipped() };
      await pass(12_000);

      const { aim, rho, words, slip } = before;
      expect(pose).toMatchObject({ aim, rho });
      expect(slipped()).toBe(slip);
      expect(said.at(-1)).toBe(words);
    },
  );

  it("a walk that nobody stops goes on to its end", async () => {
    const { story, said, fitError } = setUp({ isMoving: true });
    story.enter("walk");
    await pass(1400);
    const before = fitError();

    expect(story.startWalking()).toBe(true);
    await pass(9000);

    expect(said.at(-1)).toBe("Closer than before");
    expect(fitError()).toBeLessThan(before / 2);
  });

  it("a walk stops where the reader lets go", async () => {
    const { story, said, pose } = setUp({ isMoving: true });
    story.enter("walk");
    await pass(1400);
    story.startWalking();
    await pass(2000);
    story.stopWalking();
    const { rho, az } = pose;
    await pass(9000);

    expect(pose).toMatchObject({ rho, az });
    expect(said).not.toContain("Closer than before");
  });
});
