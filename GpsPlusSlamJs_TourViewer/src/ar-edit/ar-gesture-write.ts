/**
 * What a gesture's edit writes into the tour: the one way out of
 * `ar-gesture.ts`. A pose goes through the page's pose edit
 * (`object-editing.ts`, and with it `writeArPose`), a size through the AR
 * edit commands. The edit says where the finger let go; what is written is
 * the difference to where the item is drawn now.
 *
 * @see ar-gesture-write.ts.md
 */
import type { ArPoseChange } from "../ar-pose-write.js";
import { angleDiffDeg } from "../editor3d/gizmo-maths.js";
import type { GesturePoseKind, PoseEditOutcome } from "../object-editing.js";
import type { ArEditCommands } from "./ar-edit-commands.js";
import { changesPose, type ArEdit } from "./ar-gesture.js";
import { overGround, type ArItem } from "./ar-item.js";

/** What the writer needs of the creator's page (`CreatorSetup.gestures`). */
export interface ArGestureWriteHost {
  /** The item as it is drawn now, or null with nothing to hold. */
  readonly item: (id: string) => ArItem | null;
  /** Whether a finger's edit of the item is refused now; says why. */
  readonly refuses: (id: string, kind: ArEdit["kind"]) => boolean;
  readonly editPose: (
    id: string,
    change: ArPoseChange,
    kind: GesturePoseKind,
  ) => PoseEditOutcome;
}

/** `unchanged`: nothing was written and nothing is said, the finger having
 *  changed nothing, or something the item does not have. */
export type ArGestureWritten = PoseEditOutcome | "unchanged";

/** Whether the item has what `kind` changes. */
function has(item: ArItem, kind: ArEdit["kind"]): boolean {
  switch (kind) {
    case "move":
      return true;
    case "turn":
      return item.turns;
    case "lift":
      return item.lifts;
    case "size":
      return item.sizes;
  }
}

/** `edit` as a change of the pose the item is drawn at. */
function poseChange(
  item: ArItem,
  edit: Exclude<ArEdit, { kind: "size" }>,
  groundY: number,
): ArPoseChange {
  switch (edit.kind) {
    case "move":
      return { to: { position: [-edit.z, item.foot.y, edit.x] } };
    case "turn":
      return { turnDeg: angleDiffDeg(item.headingDeg, edit.headingDeg) };
    case "lift":
      return { liftM: groundY + edit.liftM - item.foot.y };
  }
}

/**
 * The writer of the gestures' edits: `(id, edit, groundY)`, where `groundY`
 * is the ground the gesture ran on (a lift counts from it).
 *
 * `asking`: a move into another station's circle, written once the creator
 * answered; the item is shown at its new place meanwhile. `refused`: said in
 * words, and the item stands where it stood.
 */
export function createArGestureWriter(deps: {
  readonly host: ArGestureWriteHost;
  readonly commands: Pick<ArEditCommands, "scene">;
}): (id: string, edit: ArEdit, groundY: number) => ArGestureWritten {
  const { host, commands } = deps;
  return (id, edit, groundY) => {
    const item = host.item(id);
    if (
      item !== null &&
      !(has(item, edit.kind) && changesPose(overGround(item, groundY), edit))
    ) {
      return "unchanged";
    }
    if (host.refuses(id, edit.kind)) return "refused";
    if (item === null) return "unchanged";
    if (edit.kind !== "size") {
      return host.editPose(id, poseChange(item, edit, groundY), edit.kind);
    }
    const ref = { kind: "block", id } as const;
    return commands.scene({ kind: "extent", ref, value: edit.sizeM })
      ? "written"
      : "refused";
  };
}
