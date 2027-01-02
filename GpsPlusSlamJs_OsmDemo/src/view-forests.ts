/**
 * The forests as the 3D view holds them: the library's forest renderer under
 * the content root, the drawer the page's forest layer drives, the eye fed
 * each frame, the AR pause, and the numbers the `?perf=1` readout and log
 * report.
 *
 * A FILE OF ITS OWN because `BuildingView` builds a `WebGLRenderer` and
 * cannot be constructed in a unit test; this part needs no GPU, so its rules
 * are tested here.
 *
 * - THE TREE COUNT IS CACHED and recomputed when a tile arrives or leaves,
 *   the forests are shown or hidden, the rung changes, or half a second has
 *   passed (the eye moves the rings): counting every tree every frame would
 *   cost the very frames `?perf=1` measures.
 * - TAGGED FOR THE CITY SHADOWS (`FORESTS_SHADOW_LAYER`), which write every
 *   mesh's shadow flags under the content root by its layer, and the view told
 *   of every change of the trees: their shadows are packed anew.
 * - AR PAUSES THE LAYER through `setAr`, which the view's shell material
 *   hold calls after every rebuild; only a change reaches the layer.
 *
 * @see view-forests.ts.md
 */

import * as THREE from "three";
import type { EnuFrame, ForestTile } from "osm-h3";
import {
  createForestRenderer,
  type ForestCrownSet,
  type ForestRenderer,
  type ForestRung,
} from "osm-h3/three";
import type { PerfSection } from "gps-plus-slam-app-framework/utils/perf-recorder";

import type {
  ForestDrawer,
  ForestLayerState,
  ForestLayerStats,
} from "osm-h3/three";
import { CITY_LAYER_KEY, FORESTS_SHADOW_LAYER } from "./city-shadows.js";
import { forestsPerfSection, type HeapMemory } from "./forest-perf.js";

/** The part of the forest layer the view reads and pauses. */
export interface ViewForestLayer {
  readonly state: ForestLayerState;
  setPaused(paused: boolean): void;
  stats(): ForestLayerStats;
}

export interface ViewForestsOptions {
  /** The content root: the forests' space is the scene's ENU frame. */
  readonly parent: THREE.Object3D;
  readonly frame: EnuFrame;
  /** The full forests' near ring (the `forestnear` knob). */
  readonly nearM: number;
  /** How far from the eye the stand-ins are drawn (the `forestfar` knob). */
  readonly farM: number;
  /** The governor's setting at creation. */
  readonly setting: ForestRung;
  /** Trees a hectare in force (the `forestdensity` knob or the default). */
  readonly densityPerHa: number;
  /** The crown set (the `trees` knob). */
  readonly crowns: ForestCrownSet;
  /** The detail set's close radius, metres (the `treedetail` knob). */
  readonly detailM: number;
  /** Asks the view, which draws on demand, for one more frame. */
  readonly requestFrame: () => void;
  /** A tile with trees was put under the root. */
  readonly treesArrived: () => void;
  /** Trees came, went, were switched or thinned: their shadows are old. */
  readonly treesChanged: () => void;
}

/** How long a tree count stands while only the eye moves. */
const COUNT_FRESH_MS = 500;

export class ViewForests {
  readonly renderer: ForestRenderer;
  /** What the page's forest layer drives; marks the tree count stale. */
  readonly drawer: ForestDrawer;
  private layer: ViewForestLayer | undefined;
  private enabled: () => boolean = () => true;
  private visible = true;
  private inAr = false;
  private countStale = true;
  private countAtMs = Number.NEGATIVE_INFINITY;
  private count = 0;
  private readonly eye = new THREE.Vector3();
  private readonly nearM: number;
  private readonly farM: number;
  private readonly densityPerHa: number;
  private readonly crowns: ForestCrownSet;
  private readonly detailM: number;
  private readonly requestFrame: () => void;
  private readonly treesChanged: () => void;

  constructor(options: ViewForestsOptions) {
    this.nearM = options.nearM;
    this.farM = options.farM;
    this.densityPerHa = options.densityPerHa;
    this.crowns = options.crowns;
    this.detailM = options.detailM;
    this.requestFrame = options.requestFrame;
    this.treesChanged = options.treesChanged;
    this.renderer = createForestRenderer({
      parent: options.parent,
      frame: options.frame,
      nearM: options.nearM,
      farM: options.farM,
      crowns: options.crowns,
      detailM: options.detailM,
    });
    this.renderer.setRung(options.setting);
    // The city shadows set each mesh's flags by this tag: the forests
    // receive, and cast as a source of small shadows.
    this.renderer.object.userData[CITY_LAYER_KEY] = FORESTS_SHADOW_LAYER;
    const renderer = this.renderer;
    this.drawer = {
      addTile: (tile: ForestTile) => {
        renderer.addTile(tile);
        this.changed();
        if (tile.words.length > 0) options.treesArrived();
      },
      removeTile: (key: string) => {
        this.changed();
        return renderer.removeTile(key);
      },
      setVisible: (on: boolean) => {
        renderer.setVisible(on);
        this.visible = on;
        this.changed();
      },
      setFrame: (frame: EnuFrame) => {
        renderer.setFrame(frame);
        this.changed();
      },
    };
  }

  /** The page's layer and the switch, for the AR pause and the perf log. */
  bindLayer(layer: ViewForestLayer, enabled: () => boolean): void {
    this.layer = layer;
    this.enabled = enabled;
    if (this.inAr) layer.setPaused(true);
  }

  /** A rung the governor just moved to. */
  setRung(setting: ForestRung): void {
    this.renderer.setRung(setting);
    this.changed();
  }

  private changed(): void {
    this.countStale = true;
    this.treesChanged();
  }

  /** AR entered or left; only a change pauses or resumes the layer. */
  setAr(inAr: boolean): void {
    if (inAr === this.inAr) return;
    this.inAr = inAr;
    this.layer?.setPaused(inAr);
  }

  /**
   * Every frame, before the render: the camera's eye in the forests' space.
   * Asks for another frame while trees still wait to be sorted for it: the
   * camera may have stopped, and then nothing else would draw one.
   */
  setEye(camera: THREE.Camera): void {
    const parent = this.renderer.object.parent;
    camera.getWorldPosition(this.eye);
    if (parent !== null) {
      parent.updateWorldMatrix(true, false);
      parent.worldToLocal(this.eye);
    }
    if (this.renderer.setEye(this.eye)) this.requestFrame();
  }

  /** The forest trees drawn (near crowns and stand-ins), for the readout. */
  treesDrawn(camera: THREE.Camera, nowMs: number): number {
    if (!this.visible) return 0;
    if (this.countStale || nowMs - this.countAtMs >= COUNT_FRESH_MS) {
      const stats = this.renderer.stats(camera);
      this.count = stats.nearTreesDrawn + stats.standInsDrawn;
      this.countStale = false;
      this.countAtMs = nowMs;
    }
    return this.count;
  }

  /** The perf log's `forests` block. */
  perfSection(
    camera: THREE.Camera,
    rung: number,
    setting: ForestRung,
    memory: HeapMemory | undefined,
  ): PerfSection {
    return forestsPerfSection({
      enabled: this.enabled(),
      state: this.layer?.state ?? "off",
      rung,
      setting,
      renderer: this.visible ? this.renderer.stats(camera) : undefined,
      layer: this.layer?.stats(),
      knobs: {
        densityPerHa: this.densityPerHa,
        nearM: this.nearM,
        farM: this.farM,
        crowns: this.crowns,
        detailM: this.detailM,
      },
      memory,
    });
  }

  dispose(): void {
    this.renderer.dispose();
  }
}
