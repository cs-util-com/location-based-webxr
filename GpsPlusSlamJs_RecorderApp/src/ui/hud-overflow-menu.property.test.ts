/**
 * Why these properties matter: the pill's height cap is what keeps the open
 * menu off Stop, Mark Point and the map pill at every viewport, and the tap
 * guard is what keeps a walking tester from opening it by accident. Both
 * must hold for any layout and any press, not only the three viewports the
 * e2e checks.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import {
  KEEP_OUT_GAP_PX,
  MAX_PILL_WIDTH_PX,
  MIN_PILL_HEIGHT_PX,
  TAP_MAX_MS,
  TAP_SLOP_PX,
  VIEWPORT_GAP_PX,
  isDeliberateTap,
  nextMenuView,
  pillHeightLimit,
  type MenuEvent,
  type MenuView,
} from './hud-overflow-menu';

describe('pillHeightLimit (properties)', () => {
  it('keeps the gap above every control in the band, unless the minimum wins', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 300, max: 2000 }),
        fc.integer({ min: 300, max: 1400 }),
        fc.integer({ min: 0, max: 60 }),
        fc.array(
          fc.record({
            top: fc.integer({ min: 0, max: 1400 }),
            left: fc.integer({ min: 0, max: 2000 }),
            width: fc.integer({ min: 1, max: 300 }),
          }),
          { maxLength: 6 }
        ),
        (vw, vh, top, boxes) => {
          const keepOut = boxes.map((b) => ({
            top: b.top,
            left: b.left,
            right: b.left + b.width,
          }));
          const limit = pillHeightLimit({
            pillTop: top,
            pillLeft: 16,
            viewportWidth: vw,
            viewportHeight: vh,
            keepOut,
          });
          expect(limit).toBeGreaterThanOrEqual(MIN_PILL_HEIGHT_PX);
          // Above the minimum, the cap keeps both gaps: to the viewport's
          // bottom and to every control in the pill's band.
          const bottom = top + limit;
          const bandRight =
            16 + Math.min(MAX_PILL_WIDTH_PX, vw - 2 * VIEWPORT_GAP_PX);
          const ceilings = [
            vh - VIEWPORT_GAP_PX,
            ...keepOut
              .filter((r) => r.right > 16 && r.left < bandRight)
              .map((r) => r.top - KEEP_OUT_GAP_PX),
          ];
          const minWon = limit === MIN_PILL_HEIGHT_PX;
          expect(minWon || ceilings.every((c) => bottom <= c)).toBe(true);
          // And it is the tightest such cap: one ceiling is met exactly.
          expect(minWon || ceilings.some((c) => bottom === c)).toBe(true);
        }
      ),
      { numRuns: 300 }
    );
  });
});

describe('isDeliberateTap (properties)', () => {
  it('is exactly: same pointer, within the slop, within the time', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -40, max: 40 }),
        fc.integer({ min: -40, max: 40 }),
        fc.integer({ min: -10, max: 1500 }),
        fc.boolean(),
        (dx, dy, dt, samePointer) => {
          const tap = isDeliberateTap(
            { id: 1, x: 0, y: 0, t: 0 },
            { id: samePointer ? 1 : 2, x: dx, y: dy, t: dt }
          );
          expect(tap).toBe(
            samePointer &&
              Math.hypot(dx, dy) <= TAP_SLOP_PX &&
              dt >= 0 &&
              dt <= TAP_MAX_MS
          );
        }
      ),
      { numRuns: 300 }
    );
  });
});

describe('nextMenuView (properties)', () => {
  const event = fc.constantFrom<MenuEvent>('toggle', 'dismiss', 'sheet');
  it('one dismiss always closes, and toggle from an open view always closes', () => {
    fc.assert(
      fc.property(fc.array(event, { maxLength: 20 }), (events) => {
        const view = events.reduce<MenuView>(nextMenuView, 'closed');
        expect(nextMenuView(view, 'dismiss')).toBe('closed');
        expect(nextMenuView(view, 'toggle')).toBe(
          view === 'closed' ? 'menu' : 'closed'
        );
      })
    );
  });
});
