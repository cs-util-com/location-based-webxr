/**
 * The view of the open strip as it moves: by hand, sliding on after a finger
 * lets go, softly to a place, and along with the play head. It knows no page.
 *
 * Sidecar: `strip-camera.ts.md`.
 */

import {
  clampView,
  glide,
  MOST_S,
  showBoth,
  wholeView,
  type Room,
  type View,
} from "./strip-view";

/** About so many seconds are a good size to begin with. */
const FIRST_S = 10;
/** Slower than this a slide is over, px/s. */
const STILL_PX_S = 18;
/** A finger that leaves slower than this does not slide on, px/s. */
const SLOW_PX_S = 60;
/** Going somewhere by itself takes so long, seconds. */
const MOVE_S = 0.28;
/** While it plays the head goes this far, then the lanes go along. */
const FOLLOW = 0.6;
/** Where the head comes back into sight. */
const ENTER = 0.2;

const ease = (u: number): number => 1 - (1 - u) ** 3;

export interface StripCamera {
  view(): View;
  room(): Room;
  /** Where a second of the scene is, px from the left end of the lanes, and
   *  back. The second is one of the play. */
  x(s: number): number;
  s(x: number): number;
  /** The play is `totalS` long, and the lanes `wide` px. */
  fit(totalS: number, wide: number): void;
  /** By hand: the lanes do not go along with the head any more. */
  look(next: View): void;
  /** The finger has gone, and the lanes were `speed` px a second fast. */
  slide(speed: number): void;
  /** A finger comes: whatever moves stops. Gives whether it caught a slide. */
  stop(): boolean;
  /** From here on the lanes go along with the head. */
  follow(): void;
  /** Shows both seconds, softly. */
  show(from: number, to: number): void;
  /** Everything, or back to what was seen before. */
  toggleWhole(): void;
  isWhole(): boolean;
  /** `isHeld`: a finger is down. */
  frame(dt: number, headS: number, isPlaying: boolean, isHeld: boolean): void;
}

/** `isCalm`: nothing moves by itself. */
export function createStripCamera(isCalm: () => boolean): StripCamera {
  let totalS = MOST_S;
  let wide = 0;
  let view: View = { start: 0, perS: 30 };
  /** The view before "Whole play". */
  let before: View | null = null;
  let follows = true;
  /** px a second. */
  let slides = 0;
  let moves: { from: View; to: View; u: number } | null = null;
  let lastHeadS = 0;

  const room = (): Room => ({ totalS, wide: Math.max(1, wide) });

  function goTo(to: View): void {
    slides = 0;
    if (isCalm()) [view, moves] = [to, null];
    else moves = { from: view, to, u: 0 };
  }
  function look(next: View): void {
    view = clampView(next, room());
    [follows, before, moves] = [false, null, null];
  }

  /** On the way both ends go evenly, so that nothing swings past. */
  function moveOn(dt: number): void {
    const { from, to } = moves!;
    moves!.u = Math.min(1, moves!.u + dt / MOVE_S);
    const k = ease(moves!.u);
    const mix = (a: number, b: number): number => a + (b - a) * k;
    const start = mix(from.start, to.start);
    const end = mix(from.start + wide / from.perS, to.start + wide / to.perS);
    view = { start, perS: wide / (end - start) };
    if (moves!.u === 1) [view, moves] = [to, null];
  }
  function slideOn(dt: number): void {
    const { way, speed } = glide(slides, dt);
    const was = view.start;
    look({ start: was + way / view.perS, perS: view.perS });
    const isOver = Math.abs(speed) < STILL_PX_S || view.start === was;
    slides = isOver ? 0 : speed;
  }
  function goAlong(headS: number, isForward: boolean): void {
    const { perS, start } = view;
    const x = (headS - start) * perS;
    if (x < 0 || x > wide) {
      goTo(clampView({ start: headS - (ENTER * wide) / perS, perS }, room()));
    } else if (x > FOLLOW * wide && isForward) {
      view = clampView({ start: headS - (FOLLOW * wide) / perS, perS }, room());
    }
  }

  return {
    view: () => view,
    room,
    x: (s) => (s - view.start) * view.perS,
    s: (x) => Math.min(totalS, Math.max(0, view.start + x / view.perS)),
    fit(lengthS, nextWide) {
      const nextS = Math.max(MOST_S, lengthS);
      const isSame = nextS === totalS && nextWide === wide;
      if (isSame || nextWide <= 0) return;
      // The same seconds are seen on another width.
      const by = wide === 0 ? null : nextWide / wide;
      const wider = ({ start, perS }: View): View =>
        clampView({ start, perS: by ? perS * by : nextWide / FIRST_S }, room());
      [totalS, wide] = [nextS, nextWide];
      view = wider(view);
      before &&= wider(before);
      // From where it is now: it began on the other width.
      if (moves !== null) moves = { from: view, to: wider(moves.to), u: 0 };
    },
    look,
    slide: (speed) =>
      void (slides = isCalm() || Math.abs(speed) < SLOW_PX_S ? 0 : speed),
    stop() {
      const wasSliding = slides !== 0;
      [slides, moves] = [0, null];
      return wasSliding;
    },
    follow: () => void (follows = true),
    show(from, to) {
      follows = false;
      goTo(showBoth(view, from, to, room()));
    },
    toggleWhole() {
      const back = before;
      const now = moves?.to ?? view;
      follows = false;
      goTo(clampView(back ?? wholeView(room()), room()));
      before = back === null ? now : null;
    },
    isWhole: () => before !== null,
    frame(dt, headS, isPlaying, isHeld) {
      const isForward = headS > lastHeadS;
      lastHeadS = headS;
      if (wide === 0) return;
      if (moves !== null) moveOn(dt);
      if (slides !== 0) slideOn(dt);
      else if (isPlaying && follows && !isHeld && moves === null) {
        goAlong(headS, isForward);
      }
    },
  };
}
