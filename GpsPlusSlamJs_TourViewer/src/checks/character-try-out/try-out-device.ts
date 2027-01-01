/**
 * What the try-out page takes from the browser: the saved characters, their
 * figures and faces, the stage, the sensor.
 *
 * Sidecar: `try-out-device.ts.md`.
 */

import { characterOf, isPainted } from "../../theater/characters";
import {
  performerOf,
  PERSON_M,
  type Performer,
} from "../../theater/library-sheet";
import { keptSkeleton, savedFigure } from "../../theater/kept-skeleton";
import { createSavedCharacters } from "../../theater/saved-characters";
import {
  figureOfSaved,
  WALK_DRAWINGS,
} from "../theater-skeleton/figure-drawings";
import type { ActedSheet } from "./acted-figure";
import { createPhoneSensor } from "./phone-sensor";
import type { Candidate } from "./try-out-slice";
import { createTryOutStage } from "./try-out-stage";

export interface TryOutDevice {
  /** The characters saved here, newest first. Throws when the browser keeps
   *  none for the page. */
  saved(): Promise<readonly Candidate[]>;
  /** Throws when its pictures cannot be read. */
  performer(id: string): Promise<Performer>;
  /** What its skeleton is made from. Throws as `performer` does. */
  acted(id: string): Promise<ActedSheet>;
  /** Paints the head of `id` over the whole of `face`. */
  paintFace(id: string, face: HTMLCanvasElement): Promise<void>;
  readonly stage: typeof createTryOutStage;
  readonly sensor: typeof createPhoneSensor;
}

export function tryOutDevice(): TryOutDevice {
  const characters = createSavedCharacters();
  const builtIn = new Map<string, Performer>();
  function painted(id: string): Performer {
    const known = builtIn.get(id);
    if (known !== undefined) return known;
    const { size, paint } = characterOf(id)!;
    const scale = PERSON_M / size.sizeM;
    const performer: Performer = {
      ...{ size, scale, sheet: paint(), sure: "neck" },
    };
    builtIn.set(id, performer);
    return performer;
  }

  return {
    saved: () => characters.list(),
    performer: async (id) =>
      isPainted(id)
        ? painted(id)
        : performerOf(await characters.picturesOf(id)),
    async acted(id) {
      if (isPainted(id)) {
        const { sheet, sure } = painted(id);
        return { sheet, sure, key: id, kept: null };
      }
      const key = savedFigure(id);
      const figure = await figureOfSaved(
        ...([characters, id, undefined, WALK_DRAWINGS] as const),
      );
      const { sheet, sure, drawings } = figure;
      const { step } = drawings;
      const kept = keptSkeleton(key);
      return { sheet, sure, key, kept, ...(step && { step }) };
    },
    paintFace: (id, face) => characters.paintFace(id, face),
    stage: createTryOutStage,
    sensor: createPhoneSensor,
  };
}
