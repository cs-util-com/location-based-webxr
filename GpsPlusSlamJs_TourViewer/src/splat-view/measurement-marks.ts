/**
 * The measured lines over a splat: each with a dark edge for pale walls, a dot
 * at each point and its length beside it, all drawn over the splat and of one
 * size on the screen however far they are.
 *
 * @see measurement-marks.ts.md
 */

import { createTextSprite } from "gps-plus-slam-app-framework/visualization/text-sprite";
import { meanOf } from "gps-plus-slam-app-framework/utils/vector3";
import type { Vector3 } from "gps-plus-slam-app-framework/core";
import {
  CanvasTexture,
  Group,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
} from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";

import { areaText, segmentText } from "./measured-words.js";
import type { SplatMeasurement } from "./package-measurements.js";

/** As the Recorder draws them. */
const COLOUR = {
  line: "#ffa62b",
  uncertain: "#cdd5de",
  point: "#ffffff",
  weak: "#ffe2b5",
  edge: "#0c0e11",
} as const;
const LINE_PX = 4;
const EDGED_PX = 7;
const DOT_PX = 18;
const LABEL_PX = 34;
/** The label's canvas; the pill in it is a little smaller. */
const CANVAS_PX = 84;
const FONT_PX = 44;
const FONT = `600 ${String(FONT_PX)}px system-ui, sans-serif`;
/** How far above its place a label stands, in heights of its own. */
const LIFT = 0.3;

export interface MeasurementMarks {
  /** To be in the scene, in the frame of the splats. */
  readonly group: Group;
  /** The marks of stretch `number`, in the place of those it had. */
  set(number: number, measurements: readonly SplatMeasurement[]): void;
  /** Shows the marks of these stretches and of no other. */
  show(numbers: readonly number[]): void;
  /** `perPixel`: how large a pixel of the screen is 1 m ahead, metres. */
  fit(perPixel: number): void;
  dispose(): void;
}

/** Something of one size on the screen. */
interface Flat {
  readonly sprite: Sprite;
  readonly width: number;
  readonly height: number;
  /** Frees what is its own. */
  readonly free: () => void;
}

interface Marks {
  readonly group: Group;
  readonly flats: readonly Flat[];
  readonly lines: readonly LineSegments2[];
}

const lineOf = (color: string, linewidth: number): LineMaterial =>
  new LineMaterial({ color, linewidth, depthTest: false, transparent: true });

function dotOf(colour: string): SpriteMaterial {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const c = canvas.getContext("2d");
  if (c !== null) {
    c.beginPath();
    c.arc(32, 32, 24, 0, 2 * Math.PI);
    c.fillStyle = colour;
    c.fill();
    c.lineWidth = 7;
    c.strokeStyle = COLOUR.edge;
    c.stroke();
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  return new SpriteMaterial({
    ...{ map, sizeAttenuation: false, depthTest: false },
    ...{ depthWrite: false, transparent: true },
  });
}

function textWidth(text: string): number {
  const c = document.createElement("canvas").getContext("2d");
  if (c === null) return text.length * FONT_PX * 0.55;
  c.font = FONT;
  return c.measureText(text).width;
}

function labelOf(text: string, place: Vector3, textColor: string): Flat {
  const canvasWidth = Math.ceil(textWidth(text)) + 60;
  const label = createTextSprite({
    ...{ text, textColor, canvasWidth, canvasHeight: CANVAS_PX, font: FONT },
    ...{ background: "pill", linearFilters: true, transparent: true },
    ...{ depthWrite: false, renderOrder: 5 },
  });
  const { sprite } = label;
  sprite.name = text;
  sprite.position.set(...place);
  sprite.center.set(0.5, -LIFT);
  sprite.material.sizeAttenuation = false;
  if (sprite.material.map !== null)
    sprite.material.map.colorSpace = SRGBColorSpace;
  const width = (LABEL_PX * canvasWidth) / CANVAS_PX;
  return { sprite, width, height: LABEL_PX, free: () => label.dispose() };
}

export function createMeasurementMarks(): MeasurementMarks {
  const group = new Group();
  const materials = {
    edge: lineOf(COLOUR.edge, EDGED_PX),
    line: lineOf(COLOUR.line, LINE_PX),
    uncertain: lineOf(COLOUR.uncertain, LINE_PX),
    point: dotOf(COLOUR.point),
    weak: dotOf(COLOUR.weak),
  };
  const sets = new Map<number, Marks>();
  let perPixel = 0.001;

  const size = ({ flats }: Marks): void => {
    for (const { sprite, width, height } of flats)
      sprite.scale.set(width * perPixel, height * perPixel, 1);
  };

  function linesOf(
    ends: readonly Vector3[],
    kind: "line" | "uncertain",
  ): LineSegments2[] {
    if (ends.length === 0) return [];
    const geometry = new LineSegmentsGeometry().setPositions(ends.flat());
    return ([materials.edge, materials[kind]] as const).map((material, i) => {
      const lines = new LineSegments2(geometry, material);
      lines.renderOrder = 2 + i;
      return lines;
    });
  }

  function marksOf(measurements: readonly SplatMeasurement[]): Marks {
    const flats: Flat[] = [];
    const ends = { line: [] as Vector3[], uncertain: [] as Vector3[] };
    for (const { points, segments, areaM2 } of measurements) {
      const places = new Map(points.map((p) => [p.id, p.position]));
      for (const { position, isWeak } of points) {
        const sprite = new Sprite(materials[isWeak ? "weak" : "point"]);
        sprite.position.set(...position);
        sprite.renderOrder = 4;
        flats.push({ sprite, width: DOT_PX, height: DOT_PX, free: () => {} });
      }
      for (const segment of segments) {
        const from = places.get(segment.fromId);
        const to = places.get(segment.toId);
        if (from === undefined || to === undefined) continue;
        const kind = segment.isUncertain === true ? "uncertain" : "line";
        ends[kind].push(from, to);
        const middle = meanOf([from, to]);
        flats.push(labelOf(segmentText(segment), middle, COLOUR[kind]));
      }
      if (areaM2 !== undefined) {
        const middle = meanOf(points.map((p) => p.position));
        flats.push(labelOf(areaText(areaM2), middle, COLOUR.line));
      }
    }
    const lines = [
      ...linesOf(ends.line, "line"),
      ...linesOf(ends.uncertain, "uncertain"),
    ];
    const own = new Group();
    own.visible = false;
    own.add(...lines, ...flats.map(({ sprite }) => sprite));
    // None is left out for where its middle is.
    for (const mark of own.children) mark.frustumCulled = false;
    return { group: own, flats, lines };
  }

  function drop(number: number): void {
    const was = sets.get(number);
    if (was === undefined) return;
    was.group.removeFromParent();
    for (const { free } of was.flats) free();
    // A line and its edge share one.
    for (const geometry of new Set(was.lines.map((l) => l.geometry)))
      geometry.dispose();
    sets.delete(number);
  }

  return {
    group,
    set(number, measurements) {
      drop(number);
      if (measurements.length === 0) return;
      const marks = marksOf(measurements);
      size(marks);
      sets.set(number, marks);
      group.add(marks.group);
    },
    show(numbers) {
      for (const [number, marks] of sets)
        marks.group.visible = numbers.includes(number);
    },
    fit(next) {
      perPixel = next;
      for (const marks of sets.values()) size(marks);
    },
    dispose() {
      for (const number of [...sets.keys()]) drop(number);
      for (const dot of [materials.point, materials.weak]) dot.map?.dispose();
      for (const material of Object.values(materials)) material.dispose();
    },
  };
}
