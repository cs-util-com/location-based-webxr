// What happens in the square, scene by scene, and what the reader's hand does
// there. Every scene plays once by itself and stops as soon as the reader
// takes over.

import { linear, out } from "./motion";
import type { PhoneScreen } from "./phone";
import {
  beside,
  FITS,
  inTurn,
  SLIPS,
  SOUTH,
  WALK_START,
  walkPose,
  wrapAngle,
  type Vec2,
  type Vec3,
} from "./places";
import type { Stage } from "./stage";
import type { SceneName } from "./text";
import { aimAtCode, isSculptureInView } from "./view";

/** Seconds of a whole walk. */
const WALK_SECONDS = 6.2;

interface Scene {
  /** Where the reader stands. */
  az: number;
  enter: (mine: number) => void | Promise<void>;
  /** The button was pressed. */
  act?: () => void | Promise<void>;
  /** The reader turned the phone. */
  turned?: (mine: number) => void;
  /** The phone has come back to the plinth. */
  back?: (mine: number) => void;
}

export interface Story {
  enter(name: SceneName): void;
  /** The button was clicked. */
  act(): void;
  /** Walks for as long as the button is held; false when it does not walk. */
  startWalking(): boolean;
  stopWalking(): void;
  /** The reader's finger is on the scene, or has left it. */
  grab(): void;
  letGo(): void;
  /** Turns the phone by a sideways way of the finger in pixels. */
  turn(pixels: number): void;
  /** Lets the phone come back after a while. */
  settle(): void;
  /** A sudden jerk makes the tracking slip where that is the subject. */
  jerk(): void;
}

export function createStory({
  stage,
  phone,
  isStill,
}: {
  stage: Stage;
  phone: PhoneScreen;
  isStill: () => boolean;
}): Story {
  const { pose, move } = stage;
  const root = document.documentElement;
  const wait = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, isStill() ? 0 : ms));

  let run = 0; // every scene starts a new run; older ones stop themselves
  let scene: SceneName | null = null;
  let used = false; // the reader has done something in this scene
  let held = false;
  let pending = false; // a correction is on its way
  let fixed = false; // the correction has happened
  const live = (mine: number) => mine === run;
  /** The scene goes on by itself. */
  const alone = (mine: number) => live(mine) && !used && !isStill();

  /* ---------- layer one: everything virtual jumps ---------- */

  let side = 1;
  /** The picture smears for a moment, and everything virtual is elsewhere. */
  async function jolt([x, y]: Vec2, hard = 1): Promise<void> {
    side = -side;
    void move({ blur: 1, turn: side * 0.045 * hard, red: 0 }, 110, out);
    await wait(120);
    Object.assign(pose, { slipX: x, slipY: y });
    void move({ blur: 0 }, 190, linear);
    void move({ turn: 0 }, 520, out);
    if (Math.hypot(x, y) > 0.05) {
      void move({ red: 1 }, 260, out);
    }
  }
  const slips = inTurn(SLIPS);
  function slip(words = "Everything jumped"): void {
    void jolt(beside(pose.az, ...slips.next()));
    phone.say(words, "slip");
  }
  function unslip(): void {
    if (Math.hypot(pose.slipX, pose.slipY) > 0.05) {
      void jolt([0, 0], 0.4);
    }
  }

  /* ---------- layer two: the sculpture alone is elsewhere ---------- */

  async function place([x, y, turned]: Vec3, mine: number): Promise<void> {
    const far = Math.hypot(pose.fitX - x, pose.fitY - y) > 0.05;
    if (pose.size > 0.05 && far) {
      void move({ blue: 0 }, 180);
      await move({ size: 0 }, 220);
      if (!live(mine)) {
        return;
      }
    }
    void move({ fitX: x, fitY: y, fitR: turned }, 1);
    await move({ size: 1 }, 620, out);
    if (live(mine)) {
      void move({ blue: 1 }, 500, out);
    }
  }
  const guesses = inTurn(FITS);
  async function session(mine: number): Promise<void> {
    const [right, away, turned] = guesses.next();
    phone.say("Placing it by GPS", "fit");
    await place([...beside(pose.az, right, away), turned], mine);
    if (live(mine)) {
      phone.say("Off its spot", "fit");
    }
  }
  const unfit = () =>
    void move({ fitX: 0, fitY: 0, fitR: 0, blue: 0, size: 1 }, 700);

  /* ---------- walking ---------- */

  let walked = 0; // 0 to 1
  let pace = 0;
  let last: number | null = null;
  function walkTo(part: number): void {
    walked = Math.min(1, part);
    Object.assign(pose, walkPose(walked));
    pose.bob = Math.sin(walked * 54) * pace;
    const words = walked < 0.3 ? "Off its spot" : "Getting closer";
    phone.say(words, "fit", false);
  }
  function walking(now: number): void {
    const seconds = Math.min(0.05, (now - (last ?? now)) / 1000);
    last = now;
    pace = Math.min(1, pace + seconds * 2.5);
    walkTo(walked + (seconds * pace) / WALK_SECONDS);
    if (walked === 1) {
      arrive();
    }
  }
  let onTheWay = false;
  function go(): void {
    last = null;
    onTheWay = true;
    stage.onPicture(walking);
    stage.touch();
  }
  function halt(): void {
    if (!onTheWay) {
      return;
    }
    onTheWay = false;
    stage.onPicture(null);
    pace = 0;
    void move({ bob: 0 }, 250);
  }
  function arrive(): void {
    halt();
    phone.offer("again", "Walk again");
    phone.say("Closer than before", "fit");
  }

  /* ---------- looking away, and looking at the code ---------- */

  const inView = () => isSculptureInView(stage.look(), pose);
  function correctUnseen(mine: number): void {
    if (pending || fixed || inView()) {
      return;
    }
    pending = true;
    setTimeout(() => {
      if (!live(mine)) {
        return;
      }
      pending = false;
      if (inView()) {
        return;
      }
      Object.assign(pose, { fitX: 0, fitY: 0, fitR: 0, blue: 0 });
      phone.say("Moved, out of sight");
      fixed = true;
      stage.touch();
    }, 420);
  }
  async function readCode(mine: number): Promise<void> {
    if (pending || fixed) {
      return;
    }
    pending = true;
    await move({ scan: 1 }, 480, out);
    if (!live(mine)) {
      return;
    }
    phone.lock(true);
    phone.say("Code read", "fit");
    // It was not there before, and it appears where it belongs.
    void move({ size: 1 }, 240, out);
    await wait(650);
    if (!live(mine)) {
      return;
    }
    if (!held) {
      void move({ aim: 0 }, 900);
    }
    void move({ scan: 0 }, 900);
    await wait(900);
    if (!live(mine)) {
      return;
    }
    pending = false;
    fixed = true;
    phone.say("Placed by the code");
    phone.offer("again", "New session");
  }

  /* ---------- the scenes ---------- */

  const start: Scene = {
    az: SOUTH,
    async enter(mine) {
      phone.offerNothing();
      unslip();
      unfit();
      phone.say("Steady");
      await wait(2300);
      if (live(mine)) {
        slips.restart();
        slip("It moved. Why?");
      }
    },
  };

  const slipping: Scene = {
    az: SOUTH + 0.12,
    async enter(mine) {
      phone.offer("slip", "Make it slip", { tone: "slip" });
      unfit();
      if (pose.red < 0.5) {
        phone.say("Steady");
      }
      for (const ms of [1500, 2600, 2800]) {
        await wait(ms);
        if (!live(mine) || used) {
          return;
        }
        slip();
        if (isStill()) {
          return;
        }
      }
    },
    act: () => slip(),
  };

  const fit: Scene = {
    az: SOUTH - 0.16,
    async enter(mine) {
      phone.offer("again", "New session");
      guesses.restart();
      unslip();
      phone.say("Placing it by GPS", "fit");
      await wait(500);
      if (!live(mine)) {
        return;
      }
      await session(mine);
      await wait(4600);
      if (alone(mine)) {
        await session(mine);
      }
    },
    act: () => session(run),
  };

  async function standAtStart(mine: number): Promise<void> {
    walked = 0;
    phone.offer("walk", "Hold to walk", { hold: true });
    phone.say("Off its spot", "fit");
    pose.az = SOUTH - wrapAngle(SOUTH - pose.az);
    void move({ az: SOUTH }, 900);
    await place(WALK_START, mine);
  }
  const walk: Scene = {
    az: SOUTH,
    async enter(mine) {
      unslip();
      void standAtStart(mine);
      await wait(3200);
      if (alone(mine)) {
        go();
      }
    },
    async act() {
      const mine = run;
      if (walked === 1) {
        await standAtStart(mine);
        if (live(mine) && !isStill()) {
          go();
        }
      } else if (isStill()) {
        walkTo(1);
        pose.bob = 0;
        arrive();
        stage.touch();
      }
    },
  };

  const awayAz = SOUTH - 0.3;
  async function waitWithBetterFit(mine: number): Promise<void> {
    fixed = false;
    phone.offer("away", "Look away");
    phone.say("Better fit found, waiting", "fit");
    await place([...beside(awayAz, 1.9, 3.5), 0.3], mine);
  }
  function backInView(mine: number): void {
    if (live(mine) && fixed) {
      phone.say("Moved, out of sight");
      phone.offer("again", "Once more");
    }
  }
  async function lookAway(mine: number): Promise<void> {
    await move({ aim: -0.92 }, 1100);
    if (!live(mine)) {
      return;
    }
    correctUnseen(mine);
    // Also without motion: the correction itself takes a moment.
    await new Promise((resolve) => setTimeout(resolve, 1300));
    if (live(mine) && !held) {
      await move({ aim: 0 }, 1200);
    }
    backInView(mine);
  }
  const away: Scene = {
    az: awayAz,
    async enter(mine) {
      unslip();
      void waitWithBetterFit(mine);
      await wait(3600);
      if (alone(mine)) {
        await lookAway(mine);
      }
    },
    async act() {
      const mine = run;
      if (fixed) {
        await waitWithBetterFit(mine);
        await wait(900);
      }
      if (live(mine)) {
        await lookAway(mine);
      }
    },
    turned: correctUnseen,
    back: backInView,
  };

  async function lookForCode(mine: number): Promise<void> {
    fixed = false;
    phone.lock(false);
    pose.scan = 0;
    phone.offer("code", "Look at the code");
    phone.say("Looking for the code", "fit");
    void move({ blue: 0 }, 180);
    await move({ size: 0 }, 220);
    if (live(mine)) {
      void move({ fitX: 0, fitY: 0, fitR: 0 }, 1);
    }
  }
  async function lookAtCode(mine: number): Promise<void> {
    await move({ aim: aimAtCode(stage.look()) }, 900);
    if (live(mine)) {
      await readCode(mine);
    }
  }
  const code: Scene = {
    az: SOUTH - 0.05,
    async enter(mine) {
      unslip();
      void lookForCode(mine);
      await wait(3600);
      if (alone(mine)) {
        await lookAtCode(mine);
      }
    },
    act: () => (fixed ? lookForCode(run) : lookAtCode(run)),
    turned(mine) {
      if (Math.abs(pose.aim - aimAtCode(stage.look())) < 0.1) {
        void readCode(mine);
      }
    },
  };

  const end: Scene = {
    az: SOUTH + 0.22,
    enter() {
      phone.offerNothing();
      unslip();
      unfit();
      phone.say("Steady");
    },
  };

  const scenes: Record<SceneName, Scene> = {
    start,
    slip: slipping,
    fit,
    walk,
    away,
    code,
    end,
  };
  const current = () => (scene ? scenes[scene] : undefined);

  /* ---------- the reader's hand ---------- */

  let rest: ReturnType<typeof setTimeout> | undefined;
  function use(): void {
    used = true;
    root.classList.add("touched");
    phone.button.classList.remove("invite");
  }

  return {
    enter(name) {
      if (name === scene) {
        return;
      }
      scene = name;
      run++;
      used = pending = fixed = false;
      onTheWay = false;
      stage.onPicture(null);
      pace = 0;
      phone.button.classList.remove("down");
      phone.button.classList.add("invite");
      phone.lock(false);
      root.dataset["now"] = name;
      const { az } = scenes[name];
      pose.az = az - wrapAngle(az - pose.az); // the short way round
      const aim = held ? {} : { aim: 0 };
      void move({ az, scan: 0, bob: 0, ...aim }, 1300);
      void scenes[name].enter(run);
    },
    act() {
      use();
      void current()?.act?.();
    },
    startWalking() {
      if (!phone.isHold() || isStill()) {
        return false;
      }
      use();
      go();
      return true;
    },
    stopWalking: halt,
    grab() {
      held = true;
      clearTimeout(rest);
    },
    letGo() {
      held = false;
      this.settle();
    },
    turn(pixels) {
      use();
      stage.drop("aim");
      const aim = pose.aim + (pixels / stage.look().f) * 1.25;
      pose.aim = Math.min(1.25, Math.max(-1.25, aim));
      current()?.turned?.(run);
      stage.touch();
    },
    settle() {
      clearTimeout(rest);
      const after = scene === "slip" ? 350 : 1500;
      rest = setTimeout(() => {
        if (!held) {
          void move({ aim: 0 }, 1100).then(() => current()?.back?.(run));
        }
      }, after);
    },
    jerk() {
      if (scene === "slip") {
        slip();
      }
    },
  };
}
