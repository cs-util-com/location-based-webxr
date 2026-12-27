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
import type { StageColours } from "./stage-colours";
import type { FigureGhost, TheaterFigure } from "./theater-figure";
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

/** A figure as it is at another moment. */
export type Ghost = Pick<ShownFigure, "actorId" | "libraryId" | "placed">;

interface StageShow {
  /** Everything it draws, to be put on the stage. */
  readonly object: Group;
  /** Makes the figures of `actors` ahead of time: each takes a moment. */
  prepare(actors: readonly Pick<ShownFigure, "actorId" | "libraryId">[]): void;
  /** Shows `figures` and no others, for a phone at `viewer`; that of
   *  `frontId` over the others. */
  frame(
    figures: readonly ShownFigure[],
    dt: number,
    viewer: Vector3,
    frontId?: string | null,
  ): void;
  /** Whether the edge of the stage is seen. */
  showEdge(isShown: boolean): void;
  /** Shows these pale ones and no others. */
  haunt(ghosts: readonly Ghost[], viewer: Vector3): void;
  /** The next frame is another moment of the scene. */
  jump(): void;
}

/** Within this of the phone its own figure fills the screen, metres. */
const IN_IT_M = 0.3;
/** Above what it lies on and above the figures' shadows, metres. */
const LIFT_M = 0.01;
const STAGE = { from: 0.96, to: 1, opacity: 0.55 } as const;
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
  colours: Pick<StageColours, "stage" | "mark">,
): StageShow {
  const object = new Group();
  const stage = floorRing(STAGE);
  stage.name = "stage edge";
  stage.material.color.set(colours.stage);
  const mark = floorRing(MARK);
  mark.material.color.set(colours.mark);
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

  /** They are few, and stay: making one takes longer than showing it. */
  const ghosts = new Map<string, FigureGhost[]>();
  function ghostOf(actor: Ghost, i: number): FigureGhost {
    const own = ghosts.get(actor.actorId) ?? [];
    ghosts.set(actor.actorId, own);
    const known = own[i];
    if (known !== undefined) return known;
    const ghost = figureOf(actor).ghost();
    own.push(ghost);
    object.add(ghost.object);
    return ghost;
  }

  return {
    object,
    prepare: (actors) => actors.forEach(figureOf),
    frame(shown, dt, viewer, frontId = null) {
      const on = new Set(shown.map((one) => one.actorId));
      for (const [actorId, figure] of figures) {
        if (!on.has(actorId)) figure.object.visible = false;
      }
      mark.visible = shown.some((one) => one.isYou);
      for (const { placed, mouth, isYou, ...actor } of shown) {
        const figure = figureOf(actor);
        if (!figure.object.visible) figure.jump();
        figure.object.visible = true;
        const [x, y, z] = placed.feet;
        const isInIt = Math.hypot(viewer.x - x, viewer.z - z) < IN_IT_M;
        figure.showPicture(!(isYou && isInIt));
        figure.takeFront(actor.actorId === frontId);
        figure.update(placed, dt, mouth, viewer);
        if (!isYou) continue;
        mark.position.set(x, y + LIFT_M, z);
      }
    },
    showEdge: (isShown) => void (stage.visible = isShown),
    haunt(shown, viewer) {
      for (const { object: ghost } of [...ghosts.values()].flat()) {
        ghost.visible = false;
      }
      const used = new Map<string, number>();
      for (const one of shown) {
        const i = used.get(one.actorId) ?? 0;
        used.set(one.actorId, i + 1);
        const ghost = ghostOf(one, i);
        ghost.object.visible = true;
        ghost.stand(one.placed, viewer);
      }
    },
    jump() {
      for (const figure of figures.values()) figure.jump();
    },
  };
}
