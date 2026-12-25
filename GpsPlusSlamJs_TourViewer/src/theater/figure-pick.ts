/**
 * Which figure a finger on the picture means.
 *
 * Sidecar: `figure-pick.ts.md`.
 */

interface Point {
  readonly x: number;
  readonly y: number;
}

/** A figure as it is seen, px. */
export interface SeenFigure {
  readonly actorId: string;
  readonly foot: Point;
  readonly top: Point;
  /** It is broad for its height. */
  readonly isStout: boolean;
}

/** Half its width, part of its height as it is seen. */
const HALF = { stout: 0.42, slim: 0.2 } as const;
/** A finger this near to the middle of a figure means it, however small it
 *  is, px: a target of 56 px. */
const NEAR_PX = 28;
/** And this near to the edge of a large one, px. */
const AIR_PX = 6;

/** How far `at` is from the line between `a` and `b`. */
function farFrom(at: Point, a: Point, b: Point): number {
  const [x, y] = [b.x - a.x, b.y - a.y];
  const long = x * x + y * y;
  const along = ((at.x - a.x) * x + (at.y - a.y) * y) / (long || 1);
  const k = Math.min(1, Math.max(0, along));
  return Math.hypot(at.x - a.x - k * x, at.y - a.y - k * y);
}

/** The figure at `at`: `heldId` when it is one of those that may be meant,
 *  else the one that is seen smallest, for a large one is easy to hit beside
 *  it. `null` for the room. */
export function pickFigure(
  figures: readonly SeenFigure[],
  at: Point,
  heldId: string | null = null,
): string | null {
  const meant = figures
    .map(({ actorId, foot, top, isStout }) => {
      const tall = Math.hypot(top.x - foot.x, top.y - foot.y);
      const half = tall * (isStout ? HALF.stout : HALF.slim);
      const reach = Math.max(NEAR_PX, half + AIR_PX);
      return { actorId, tall, isMeant: farFrom(at, foot, top) <= reach };
    })
    .filter(({ isMeant }) => isMeant)
    .sort((a, b) => a.tall - b.tall);
  const held = meant.find(({ actorId }) => actorId === heldId);
  return (held ?? meant[0])?.actorId ?? null;
}
