/**
 * The measured surface as lines that get clearer with each photo.
 *
 * Why these tests matter: the lines are the only thing that tells a person
 * which spot still needs photos. What can go wrong is silent: a level on the
 * wrong corner, or a finished spot that turns pale at each rebuild of the
 * mesh, five times a second.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as THREE from 'three';
import { cellKey } from '../ar/cell-key';
import type { GridCell } from '../ar/bresenham3d';
import { meshOccupiedCells } from '../ar/occupancy-mesher';
import { CoverageLines, FOLLOW_MS } from './coverage-lines';

const mesh = (cells: GridCell[]) =>
  meshOccupiedCells(cells, 0.2, { mode: 'smooth', includeVertexCells: true });

const A: GridCell = [0, 0, 0];
/** Far enough from A to share no vertex with it. */
const B: GridCell = [5, 0, 0];

function setup() {
  let time = 1000;
  const lines = new CoverageLines(() => time);
  const show = (cells: GridCell[], level: (key: number) => number) => {
    const m = mesh(cells);
    lines.setSurface(m.positions, m.indices, m.vertexCells, level);
    return m;
  };
  /** `[u, v, from, to]` of each corner, 0 to 1. */
  const marks = (): number[][] => {
    const a = lines.mesh.geometry.getAttribute('mark') as THREE.BufferAttribute;
    return Array.from({ length: a.count }, (_, i) => [
      a.getX(i),
      a.getY(i),
      a.getZ(i),
      a.getW(i),
    ]);
  };
  return { lines, show, marks, wait: (ms: number) => (time += ms) };
}

afterEach(() => vi.unstubAllGlobals());

describe('CoverageLines', () => {
  // Why: the lines are the sides of the quads. A corner with the wrong place
  // in its quad draws the diagonal, or no line at all.
  it('gives every quad four corners of its own, one in each corner', () => {
    const { lines, show, marks } = setup();
    const m = show([A, [1, 0, 0]], () => 0);
    const { geometry } = lines.mesh;
    const quads = m.indices.length / 6;
    const position = geometry.getAttribute('position');
    expect(position.count).toBe(quads * 4);
    // The same triangles as the surface that hides.
    const index = geometry.getIndex()!;
    expect(index.count).toBe(m.indices.length);
    for (let i = 0; i < index.count; i++) {
      const corner = index.getX(i);
      const v = m.indices[i]!;
      expect(position.getX(corner)).toBe(m.positions[v * 3]);
      expect(position.getY(corner)).toBe(m.positions[v * 3 + 1]);
      expect(position.getZ(corner)).toBe(m.positions[v * 3 + 2]);
    }
    for (let q = 0; q < quads; q++) {
      expect(
        marks()
          .slice(q * 4, q * 4 + 4)
          .map(([u, v]) => [u, v])
      ).toEqual([
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]);
    }
  });

  // Why: a level drawn at another spot sends the person to the wrong place.
  it('shows each cell its own level, a new one at once', () => {
    const { show, marks } = setup();
    show([A, B], (key) => (key === cellKey(B) ? 1 : 0));
    // A cube each: the first half of the corners is A's.
    const all = marks();
    const half = all.length / 2;
    expect(all.slice(0, half).every(([, , f, t]) => f === 0 && t === 0)).toBe(
      true
    );
    expect(all.slice(half).every(([, , f, t]) => f === 1 && t === 1)).toBe(
      true
    );
  });

  // Why: a photo comes between two rebuilds. The line must follow smoothly,
  // from where it is now and not from where the last step began.
  it('follows a new level from the one on the screen', () => {
    const { lines, show, marks, wait } = setup();
    let level = 0;
    show([A], () => level);
    level = 1;
    lines.setLevels(() => level);
    expect(marks()[0]!.slice(2)).toEqual([0, 1]);
    wait(FOLLOW_MS);
    level = 0.5;
    lines.setLevels(() => level);
    const [from, to] = marks()[0]!.slice(2);
    expect(from).toBeCloseTo(1 - Math.exp(-1), 2);
    expect(to).toBeCloseTo(0.5, 2);
  });

  // Why: the worker rebuilds the mesh several times a second. If that started
  // the lines anew, nothing would ever look finished.
  it('goes on where it was when the mesh is rebuilt', () => {
    const { lines, show, marks, wait } = setup();
    show([A], () => 0);
    lines.setLevels(() => 1);
    wait(FOLLOW_MS);
    show([A, B], () => 1);
    const all = marks();
    expect(all[0]![2]).toBeCloseTo(1 - Math.exp(-1), 2);
    expect(all[0]![3]).toBe(1);
    // B is new: nothing to follow.
    expect(all.at(-1)![2]).toBe(1);
  });

  // Why: a rebuild runs on the main thread of a phone that is tracking. Most
  // of a surface stands still, and remembering it cost most of the rebuild.
  it('remembers over a rebuild only what still moves', () => {
    const { lines, show, wait } = setup();
    const m = show([A, B], () => 0);
    const remembered = (): number => {
      const set = vi.spyOn(Map.prototype, 'set');
      try {
        lines.setSurface(m.positions, m.indices, m.vertexCells, () => 1);
        return set.mock.calls.length;
      } finally {
        set.mockRestore();
      }
    };
    lines.setLevels((key) => (key === cellKey(B) ? 1 : 0));
    wait(FOLLOW_MS);
    // The eight vertices of B's cube.
    expect(remembered()).toBe(8);
    lines.setLevels(() => 0);
    wait(FOLLOW_MS * 20);
    expect(remembered()).toBe(0);
  });

  // Why: a new mesh comes every second of a scan. A geometry that is not
  // freed stays on the graphics card, and the phone runs out of memory.
  it('frees the old geometry at a new mesh, and everything at dispose', () => {
    const { lines, show } = setup();
    show([A], () => 0);
    const freed: string[] = [];
    const watch = (what: string, thing: THREE.EventDispatcher<object>) =>
      thing.addEventListener('dispose' as never, () => freed.push(what));
    watch('first', lines.mesh.geometry);
    watch('material', lines.mesh.material);
    show([A, B], () => 0);
    expect(freed).toEqual(['first']);
    watch('second', lines.mesh.geometry);
    lines.dispose();
    expect(freed).toEqual(['first', 'second', 'material']);
  });

  // Why: most photos of a finished surface change nothing; sending the same
  // levels to the graphics card each time would cost the frame rate.
  it('sends nothing when no level changed', () => {
    const { lines, show } = setup();
    show([A], () => 0.5);
    const mark = lines.mesh.geometry.getAttribute(
      'mark'
    ) as THREE.BufferAttribute;
    const before = mark.version;
    lines.setLevels(() => 0.5);
    expect(mark.version).toBe(before);
    lines.setLevels(() => 0.75);
    expect(mark.version).toBe(before + 1);
  });

  // Why: only the smooth mesher says which cell a vertex is on. Another mesh
  // must be drawn as not seen yet, not as finished.
  it('draws a surface without cells as unseen', () => {
    const { lines, marks } = setup();
    const m = mesh([A]);
    lines.setSurface(m.positions, m.indices, undefined, () => 1);
    expect(marks().every(([, , f, t]) => f === 0 && t === 0)).toBe(true);
  });

  // Why: two pixel sizes meet here. In AR the picture is drawn at the
  // headset's or phone's own size, not at the page's pixel ratio; lines sized
  // for the wrong one are hair-thin or fat.
  it('sizes the lines by the picture they are drawn into', () => {
    const { lines, show, wait } = setup();
    show([A], () => 0);
    vi.stubGlobal('innerWidth', 400);
    const { uniforms } = lines.mesh.material;
    const draw = (presenting: boolean) =>
      lines.mesh.onBeforeRender(
        {
          xr: { isPresenting: presenting },
          getPixelRatio: () => 2,
          getCurrentViewport: (v: THREE.Vector4) => v.set(0, 0, 1200, 100),
        } as never,
        null as never,
        null as never,
        null as never,
        null as never,
        null as never
      );
    wait(40);
    draw(false);
    expect(uniforms.px!.value).toBe(2);
    expect(uniforms.elapsed!.value).toBe(40);
    draw(true);
    expect(uniforms.px!.value).toBe(3);
  });
});
