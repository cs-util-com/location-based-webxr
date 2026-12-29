/**
 * Test-only: plays finger events into the gesture machine and keeps the item
 * the way a store does: an edit is applied, a preview is not.
 *
 * @see ar-gesture-player.ts.md
 */
import type { DotBounds } from "../editor3d/gizmo-maths.js";
import {
  NO_STEP,
  editedPose,
  gestureStep,
  type ArEdit,
  type ArItemPose,
  type GestureEvent,
  type GestureParams,
  type GestureScene,
  type GestureStep,
  type TouchTarget,
} from "./ar-gesture.js";
import type { ArView } from "./ar-view.js";

type At = readonly [id: number, x: number, y: number];

export function gesturePlayer(start: {
  readonly view: ArView;
  readonly pose: ArItemPose;
  readonly params: GestureParams;
}) {
  const player = {
    view: start.view,
    pose: start.pose,
    selected: true,
    sizeBounds: { min: 0.05, max: 50 } as DotBounds,
    edits: [] as ArEdit[],
    taps: [] as { readonly itemId: string | null }[],
    last: NO_STEP,
    /** What only some scenes have. */
    more: {} as Pick<GestureScene, "pushesUnseen">,
    groundY: 0,
    /** How low the item goes, for one that can be pushed into the ground. */
    minLiftM: undefined as number | undefined,
    /** The pose on the screen. */
    shown: () => player.last.pose ?? player.pose,
    send(event: GestureEvent): GestureStep {
      const { view, pose, selected, sizeBounds } = player;
      player.last = gestureStep(
        player.last.state,
        event,
        {
          view,
          groundY: player.groundY,
          selected: selected
            ? {
                ...{ pose, sizeBounds },
                ...(player.minLiftM !== undefined && {
                  minLiftM: player.minLiftM,
                }),
              }
            : null,
          ...player.more,
        },
        start.params,
      );
      const { edit, tap } = player.last;
      if (edit !== null) {
        player.edits.push(edit);
        player.pose = editedPose(player.pose, edit);
      }
      if (tap !== null) player.taps.push(tap);
      return player.last;
    },
    down: (
      id: number,
      x: number,
      y: number,
      on: TouchTarget = { part: null, itemId: null },
      timeMs = 0,
    ) => player.send({ kind: "down", touch: { id, x, y }, timeMs, on }),
    move: (...fingers: At[]) =>
      player.send({
        kind: "move",
        touches: fingers.map(([id, x, y]) => ({ id, x, y })),
      }),
    up: (id: number, timeMs = 1000) => player.send({ kind: "up", id, timeMs }),
    cancel: (id: number) => player.send({ kind: "cancel", id }),
    reset: () => player.send({ kind: "reset" }),
    drag(id: number, from: [number, number], to: [number, number]): void {
      player.down(id, ...from);
      player.move([id, from[0], from[1] + 13]);
      player.move([id, to[0], to[1] + 13]);
      player.up(id);
    },
  };
  return player;
}
