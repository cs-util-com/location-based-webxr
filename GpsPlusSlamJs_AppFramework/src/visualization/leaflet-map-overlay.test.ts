/**
 * LeafletMapOverlay Tests
 *
 * TDD tests for the new Leaflet-in-CSS3DRenderer map overlay that replaces
 * the old single-tile MapOverlay. The new system uses a real Leaflet map
 * DOM element positioned in 3D space via CSS3DObject, enabling:
 * - Full Leaflet interactivity (pan, zoom)
 * - Live overlays (user dot, paths, ref points, alignment snapshots)
 * - Native tile loading (multi-tile, caching, zoom)
 *
 * Tests are structured by concern:
 * 1. Constructor / defaults — verifies configuration
 * 2. Show / hide / toggle — visibility lifecycle
 * 3. GPS position — setGpsPosition and map centering
 * 4. Live overlays — render(MapData) trajectory snapshots
 * 5. Dispose — resource cleanup
 * 6. Store subscriber compatibility — matches { setGpsPosition } interface
 *
 * @vitest-environment jsdom
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fc from 'fast-check';
import * as THREE from 'three';
// Resolves to the mocked leaflet (see `vi.mock('leaflet')` below); used to
// inspect `divIcon` call args in the F5-A marker-prominence tests.
import L from 'leaflet';

// ---------------------------------------------------------------------------
// Mock Leaflet — same pattern as summary-map.test.ts
// ---------------------------------------------------------------------------

let lastMapInstance: ReturnType<typeof createMockMap>;
let polylineInstances: Array<ReturnType<typeof createMockPolyline>>;
let markerInstances: Array<ReturnType<typeof createMockMarker>>;
let lastTileLayerInstance: ReturnType<typeof createMockTileLayer>;

function createMockTileLayer() {
  const listeners: Record<string, Array<(e: unknown) => void>> = {};
  const tl = {
    addTo: vi.fn().mockReturnThis(),
    remove: vi.fn(),
    on: vi.fn((event: string, cb: (e: unknown) => void) => {
      if (!listeners[event]) listeners[event] = [];
      listeners[event].push(cb);
      return tl;
    }),
    /** Test helper: fire a registered event */
    _fire(event: string, payload: unknown) {
      for (const cb of listeners[event] ?? []) cb(payload);
    },
  };
  return tl;
}

function createMockPolyline() {
  const pl = {
    addTo: vi.fn().mockReturnThis(),
    addLatLng: vi.fn().mockReturnThis(),
    remove: vi.fn(),
    getLatLngs: vi.fn(() => []),
    setStyle: vi.fn(),
  };
  return pl;
}

function createMockMarker() {
  const m: Record<string, ReturnType<typeof vi.fn>> = {
    addTo: vi.fn().mockReturnThis(),
    remove: vi.fn(),
    bindPopup: vi.fn().mockReturnThis(),
    setLatLng: vi.fn().mockReturnThis(),
    getLatLng: vi.fn(() => ({ lat: 0, lng: 0 })),
  };
  return m;
}

function createMockCircle() {
  const c = {
    addTo: vi.fn().mockReturnThis(),
    remove: vi.fn(),
    setStyle: vi.fn(),
    setRadius: vi.fn().mockReturnThis(),
  };
  return c;
}

function createMockBounds() {
  const b = {
    extend: vi.fn().mockReturnThis(),
    isValid: vi.fn(() => false),
  };
  return b;
}

function createMockMap() {
  const layers: unknown[] = [];
  const map = {
    setView: vi.fn().mockReturnThis(),
    setZoom: vi.fn().mockReturnThis(),
    getZoom: vi.fn(() => 17),
    getCenter: vi.fn(() => ({ lat: 50.0, lng: 8.0 })),
    remove: vi.fn(),
    invalidateSize: vi.fn(),
    eachLayer: vi.fn((cb: (layer: unknown) => void) => {
      for (const l of layers) {
        cb(l);
      }
    }),
    _layers: layers,
    _addLayer(l: unknown) {
      layers.push(l);
    },
  };
  return map;
}

vi.mock('leaflet', () => {
  return {
    default: {
      map: vi.fn(
        (
          _container: unknown,
          options?: { center?: number[]; zoom?: number }
        ) => {
          lastMapInstance = createMockMap();
          if (options?.center) {
            lastMapInstance.getCenter = vi.fn(() => ({
              lat: (options.center as number[])[0],
              lng: (options.center as number[])[1],
            }));
          }
          if (options?.zoom !== undefined) {
            lastMapInstance.getZoom = vi.fn(() => options.zoom as number);
          }
          // Override setView to update getCenter stub
          lastMapInstance.setView = vi.fn((latlng: number[], zoom?: number) => {
            lastMapInstance.getCenter = vi.fn(() => ({
              lat: latlng[0],
              lng: latlng[1],
            }));
            if (zoom !== undefined) {
              lastMapInstance.getZoom = vi.fn(() => zoom);
            }
            return lastMapInstance;
          });
          lastMapInstance.setZoom = vi.fn((z: number) => {
            lastMapInstance.getZoom = vi.fn(() => z);
            return lastMapInstance;
          });
          return lastMapInstance;
        }
      ),
      tileLayer: vi.fn(() => {
        lastTileLayerInstance = createMockTileLayer();
        return lastTileLayerInstance;
      }),
      polyline: vi.fn(() => {
        const pl = createMockPolyline();
        polylineInstances.push(pl);
        // Register with map layers for eachLayer
        if (lastMapInstance) {
          lastMapInstance._addLayer(pl);
        }
        return pl;
      }),
      marker: vi.fn(() => {
        const m = createMockMarker();
        markerInstances.push(m);
        // Register with map layers for eachLayer
        if (lastMapInstance) {
          lastMapInstance._addLayer(m);
        }
        return m;
      }),
      circle: vi.fn(() => {
        const c = createMockCircle();
        // Register with map layers for eachLayer
        if (lastMapInstance) {
          lastMapInstance._addLayer(c);
        }
        return c;
      }),
      latLngBounds: vi.fn(() => createMockBounds()),
      divIcon: vi.fn(() => ({})),
    },
  };
});

// Mock CSS3DObject — the addon expects a DOM element and creates a THREE.Object3D
vi.mock('three/addons/renderers/CSS3DRenderer.js', () => {
  class MockCSS3DObject extends THREE.Object3D {
    element: HTMLElement;
    constructor(element: HTMLElement) {
      super();
      this.element = element;
      Object.defineProperty(this, 'type', {
        value: 'CSS3DObject',
        writable: true,
      });
    }
  }
  class MockCSS3DRenderer {
    domElement: HTMLElement;
    constructor() {
      this.domElement = document.createElement('div');
    }
    setSize() {}
    render() {}
  }
  return {
    CSS3DObject: MockCSS3DObject,
    CSS3DRenderer: MockCSS3DRenderer,
  };
});

import {
  LeafletMapOverlay,
  DEFAULT_LEAFLET_MAP_SIZE_PX,
  DEFAULT_WORLD_SIZE,
  DEFAULT_HEIGHT_OFFSET,
  DEFAULT_Z_OFFSET,
  DEFAULT_ZOOM,
  type LeafletMapOverlayOptions,
} from './leaflet-map-overlay';
import { buildMapData, type MapData } from './map-data';
import { mat4, quat } from 'gl-matrix';
import type { Matrix4, Quaternion } from 'gps-plus-slam-js';

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function createScene(): THREE.Scene {
  return new THREE.Scene();
}

function createCamera(): THREE.PerspectiveCamera {
  return new THREE.PerspectiveCamera(75, 1, 0.1, 1000);
}

function createOverlay(options?: Partial<LeafletMapOverlayOptions>): {
  overlay: LeafletMapOverlay;
  scene: THREE.Scene;
  camera: THREE.Camera;
} {
  const scene = createScene();
  const camera = createCamera();
  const overlay = new LeafletMapOverlay(scene, camera, options);
  return { overlay, scene, camera };
}

// ---------------------------------------------------------------------------
// 1. Constructor / defaults
// ---------------------------------------------------------------------------

describe('LeafletMapOverlay', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    polylineInstances = [];
    markerInstances = [];
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('F1 viewer-plane invariant (2026-07-04 user feedback)', () => {
    // Why this test matters: the map plane is parented to the CameraFollower,
    // which follows the camera POSITION but keeps IDENTITY rotation
    // (GPS-world-aligned). Two consequences the defaults must respect:
    //  - DEFAULT_Z_OFFSET displaces the plane in a FIXED WORLD direction,
    //    not "forward of the user" — any non-zero value helps at one camera
    //    yaw and hurts at the opposite one, so the yaw-symmetric optimum is 0;
    //  - in heading-up mode the plane yaws about its own centre each frame,
    //    sweeping its corners on a radius of worldSize/√2.
    // CSS3D content that crosses the viewer plane (camera-space z ≥ 0) is cut
    // off by the browser — an effective near plane at 0 that camera.near
    // cannot move. A plane point d metres horizontally behind the camera and
    // |h| below it crosses whenever tan(pitch) < d/|h|, so the achievable
    // guarantee is: no corner crosses at any camera yaw / heading-up yaw for
    // pitches ≥ the design pitch θ*. See the F1 spec in
    // GpsPlusSlamJs_Docs/docs/2026-07-04-1626-ar-clipping-planes-and-lifecycle-plan.md.
    it('defaults satisfy |zOff| + s/√2 + lag ≤ |h|·tan(θ*) for θ* = 51°', () => {
      // Follower position-lerp lag while walking (metres, conservative).
      const LAG_MARGIN_M = 0.5;
      // Design pitch: at or above this look-down angle the map never clips.
      const DESIGN_PITCH_DEG = 51;

      const worstBehindDistance =
        Math.abs(DEFAULT_Z_OFFSET) +
        DEFAULT_WORLD_SIZE / Math.SQRT2 +
        LAG_MARGIN_M;
      const allowed =
        Math.abs(DEFAULT_HEIGHT_OFFSET) *
        Math.tan((DESIGN_PITCH_DEG * Math.PI) / 180);

      expect(worstBehindDistance).toBeLessThanOrEqual(allowed);
      // The offset must stay 0: with a world-yaw-locked parent any forward
      // offset is a fixed compass direction, not "ahead of the user".
      expect(DEFAULT_Z_OFFSET).toBe(0);
    });
  });

  describe('constructor', () => {
    // Why: Ensures defaults are applied when no options are provided
    it('should use default constants when no options are provided', () => {
      const { overlay } = createOverlay();
      expect(overlay.getWorldSize()).toBe(DEFAULT_WORLD_SIZE);
      expect(overlay.getHeightOffset()).toBe(DEFAULT_HEIGHT_OFFSET);
      expect(overlay.getZoomLevel()).toBe(DEFAULT_ZOOM);
      expect(overlay.getMapSizePx()).toBe(DEFAULT_LEAFLET_MAP_SIZE_PX);
      overlay.dispose();
    });

    // Why: Ensures custom options override defaults
    it('should accept custom options', () => {
      const { overlay } = createOverlay({
        worldSize: 15,
        heightOffset: -3,
        zoomLevel: 14,
        mapSizePx: 800,
      });
      expect(overlay.getWorldSize()).toBe(15);
      expect(overlay.getHeightOffset()).toBe(-3);
      expect(overlay.getZoomLevel()).toBe(14);
      expect(overlay.getMapSizePx()).toBe(800);
      overlay.dispose();
    });

    // Why: mapParent allows GPS-world-aligned positioning via CameraFollower
    it('should use mapParent when provided instead of camera', () => {
      const scene = createScene();
      const camera = createCamera();
      const parent = new THREE.Object3D();
      const overlay = new LeafletMapOverlay(scene, camera, {
        mapParent: parent,
      });

      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();

      // The CSS3DObject should be a child of mapParent, not camera
      expect(parent.children.length).toBeGreaterThan(0);
      expect(camera.children.length).toBe(0);

      overlay.dispose();
    });

    // Why: Backward compat — attaches to camera by default
    it('should attach to camera when mapParent is not provided', () => {
      const { overlay, camera } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();
      expect(camera.children.length).toBeGreaterThan(0);
      overlay.dispose();
    });
  });

  // ---------------------------------------------------------------------------
  // 2. Show / hide / toggle
  // ---------------------------------------------------------------------------

  describe('show/hide/toggle', () => {
    // Why: show() requires GPS position to know where to center the map
    it('should not show without GPS position', () => {
      const { overlay, camera } = createOverlay();
      overlay.show();
      expect(overlay.isVisible()).toBe(false);
      expect(camera.children.length).toBe(0);
      overlay.dispose();
    });

    // Why: Basic show lifecycle — sets visibility and adds to parent
    it('should show when GPS position is set', () => {
      const { overlay } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();
      expect(overlay.isVisible()).toBe(true);
      overlay.dispose();
    });

    // Why: hide() removes the CSS3DObject from parent
    it('should hide and remove from parent', () => {
      const { overlay, camera } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();
      expect(overlay.isVisible()).toBe(true);

      overlay.hide();
      expect(overlay.isVisible()).toBe(false);
      expect(camera.children.length).toBe(0);
      overlay.dispose();
    });

    // Why: toggle alternates visibility
    it('should toggle visibility', () => {
      const { overlay } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);

      overlay.toggle();
      expect(overlay.isVisible()).toBe(true);

      overlay.toggle();
      expect(overlay.isVisible()).toBe(false);
      overlay.dispose();
    });

    // Why: Regression test — mesh persists across hide→show cycles
    it('should re-add to parent after hide→show cycle', () => {
      const { overlay, camera } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();
      overlay.hide();
      overlay.show();
      expect(overlay.isVisible()).toBe(true);
      expect(camera.children.length).toBeGreaterThan(0);
      overlay.dispose();
    });

    // Why: show() is idempotent — no duplicates
    it('should not create duplicate children on repeated show()', () => {
      const { overlay, camera } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();
      const count = camera.children.length;
      overlay.show();
      expect(camera.children.length).toBe(count);
      overlay.dispose();
    });
  });

  // ---------------------------------------------------------------------------
  // 3. GPS position
  // ---------------------------------------------------------------------------

  describe('setGpsPosition', () => {
    // Why: GPS position drives map centering
    it('should store and return the GPS position', () => {
      const { overlay } = createOverlay();
      overlay.setGpsPosition(50.1234, 8.5678);
      const pos = overlay.getGpsPosition();
      expect(pos).toEqual({ lat: 50.1234, lon: 8.5678 });
      overlay.dispose();
    });

    // Why: Leaflet map should center on the GPS position
    it('should center the Leaflet map when visible', () => {
      const { overlay } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();

      const center = overlay.getLeafletMap()?.getCenter();
      expect(center).toBeDefined();
      expect(center!.lat).toBeCloseTo(50.0, 3);
      expect(center!.lng).toBeCloseTo(8.0, 3);
      overlay.dispose();
    });

    // Why: Updating position should re-center the map
    it('should re-center map on subsequent GPS updates', () => {
      const { overlay } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();

      overlay.setGpsPosition(51.0, 9.0);
      const center = overlay.getLeafletMap()?.getCenter();
      expect(center!.lat).toBeCloseTo(51.0, 3);
      expect(center!.lng).toBeCloseTo(9.0, 3);
      overlay.dispose();
    });

    // Why: GPS position set before show should be applied when showing
    it('should apply position set before show()', () => {
      const { overlay } = createOverlay();
      overlay.setGpsPosition(48.5, 7.5);
      overlay.show();

      const center = overlay.getLeafletMap()?.getCenter();
      expect(center!.lat).toBeCloseTo(48.5, 3);
      overlay.dispose();
    });
  });

  // ---------------------------------------------------------------------------
  // 4. Live overlays (render(MapData))
  // ---------------------------------------------------------------------------

  describe('live overlays', () => {
    function sampleMapData(): MapData {
      return {
        userPosition: { lat: 50.0, lng: 8.0 },
        rawGpsPath: [
          { lat: 50.0, lng: 8.0 },
          { lat: 50.001, lng: 8.001 },
          { lat: 50.002, lng: 8.002 },
        ],
        fusedPath: [
          { lat: 50.0, lng: 8.0 },
          { lat: 50.001, lng: 8.001 },
        ],
        alignmentSnapshots: [
          { lat: 50.001, lng: 8.001 },
          { lat: 50.002, lng: 8.002 },
        ],
      };
    }

    // Why: User position dot should be shown on the map
    it('should show user position marker at current GPS location', () => {
      const { overlay } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);
      overlay.render(sampleMapData());
      overlay.show();

      // User dot should exist on the map
      const map = overlay.getLeafletMap()!;
      let markerCount = 0;
      map.eachLayer((layer) => {
        if ('getLatLng' in layer) {
          markerCount++;
        }
      });
      // At least the user position marker
      expect(markerCount).toBeGreaterThanOrEqual(1);
      overlay.dispose();
    });

    // Why: Finding 2 (2026-06-28) — the live overlay AND replay both call
    // render(), which forwards the MapData straight to drawMapData with
    // showUserPosition: true. A MapData carrying a userHeadingDeg must therefore
    // produce the rotated view-direction line in the user-position divIcon for
    // both modes. (Replay re-dispatches recorded odom rotations through the same
    // store → rebuildMap → render path, so this one assertion covers it.)
    it('renders the view-direction heading line when MapData carries a userHeadingDeg', () => {
      const { overlay } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();

      vi.mocked(L.divIcon).mockClear();
      overlay.render({ ...sampleMapData(), userHeadingDeg: 123 });

      const opts = vi.mocked(L.divIcon).mock.calls.at(-1)?.[0] as {
        html?: string;
      };
      expect(String(opts.html)).toContain('map-overlay-user-heading');
      expect(String(opts.html)).toContain('rotate(123');
      overlay.dispose();
    });

    // Why: render() draws the trajectory polylines (raw/fused/snapshot)
    it('should draw trajectory polylines from a MapData snapshot', () => {
      const { overlay } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();

      overlay.render(sampleMapData());

      // Should have polyline layers (raw + fused + snapshot)
      const map = overlay.getLeafletMap()!;
      let polylineCount = 0;
      map.eachLayer((layer) => {
        if ('getLatLngs' in layer && 'setStyle' in layer) {
          polylineCount++;
        }
      });
      expect(polylineCount).toBeGreaterThanOrEqual(3);
      overlay.dispose();
    });

    // Why: A fresh render must replace the previous layers, not accumulate them
    it('should replace previous layers on a subsequent render', () => {
      const { overlay } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();

      overlay.render(sampleMapData());
      const map = overlay.getLeafletMap()!;
      const countPolylines = () => {
        let n = 0;
        map.eachLayer((layer) => {
          if ('getLatLngs' in layer && 'setStyle' in layer) {
            n++;
          }
        });
        return n;
      };
      const firstBatch = polylineInstances.slice();
      expect(countPolylines()).toBeGreaterThanOrEqual(3);

      // Second render with the same shape — previous polylines must be removed
      overlay.render(sampleMapData());
      for (const pl of firstBatch) {
        expect(pl.remove).toHaveBeenCalled();
      }
      overlay.dispose();
    });

    // Why: A MapData snapshot supplied before show() should appear on show()
    it('should buffer a MapData snapshot supplied before show()', () => {
      const { overlay } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);

      // Render before showing
      overlay.render(sampleMapData());

      overlay.show();

      const map = overlay.getLeafletMap()!;
      let layerCount = 0;
      map.eachLayer(() => layerCount++);
      // Tile layer + user marker + raw polyline + fused polyline +
      // snapshot polyline = at least 4 layers
      expect(layerCount).toBeGreaterThanOrEqual(4);
      overlay.dispose();
    });

    // Why: Overlay data should survive hide→show cycles
    it('should preserve overlay data across hide→show cycles', () => {
      const { overlay } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();
      overlay.render(sampleMapData());

      overlay.hide();
      overlay.show();

      const map = overlay.getLeafletMap()!;
      let polylineCount = 0;
      map.eachLayer((layer) => {
        if ('getLatLngs' in layer && 'setStyle' in layer) {
          polylineCount++;
        }
      });
      expect(polylineCount).toBeGreaterThanOrEqual(1);
      overlay.dispose();
    });
  });

  // ---------------------------------------------------------------------------
  // 5. CSS3DObject positioning
  // ---------------------------------------------------------------------------

  describe('3D positioning', () => {
    // Why: The CSS3DObject must be positioned identically to the old MapOverlay mesh
    it('should position the CSS3DObject at (0, heightOffset, DEFAULT_Z_OFFSET)', () => {
      const { overlay, camera } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();

      const obj = camera.children[0];
      expect(obj).toBeDefined();
      expect(obj.position.x).toBe(0);
      expect(obj.position.y).toBe(DEFAULT_HEIGHT_OFFSET);
      expect(obj.position.z).toBe(DEFAULT_Z_OFFSET);
      overlay.dispose();
    });

    // Why: Map must face up (XZ plane) — rotation -90Â° on X
    it('should rotate the CSS3DObject to face up', () => {
      const { overlay, camera } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();

      const obj = camera.children[0];
      expect(obj.rotation.x).toBeCloseTo(-Math.PI / 2, 5);
      overlay.dispose();
    });
  });

  // ---------------------------------------------------------------------------
  // 6. Dispose
  // ---------------------------------------------------------------------------

  describe('dispose', () => {
    // Why: dispose must clean up the Leaflet map and CSS3DObject
    it('should remove from parent and clean up', () => {
      const { overlay, camera } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();
      expect(camera.children.length).toBeGreaterThan(0);

      overlay.dispose();
      expect(camera.children.length).toBe(0);
      expect(overlay.isVisible()).toBe(false);
      expect(overlay.getLeafletMap()).toBeNull();
    });

    // Why: dispose is idempotent
    it('should be safe to call multiple times', () => {
      const { overlay } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();
      overlay.dispose();
      overlay.dispose(); // No error
      expect(overlay.isVisible()).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // 7. Store subscriber interface compatibility
  // ---------------------------------------------------------------------------

  describe('store subscriber compatibility', () => {
    // Why: The store subscriber proxy requires exactly { setGpsPosition(lat, lon) }
    it('should satisfy the StoreSubscriberDeps mapOverlay interface', () => {
      const { overlay } = createOverlay();

      // This is the shape expected by store-subscribers.ts
      const mapOverlayDep: {
        setGpsPosition: (lat: number, lon: number) => void;
      } = overlay;

      expect(typeof mapOverlayDep.setGpsPosition).toBe('function');
      mapOverlayDep.setGpsPosition(50.0, 8.0);
      expect(overlay.getGpsPosition()).toEqual({ lat: 50.0, lon: 8.0 });
      overlay.dispose();
    });
  });

  // ---------------------------------------------------------------------------
  // 8. Zoom controls
  // ---------------------------------------------------------------------------

  describe('zoom controls', () => {
    // Why: Users need to zoom in/out on the map
    it('should change zoom level via setZoomLevel()', () => {
      const { overlay } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();

      overlay.setZoomLevel(15);
      expect(overlay.getZoomLevel()).toBe(15);

      const map = overlay.getLeafletMap()!;
      expect(map.getZoom()).toBe(15);
      overlay.dispose();
    });

    // Why: Zoom should be clamped to valid range
    it('should clamp zoom level to valid range (0–19)', () => {
      const { overlay } = createOverlay();
      overlay.setZoomLevel(25);
      expect(overlay.getZoomLevel()).toBeLessThanOrEqual(19);
      overlay.setZoomLevel(-5);
      expect(overlay.getZoomLevel()).toBeGreaterThanOrEqual(0);
      overlay.dispose();
    });

    // Why: HUD zoom buttons need a simple zoomIn() method that increments by 1
    it('should increment zoom level by 1 via zoomIn()', () => {
      const { overlay } = createOverlay({ zoomLevel: 15 });
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();

      overlay.zoomIn();
      expect(overlay.getZoomLevel()).toBe(16);

      overlay.zoomIn();
      expect(overlay.getZoomLevel()).toBe(17);
      overlay.dispose();
    });

    // Why: HUD zoom buttons need a simple zoomOut() method that decrements by 1
    it('should decrement zoom level by 1 via zoomOut()', () => {
      const { overlay } = createOverlay({ zoomLevel: 15 });
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();

      overlay.zoomOut();
      expect(overlay.getZoomLevel()).toBe(14);

      overlay.zoomOut();
      expect(overlay.getZoomLevel()).toBe(13);
      overlay.dispose();
    });

    // Why: zoomIn() at MAX_ZOOM should be a safe no-op (clamped)
    it('should not exceed MAX_ZOOM when calling zoomIn()', () => {
      const { overlay } = createOverlay({ zoomLevel: 19 });
      overlay.zoomIn();
      expect(overlay.getZoomLevel()).toBe(19);
      overlay.dispose();
    });

    // Why: zoomOut() at MIN_ZOOM should be a safe no-op (clamped)
    it('should not go below MIN_ZOOM when calling zoomOut()', () => {
      const { overlay } = createOverlay({ zoomLevel: 0 });
      overlay.zoomOut();
      expect(overlay.getZoomLevel()).toBe(0);
      overlay.dispose();
    });

    // Why: zoomIn()/zoomOut() should work before show() — changes buffered zoom level
    it('should update zoom level before show() is called', () => {
      const { overlay } = createOverlay({ zoomLevel: 15 });
      overlay.zoomIn();
      overlay.zoomIn();
      expect(overlay.getZoomLevel()).toBe(17);

      overlay.zoomOut();
      expect(overlay.getZoomLevel()).toBe(16);
      overlay.dispose();
    });
  });

  // ---------------------------------------------------------------------------
  // 9. Backward compatibility with old MapOverlay API
  // ---------------------------------------------------------------------------

  describe('backward compat', () => {
    // Why: updatePosition() is called in the frame loop — must be a safe no-op
    it('should have updatePosition() as a no-op', () => {
      const { overlay } = createOverlay();
      expect(() => overlay.updatePosition()).not.toThrow();
      overlay.dispose();
    });

    // Why: getMapSize/getHeightOffset are used in tests — equivalent accessors needed
    it('should expose getWorldSize() and getHeightOffset()', () => {
      const { overlay } = createOverlay();
      expect(typeof overlay.getWorldSize()).toBe('number');
      expect(typeof overlay.getHeightOffset()).toBe('number');
      overlay.dispose();
    });
  });

  // ---------------------------------------------------------------------------
  // 10. Tile error callback
  // ---------------------------------------------------------------------------

  describe('tile error callback', () => {
    /**
     * Why this test matters (Issue #10 - Field Test Readiness):
     * When the device is offline or the tile server is unreachable, tile
     * loading fails silently. Users see a blank map with no indication of
     * the problem. This test ensures the onTileError callback is invoked
     * so the UI can notify the user about map tile failures.
     */
    it('should call onTileError callback when tile loading fails', () => {
      const onTileError = vi.fn();
      const { overlay } = createOverlay({ onTileError });
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();

      // Simulate a tile load error via the mock tile layer
      const fakeError = new Error('tile unavailable');
      lastTileLayerInstance._fire('tileerror', { error: fakeError });

      expect(onTileError).toHaveBeenCalledTimes(1);
      expect(onTileError).toHaveBeenCalledWith(fakeError);
    });

    /**
     * Why this test matters:
     * When no onTileError callback is provided, the map should still work
     * (errors are logged but don't crash). Ensures backward compatibility.
     */
    it('should handle tile error gracefully when no callback provided', () => {
      const { overlay } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();

      // Should not throw when firing tileerror without a callback
      expect(() => {
        lastTileLayerInstance._fire('tileerror', {
          error: new Error('tile unavailable'),
        });
      }).not.toThrow();

      expect(overlay.isVisible()).toBe(true);
      overlay.dispose();
    });

    /**
     * Why this test matters:
     * Multiple tile loads can fail (e.g. entire region offline).
     * Each failure should invoke the callback independently.
     */
    it('should call onTileError for each failed tile', () => {
      const onTileError = vi.fn();
      const { overlay } = createOverlay({ onTileError });
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();

      lastTileLayerInstance._fire('tileerror', { error: new Error('err1') });
      lastTileLayerInstance._fire('tileerror', { error: new Error('err2') });
      lastTileLayerInstance._fire('tileerror', { error: new Error('err3') });

      expect(onTileError).toHaveBeenCalledTimes(3);
      overlay.dispose();
    });
  });

  describe('CSS3DObject compatibility', () => {
    // Why: CSS3DRenderer positions elements via CSS transforms, which are visual-only
    // offsets from the element's layout position. If the mapContainer retains
    // position:fixed + left/top:-9999px from createLeafletMap(), the CSS3D
    // transform applies on top of that extreme offset, pushing the element
    // far off-screen. The off-screen styles MUST be cleared before CSS3D takes over.
    it('should clear off-screen positioning styles after show()', () => {
      const { overlay } = createOverlay();
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();

      // The container must NOT have position:fixed or left/top:-9999px
      // after show() because CSS3DRenderer handles placement via transforms.
      const leafletMap = overlay.getLeafletMap();
      expect(leafletMap).not.toBeNull();

      // Find the mapContainer — it's the div with our specific size
      const allDivs = document.querySelectorAll('div');
      let mapContainer: HTMLElement | null = null;
      for (const div of allDivs) {
        if (div.style.width === '600px' && div.style.height === '600px') {
          mapContainer = div;
          break;
        }
      }
      expect(mapContainer).not.toBeNull();

      // These assertions verify the bug fix: off-screen positioning must be cleared
      expect(mapContainer!.style.position).not.toBe('fixed');
      expect(mapContainer!.style.left).not.toBe('-9999px');
      expect(mapContainer!.style.top).not.toBe('-9999px');

      overlay.dispose();
    });
  });

  // ---------------------------------------------------------------------------
  // DOM hardcoding audit — regression tests
  // ---------------------------------------------------------------------------

  describe('ref-point marker prominence (F5-A)', () => {
    /**
     * Why this test matters (F5-A, 2026-06-16 user feedback): the field tester
     * reported the in-AR minimap "showed the user but not the marker". The
     * markers were rendered but the 12 px dot was too small to notice on the
     * small CSS3D minimap. The marker is now drawn large enough to see; this
     * locks the rendered `divIcon` size so a future tweak can't shrink it back
     * below a visible threshold.
     */
    it('draws current ref-point markers large enough to see on the minimap', () => {
      const { overlay } = createOverlay();
      overlay.setGpsPosition(50.1234, 8.5678);
      overlay.show();
      vi.mocked(L.divIcon).mockClear();

      overlay.addCurrentMarker(50.1234, 8.5678, 'Bench');

      expect(L.divIcon).toHaveBeenCalled();
      const opts = vi.mocked(L.divIcon).mock.calls.at(-1)?.[0] as {
        iconSize: [number, number];
        html: string;
      };
      // Clearly larger than the old 12 px dot and at least as prominent as the
      // 14 px user-position marker.
      expect(opts.iconSize[0]).toBeGreaterThanOrEqual(18);
      expect(opts.iconSize[1]).toBeGreaterThanOrEqual(18);
      // The coloured dot in the html matches the icon box.
      expect(opts.html).toContain(`width:${opts.iconSize[0]}px`);
    });

    it('draws prior ref-point markers at the same prominent size', () => {
      const { overlay } = createOverlay();
      overlay.setGpsPosition(50.2, 8.6);
      overlay.show();
      vi.mocked(L.divIcon).mockClear();

      overlay.addPriorMarker(50.2, 8.6, 'Door');

      const opts = vi.mocked(L.divIcon).mock.calls.at(-1)?.[0] as {
        iconSize: [number, number];
      };
      expect(opts.iconSize[0]).toBeGreaterThanOrEqual(18);
      expect(opts.iconSize[1]).toBeGreaterThanOrEqual(18);
    });
  });

  describe('DOM hardcoding audit regressions', () => {
    /**
     * Why this test matters:
     * Leaflet divIcon className values that nothing consumes are leaky
     * abstractions — they could collide with host-app CSS rules.
     * See: 2026-04-01-code-review-dom-hardcoding-audit.md, Finding 2 (P5).
     */
    it('divIcon markers do not set hardcoded CSS class names', async () => {
      const { readFileSync } = await import('node:fs');
      const { resolve } = await import('node:path');
      const source = readFileSync(
        resolve(process.cwd(), 'src/visualization/leaflet-map-overlay.ts'),
        'utf-8'
      );
      expect(source).not.toContain("className: 'leaflet-user-position'");
      expect(source).not.toContain("className: 'leaflet-refpoint-marker'");
    });

    /**
     * Why this test matters:
     * The user-position marker must use VIS_COLORS.USER_POSITION.css instead
     * of a hardcoded hex color. Since Phase 3 the marker is drawn by the
     * shared `map-overlay-draw` module, so the overlay itself must NOT
     * re-introduce a hardcoded color, and the shared module must use the
     * VIS_COLORS token.
     * See: 2026-04-01-code-review-dom-hardcoding-audit.md, Finding 4 (P6).
     */
    it('user marker uses VIS_COLORS instead of hardcoded color', async () => {
      const { readFileSync } = await import('node:fs');
      const { resolve } = await import('node:path');
      const overlaySource = readFileSync(
        resolve(process.cwd(), 'src/visualization/leaflet-map-overlay.ts'),
        'utf-8'
      );
      // The overlay no longer draws the user marker itself.
      expect(overlaySource).not.toMatch(/background:#3b82f6/);

      const drawSource = readFileSync(
        resolve(process.cwd(), 'src/visualization/map-overlay-draw.ts'),
        'utf-8'
      );
      expect(drawSource).not.toMatch(/background:#3b82f6/);
      expect(drawSource).toContain('VIS_COLORS.USER_POSITION.css');
    });

    /**
     * Why this test matters:
     * The off-screen Leaflet container should be appended to an optional
     * offscreenRoot element rather than always to document.body. This
     * prevents DOM leakage in multi-instance/shadow-DOM scenarios.
     * See: 2026-04-01-code-review-dom-hardcoding-audit.md, Finding 10 (P9).
     */
    it('appends off-screen container to offscreenRoot instead of body', () => {
      const customRoot = document.createElement('div');
      document.body.appendChild(customRoot);

      const { overlay } = createOverlay({ offscreenRoot: customRoot });
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();

      // The off-screen map container should be inside customRoot, not body
      expect(customRoot.children.length).toBeGreaterThanOrEqual(1);
      const offscreenDiv = customRoot.querySelector('div');
      expect(offscreenDiv).not.toBeNull();

      overlay.dispose();
      document.body.removeChild(customRoot);
    });
  });

  // ---------------------------------------------------------------------------
  // 11. Heading-up rotation
  // ---------------------------------------------------------------------------

  describe('heading-up rotation', () => {
    /**
     * Azimuth (deg, [0,360)) of the map's north edge (local +Y) in world space,
     * in the same atan2(x,−z) convention as `viewAzimuthDeg` / `headingUpQuat`.
     * Tests assert on this so they exercise the real CSS3DObject orientation.
     * In heading-up mode the north edge azimuth equals the scene azimuth of
     * true north (`MapData.trueNorthAzimuthDeg`).
     */
    function northEdgeAzDeg(obj: THREE.Object3D): number {
      const d = new THREE.Vector3(0, 1, 0).applyQuaternion(obj.quaternion);
      const deg = (Math.atan2(d.x, -d.z) * 180) / Math.PI;
      return ((deg % 360) + 360) % 360;
    }

    /** Point the camera at a horizontal azimuth (atan2(x,−z) convention). */
    function aimCamera(camera: THREE.Camera, azDeg: number): void {
      const a = (azDeg * Math.PI) / 180;
      camera.position.set(0, 0, 0);
      camera.lookAt(Math.sin(a), 0, -Math.cos(a));
      camera.updateMatrixWorld(true);
    }

    function sampleMapData(): MapData {
      return {
        userPosition: { lat: 50.0, lng: 8.0 },
        rawGpsPath: [{ lat: 50.0, lng: 8.0 }],
        fusedPath: [],
        alignmentSnapshots: [],
      };
    }

    function showOverlayWithParent(headingUp: boolean) {
      const scene = createScene();
      const camera = createCamera();
      const parent = new THREE.Object3D();
      const overlay = new LeafletMapOverlay(scene, camera, {
        mapParent: parent,
        headingUp,
      });
      overlay.setGpsPosition(50.0, 8.0);
      overlay.show();
      return { overlay, parent, camera };
    }

    /** Alignment (AR-NUE to world NUE) that adds `yawDeg` to every bearing. */
    function alignmentWithYaw(yawDeg: number): Matrix4 {
      // A rotation about NUE up by -yaw maps AR North (1,0,0) to
      // (cos yaw, 0, sin yaw), i.e. world bearing `yaw`.
      const m = mat4.fromYRotation(mat4.create(), (-yawDeg * Math.PI) / 180);
      m[12] = 5; // a translation, which a direction must ignore
      m[14] = -3;
      return Array.from(m) as unknown as Matrix4;
    }

    /** NUE odometry rotation of a camera looking at AR-frame bearing `azDeg`. */
    function nueRotationFacing(azDeg: number): Quaternion {
      const q = quat.setAxisAngle(
        quat.create(),
        [0, 1, 0],
        (-azDeg * Math.PI) / 180
      );
      return [q[0], q[1], q[2], q[3]];
    }

    /**
     * True bearing that the map shows straight ahead of the camera: the camera's
     * scene azimuth measured from the map's north edge.
     */
    function shownHeadingDeg(map: THREE.Object3D, camera: THREE.Camera) {
      const d = camera.getWorldDirection(new THREE.Vector3());
      const viewAz = (Math.atan2(d.x, -d.z) * 180) / Math.PI;
      const deg = viewAz - northEdgeAzDeg(map);
      return ((deg % 360) + 360) % 360;
    }

    function circularDiffDeg(a: number, b: number): number {
      const d = (((a - b) % 360) + 360) % 360;
      return Math.min(d, 360 - d);
    }

    // Why: default is north-up: heading-up must not engage unless opted in, so
    // the CSS3DObject keeps the baseline tilt whatever true north is.
    it('stays north-up (azimuth 0) when heading-up is disabled (default)', () => {
      const { overlay, parent } = showOverlayWithParent(false);
      overlay.render({ ...sampleMapData(), trueNorthAzimuthDeg: 270 });
      overlay.updatePosition(1);

      expect(northEdgeAzDeg(parent.children[0])).toBeCloseTo(0, 3);
      overlay.dispose();
    });

    // Why: the map's north edge must point at true north in the scene; the live
    // camera the map is composited through then turns it heading-up on screen.
    it('yaws the north edge to the scene azimuth of true north', () => {
      const { overlay, parent } = showOverlayWithParent(true);
      overlay.render({ ...sampleMapData(), trueNorthAzimuthDeg: 270 });
      overlay.updatePosition(1); // first sample snaps

      expect(northEdgeAzDeg(parent.children[0])).toBeCloseTo(270, 2);
      overlay.dispose();
    });

    // Why: the user heading in MapData is the heading at the last GPS fix and
    // stays still between fixes; steering the map with it is what kept the map
    // on a stale heading. Only true north may steer the map.
    it('is not steered by the per-fix user heading', () => {
      const { overlay, parent } = showOverlayWithParent(true);
      overlay.render({
        ...sampleMapData(),
        userHeadingDeg: 90,
        trueNorthAzimuthDeg: 40,
      });
      overlay.updatePosition(1);

      expect(northEdgeAzDeg(parent.children[0])).toBeCloseTo(40, 2);
      overlay.dispose();
    });

    /** HTML of the user-position divIcon from the latest draw. */
    function lastUserIconHtml(): string {
      const opts = vi.mocked(L.divIcon).mock.calls.at(-1)?.[0] as {
        html?: string;
      };
      return String(opts.html);
    }

    // Why: the heading line is drawn relative to the map's north edge with the
    // heading of the last GPS fix. While the heading-up map turns with the live
    // camera, that line would point where the user faced at the fix, not ahead
    // (90 degrees off after a quarter turn between fixes). Heading-up mode
    // therefore draws the dot without the line: straight ahead is the heading.
    it('draws the user dot without the per-fix heading line', () => {
      const { overlay } = showOverlayWithParent(true);
      vi.mocked(L.divIcon).mockClear();
      overlay.render({
        ...sampleMapData(),
        userHeadingDeg: 123,
        trueNorthAzimuthDeg: 40,
      });

      expect(lastUserIconHtml()).not.toContain('map-overlay-user-heading');
      overlay.dispose();
    });

    // Why: the line must come back (and go away) when the mode is switched at
    // runtime, without waiting for the next GPS fix to redraw the marker.
    it('redraws the heading line when heading-up is switched at runtime', () => {
      const { overlay } = showOverlayWithParent(true);
      overlay.render({
        ...sampleMapData(),
        userHeadingDeg: 123,
        trueNorthAzimuthDeg: 40,
      });

      vi.mocked(L.divIcon).mockClear();
      overlay.setHeadingUpEnabled(false);
      expect(lastUserIconHtml()).toContain('rotate(123');

      vi.mocked(L.divIcon).mockClear();
      overlay.setHeadingUpEnabled(true);
      expect(lastUserIconHtml()).not.toContain('map-overlay-user-heading');
      overlay.dispose();
    });

    // Why: `updatePosition` documents itself as "a no-op when ... the map is not
    // shown", but `hide()` only DETACHES the CSS3DObject (`removeCssObject`) — it
    // never nulls the field — so the old guard (which checked only `cssObject`)
    // kept doing per-frame quaternion work while hidden. A consumer that drives
    // the frame loop without gating on `isVisible()` (the framework is a library)
    // would waste work and rotate a detached object. Assert the hidden no-op.
    it('is a no-op when the map is hidden (honors the not-shown contract)', () => {
      const { overlay, parent } = showOverlayWithParent(true);
      overlay.render({ ...sampleMapData(), trueNorthAzimuthDeg: 270 });
      overlay.updatePosition(1);
      const css = parent.children[0] as THREE.Object3D; // the CSS3DObject
      const before = css.quaternion.clone();

      overlay.hide(); // detaches the CSS3DObject but keeps the field non-null

      // A new true north + updating while hidden must NOT touch the quaternion.
      overlay.render({ ...sampleMapData(), trueNorthAzimuthDeg: 90 });
      overlay.updatePosition(1);
      expect(css.quaternion.equals(before)).toBe(true);
      overlay.dispose();
    });

    // Why: when true north becomes unknown (null, or a hand-built MapData that
    // carries none), the map must HOLD its last orientation, not snap to north.
    it('holds the last orientation when true north becomes null or missing', () => {
      const { overlay, parent } = showOverlayWithParent(true);
      overlay.render({ ...sampleMapData(), trueNorthAzimuthDeg: 270 });
      overlay.updatePosition(1);
      const held = northEdgeAzDeg(parent.children[0]);

      overlay.render({ ...sampleMapData(), trueNorthAzimuthDeg: null });
      overlay.updatePosition(1);
      expect(northEdgeAzDeg(parent.children[0])).toBeCloseTo(held, 3);

      overlay.render(sampleMapData());
      overlay.updatePosition(1);
      expect(northEdgeAzDeg(parent.children[0])).toBeCloseTo(held, 3);
      overlay.dispose();
    });

    // Why: a non-finite true north (NaN/Infinity) must be treated exactly like
    // `null`: held, never forwarded. Without normalization at the render()
    // boundary, NaN flows through the smoothing into
    // `cssObject.quaternion.set(...)`, writing a quaternion full of NaN that
    // corrupts the CSS3D transform instead of degrading gracefully.
    for (const bad of [NaN, Infinity, -Infinity]) {
      it(`holds the last orientation (no NaN quaternion) when trueNorthAzimuthDeg is ${bad}`, () => {
        const { overlay, parent } = showOverlayWithParent(true);
        overlay.render({ ...sampleMapData(), trueNorthAzimuthDeg: 270 });
        overlay.updatePosition(1);
        const held = northEdgeAzDeg(parent.children[0]);

        overlay.render({ ...sampleMapData(), trueNorthAzimuthDeg: bad });
        overlay.updatePosition(1);

        const cssObject = parent.children[0] as THREE.Object3D;
        const q = cssObject.quaternion;
        expect(Number.isFinite(q.x)).toBe(true);
        expect(Number.isFinite(q.y)).toBe(true);
        expect(Number.isFinite(q.z)).toBe(true);
        expect(Number.isFinite(q.w)).toBe(true);
        expect(northEdgeAzDeg(parent.children[0])).toBeCloseTo(held, 3);
        overlay.dispose();
      });
    }

    // Why: a new alignment can move true north; the map must ease toward it
    // (snap on the first sample, then lerp), not jump at every GPS fix.
    it('snaps the first true-north sample then lerps partway', () => {
      const { overlay, parent } = showOverlayWithParent(true);
      overlay.render({ ...sampleMapData(), trueNorthAzimuthDeg: 0 });
      overlay.updatePosition(0.001); // snap
      expect(northEdgeAzDeg(parent.children[0])).toBeCloseTo(0, 2);

      overlay.render({ ...sampleMapData(), trueNorthAzimuthDeg: 90 });
      overlay.updatePosition(0.016); // lerps toward 90

      const az = northEdgeAzDeg(parent.children[0]);
      expect(az).toBeGreaterThan(0);
      expect(az).toBeLessThan(90);
      overlay.dispose();
    });

    // Why (the regression guard for the whole bug class): for ANY camera pose
    // and alignment yaw, with the map data built the way the app builds it, the
    // bearing the map shows ahead of the camera must equal the user heading of
    // that pose. A sign or frame error in true north or the yaw breaks it.
    // `dt = 1` clamps the lerp alpha to 1, so the yaw snaps to the target each
    // iteration (one reused overlay).
    it('property: the map shows the heading of the camera pose ahead of the camera', () => {
      const { overlay, parent, camera } = showOverlayWithParent(true);
      expect(() =>
        fc.assert(
          fc.property(
            fc.double({ min: 0, max: 359.999, noNaN: true }),
            fc.double({ min: -180, max: 180, noNaN: true }),
            (viewAz, alignYaw) => {
              aimCamera(camera, viewAz);
              const data = buildMapData({
                odometryRotations: [nueRotationFacing(viewAz)],
                alignmentMatrix: alignmentWithYaw(alignYaw),
              });
              overlay.render({ ...sampleMapData(), ...data });
              overlay.updatePosition(1);

              const heading = data.userHeadingDeg;
              if (typeof heading !== 'number') return false;
              const map = parent.children[0];
              return (
                circularDiffDeg(shownHeadingDeg(map, camera), heading) <= 0.5
              );
            }
          ),
          { numRuns: 50 }
        )
      ).not.toThrow();
      overlay.dispose();
    });

    // Why this test matters: a heading sample arrives only with a GPS fix, and
    // indoors fixes can be 10 s apart. Between fixes the user keeps turning, so
    // a heading-up map must turn with the live camera instead of holding the
    // heading of the last fix (which looked like the map spinning at the next
    // fix). The map data is built the way the app builds it, from the fix's
    // odometry rotation and the alignment, so the whole chain is covered.
    it('turns with the live camera between GPS fixes instead of holding the fix heading', () => {
      const alignmentMatrix = alignmentWithYaw(30); // world = AR bearing + 30
      const { overlay, parent, camera } = showOverlayWithParent(true);
      const fix = (azimuthsDeg: number[]) =>
        buildMapData({
          rawGpsPath: [{ lat: 50.0, lng: 8.0 }],
          odometryRotations: azimuthsDeg.map(nueRotationFacing),
          alignmentMatrix,
        });

      aimCamera(camera, 0);
      overlay.render(fix([0]));
      overlay.updatePosition(1);
      expect(shownHeadingDeg(parent.children[0], camera)).toBeCloseTo(30, 1);

      // The user turns 90 degrees right over several frames; no fix arrives.
      for (let az = 10; az <= 90; az += 10) {
        aimCamera(camera, az);
        overlay.updatePosition(0.016);
      }
      expect(
        circularDiffDeg(shownHeadingDeg(parent.children[0], camera), 120)
      ).toBeLessThan(1);

      // The next fix agrees with the live pose, so the map does not jump.
      overlay.render(fix([0, 90]));
      overlay.updatePosition(0.016);
      expect(
        circularDiffDeg(shownHeadingDeg(parent.children[0], camera), 120)
      ).toBeLessThan(1);
      overlay.dispose();
    });

    // Why: toggling off mid-session must return the map to north-up immediately.
    it('snaps back to north-up when disabled at runtime', () => {
      const { overlay, parent } = showOverlayWithParent(true);
      overlay.render({ ...sampleMapData(), trueNorthAzimuthDeg: 270 });
      overlay.updatePosition(1);
      expect(northEdgeAzDeg(parent.children[0])).not.toBeCloseTo(0, 1);

      overlay.setHeadingUpEnabled(false);
      expect(northEdgeAzDeg(parent.children[0])).toBeCloseTo(0, 3);
      overlay.dispose();
    });
  });
});
