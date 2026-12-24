/**
 * What is seen on the stage: its ring on the floor, a figure for each actor
 * that is on, and a mark where the person's own figure is about to stand.
 *
 * Sidecar: `stage-show.ts.md`.
 */

import {
  Group,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  type Vector3,
} from "three";
import { characterOf } from "./characters";
import type { TheaterFigure } from "./theater-figure";
import type { Mouth } from "./voice-loudness";

/** One actor as it is seen in a frame. */
export interface ShownFigure {
  readonly actorId: string;
  readonly libraryId: string;
  readonly placed: Parameters<TheaterFigure["update"]>[0];
  readonly mouth: Mouth;
  /** The person stands in it and is about to play it. */
  readonly isYou: boolean;
}

interface StageShow {
  /** Everything it draws, to be put on the stage. */
  readonly object: Group;
  /** Makes the figures of `actors` ahead of time: each takes a moment. */
  prepare(actors: readonly Pick<ShownFigure, "actorId" | "libraryId">[]): void;
  /** Shows `figures` and no others, for a phone at `viewer`. */
  frame(figures: readonly ShownFigure[], dt: number, viewer: Vector3): void;
  /** The next frame is another moment of the scene. */
  jump(): void;
}

/** Within this of the phone its own figure fills the screen, metres. */
const IN_IT_M = 0.3;
/** Above the floor and above the figures' shadows, metres. */
const LIFT_M = 0.01;
const STAGE = { from: 0.96, to: 1, opacity: 0.55, colour: "#eeb63c" } as const;
const MARK = { from: 0.24, to: 0.3, opacity: 0.9 } as const;

function floorRing({
  from,
  to,
  opacity,
}: Record<"from" | "to" | "opacity", number>): Mesh<
  RingGeometry,
  MeshBasicMaterial
> {
  const ring = new Mesh(
    new RingGeometry(from, to, 64).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ transparent: true, opacity, depthWrite: false }),
  );
  ring.position.y = LIFT_M;
  return ring;
}

export function createStageShow(
  makeFigure: (libraryId: string) => TheaterFigure,
): StageShow {
  const object = new Group();
  const stage = floorRing(STAGE);
  stage.material.color.set(STAGE.colour);
  const mark = floorRing(MARK);
  mark.name = "your mark";
  mark.visible = false;
  object.add(stage, mark);

  const figures = new Map<string, TheaterFigure>();
  function figureOf({
    actorId,
    libraryId,
  }: Pick<ShownFigure, "actorId" | "libraryId">): TheaterFigure {
    const known = figures.get(actorId);
    if (known !== undefined) return known;
    const figure = makeFigure(libraryId);
    figure.object.visible = false;
    figures.set(actorId, figure);
    object.add(figure.object);
    return figure;
  }

  return {
    object,
    prepare: (actors) => actors.forEach(figureOf),
    frame(shown, dt, viewer) {
      const on = new Set(shown.map((one) => one.actorId));
      for (const [actorId, figure] of figures) {
        if (!on.has(actorId)) figure.object.visible = false;
      }
      mark.visible = shown.some((one) => one.isYou);
      for (const { placed, mouth, isYou, ...actor } of shown) {
        const figure = figureOf(actor);
        if (!figure.object.visible) figure.jump();
        figure.object.visible = true;
        const [x, , z] = placed.feet;
        const isInIt = Math.hypot(viewer.x - x, viewer.z - z) < IN_IT_M;
        figure.showPicture(!(isYou && isInIt));
        figure.update(placed, dt, mouth, viewer);
        if (!isYou) continue;
        mark.position.x = x;
        mark.position.z = z;
        mark.material.color.set(characterOf(actor.libraryId).colour);
      }
    },
    jump() {
      for (const figure of figures.values()) figure.jump();
    },
  };
}
