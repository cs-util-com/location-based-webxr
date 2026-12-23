// The surface you get when every single depth picture is turned into a mesh of
// its own: right on average, and a little different every time.

import type { Contact, Surface } from "./physics";
import { AXES, castRay, colorAt, seeded, type Vec3 } from "./room";

/** corners of the mesh per row and column */
export const CORNERS = 38;
/** A step in depth larger than this is an edge, not a slope. */
const EDGE = 0.42;

interface Corner {
  readonly d: Vec3;
  /** measured distance without noise; 0 where the ray hit nothing */
  readonly t: number;
  readonly color: number;
}

const minus = (a: Vec3, b: Vec3): Vec3 => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
const dot = (a: Vec3, b: Vec3): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** All three numbers are on the same side of `p`, at least `r` away. */
const apart = (
  a: number,
  b: number,
  c: number,
  p: number,
  r: number,
): boolean =>
  (a >= p + r && b >= p + r && c >= p + r) ||
  (a <= p - r && b <= p - r && c <= p - r);

export class RawSurface implements Surface {
  readonly restless = true;
  private corners: Corner[] = [];
  private eye: Vec3 = [0, 0, 0];
  private readonly pos: Vec3[] = [];
  private readonly random = seeded(7);
  /** three corner numbers per triangle */
  readonly triangles: [number, number, number][] = [];

  /**
   * Looks at the room from `eye`; `ray` gives the direction through a point of
   * the picture, both 0 to 1.
   */
  look(eye: Vec3, ray: (u: number, v: number) => Vec3): void {
    this.eye = eye;
    this.corners = [];
    this.triangles.length = 0;
    // A little more than the picture, so that no border shows.
    const share = (k: number): number => (k / (CORNERS - 1)) * 1.04 - 0.02;
    for (let j = 0; j < CORNERS; j++) {
      for (let i = 0; i < CORNERS; i++) {
        const d = ray(share(i), share(j));
        const hit = castRay(eye, d);
        const t = hit?.t ?? 0;
        const [x, y, z] = AXES.map((a) => eye[a] + d[a] * (t + 0.004)) as Vec3;
        this.corners.push({
          d,
          t,
          color: hit ? colorAt(hit.solid, x, y, z) : 0,
        });
      }
    }
    for (let j = 0; j < CORNERS - 1; j++) {
      for (let i = 0; i < CORNERS - 1; i++) {
        const a = j * CORNERS + i;
        this.addTriangle(a, a + CORNERS, a + 1);
        this.addTriangle(a + 1, a + CORNERS, a + CORNERS + 1);
      }
    }
    this.refresh();
  }

  private addTriangle(...three: [number, number, number]): void {
    const depths = three.map((k) => this.corners[k]!.t);
    const near = Math.min(...depths);
    if (near > 0 && Math.max(...depths) - near <= EDGE) {
      this.triangles.push(three);
    }
  }

  colorOf(corner: number): number {
    return this.corners[corner]!.color;
  }

  corner(k: number): Vec3 {
    return this.pos[k]!;
  }

  /** The next depth picture, with new noise. */
  refresh(): void {
    const { eye, random } = this;
    const [p, q, r] = [random() * 6.28, random() * 6.28, random() * 6.28];
    this.corners.forEach(({ d, t }, k) => {
      const i = k % CORNERS;
      const j = Math.floor(k / CORNERS);
      const wave =
        Math.sin(i * 0.55 + p) * Math.sin(j * 0.5 + q) +
        0.7 * Math.sin(i * 1.1 - j * 0.7 + r);
      const noisy = t + (random() + random() - 1) * 0.03 + wave * 0.014;
      this.pos[k] = AXES.map((a) => eye[a] + d[a] * noisy) as Vec3;
    });
  }

  contact(p: Vec3, r: number, out: Contact): boolean {
    let best = r;
    for (const [i, j, k] of this.triangles) {
      const [a, b, c] = [this.pos[i]!, this.pos[j]!, this.pos[k]!];
      if (
        apart(a[0], b[0], c[0], p[0], r) ||
        apart(a[1], b[1], c[1], p[1], r) ||
        apart(a[2], b[2], c[2], p[2], r)
      ) {
        continue;
      }
      const s = this.distance(p, r, a, minus(b, a), minus(c, a), best, out);
      best = Math.min(best, s);
    }
    return best < r;
  }

  /**
   * Signed distance to a triangle with the edges `u` and `w`; the side that
   * faces the camera is outside. Fills `out` when it is below `best`.
   */
  private distance(
    p: Vec3,
    r: number,
    a: Vec3,
    u: Vec3,
    w: Vec3,
    best: number,
    out: Contact,
  ): number {
    const n: Vec3 = [
      u[1] * w[2] - u[2] * w[1],
      u[2] * w[0] - u[0] * w[2],
      u[0] * w[1] - u[1] * w[0],
    ];
    const l = Math.hypot(...n) || 1;
    const q = minus(p, a);
    const s = dot(q, n) / l;
    if (s >= best || s < -r) {
      return Infinity;
    }
    const [uu, uw, ww] = [dot(u, u), dot(u, w), dot(w, w)];
    const [qu, qw] = [dot(q, u), dot(q, w)];
    const det = uu * ww - uw * uw || 1;
    const g = (ww * qu - uw * qw) / det;
    const h = (uu * qw - uw * qu) / det;
    if (g < -0.05 || h < -0.05 || g + h > 1.05) {
      return Infinity;
    }
    out.n = [n[0] / l, n[1] / l, n[2] / l];
    out.depth = r - s;
    return s;
  }
}
