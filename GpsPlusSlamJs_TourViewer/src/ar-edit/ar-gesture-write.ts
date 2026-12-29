/**
 * What a gesture's edit writes into the tour: the one way out of
 * `ar-gesture.ts`. A pose goes through the page's pose edit
 * (`object-editing.ts`, and with it `writeArPose`), a size through the AR
 * edit commands. The edit says where the finger let go; what is written is
 * the difference to where the item is drawn now.
 *
 * @see ar-gesture-write.ts.md
 */
import type { ArGestureWriteHost } from "../ar-gesture-host.js";
import type { ArPoseChange } from "../ar-pose-write.js";
import { angleDiffDeg } from "../editor3d/gizmo-maths.js";
import type { PoseEditOutcome } from "../object-editing.js";
import type { ArEditCommands } from "./ar-edit-commands.js";
import { changesPose, type ArEdit } from "./ar-gesture.js";
import { hasEdit } from "./ar-gesture-words.js";
import {
  arItemOf,
  overGround,
  type ArItem,
  type GroundAtHand,
} from "./ar-item.js";

/** `unchanged`: nothing was written and nothing is said, the finger having
 *  changed nothing, or something the item does not have. */
export type ArGestureWritten = PoseEditOutcome | "unchanged";

/** The ground a gesture ran on. */
export interface GestureGround extends GroundAtHand {
  /** How much larger than its own size the item is drawn; absent: 1. */
  readonly scale?: number;
  /** How much higher the ground is where a move ended, for an item that
   *  stands in it and goes along; absent: the item keeps its height. */
  readonly risesM?: number;
}

/** `edit` as a change of the pose the item is drawn at. */
function poseChange(
  item: ArItem,
  edit: Exclude<ArEdit, { kind: "size" }>,
  { groundY, edgeM, scale = 1, risesM = 0 }: GestureGround,
): ArPoseChange {
  switch (edit.kind) {
    case "move":
      return { to: { position: [-edit.z, item.foot.y + risesM, edit.x] } };
    case "turn":
      return { turnDeg: angleDiffDeg(item.headingDeg, edit.headingDeg) };
    case "lift":
      return {
        liftM: groundY + edit.liftM - edgeM - item.foot.y,
        // In the ground only when a finger went on past it.
        groundM: edit.liftM < 0 ? (edgeM - edit.liftM) / scale : null,
      };
  }
}

/**
 * The writer of the gestures' edits: `(id, edit, ground)`, where `ground`
 * is the one the gesture ran on (a lift counts from it).
 *
 * `asking`: a move into another station's circle, written once the creator
 * answered; the item is shown at its new place meanwhile. `refused`: said in
 * words, and the item stands where it stood.
 */
export function createArGestureWriter(deps: {
  readonly host: ArGestureWriteHost;
  readonly commands: Pick<ArEditCommands, "scene">;
}): (id: string, edit: ArEdit, ground: GestureGround) => ArGestureWritten {
  const { host, commands } = deps;
  return (id, edit, ground) => {
    const drawn = host.drawn(id);
    const item = drawn === null ? null : arItemOf(drawn);
    if (
      item !== null &&
      !(hasEdit(item, edit.kind) && changesPose(overGround(item, ground), edit))
    ) {
      return "unchanged";
    }
    if (host.refuses(id, edit.kind)) return "refused";
    if (item === null) return "unchanged";
    if (edit.kind !== "size") {
      return host.editPose(id, poseChange(item, edit, ground), edit.kind);
    }
    const ref = { kind: "block", id } as const;
    const value = edit.sizeM;
    return commands.scene({ kind: "extent", ref, value, groundStays: true });
  };
}
