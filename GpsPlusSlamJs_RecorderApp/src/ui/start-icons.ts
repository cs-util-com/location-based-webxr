/**
 * The line icons and the drawing of the start screen, constant markup only:
 * nothing a user or a file supplies reaches them.
 *
 * @see start-icons.ts.md
 */
import type { StartMode } from '../state/start-screen-slice';

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICONS = {
  camera:
    '<path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.2"/>',
  ar: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>',
  place:
    '<path d="M12 21c-4-4.5-6.5-7.5-6.5-11a6.5 6.5 0 0 1 13 0c0 3.5-2.5 6.5-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  file: '<path d="M3 6h6l2 2.5h10V19H3z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  cross: '<path d="M7 7l10 10M17 7L7 17"/>',
  back: '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
  next: '<path d="M9.5 5.5L16 12l-6.5 6.5"/>',
  dash: '<path d="M7 12h10"/>',
  tune: '<path d="M4 8h9M19 8h1M4 16h1M11 16h9"/><circle cx="16" cy="8" r="2.6"/><circle cx="8" cy="16" r="2.6"/>',
  play: '<path d="M7 4.5v15L19 12z"/>',
  group: '<path d="M4 7h16M4 12h16M4 17h10"/>',
  warn: '<path d="M12 4L2.8 20h18.4zM12 10v4.5M12 17.2v.1"/>',
  disk: '<path d="M5 4h14v16H5zM8 16h.1M11.5 16H16"/>',
  depth:
    '<path d="M5 5h.1M12 5h.1M19 5h.1M5 12h.1M12 12h.1M19 12h.1M5 19h.1M12 19h.1M19 19h.1" stroke-width="3.6"/>',
  code: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2M20 14v6h-4"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.6"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  share: '<path d="M12 15V3.5M7.5 8L12 3.5 16.5 8M5 12.5V20h14v-7.5"/>',
  loop: '<path d="M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5"/>',
  tool: '<path d="M14.5 6.5a4 4 0 0 1 5-1l-2.6 2.6 1 2 2.1-.1a4 4 0 0 1-5.5 3L8 19.5 4.5 16l6.4-6.4a4 4 0 0 1 3.6-3.1z"/>',
} as const;

export type StartIcon = keyof typeof ICONS;

/** One icon as an element of its own. */
export function startIcon(name: StartIcon, className = 'ic'): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ICONS[name];
  return svg;
}

type Point3 = readonly [number, number, number];
type Project = (x: number, y: number, z: number) => [number, number];

const viewFrom =
  (left: number, top: number): Project =>
  (x, y, z) => [left + (x - y) * 0.87, top + (x + y) * 0.5 - z];

function outline(points: readonly (readonly number[])[], green: boolean) {
  const line = points
    .map((p) => p.map((v) => v.toFixed(1)).join(' '))
    .join('L');
  return `<path class="${green ? 'g' : ''}" d="M${line}Z"/>`;
}

/** A flat side as a grid of `n` by `m` cells, as the AR mesh shows it. */
function side(
  at: Project,
  corner: Point3,
  u: Point3,
  v: Point3,
  n: number,
  m: number,
  green: boolean
): string {
  const cell = (a: number, b: number) =>
    at(
      corner[0] + (u[0] * a) / n + (v[0] * b) / m,
      corner[1] + (u[1] * a) / n + (v[1] * b) / m,
      corner[2] + (u[2] * a) / n + (v[2] * b) / m
    );
  let out = '';
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      out += outline(
        [cell(i, j), cell(i + 1, j), cell(i + 1, j + 1), cell(i, j + 1)],
        green
      );
    }
  }
  return out;
}

function box(at: Project, corner: Point3, size: Point3, cell = 11): string {
  const [x, y, z] = corner;
  const [w, d, h] = size;
  const n = (length: number) => Math.max(1, Math.round(length / cell));
  return (
    side(at, [x, y + d, z], [w, 0, 0], [0, 0, h], n(w), n(h), true) +
    side(at, [x + w, y, z], [0, d, 0], [0, 0, h], n(d), n(h), false) +
    side(at, [x, y, z + h], [w, 0, 0], [0, d, 0], n(w), n(d), false)
  );
}

function house(at: Project, x: number, y: number, size: Point3): string {
  const [w, d, h] = size;
  const roof = (a: number, b: number) =>
    at(
      x + (w * a) / 4,
      y + d + 3 - ((d / 2 + 3) * b) / 3,
      h - 2 + (22 * b) / 3
    );
  let out = box(at, [x, y, 0], size);
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 3; j++) {
      out += outline(
        [roof(i, j), roof(i + 1, j), roof(i + 1, j + 1), roof(i, j + 1)],
        true
      );
    }
  }
  const gable = [
    at(x + w, y, h),
    at(x + w, y + d, h),
    at(x + w, y + d / 2, h + 22),
  ];
  return out + outline(gable, false);
}

/** A walk through a small street: the way, and a photo at each stop. */
function walkScene(): string {
  const at = viewFrom(180, 26);
  const way = [
    [8, 78],
    [62, 78],
    [84, 84],
    [84, 136],
    [94, 150],
    [140, 150],
  ].map(([x = 0, y = 0]) => at(x, y, 0).join(' '));
  let out =
    house(at, 14, 12, [50, 40, 26]) +
    house(at, 100, 6, [44, 40, 22]) +
    house(at, 8, 100, [50, 38, 24]) +
    box(at, [106, 92, 0], [34, 34, 34]) +
    `<path class="way" d="M${way.join('L')}"/>`;
  for (const [x, y] of [
    [22, 78],
    [58, 78],
    [84, 106],
    [88, 142],
    [128, 150],
  ] as const) {
    const [a, b] = at(x, y, 0);
    out += `<path class="g" d="M${a} ${b}v-9M${a - 6} ${b - 19}h12v9h-12z"/>`;
  }
  const [a, b] = at(140, 150, 0);
  return `${out}<path class="pin" d="M${a} ${b}c-5-7-8-10-8-15a8 8 0 0 1 16 0c0 5-3 8-8 15z"/>`;
}

/** Three things to scan, each with the way around it. */
function scanScene(): string {
  const ring = (x: number, y: number, a: number, b: number) =>
    `<ellipse class="way" cx="${x}" cy="${y}" rx="${a}" ry="${b}"/>`;
  let out = ring(58, 124, 50, 27) + ring(180, 120, 62, 34);
  out += ring(302, 122, 54, 30);
  const chair = viewFrom(58, 92);
  for (const [x, y] of [
    [4, 4],
    [32, 4],
    [4, 32],
    [32, 32],
  ] as const) {
    out += box(chair, [x, y, 0], [4, 4, 22], 9);
  }
  out +=
    box(chair, [2, 2, 22], [36, 6, 40], 9) +
    box(chair, [2, 8, 22], [36, 30, 6], 9) +
    house(viewFrom(180, 72), 0, 0, [52, 44, 32]);
  const floor = viewFrom(302, 94);
  out += side(floor, [0, 0, 0], [54, 0, 0], [0, 54, 0], 5, 5, false);
  for (const [x, y, w, d] of [
    [0, 0, 54, 3],
    [0, 3, 3, 51],
    [26, 3, 3, 20],
    [3, 30, 18, 3],
    [36, 30, 18, 3],
  ] as const) {
    out += box(floor, [x, y, 0], [w, d, 14]);
  }
  for (const [x, text] of [
    [58, 'a thing'],
    [180, 'a house'],
    [302, 'a whole floor'],
  ] as const) {
    out += `<text x="${x}" y="178">${text}</text>`;
  }
  return out;
}

/** Fill the stage's `<svg>` with the drawing of the mode. */
export function drawStartScene(svg: SVGElement, mode: StartMode): void {
  svg.innerHTML = mode === 'splat' ? scanScene() : walkScene();
}
