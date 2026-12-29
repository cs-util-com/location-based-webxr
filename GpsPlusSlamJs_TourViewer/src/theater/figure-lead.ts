/**
 * Leads the small figure of a take like a puppet, with whatever is known of
 * the room by then. It waits for nothing.
 *
 * Sidecar: `figure-lead.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Quaternion, Vector3 } from "three";
import { headingOf } from "./figure-place";
import { DEFAULT_SETTINGS } from "./lead-settings";
import { ledFrameOf, type LedFrame } from "./led-track";
import { createPuppetWalk, type Hand } from "./puppet-walk";
import { roomAround, type Ground } from "./room-around";
import type { Point, Room } from "./room-mesh";

/** The mesh of the room in the coordinates of the stage. */
export interface MeshNow {
  readonly room: Room;
  /** When it was built, on the clock of the frames, seconds. */
  readonly builtS: number;
}

/** What the log is told of. */
export interface LeadFacts {
  readonly standsOn: Ground;
  /** `null` while there is no mesh. */
  readonly meshAgeS: number | null;
  /** From the count on until the mesh or a hit test had a surface below the
   *  figure, seconds, and which of them it was; `null` before that. */
  readonly surfaceS: number | null;
  readonly surfaceFrom: Ground | null;
}

export interface FigureLead {
  /** A count begins: so does the way, at the next place of the phone. */
  anew(): void;
  /** Every frame from the count on: the figure as it is led; `null` before the
   *  phone knew its place. All in the coordinates of the stage. */
  step(timeMs: number, phone: Pose | null): LedFrame | null;
  /** As of the last step. */
  facts(): LeadFacts;
}

/** The hand is in the middle of what the phone sees, `aheadM` away. */
export function handOf(phone: Pose, aheadM: number): Hand {
  const ahead = new Vector3(0, 0, -aheadM).applyQuaternion(
    new Quaternion(...phone.rotation),
  );
  const [x, y, z] = phone.position;
  return {
    at: [x + ahead.x, y + ahead.y, z + ahead.z],
    yaw: headingOf(phone),
  };
}

/** From where the surface below the hand is looked for: over the hand, for one
 *  that presses is below what the figure stands on. */
export function overHand(phone: Pose): Point {
  const [x, y, z] = handOf(phone, DEFAULT_SETTINGS.aheadM).at;
  return [x, Math.max(y, phone.position[1]), z];
}

/** On the ground: rounding, not height, metres. */
const TOUCH_M = 1e-3;

const UNKNOWN: LeadFacts = {
  ...{ standsOn: "floor", meshAgeS: null },
  ...{ surfaceS: null, surfaceFrom: null },
};

export function createFigureLead({
  mesh,
  surfaceY,
}: {
  readonly mesh: () => MeshNow | null;
  /** The height of the surface below `overHand`; `null` while none is seen. */
  readonly surfaceY: () => number | null;
}): FigureLead {
  const walk = createPuppetWalk();
  let hand: Hand | null = null;
  let sinceS: number | null = null;
  let facts = UNKNOWN;

  return {
    anew() {
      walk.reset();
      hand = sinceS = null;
      facts = UNKNOWN;
    },
    step(timeMs, phone) {
      const timeS = timeMs / 1000;
      sinceS ??= timeS;
      hand = phone ? handOf(phone, DEFAULT_SETTINGS.aheadM) : hand;
      if (hand === null) return null;
      const seen = mesh();
      const around = { mesh: seen?.room ?? null, belowY: surfaceY() };
      const room = roomAround({ ...around, hand: hand.at });
      const state = walk.step(hand, timeS, room, DEFAULT_SETTINGS)!;
      const [x, y, z] = state.feet;
      const ground = room.groundAt(x, z, y + TOUCH_M);
      const isFirst =
        facts.surfaceS === null && ground !== null && ground !== "floor";
      facts = {
        // Over a hole it stands on what was there last.
        standsOn: ground ?? facts.standsOn,
        meshAgeS: seen && timeS - seen.builtS,
        surfaceS: isFirst ? timeS - sinceS : facts.surfaceS,
        surfaceFrom: isFirst ? ground : facts.surfaceFrom,
      };
      return ledFrameOf(state, room);
    },
    facts: () => facts,
  };
}
