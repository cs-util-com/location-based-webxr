/**
 * Test-only: fingers on the picture of the room, as the browser tells of
 * them, over the camera of `theaterPhone`.
 */
import { DEFAULT_GESTURE_PARAMS } from "../ar-edit/ar-gesture";
import { projectToScreen } from "../ar-edit/ar-view";
import type { ScreenPoint } from "../editor3d/gizmo-maths";
import type { TheaterPhone } from "./theater-phone";

/** A finger that goes this far is no tap, px. */
const STARTS_PX = DEFAULT_GESTURE_PARAMS.stillPx + 1;

const plus = (a: ScreenPoint, b: ScreenPoint): ScreenPoint => ({
  x: a.x + b.x,
  y: a.y + b.y,
});

/** Fingers on `room`; a gesture is told in the next frame of `phone`. */
export function fingersOn(room: HTMLElement, phone: TheaterPhone) {
  const fire = (type: string, { x, y }: ScreenPoint, id: number): void => {
    const at = { clientX: x, clientY: y, bubbles: true };
    const event = new MouseEvent(type, at);
    room.dispatchEvent(Object.assign(event, { pointerId: id }));
  };
  const at: Record<number, ScreenPoint> = {};
  const self = {
    /** Where a place of the stage is on the picture: `upM` over its floor. */
    on(xM: number, upM = 1, zM = 0): ScreenPoint {
      const view = phone.stage.view()!;
      return projectToScreen(view, { x: xM, y: upM, z: zM })!;
    },
    down(spot: ScreenPoint, id = 1): void {
      at[id] = spot;
      fire("pointerdown", spot, id);
    },
    move(spot: ScreenPoint, id = 1): void {
      at[id] = spot;
      fire("pointermove", spot, id);
    },
    up(id = 1): void {
      fire("pointerup", at[id]!, id);
    },
    lose(id = 1): void {
      fire("pointercancel", at[id]!, id);
    },
    /** A tap that is long enough after the last change. */
    tap(spot: ScreenPoint): void {
      phone.run(0.5);
      self.down(spot);
      self.up();
    },
    /** Lands, and goes so far that it drags; from there on what it holds goes
     *  with it. */
    grab(spot: ScreenPoint): void {
      self.down(spot);
      self.move(plus(spot, { x: 0, y: STARTS_PX }));
      phone.run(0.1);
    },
    /** The finger goes on by the way on the picture from `fromM` to `toM`,
     *  both `upM` over the ground. */
    pull(fromM: number, toM: number, zM = 0, upM = 0): void {
      const [from, to] = [self.on(fromM, upM, zM), self.on(toM, upM, zM)];
      const by = { x: to.x - from.x, y: to.y - from.y };
      self.move(plus(at[1]!, by));
      phone.run(0.1);
    },
  };
  return self;
}

export type Fingers = ReturnType<typeof fingersOn>;
