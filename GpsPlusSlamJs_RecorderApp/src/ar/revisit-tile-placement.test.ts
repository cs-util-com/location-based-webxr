/**
 * Unit tests for createRevisitTilePlacement.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import * as THREE from 'three';
import { createRevisitTilePlacement } from './revisit-tile-placement';

describe('createRevisitTilePlacement', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Why this test matters: the registry itself calls arSpacePlaced on a
  // successful register, so the wrapper must not invoke arSpacePlaced a second
  // time (which would double-apply relocalization jumps).
  it('registers dated tiles without double-calling arSpacePlaced', () => {
    const arSpacePlaced = vi.fn();
    const registry = {
      register: vi.fn((obj: THREE.Object3D, t: number) => {
        arSpacePlaced(obj, t);
      }),
      dispose: vi.fn(),
    };
    const placement = createRevisitTilePlacement(registry, arSpacePlaced);
    const tile = new THREE.Object3D();

    placement.onPlaced(tile, 1000);

    expect(registry.register).toHaveBeenCalledTimes(1);
    expect(registry.register).toHaveBeenCalledWith(tile, 1000);
    expect(arSpacePlaced).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: legacy tiles without capturedAt cannot be re-placed
  // by revisit corrections, but must still reach the AR-space correction hook.
  it('forwards undated tiles straight to arSpacePlaced', () => {
    const arSpacePlaced = vi.fn();
    const registry = { register: vi.fn(), dispose: vi.fn() };
    const placement = createRevisitTilePlacement(registry, arSpacePlaced);
    const tile = new THREE.Object3D();

    placement.onPlaced(tile, undefined);

    expect(registry.register).not.toHaveBeenCalled();
    expect(arSpacePlaced).toHaveBeenCalledTimes(1);
    expect(arSpacePlaced).toHaveBeenCalledWith(tile, undefined);
  });

  // Why this test matters: a tile rejected by the registry must not break
  // rendering and must still reach arSpacePlaced; the warning comes once per
  // wiring, not once per tile, or a broken registry floods the log.
  it('falls back to arSpacePlaced when registry.register throws, warning once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const arSpacePlaced = vi.fn();
    const registry = {
      register: vi.fn(() => {
        throw new RangeError('not under group');
      }),
      dispose: vi.fn(),
    };
    const placement = createRevisitTilePlacement(registry, arSpacePlaced);
    const tile = new THREE.Object3D();

    placement.onPlaced(tile, 2000);
    placement.onPlaced(tile, 3000);

    expect(arSpacePlaced).toHaveBeenCalledTimes(2);
    expect(arSpacePlaced).toHaveBeenNthCalledWith(1, tile, 2000);
    expect(arSpacePlaced).toHaveBeenNthCalledWith(2, tile, 3000);
    const warnings = warn.mock.calls.filter((args) =>
      args.some((a) => String(a).includes('frame tile not re-placed'))
    );
    expect(warnings).toHaveLength(1);
  });

  // Why this test matters: dispose must be idempotent and stop further
  // registrations while still forwarding tiles to arSpacePlaced.
  it('disposes the registry once and bypasses it afterwards', () => {
    const arSpacePlaced = vi.fn();
    const registry = { register: vi.fn(), dispose: vi.fn() };
    const placement = createRevisitTilePlacement(registry, arSpacePlaced);
    const tile = new THREE.Object3D();

    placement.dispose();
    placement.dispose();
    placement.onPlaced(tile, 4000);

    expect(registry.dispose).toHaveBeenCalledTimes(1);
    expect(registry.register).not.toHaveBeenCalled();
    expect(arSpacePlaced).toHaveBeenCalledWith(tile, 4000);
  });
});
