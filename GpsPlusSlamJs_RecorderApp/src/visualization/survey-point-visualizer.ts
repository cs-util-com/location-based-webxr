/**
 * Draws official boundary points into the AR scene: a magenta cone standing
 * on its tip at each point, and one label above the nearest one within
 * reach.
 *
 * @see survey-point-visualizer.ts.md
 */
import type * as THREE from 'three';
import type { LatLong } from 'gps-plus-slam-app-framework/core';
import {
  createTextSprite,
  type TextSprite,
} from 'gps-plus-slam-app-framework/visualization/text-sprite';
import {
  accuracyText,
  markKindText,
} from '../survey-points/survey-point-codes';
import type { SurveyPoint } from '../survey-points/survey-point-source';
import { syncGpsAnchoredMeshes } from './sync-gps-anchored-meshes';

/** No other marker near the ground has this color. */
const SYMBOL_COLOR = 0xff00ff;
const SYMBOL_RADIUS_M = 0.12;
/** Closer than this the user searches for a mark, and the label helps. */
const LABEL_RANGE_M = 20;
/** Above the cone, which is 0.5 m high. */
const LABEL_HEIGHT_M = 0.7;
const LABEL_WIDTH_PX = 640;
const LABEL_HEIGHT_PX = 72;
const LABEL_WIDTH_M = 1;

export interface SurveyPointView {
  readonly points: readonly SurveyPoint[];
  readonly zero: LatLong;
  /** The scene height the tips stand at. */
  readonly groundY: number;
  /** The camera's place in the scene: x is north, z is east. */
  readonly camera: { readonly x: number; readonly z: number };
}

/** What the label says about a mark, in the app's own words. */
export function surveyPointLabel(point: SurveyPoint): string {
  return [markKindText(point.markCode), accuracyText(point.accuracyCode)]
    .filter((part) => part !== null)
    .join(', ');
}

export class SurveyPointVisualizer {
  private handles = new Map<string, THREE.Mesh>();
  private label: TextSprite | null = null;

  constructor(private readonly scene: THREE.Scene) {}

  /** Makes the scene show exactly these points. */
  sync({ points, zero, groundY, camera }: SurveyPointView): void {
    this.handles = syncGpsAnchoredMeshes(
      this.scene,
      this.handles,
      points.map(({ id, lat, lon }) => ({ id, lat, lon, altitude: groundY })),
      {
        zeroRef: zero,
        color: SYMBOL_COLOR,
        radius: SYMBOL_RADIUS_M,
        shape: 'cone',
        namePrefix: 'survey-point',
      }
    );
    this.placeLabel(points, camera);
  }

  /** Removes everything from the scene. */
  clear(): void {
    // The zero is not read without items.
    this.sync({
      points: [],
      zero: { lat: 0, lon: 0 },
      groundY: 0,
      camera: { x: 0, z: 0 },
    });
  }

  private placeLabel(
    points: readonly SurveyPoint[],
    camera: SurveyPointView['camera']
  ): void {
    let nearest: { point: SurveyPoint; mesh: THREE.Mesh } | null = null;
    let nearestM = LABEL_RANGE_M;
    for (const point of points) {
      const mesh = this.handles.get(point.id);
      if (!mesh) continue;
      const distance = Math.hypot(
        mesh.position.x - camera.x,
        mesh.position.z - camera.z
      );
      if (distance <= nearestM) {
        nearest = { point, mesh };
        nearestM = distance;
      }
    }
    if (!nearest) {
      this.removeLabel();
      return;
    }
    this.label ??= this.createLabel();
    this.label.setText(surveyPointLabel(nearest.point));
    this.label.sprite.position.copy(nearest.mesh.position);
    this.label.sprite.position.y += LABEL_HEIGHT_M;
  }

  private createLabel(): TextSprite {
    const label = createTextSprite({
      canvasWidth: LABEL_WIDTH_PX,
      canvasHeight: LABEL_HEIGHT_PX,
      font: 'bold 30px sans-serif',
      background: 'pill',
      linearFilters: true,
      depthWrite: false,
      transparent: true,
      scale: {
        x: LABEL_WIDTH_M,
        y: (LABEL_WIDTH_M * LABEL_HEIGHT_PX) / LABEL_WIDTH_PX,
        z: 1,
      },
    });
    label.sprite.name = 'survey-point-label';
    this.scene.add(label.sprite);
    return label;
  }

  private removeLabel(): void {
    if (!this.label) return;
    this.scene.remove(this.label.sprite);
    this.label.dispose();
    this.label = null;
  }
}
