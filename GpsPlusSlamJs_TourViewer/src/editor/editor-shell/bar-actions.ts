/**
 * The bottom bar's power actions for the selection, as data (pure): what
 * the inspector does not offer - Duplicate (Ctrl+D), Align to station (an
 * item turned to face the way its station faces) and Copy position (the
 * selection's place and heading as text, in the inspector's numbers). A
 * code is read-only in the 3D view: its position is all it offers. The
 * buttons are `editor-shell.ts`'s.
 *
 * @see bar-actions.ts.md
 */
import type { InspectorModel } from "./inspector-model.js";
import { normalizeBearingDeg } from "gps-plus-slam-app-framework/utils/bearing-degrees";

export type BarAction = "duplicate" | "align" | "copyPosition";

interface BarButton {
  readonly action: BarAction;
  readonly label: string;
  readonly title: string;
}

/** An item this near its station's way (degrees, either side) is aligned:
 *  a turn would only add an undo step. */
export const ALIGNED_DEG = 0.5;

const BUTTONS: Readonly<Record<BarAction, BarButton>> = {
  duplicate: {
    action: "duplicate",
    label: "Duplicate",
    title: "Duplicate the selection (Ctrl+D)",
  },
  align: {
    action: "align",
    label: "Align to station",
    title: "Turn it to face the way its station faces",
  },
  copyPosition: {
    action: "copyPosition",
    label: "Copy position",
    title: "Copy the position and heading as text",
  },
};

/** The bar's actions for the selection's inspector (none without one). */
export function barActions(model: InspectorModel | null): readonly BarButton[] {
  if (model === null) return [];
  // A story stands nowhere in the world: nothing to copy or turn, but it
  // can be copied whole.
  if (model.kind === "story") return [BUTTONS.duplicate];
  // A plain folder is copied whole, beside itself.
  if (model.kind === "folder") return [BUTTONS.duplicate];
  // What else stands nowhere in the world: nothing at all (an item with
  // no place there, a video, neither).
  if (!["station", "item", "code"].includes(model.kind)) return [];
  if (model.kind === "item" && model.offset === null) return [];
  const copy = positionText(model) === null ? [] : [BUTTONS.copyPosition];
  if (model.kind === "code") return copy;
  if (model.kind === "station") return [BUTTONS.duplicate, ...copy];
  return [BUTTONS.duplicate, BUTTONS.align, ...copy];
}

/** `value` with two decimals, "-0.00" said as "0.00". */
function metres(value: number): string {
  const text = value.toFixed(2);
  return Number(text) === 0 ? "0.00" : text;
}

function heading(deg: number | null): string {
  if (deg === null || !Number.isFinite(deg)) return "no heading";
  return `heading ${String(Math.round(normalizeBearingDeg(deg)) % 360)} deg`;
}

/**
 * The selection's place and heading as text: a station's or a code's in
 * metres east and north of the tour's centre and its height over the
 * ellipsoid (the inspector's Position), an item's in its station's frame.
 * Null without a selection or a position.
 */
export function positionText(model: InspectorModel | null): string | null {
  if (model === null) return null;
  if (model.kind === "item") {
    if (model.offset === null) return null;
    const { northM, eastM, upM } = model.offset;
    return `${metres(northM)} m north, ${metres(eastM)} m east, ${metres(upM)} m up of its station, ${heading(model.headingDeg)}`;
  }
  const at =
    model.kind === "station" || model.kind === "code" ? model.position : null;
  if (at === null) return null;
  return `E ${metres(at.eastM)} m, N ${metres(at.northM)} m, height ${metres(at.altM)} m, ${heading(at.headingDeg)}`;
}
