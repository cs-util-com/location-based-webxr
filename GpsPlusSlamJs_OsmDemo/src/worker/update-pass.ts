/**
 * The order in which one `update` answers: the scored areas first, the houses
 * last. A module of its own because `demo-worker.ts` cannot be imported by a
 * test (it registers its message listener at import time).
 *
 * @see update-pass.ts.md
 */

import { SCORE_DISK_MAX_RADIUS } from "osm-h3";

import type { DemoSnapshot } from "../demo-pipeline.js";
import type { HeldTerrain } from "./held-terrain.js";
import type { CityUpdate, UpdateScene, UpdateStep } from "./protocol.js";

/** What the reply of a pass still has to bring after its steps. */
export type PassReply = Pick<UpdateScene, "city"> & Partial<UpdateScene>;

export interface UpdatePass {
  /** What the scoring found. */
  readonly snapshot: DemoSnapshot;
  /** Posts a step ahead of the reply. */
  readonly send: (step: UpdateStep) => void;
  /** Whether the heights of this place are still on their way. */
  readonly groundIsDue: boolean;
  /** Resolves when they stand; rejects when the user has left the place. */
  readonly groundStands: () => Promise<void>;
  /**
   * The city's cells and heights before anything is built. Called before
   * `areas`, because it levels the ground they stand on.
   */
  readonly look: () => CityUpdate;
  /** The areas and the below-surface outlines on the ground as it is now. */
  readonly areas: () => Omit<UpdateScene, "city">;
  /** That ground; its version moves with every height. */
  readonly ground: Pick<HeldTerrain, "version">;
  /** Whether the city is built with this pass ({@link buildsWithThisPass}). */
  readonly buildsNow: boolean;
  /**
   * Builds the user's cell and whatever else is due: seconds, with rests. What
   * it gives to `send` is drawn meanwhile.
   */
  readonly build: (send: (ahead: CityUpdate) => void) => Promise<CityUpdate>;
}

/**
 * Sends each thing as soon as it is there, and returns what is left for the
 * reply. NOTHING IS SENT TWICE while the ground stays as it is, and nothing is sent ahead that the reply would
 * bring at the same moment: a pass that waits for nothing has no steps.
 */
export async function publishPass(pass: UpdatePass): Promise<PassReply> {
  const { snapshot } = pass;
  if (pass.groundIsDue) pass.send({ snapshot });
  await pass.groundStands();
  const city = pass.look();
  const standsOn = pass.ground.version;
  const scene = { city, ...pass.areas() };
  if (!pass.buildsNow) return scene;
  pass.send(pass.groundIsDue ? { scene } : { snapshot, scene });
  const built = {
    city: await pass.build((ahead) => pass.send({ scene: { city: ahead } })),
  };
  // OTHER HEIGHTS CAN COME WHILE THE BUILD RESTS, and nothing else would put
  // the areas on them: the cells are built again for it, the areas are not.
  return pass.ground.version === standsOn
    ? built
    : { ...built, ...pass.areas() };
}

/**
 * Whether the pass of this radius builds the city, or leaves it to a wider one.
 *
 * THE LAST PASS DOES: the wider rings are scored in a fraction of a second, a
 * cell is built in several, so the areas are all there before the houses. But
 * NOT BEHIND A DOWNLOAD: near a border a wider ring needs the next cell, which
 * can take a minute, and then the first pass builds at once.
 */
export function buildsWithThisPass(
  radius: number | undefined,
  /** The cells the widest pass scores. */
  widestCells: readonly string[],
  isHeld: (cell: string) => boolean,
): boolean {
  if (radius === undefined || radius >= SCORE_DISK_MAX_RADIUS) return true;
  return !widestCells.every(isHeld);
}
