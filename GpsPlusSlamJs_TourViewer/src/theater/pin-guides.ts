/**
 * What is drawn on the stage around a figure that is put elsewhere by hand:
 * where it stands, whom it may look at, its way, and the way as it was acted.
 *
 * Sidecar: `pin-guides.ts.md`.
 */

import {
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  SphereGeometry,
} from "three";
import type { PlacedFigure } from "./figure-place";

type Point = PlacedFigure["feet"];

/** Colours as CSS writes them. */
export interface GuideColours {
  /** Under the figure where it has a pin, and where it has none. */
  readonly pin: string;
  readonly free: string;
  /** Under those who can be looked at. */
  readonly ask: string;
  readonly way: string;
  readonly acted: string;
}

/** Where nobody says how a figure at hand is marked. */
export const PLAIN: GuideColours = {
  ...{ pin: "white", free: "white", ask: "white" },
  ...{ way: "white", acted: "white" },
};

/** A figure that stands on a ring. */
interface OnRing {
  readonly feet: Point;
  /** As tall as it is seen, metres. */
  readonly tallM: number;
}

export interface Guides {
  readonly selected: (OnRing & { readonly isPin: boolean }) | null;
  readonly asked: readonly OnRing[];
  readonly way: readonly Point[];
  /** Empty where it is the same. */
  readonly acted: readonly Point[];
}

interface PinGuides {
  readonly object: Group;
  /** `null`: nothing is drawn. Ways that are the same arrays as before are
   *  not drawn anew. */
  show(guides: Guides | null): void;
}

/** From one dot to the next, metres. */
export const DOTS_M = 0.08;
/** A way that is longer ends here. */
const MOST_DOTS = 600;
/** Above what the figure stands on, over its shadow, metres. */
const LIFT_M = 0.012;
const WAY = { radiusM: 0.013, opacity: 0.85 } as const;
const ACTED = { radiusM: 0.009, opacity: 0.4 } as const;
/** A ring around the shadow of the figure, metres and part of its height. */
const RING = { least: 0.06, perM: 0.17, inner: 0.88, opacity: 0.95 } as const;

/** Points of `way`, `DOTS_M` apart along it: who stands leaves one. */
export function dotsOf(way: readonly Point[]): Point[] {
  const dots = way.slice(0, 1);
  /** From the last point to the next dot. */
  let toNextM = DOTS_M;
  for (const [i, to] of way.entries()) {
    const from = way[i - 1] ?? to;
    const longM = Math.hypot(...to.map((v, axis) => v - from[axis]!));
    for (; toNextM <= longM; toNextM += DOTS_M) {
      if (dots.length >= MOST_DOTS) return dots;
      const along = (axis: 0 | 1 | 2): number =>
        from[axis] + ((to[axis] - from[axis]) * toNextM) / longM;
      dots.push([along(0), along(1), along(2)]);
    }
    toNextM -= longM;
  }
  return dots;
}

function dotted(
  name: string,
  colour: string,
  { radiusM, opacity }: typeof WAY | typeof ACTED,
) {
  const mesh = new InstancedMesh(
    new SphereGeometry(radiusM, 8, 6),
    new MeshBasicMaterial({
      color: colour,
      transparent: true,
      opacity,
      depthWrite: false,
    }),
    MOST_DOTS,
  );
  mesh.name = name;
  // Its bounds are those of one dot.
  mesh.frustumCulled = false;
  mesh.count = 0;
  let drawn: readonly Point[] = [];
  return {
    mesh,
    draw(way: readonly Point[]): void {
      if (way === drawn) return;
      drawn = way;
      const dots = dotsOf(way);
      const at = new Matrix4();
      dots.forEach(([x, y, z], i) =>
        mesh.setMatrixAt(i, at.makeTranslation(x, y + LIFT_M, z)),
      );
      mesh.count = dots.length;
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

export function createPinGuides(colours: GuideColours): PinGuides {
  const object = new Group();
  const way = dotted("way", colours.way, WAY);
  const acted = dotted("acted way", colours.acted, ACTED);
  object.add(way.mesh, acted.mesh);
  const geometry = new RingGeometry(RING.inner, 1, 48).rotateX(-Math.PI / 2);
  const rings: Mesh<RingGeometry, MeshBasicMaterial>[] = [];
  function ringAt(i: number): (typeof rings)[number] {
    const known = rings[i];
    if (known !== undefined) return known;
    const material = new MeshBasicMaterial({
      transparent: true,
      opacity: RING.opacity,
      depthWrite: false,
    });
    const ring = new Mesh(geometry, material);
    ring.name = "ring";
    rings.push(ring);
    object.add(ring);
    return ring;
  }

  return {
    object,
    show(guides) {
      object.visible = guides !== null;
      if (guides === null) return;
      way.draw(guides.way);
      acted.draw(guides.acted);
      const { selected, asked } = guides;
      const wanted = [
        ...(selected === null
          ? []
          : [
              {
                ...selected,
                colour: selected.isPin ? colours.pin : colours.free,
              },
            ]),
        ...asked.map((one) => ({ ...one, colour: colours.ask })),
      ];
      for (const ring of rings) ring.visible = false;
      wanted.forEach(({ feet: [x, y, z], tallM, colour }, i) => {
        const ring = ringAt(i);
        ring.visible = true;
        ring.position.set(x, y + LIFT_M, z);
        ring.scale.setScalar(RING.least + RING.perM * tallM);
        ring.material.color.set(colour);
      });
    },
  };
}
