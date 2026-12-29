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
import { ledOf } from "./figure-place";
import type { StageColours } from "./stage-colours";
import type { Character } from "./characters";
import type { Talk } from "./talk-motion";
import type { FigureGhost, TheaterFigure } from "./theater-figure";
import type { Mouth } from "./voice-loudness";

/** What an actor is drawn as. */
export interface DrawnAs {
  readonly libraryId: string;
  /** How it looks when this page does not paint it itself (`own-looks.ts`). */
  readonly own?: Character | "reading";
}

/** One actor as it is seen in a frame. */
export interface ShownFigure extends DrawnAs {
  readonly actorId: string;
  readonly placed: Parameters<TheaterFigure["update"]>[0];
  readonly mouth: Mouth;
  /** What the voice does to a figure without mouths. */
  readonly talk?: Talk | undefined;
  /** The person stands in it and is about to play it. */
  readonly isYou: boolean;
}

/** A figure as it is at another moment. */
export type Ghost = Omit<ShownFigure, "mouth" | "talk" | "isYou">;

type Drawn = Pick<ShownFigure, "actorId" | keyof DrawnAs>;

interface StageShow {
  /** Everything it draws, to be put on the stage. */
  readonly object: Group;
  /** Makes the figures of `actors` ahead of time, for each takes a moment,
   *  and lets go of those of all others. */
  prepare(actors: readonly Drawn[]): void;
  /** Shows `figures` and no others, without those whose picture is not read
   *  yet, for a phone at `viewer`; that of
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
  makeFigure: (libraryId: string, own?: Character) => TheaterFigure,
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

  interface Made {
    readonly as: DrawnAs;
    readonly figure: TheaterFigure;
    /** They are few, and stay: making one takes longer than showing it. */
    readonly ghosts: FigureGhost[];
  }
  const made = new Map<string, Made>();
  function drop(actorId: string): void {
    const old = made.get(actorId);
    if (old === undefined) return;
    made.delete(actorId);
    for (const one of [...old.ghosts, old.figure]) {
      object.remove(one.object);
      one.dispose();
    }
  }
  /** `null` while its picture is read. */
  function madeOf({ actorId, libraryId, own }: Drawn): Made | null {
    const known = made.get(actorId);
    if (known?.as.libraryId === libraryId && known.as.own === own) return known;
    drop(actorId);
    if (own === "reading") return null;
    const figure = makeFigure(libraryId, own);
    figure.object.visible = false;
    const as = { libraryId, ...(own && { own }) };
    const one = { as, figure, ghosts: [] };
    made.set(actorId, one);
    object.add(figure.object);
    return one;
  }
  function ghostOf(actor: Ghost, i: number): FigureGhost | null {
    const one = madeOf(actor);
    if (one === null) return null;
    const known = one.ghosts[i];
    if (known !== undefined) return known;
    const ghost = one.figure.ghost();
    one.ghosts.push(ghost);
    object.add(ghost.object);
    return ghost;
  }

  return {
    object,
    prepare(actors) {
      const wanted = new Set(actors.map(({ actorId }) => actorId));
      for (const id of made.keys()) if (!wanted.has(id)) drop(id);
      actors.forEach(madeOf);
    },
    frame(shown, dt, viewer, frontId = null) {
      const on = new Set(shown.map((one) => one.actorId));
      for (const [actorId, { figure }] of made) {
        if (!on.has(actorId)) figure.object.visible = false;
      }
      mark.visible = shown.some((one) => one.isYou);
      for (const { placed, mouth, talk, isYou, ...actor } of shown) {
        const [x, , z] = placed.feet;
        const { groundY } = ledOf(placed);
        if (isYou) mark.position.set(x, groundY + LIFT_M, z);
        const figure = madeOf(actor)?.figure;
        if (figure === undefined) continue;
        if (!figure.object.visible) figure.jump();
        figure.object.visible = true;
        // Who is led is before the phone, also when that looks steeply down.
        const isInIt =
          placed.led === undefined &&
          Math.hypot(viewer.x - x, viewer.z - z) < IN_IT_M;
        figure.showPicture(!(isYou && isInIt));
        figure.takeFront(actor.actorId === frontId);
        figure.update(placed, dt, mouth, viewer, talk);
      }
    },
    showEdge: (isShown) => void (stage.visible = isShown),
    haunt(shown, viewer) {
      for (const { ghosts } of made.values()) {
        for (const ghost of ghosts) ghost.object.visible = false;
      }
      const used = new Map<string, number>();
      for (const one of shown) {
        const i = used.get(one.actorId) ?? 0;
        used.set(one.actorId, i + 1);
        const ghost = ghostOf(one, i);
        if (ghost === null) continue;
        ghost.object.visible = true;
        ghost.stand(one.placed, viewer);
      }
    },
    jump() {
      for (const { figure } of made.values()) figure.jump();
    },
  };
}
