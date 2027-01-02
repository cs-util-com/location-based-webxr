/**
 * Draws the measurements into the AR scene: points, lines with their
 * lengths, areas, and the rays of the point being aimed at. Points, labels
 * and lines keep their size on the screen.
 *
 * @see measurement-visualizer.ts.md
 */
import * as THREE from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { webxrToNUE, type Vector3 } from 'gps-plus-slam-app-framework/core';
import type { MeasuredPoint } from 'gps-plus-slam-app-framework/utils/measured-point';
import {
  fitPlane,
  type OutlineArea,
} from 'gps-plus-slam-app-framework/utils/measured-shape';
import { distance } from 'gps-plus-slam-app-framework/utils/spacing';
import {
  addScaled,
  meanOf,
  unitOf,
} from 'gps-plus-slam-app-framework/utils/vector3';
import {
  createTextSprite,
  type TextSprite,
} from 'gps-plus-slam-app-framework/visualization/text-sprite';
import {
  formatArea,
  formatLength,
  lengthWithError,
} from '../measuring/measure-format';
import type {
  MeasurementsView,
  MeasurementView,
  OpenPointView,
  SegmentView,
} from 'gps-plus-slam-app-framework/state/measurements-view';
import { layoutLabels, type LabelBox } from './label-layout';

const COLOR = {
  line: '#ffa62b',
  uncertain: '#cdd5de',
  ray: '#ffffff',
  missedRay: '#8d97a3',
  point: '#ffffff',
  weak: '#ffe2b5',
  /** Around everything, for pale walls. */
  edge: '#0c0e11',
} as const;
const LINE_PX = 4;
const RAY_PX = 1.5;
/** The dark edge around a line; a thin ray would drown in the full one. */
const EDGE_PX = 3;
const RAY_EDGE_PX = 1.5;
const POINT_PX = 18;
const OPEN_POINT_PX = 30;
/** The label's canvas and its height on the screen; the pill inside of it is
 *  a little smaller. */
const LABEL_CANVAS_PX = 84;
const LABEL_FONT_PX = 44;
const LABEL_PX = 34;
/** How far above its place a label stands, in heights of its own. */
const LABEL_LIFT = 0.3;
/** Where a single ray ends: nobody knows yet how far the spot is. */
const FIRST_RAY_M = 4;

type Pair = readonly [Vector3, Vector3];
type Dot = 'point' | 'weak' | 'retaken' | 'open' | 'open-weak';

interface Label {
  readonly key: string;
  readonly text: TextSprite;
  readonly ratio: number;
}

/** What the camera's picture is like, in CSS pixels. */
interface Picture {
  readonly camera: THREE.Camera;
  readonly width: number;
  readonly height: number;
  /** Pixels of the renderer per CSS pixel. */
  readonly pixelRatio: number;
}

export interface MeasurementVisualizerOptions {
  /** Its local space is the odometry frame (NUE). */
  readonly parent: THREE.Object3D;
  /** The crosshair is on the screen, so its middle must stay free. */
  readonly isAiming: () => boolean;
}

export class MeasurementVisualizer {
  private root: THREE.Group | null = null;
  private labels: Label[] = [];
  private dots: Array<{ sprite: THREE.Sprite; px: number }> = [];
  private readonly dotMaterials = new Map<Dot, THREE.SpriteMaterial>();
  /** Kept between drawings: without a user left, the renderer would throw the
   *  shader away and build it again at every shot. */
  private readonly lineMaterials = new Map<
    string,
    { material: LineMaterial; px: number }
  >();
  private readonly fillMaterials = new Map<string, THREE.MeshBasicMaterial>();
  private readonly hookMaterial = new THREE.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
  });

  constructor(private readonly options: MeasurementVisualizerOptions) {}

  /** Makes the scene show exactly this. */
  show(view: MeasurementsView): void {
    const spare = this.labels;
    this.removeRoot();
    if (view.measurements.length > 0 || view.open) {
      // A new root each time: the correction of a relocalization moves the
      // object it knows, while these places are already the corrected ones.
      this.root = new THREE.Group();
      this.root.name = 'measurements';
      this.root.add(
        createFrameHook(this.hookMaterial, (picture) => this.fit(picture))
      );
      for (const m of view.measurements) this.drawMeasurement(m, spare);
      if (view.open) this.drawOpen(view.open, view);
      this.options.parent.add(this.root);
    }
    for (const { text } of spare) text.dispose();
  }

  dispose(): void {
    const { labels } = this;
    this.removeRoot();
    for (const { text } of labels) text.dispose();
    for (const material of this.dotMaterials.values()) {
      material.map?.dispose();
      material.dispose();
    }
    this.dotMaterials.clear();
    for (const { material } of this.lineMaterials.values()) material.dispose();
    this.lineMaterials.clear();
    for (const material of this.fillMaterials.values()) material.dispose();
    this.fillMaterials.clear();
    this.hookMaterial.dispose();
  }

  /** Labels are kept for the next drawing; most stay as they are. */
  private removeRoot(): void {
    this.root?.traverse((thing) => {
      if (!(thing instanceof THREE.Mesh)) return;
      (thing.geometry as THREE.BufferGeometry).dispose();
    });
    this.root?.removeFromParent();
    this.root = null;
    this.labels = [];
    this.dots = [];
  }

  // -------------------------------------------------------------- what is drawn

  private drawMeasurement(m: MeasurementView, spare: Label[]): void {
    if (m.area) this.drawArea(m, m.area, spare);
    for (const isUncertain of [false, true]) {
      const some = m.segments.filter((s) => s.isUncertain === isUncertain);
      this.addLines(
        some.map((s) => [s.from, s.to]),
        isUncertain ? COLOR.uncertain : COLOR.line,
        LINE_PX
      );
    }
    for (const s of m.segments) this.addLength(s, spare);
    for (const p of m.points) {
      const look = p.isWeak ? 'weak' : 'point';
      this.addDot(p.isRetaken ? 'retaken' : look, p.position, POINT_PX);
    }
  }

  private drawArea(
    { points, isUncertain }: MeasurementView,
    area: OutlineArea,
    spare: Label[]
  ): void {
    const color = isUncertain ? COLOR.uncertain : COLOR.line;
    const corners = points.map((p) => p.position);
    this.root!.add(makeFill(corners, this.fillMaterial(color)));
    if (area.crosses) return;
    const text = `${isUncertain ? '? ' : ''}${areaText(area)}`;
    this.addLabel(text, meanOf(corners), color, spare);
  }

  private addLength(s: SegmentView, spare: Label[]): void {
    this.addLabel(
      s.isUncertain
        ? `? ${formatLength(s.lengthM)}`
        : lengthWithError(s.lengthM, s.errorM),
      meanOf([s.from, s.to]),
      s.isUncertain ? COLOR.uncertain : COLOR.line,
      spare
    );
  }

  private drawOpen(open: OpenPointView, { active }: MeasurementsView): void {
    const { quality } = open;
    const rays = open.rays.map((ray): Pair => {
      const far = quality.point
        ? distance(ray.origin, quality.point) + 0.3
        : FIRST_RAY_M;
      const end = addScaled(ray.origin, unitOf(ray.direction), far);
      return [webxrToNUE(ray.origin), webxrToNUE(end)];
    });
    const { badRay } = quality;
    this.addLines(
      rays.filter((_, i) => i !== badRay),
      COLOR.ray,
      RAY_PX
    );
    this.addLines(
      rays.filter((_, i) => i === badRay),
      COLOR.missedRay,
      RAY_PX
    );
    if (quality.state !== 'none') this.drawOpenPoint(open, quality, active);
  }

  private drawOpenPoint(
    { isRetake }: OpenPointView,
    quality: MeasuredPoint,
    active: MeasurementView | null
  ): void {
    const place = webxrToNUE(quality.point);
    const last = isRetake ? undefined : active?.points.at(-1);
    if (last) this.addLines([[last.position, place]], COLOR.line, RAY_PX);
    const look = quality.state === 'weak' ? 'open-weak' : 'open';
    this.addDot(look, place, OPEN_POINT_PX);
  }

  // ----------------------------------------------------------------- the parts

  private addLines(pairs: readonly Pair[], color: string, px: number): void {
    if (pairs.length === 0) return;
    for (const [lineColor, linePx, order] of [
      [COLOR.edge, px + (px === RAY_PX ? RAY_EDGE_PX : EDGE_PX), 2],
      [color, px, 3],
    ] as const) {
      const geometry = new LineSegmentsGeometry();
      geometry.setPositions(pairs.flat(2));
      const lines = new LineSegments2(
        geometry,
        this.lineMaterial(lineColor, linePx)
      );
      lines.renderOrder = order;
      lines.frustumCulled = false;
      this.root!.add(lines);
    }
  }

  private lineMaterial(color: string, px: number): LineMaterial {
    const key = `${color} ${px}`;
    const known = this.lineMaterials.get(key);
    if (known) return known.material;
    const material = new LineMaterial({
      color,
      linewidth: px,
      depthTest: false,
      transparent: true,
    });
    this.lineMaterials.set(key, { material, px });
    return material;
  }

  private fillMaterial(color: string): THREE.MeshBasicMaterial {
    const known = this.fillMaterials.get(color);
    if (known) return known;
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.3,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    });
    this.fillMaterials.set(color, material);
    return material;
  }

  private addDot(look: Dot, place: Vector3, px: number): void {
    const known = this.dotMaterials.get(look);
    const material = known ?? makeDotMaterial(look);
    if (!known) this.dotMaterials.set(look, material);
    const sprite = new THREE.Sprite(material);
    sprite.position.set(...place);
    sprite.renderOrder = 4;
    sprite.frustumCulled = false;
    this.dots.push({ sprite, px });
    this.root!.add(sprite);
  }

  private addLabel(
    text: string,
    place: Vector3,
    color: string,
    spare: Label[]
  ): void {
    const key = `${color} ${text}`;
    const index = spare.findIndex((label) => label.key === key);
    const label =
      index < 0 ? makeLabel(key, text, color) : spare.splice(index, 1)[0]!;
    label.text.sprite.position.set(...place);
    this.labels.push(label);
    this.root!.add(label.text.sprite);
  }

  // ------------------------------------------------------ before every picture

  private fit(picture: Picture): void {
    // The size of a sprite without attenuation is its size at 1 m.
    const perPixel =
      2 / (picture.height * picture.camera.projectionMatrix.elements[5]);
    for (const { material, px } of this.lineMaterials.values()) {
      material.linewidth = px * picture.pixelRatio;
    }
    for (const { sprite, px } of this.dots) {
      sprite.scale.setScalar(px * perPixel);
    }
    const middle = this.options.isAiming()
      ? { x: picture.width / 2, y: picture.height / 2 }
      : null;
    const placed = layoutLabels(
      this.labels.map((label) => labelBox(label, picture)),
      middle
    );
    this.labels.forEach(({ text: { sprite }, ratio }, i) => {
      const at = placed[i];
      sprite.visible = at !== null && at !== undefined && !at.isHidden;
      sprite.center.set(0.5, -LABEL_LIFT - (at?.shift ?? 0));
      sprite.material.opacity = at?.isFaded ? 0.2 : 1;
      sprite.scale.set(LABEL_PX * ratio * perPixel, LABEL_PX * perPixel, 1);
    });
    this.root?.updateMatrixWorld();
  }
}

/** Where a label is on the screen, or null when it is behind the camera. */
function labelBox(
  { text: { sprite }, ratio }: Label,
  { camera, width, height }: Picture
): LabelBox | null {
  const at = new THREE.Vector3()
    .setFromMatrixPosition(sprite.matrixWorld)
    .applyMatrix4(camera.matrixWorldInverse);
  if (at.z >= 0) return null;
  at.applyMatrix4(camera.projectionMatrix);
  return {
    x: ((at.x + 1) / 2) * width,
    y: ((1 - at.y) / 2) * height - LABEL_LIFT * LABEL_PX,
    width: LABEL_PX * ratio,
    height: LABEL_PX,
  };
}

const areaText = (area: OutlineArea): string =>
  area.headline === 'level'
    ? `Level ${formatArea(area.levelM2)}`
    : `Surface ${formatArea(area.planeM2)}`;

/**
 * An empty mesh that is drawn before everything else, for a call before each
 * picture with the camera that takes it. Live and in a replay alike, without
 * a loop of its own.
 */
function createFrameHook(
  material: THREE.Material,
  onPicture: (picture: Picture) => void
): THREE.Mesh {
  const hook = new THREE.Mesh(new THREE.BufferGeometry(), material);
  hook.renderOrder = -1000;
  hook.frustumCulled = false;
  const size = new THREE.Vector2();
  hook.onBeforeRender = (renderer, _scene, camera) => {
    renderer.getSize(size);
    // In an AR session the renderer's own size is the one of the camera
    // picture in device pixels, and the picture fills the window.
    const [width, height] = renderer.xr.isPresenting
      ? [window.innerWidth, window.innerHeight]
      : [size.x, size.y];
    try {
      onPicture({ camera, width, height, pixelRatio: size.y / height });
    } catch {
      // A throw would keep the whole scene from being drawn. The marks keep
      // the size they had.
    }
  };
  return hook;
}

function makeFill(
  corners: readonly Vector3[],
  material: THREE.Material
): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  const plane = fitPlane(corners);
  if (plane) {
    geometry.setFromPoints(corners.map((p) => new THREE.Vector3(...p)));
    const outline = corners.map((p) => new THREE.Vector2(...plane.flatten(p)));
    geometry.setIndex(THREE.ShapeUtils.triangulateShape(outline, []).flat());
  }
  const fill = new THREE.Mesh(geometry, material);
  fill.renderOrder = 1;
  fill.frustumCulled = false;
  return fill;
}

function makeLabel(key: string, text: string, color: string): Label {
  const font = `600 ${LABEL_FONT_PX}px system-ui, sans-serif`;
  const canvasWidth = Math.ceil(textWidth(text, font)) + 60;
  const label = createTextSprite({
    text,
    canvasWidth,
    canvasHeight: LABEL_CANVAS_PX,
    font,
    textColor: color,
    background: 'pill',
    linearFilters: true,
    transparent: true,
    depthWrite: false,
    renderOrder: 5,
  });
  const { sprite } = label;
  sprite.frustumCulled = false;
  sprite.material.sizeAttenuation = false;
  // The canvas holds colours as they are seen; without this they come out
  // paler than in the controls.
  if (sprite.material.map) {
    sprite.material.map.colorSpace = THREE.SRGBColorSpace;
  }
  return { key, text: label, ratio: canvasWidth / LABEL_CANVAS_PX };
}

function textWidth(text: string, font: string): number {
  const context = document.createElement('canvas').getContext('2d');
  // Without a canvas (a test) nothing is drawn either.
  if (!context) return text.length * LABEL_FONT_PX * 0.55;
  context.font = font;
  return context.measureText(text).width;
}

const DOT_COLOR: Readonly<Record<Dot, string>> = {
  point: COLOR.point,
  weak: COLOR.weak,
  retaken: COLOR.point,
  open: COLOR.line,
  'open-weak': COLOR.weak,
};
const FILLED_DOTS: ReadonlySet<Dot> = new Set(['point', 'weak']);

function makeDotMaterial(look: Dot): THREE.SpriteMaterial {
  const map = new THREE.CanvasTexture(drawDot(look));
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({
    map,
    sizeAttenuation: false,
    depthTest: false,
    depthWrite: false,
    transparent: true,
  });
}

function drawDot(look: Dot): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d');
  if (!c) return canvas;
  const color = DOT_COLOR[look];
  const ring = (width: number, stroke: string): void => {
    c.beginPath();
    c.arc(32, 32, 24, 0, 2 * Math.PI);
    c.lineWidth = width;
    c.strokeStyle = stroke;
    c.stroke();
  };
  if (FILLED_DOTS.has(look)) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(32, 32, 22, 0, 2 * Math.PI);
    c.fill();
  }
  // A dark rim keeps it visible on a white wall.
  ring(14, COLOR.edge);
  ring(7, color);
  return canvas;
}
