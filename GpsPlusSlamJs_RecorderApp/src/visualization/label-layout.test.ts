/**
 * Why these tests matter: two sizes on top of each other read as a third one.
 */
import { describe, expect, it } from 'vitest';
import { layoutLabels } from './label-layout';

const box = (x: number, y: number) => ({ x, y, width: 80, height: 30 });

describe('layoutLabels', () => {
  it('leaves labels with room where they are', () => {
    const placed = layoutLabels([box(0, 100), box(81, 100), box(0, 131)], null);
    expect(placed.map((p) => p!.shift)).toEqual([0, 0, 0]);
  });

  it('moves later labels up, and hides one that finds no room', () => {
    const placed = layoutLabels(
      [box(0, 100), box(5, 100), box(0, 98), box(3, 100)],
      null
    );
    expect(placed.map((p) => p!.shift)).toEqual([0, 1, 2, 0]);
    expect(placed.map((p) => p!.isHidden)).toEqual([false, false, false, true]);
  });

  it('fades a label over the crosshair', () => {
    const at = { x: 0, y: 90 };
    const [over, beside] = layoutLabels([box(10, 100), box(100, 100)], at);
    expect([over!.isFaded, beside!.isFaded]).toEqual([true, false]);
    expect(layoutLabels([box(10, 100)], null)[0]!.isFaded).toBe(false);
  });

  // Why: a label behind the camera must take no room from one in front.
  it('skips labels that are not on the screen', () => {
    expect(layoutLabels([null, box(0, 100)], null)).toEqual([
      null,
      { shift: 0, isHidden: false, isFaded: false },
    ]);
  });
});
