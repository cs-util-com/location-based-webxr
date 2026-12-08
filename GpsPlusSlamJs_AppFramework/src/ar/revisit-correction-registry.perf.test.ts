/**
 * Revisit correction: the cost of one apply (every registered object
 * re-placed once for one new correction) at 300, 1,000 and 3,000 objects.
 *
 * Why this test matters: the apply runs inside the store notification that
 * records the correction, so it lands in one XR frame. The budget is 16 ms
 * (one frame at 60 Hz) for 3,000 objects on a development machine, wired
 * as the RecorderApp wires it: the AR-space correction's hook re-dates
 * every write. A regression that rebuilt the parent transform or the
 * correction's maps per object would show up here first; the phone's
 * figure is the `applyMs` of the recording's `revisit-switch` notes.
 *
 * Parameters: object count (300 / 1,000 / 3,000), all under one basis node
 * with its own transform (as the frame tiles hang), capture times spread
 * over the correction's nodes so every object is mapped between two nodes.
 * Timing is best-of-N corrections (min damps scheduler noise). Nothing here
 * asserts a duration (machine speed must not decide a gate): the measured
 * table is printed and appended to REVISIT_APPLY_SWEEP_OUT when that is
 * set, and the 16 ms budget is judged from a local run, never tuned to
 * pass.
 *
 * Local runs (Windows, node 24, three runs, best of 7 each, the AR-space
 * hook included): 1.2-1.3 ms at 300, 3.7-3.9 ms at 1,000 and 7.8-9.8 ms
 * at 3,000, inside the 16 ms budget.
 */
import '../test-setup';
import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { configureStore } from '@reduxjs/toolkit';
import {
  gpsDataReducer,
  revisitCorrectionReceived,
  setZeroPos,
} from 'gps-plus-slam-js';
import { createRevisitCorrectionRegistry } from './revisit-correction-registry';
import { createArSpaceCorrectionRegistry } from './ar-space-correction-registry';
import { odometryFrameReducer } from '../state/odometry-frame-slice';
import { arSpaceCorrectionReducer } from '../state/ar-space-correction-slice';
import { correctionOf } from '../test-utils/revisit-correction-fixtures';

const COUNTS = [300, 1_000, 3_000] as const;
const TIMING_RUNS = 7;
const NODES = 12;

function report(table: string): void {
  console.info(table);
  const out = process.env.REVISIT_APPLY_SWEEP_OUT;
  if (out) appendFileSync(out, `${table}\n`);
}

/** A correction with `NODES` drifted nodes, 10 s apart from 10 s on. */
function correction(generation: number) {
  const nodes: [number, number, number, number, number][] = [];
  for (let i = 0; i < NODES; i++) {
    const k = i * (1 + generation * 0.01);
    nodes.push([10_000 * (i + 1), 0.1 * k, 0.01 * k, -0.07 * k, 0.5 * k]);
  }
  return correctionOf(nodes, { generation });
}

/** Best-of-N wall time of one apply of `count` objects, ms. */
function applyMs(count: number): { ms: number; moved: number } {
  const store = configureStore({
    reducer: {
      gpsData: gpsDataReducer,
      odometryFrame: odometryFrameReducer,
      arSpaceCorrection: arSpaceCorrectionReducer,
    },
  });
  store.dispatch(setZeroPos({ lat: 47.5, lon: 8.7 }));
  const group = new THREE.Group();
  const basis = new THREE.Group();
  basis.position.set(0.3, -1.2, 0.8);
  basis.rotation.set(0, Math.PI / 2, 0);
  group.add(basis);
  const arSpace = createArSpaceCorrectionRegistry({ group });
  arSpace.attach(store);
  const revisit = createRevisitCorrectionRegistry({
    group,
    onPlaced: (object, t) => {
      arSpace.untrack(object);
      arSpace.track(object, { capturedAt: t });
    },
  });
  revisit.attach(store);
  const span = 10_000 * NODES;
  for (let i = 0; i < count; i++) {
    const tile = new THREE.Mesh();
    tile.position.set(i % 37, (i % 5) * 0.2, -(i % 23));
    tile.rotation.y = i * 0.01;
    basis.add(tile);
    revisit.register(tile, 10_000 + ((i * 7919) % span));
  }
  let best = Number.POSITIVE_INFINITY;
  for (let run = 0; run < TIMING_RUNS; run++) {
    const start = performance.now();
    store.dispatch(revisitCorrectionReceived(correction(run + 1)));
    best = Math.min(best, performance.now() - start);
  }
  const moved = revisit.lastApplied?.moved ?? 0;
  revisit.dispose();
  arSpace.dispose();
  return { ms: best, moved };
}

describe('revisit correction registry perf', () => {
  it(
    'reports one apply at 300, 1,000 and 3,000 objects',
    { timeout: 120_000 },
    () => {
      const rows: string[] = [];
      for (const count of COUNTS) {
        const { ms, moved } = applyMs(count);
        // Every object was re-placed: a sweep that froze them would be fast.
        expect(moved).toBe(count);
        rows.push(
          `revisit apply n=${count}: best of ${TIMING_RUNS} ${ms.toFixed(3)} ms`
        );
      }
      report(rows.join('\n'));
      expect(rows).toHaveLength(COUNTS.length);
    }
  );
});
