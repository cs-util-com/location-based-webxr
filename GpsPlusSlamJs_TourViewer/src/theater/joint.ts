/**
 * How a take is joined to the one it goes on from: its own recording is laid
 * on that one so that it begins there, where that one was cut.
 *
 * Sidecar: `joint.ts.md`.
 */

import { Quaternion, Vector3 } from "three";
import { wrapAngle } from "../angle-easing";
import type { Joint, Pin } from "../theater-document";
import { leftSecond, type ClipTime } from "./clip-time";
import { headingOf, ledOf, type PlacedFigure } from "./figure-place";
import { inRests } from "./rest-motion";
import type { TakeMedia } from "./take-media";

const UP = new Vector3(0, 1, 0);

/** A way on the ground turned by `turn`, radians, to the left. */
export function turnedWay(
  [x, z]: readonly [x: number, z: number],
  turn: number,
): readonly [x: number, z: number] {
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  return [cos * x + sin * z, cos * z - sin * x];
}

/** The height `y` raised by `riseM`, but nothing is put below the floor. */
const raised = (y: number, riseM: number): number =>
  Math.max(Math.min(0, y), y + riseM);

/** Changes nothing. */
export const NO_JOINT: Joint = { shift: [0, 0, 0], turn: 0, around: [0, 0] };

/** Where `joint` puts feet. */
export function joinedFeet(
  { shift, turn, around }: Joint,
  [x, y, z]: PlacedFigure["feet"],
): PlacedFigure["feet"] {
  const way = turnedWay([x - around[0], z - around[1]], turn);
  return [
    around[0] + shift[0] + way[0],
    raised(y, shift[1]),
    around[1] + shift[2] + way[1],
  ];
}

/** `figure` moved and turned to where `joint` puts it. */
function joinedBy(
  joint: Joint,
  { feet, head, led, ...more }: PlacedFigure,
): PlacedFigure {
  const q = new Quaternion()
    .setFromAxisAngle(UP, joint.turn)
    .multiply(new Quaternion(...head.rotation));
  return {
    ...more,
    feet: joinedFeet(joint, feet),
    head: { position: head.position, rotation: [q.x, q.y, q.z, q.w] },
    ...(led && {
      led: { ...led, groundY: raised(led.groundY, joint.shift[1]) },
    }),
  };
}

/** A recording, and the one it goes on from. */
export interface JoinedTake extends ClipTime {
  readonly leftAtS?: number;
  readonly media: Pick<TakeMedia, "placedAt">;
  readonly joint?: Joint | undefined;
  readonly older?: JoinedTake | undefined;
  readonly pins?: readonly Pick<Pin, "atS">[];
}

/** The figure `t` seconds into a recording; `null` where the phone never knew
 *  its place. */
type RecordingAt = (t: number) => PlacedFigure | null;

/** How `take` is joined: as it says, or as the two recordings lie; `null`
 *  when it goes on from nothing, or one of them has no place. */
export function jointOf(take: JoinedTake): Joint | null {
  const { media, joint, older } = take;
  if (joint !== undefined) return joint;
  if (older === undefined) return null;
  const before = recordingOf(older);
  const [on, there] = [before(0), before(leftSecond(older, take))];
  const first = media.placedAt(0);
  if (on === null || there === null || first === null) return null;
  const [x, , z] = first.feet;
  // One that was led may stand on another surface by then.
  const surfaceY = ledOf(there.led ? there : on).groundY;
  return {
    // Both surfaces are compared: a figure that is lowered just then is still
    // on the same one.
    shift: [
      there.feet[0] - x,
      surfaceY - ledOf(first).groundY,
      there.feet[2] - z,
    ],
    turn: wrapAngle(headingOf(there.head) - headingOf(first.head)),
    around: [x, z],
  };
}

/** The recording of `take` where its joint puts it, at each second as it was
 *  recorded. */
export function recordedBy(take: JoinedTake): RecordingAt {
  const joint = jointOf(take);
  const { placedAt } = take.media;
  if (joint === null) return placedAt;
  return (t) => {
    const figure = placedAt(t);
    return figure && joinedBy(joint, figure);
  };
}

/** The same as it is seen in its rests (`rest-motion.ts`). */
export function recordingOf(take: JoinedTake): RecordingAt {
  const recorded = recordedBy(take);
  if (take.pauses === undefined) return recorded;
  const marks = take.pins?.map(({ atS }) => atS);
  const seen = inRests(recorded, take, marks);
  return (t) => seen(t).placed;
}
