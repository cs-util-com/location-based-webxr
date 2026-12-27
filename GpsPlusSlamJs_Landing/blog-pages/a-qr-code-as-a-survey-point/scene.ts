// The scene of the page: one wall, one code, one phone, and one handle.
import { isScene, sceneAt } from "./choose";
import {
  demo,
  DEMO_SECONDS,
  firstWishes,
  goal,
  hang,
  letGo,
  pull,
  type Wishes,
} from "./gestures";
import { clamp, ease, glide, mix } from "./motion";
import { flatCamera } from "./pen";
import { draw } from "./picture";
import {
  CODE,
  firstLook,
  START,
  STOPS,
  VIEWS,
  WALK,
  WALL,
  type Now,
  type P2,
  type SceneName,
} from "./place";
import { onWall } from "./wall";
import { HANDLE, outcome } from "./words";

/** The rings and the faint blocks come to rest this long after a touch. */
const RESTLESS_SECONDS = 4;

const ARROWS: Readonly<Record<string, P2>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Moves one value of the picture towards a goal. */
type Go = (key: Exclude<keyof Now, "fix">, to: number, speed: number) => void;

function part<T extends Element>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) {
    throw new Error(`The page has no "${selector}"`);
  }
  return found;
}

/** The headings that change the scene, in the order of the text. */
function stepsOf(): { scene: SceneName; section: Element }[] {
  return [...document.querySelectorAll<HTMLElement>("[data-scene]")].flatMap(
    (mark) => {
      const { scene } = mark.dataset;
      return isScene(scene)
        ? [{ scene, section: mark.closest("section") ?? mark }]
        : [];
    },
  );
}

/** Where the phone looks: at the code, and later along the path. */
function lookingTo(now: Now, scene: SceneName): number {
  const atCode = Math.atan2(now.my - now.py, now.mx - now.px);
  if (scene !== "walk") {
    return atCode;
  }
  const [x, y] = STOPS[1] ?? START;
  const ahead = Math.max(-1.9, Math.atan2(y - now.py, x - now.px));
  return mix(atCode, ahead, ease(clamp(now.fix * 5, 0, 1)));
}

export function startScene(): void {
  const stage = part<HTMLElement>("#stage");
  const canvas = part<HTMLCanvasElement>("#scene");
  const grip = part<HTMLButtonElement>("#grip");
  const say = part<HTMLElement>("#say");
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("No 2D canvas");
  }
  const steps = stepsOf();
  const still = matchMedia("(prefers-reduced-motion: reduce)");

  const now = firstLook();
  let wishes = firstWishes();
  let scene: SceneName = "lost";
  let shownScene: SceneName | undefined;
  const touched = new Set<SceneName>();
  /** The pull that is going on. */
  let hold: { id: number; at: P2; from: Wishes; far: boolean } | undefined;

  let size: P2 = [1, 1];
  let scale = 1;
  /** Seconds: of all movement, since the scene came on, since a touch. */
  let time = 0;
  let since = 0;
  let idle = 0;

  const showsItself = (): boolean =>
    !still.matches && !touched.has(scene) && since < DEMO_SECONDS[scene];

  // ---- one picture ----

  const paint = (): void => {
    scale = Math.min(size[0] / now.wide, size[1] / now.tall);
    const cam = flatCamera(now, { width: size[0], height: size[1], scale });
    const dpr = canvas.width / size[0];
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw(
      { ctx, cam, now, scale, time, still: still.matches },
      size,
      hold && scene === "lost" ? 0.16 : 0.07,
    );
    stage.classList.toggle("sure", now.doubt < 0.5);
    placeGrip(cam.p);
  };

  const placeGrip = (p: ReturnType<typeof flatCamera>["p"]): void => {
    if (scene === "real") {
      return;
    }
    const wide = grip.offsetWidth;
    let at: P2;
    if (scene === "lost") {
      const [x, y] = p([now.mx, WALL.d / 2, CODE.z]);
      const near = clamp(1 - Math.hypot(now.sx, now.sy) / 2, 0, 1);
      at = [
        x + (now.sx + 0.42 * near) * scale,
        y - now.sy * scale + CODE.size * 0.4 * scale + wide * 0.62,
      ];
    } else if (scene === "move") {
      at = p([now.mx - 0.1, now.my + 0.8, 0]);
    } else {
      const [x, y] = p([now.px, now.py, 0]);
      at = [x, y + (scene === "walk" ? wide * 0.55 : scale * 0.12)];
    }
    const half = wide / 2 + 4;
    const x = clamp(at[0], half, size[0] - half);
    const y = clamp(at[1], half, size[1] - half);
    grip.style.transform = `translate(${x}px, ${y}px)`;
  };

  // ---- the movement between two pictures ----

  /** Moves everything on by `dt` and returns the longest way still to go. */
  const step = (dt: number): number => {
    let gap = 0;
    const go: Go = (key, to, speed) => {
      gap = Math.max(gap, Math.abs(to - now[key]));
      now[key] = still.matches ? to : glide(now[key], to, dt, speed);
    };
    look(go);
    move(go);
    return gap;
  };

  /** Where the reader looks from. */
  const look = (go: Go): void => {
    const view = VIEWS[scene];
    const real = scene === "real";
    go("az", view.az, 3.6);
    go("el", view.el, 3.6);
    go("x", view.at[0], 3.6);
    go("y", view.at[1], 3.6);
    go("z", view.at[2], 3.6);
    go("wide", view.wide, 3.6);
    go("tall", view.tall, 3.6);
    go("front", real ? 1 : 0, real ? 6 : 3);
  };

  /** Where the things of the scene are. */
  const move = (go: Go): void => {
    const to = goal(scene, wishes);
    const pace = hold ? 30 : 6;
    go("doubt", to.on ? 0 : 1, to.on ? 9 : 4);
    go("sx", to.sheet[0], hold ? 40 : 11);
    go("sy", to.sheet[1], hold ? 40 : 11);
    go("px", to.phone[0], pace);
    go("py", to.phone[1], pace);
    go("mx", to.moved[0], pace);
    go("my", to.moved[1], pace);
    go("walk", scene === "walk" ? 1 : 0, 6);
    now.fix = clamp((now.px - START[0]) / WALK, 0, 1);
    const near = scene === "walk" ? clamp(1 - (now.fix - 0.04) * 9, 0, 1) : 1;
    go("beam", to.on && scene !== "real" ? near : 0, 9);
    go("turn", lookingTo(now, scene), 9);
    go("ring", still.matches || restless() ? 1 : 0, 3);
  };

  const restless = (): boolean =>
    hold !== undefined || showsItself() || idle < RESTLESS_SECONDS;

  /** Something moves although every goal is reached. */
  const sways = (): boolean =>
    hold !== undefined ||
    showsItself() ||
    (!still.matches &&
      scene !== "real" &&
      (now.doubt > 0.01 || scene === "walk") &&
      restless());

  let seen = true;
  let frame = 0;
  let last = 0;
  /** Pictures in a row in which nothing moved. */
  let rest = 0;

  const tick = (ms: number): void => {
    const dt = clamp((ms - last) / 1000, 0.001, 0.1);
    last = ms;
    time += dt;
    since += dt;
    idle += dt;
    if (!still.matches && !touched.has(scene)) {
      wishes = { ...wishes, ...demo(scene, since) };
    }
    const gap = step(dt);
    paint();
    rest = gap > 0.002 || sways() ? 0 : rest + 1;
    frame = seen && rest < 3 ? requestAnimationFrame(tick) : 0;
  };
  const kick = (): void => {
    rest = 0;
    if (!frame && seen) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  };

  // ---- the handle ----

  /** Takes over exactly where the scene is right now. */
  const take = (): Wishes => {
    if (!touched.has(scene)) {
      touched.add(scene);
      if (scene === "lost") {
        const on = onWall(now) > 0;
        wishes = { ...wishes, on, sheet: on ? [0, 0] : [now.sx, now.sy] };
      } else if (scene === "move") {
        wishes = { ...wishes, moved: [now.mx, now.my] };
      }
    }
    return wishes;
  };
  const set = (next: Wishes, done: boolean): void => {
    wishes = next;
    idle = 0;
    if (done) {
      say.textContent = outcome(scene, wishes);
    }
    kick();
  };
  const toggle = (): void => {
    const { on } = take();
    set(hang(wishes, !on), true);
  };

  grip.addEventListener("pointerdown", (e) => {
    swallowClick = false;
    if (e.button !== 0 || hold) {
      return;
    }
    grip.setPointerCapture(e.pointerId);
    const from = take();
    hold = { id: e.pointerId, at: [e.clientX, e.clientY], from, far: false };
    grip.classList.add("held");
    kick();
  });
  grip.addEventListener("pointermove", (e) => {
    if (hold?.id !== e.pointerId) {
      return;
    }
    const [dx, dy] = [e.clientX - hold.at[0], e.clientY - hold.at[1]];
    hold.far ||= Math.hypot(dx, dy) > 6;
    if (hold.far) {
      const by = { dx, dy, scale, az: now.az, el: now.el };
      set(pull(scene, hold.from, by), false);
    }
  });

  /** The click that follows a pull or a tap has done its work already. */
  let swallowClick = false;
  const drop = (e: PointerEvent): void => {
    if (hold?.id !== e.pointerId) {
      return;
    }
    const { far } = hold;
    hold = undefined;
    grip.classList.remove("held");
    swallowClick = e.type === "pointerup";
    if (!far && scene === "lost" && e.type === "pointerup") {
      toggle();
    } else {
      set(letGo(scene, wishes), true);
    }
    // The text may have moved on while the handle was held.
    read();
  };
  grip.addEventListener("pointerup", drop);
  grip.addEventListener("pointercancel", drop);
  grip.addEventListener("contextmenu", (e) => e.preventDefault());
  grip.addEventListener("click", (e) => {
    // Without a pointer (`detail` 0) it comes from the keyboard or a reader.
    const done = swallowClick && e.detail !== 0;
    swallowClick = false;
    if (!done && scene === "lost") {
      toggle();
    }
  });
  grip.addEventListener("keydown", (e) => {
    const way = ARROWS[e.key];
    if (!way || e.altKey || e.ctrlKey || e.metaKey) {
      return;
    }
    e.preventDefault();
    if (scene === "lost") {
      // Up puts the code on the wall, down takes it off.
      if (way[1] !== 0 && take().on !== way[1] < 0) {
        toggle();
      }
      return;
    }
    const [dx, dy] = [way[0] * scale * 0.25, way[1] * scale * 0.25];
    const by = { dx, dy, scale, az: now.az, el: now.el };
    set(pull(scene, take(), by), true);
  });

  // ---- the text decides which scene is on ----

  const read = (): void => {
    if (hold) {
      return;
    }
    const oneColumn = stage.offsetWidth > innerWidth * 0.9;
    const next = sceneAt(
      steps.map((s) => ({
        scene: s.scene,
        top: s.section.getBoundingClientRect().top,
      })),
      innerHeight * (oneColumn ? 0.8 : 0.6),
    );
    if (next === shownScene) {
      return;
    }
    scene = shownScene = next;
    since = 0;
    idle = 0;
    stage.dataset.now = scene;
    grip.setAttribute("aria-label", HANDLE[scene]);
    kick();
  };
  addEventListener("scroll", read, { passive: true });
  still.addEventListener("change", kick);
  new ResizeObserver(() => {
    size = [Math.max(1, stage.clientWidth), Math.max(1, stage.clientHeight)];
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(size[0] * dpr);
    canvas.height = Math.round(size[1] * dpr);
    read();
    paint();
    kick();
  }).observe(stage);
  new IntersectionObserver((entries) => {
    seen = entries.at(-1)?.isIntersecting ?? true;
    kick();
  }).observe(stage);
}
