// @vitest-environment jsdom
/**
 * Why these tests matter: this is the person's own movement, seen again. A
 * figure that floats, looks away from where they looked or keeps its mouth
 * shut while they speak shows another play than the one they acted.
 */
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import {
  AlwaysDepth,
  Texture,
  Vector3,
  type Mesh,
  type MeshBasicMaterial,
} from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { paintFigure } from "../character-canvas";
import { drawn, oval, rect } from "../test-support/figure-pixels";
import { pixelCanvases } from "../test-support/pixel-canvas";
import type { Mouth } from "./voice-loudness";
import { paintKingSheet } from "./king-sheet";
import { LOUDEST } from "./talk-motion";
import { createTheaterFigure, type TheaterFigure } from "./theater-figure";

vi.mock("../character-canvas");
/** Which canvas a texture shows. */
const shown = new Map<Texture, HTMLCanvasElement>();
vi.mock("../figure-texture", () => ({
  figureTexture: (canvas: HTMLCanvasElement) => {
    const texture = new Texture();
    shown.set(texture, canvas);
    return texture;
  },
}));

const SIZE_M = 1.7;
const HEAD_M = 1.36;
/** The painter's scale: it makes large pictures smaller. */
let scale: number;

beforeEach(() => {
  scale = 1;
  shown.clear();
  const nothing = (): void => {};
  const solid = (_x: number, _y: number, width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4).fill(255),
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    new Proxy(
      {},
      {
        get: (_, name) => (name === "getImageData" ? solid : nothing),
        set: () => true,
      },
    ) as never,
  );
  vi.mocked(paintFigure).mockImplementation((source) => {
    const figureW = source.width * scale;
    const figureH = source.height * scale;
    const pad = Math.round(0.014 * figureH);
    const front = document.createElement("canvas");
    front.width = figureW + 2 * pad;
    front.height = figureH + 2 * pad;
    return { front, back: front, figureW, figureH, pad };
  });
});
afterEach(() => vi.restoreAllMocks());

const pictureOf = (figure: TheaterFigure) =>
  figure.object.getObjectByName("picture") as Mesh & {
    material: MeshBasicMaterial;
  };
/** Its phone looks along -z, turned by `yaw`, and stands at `feet`. */
function show(
  figure: TheaterFigure,
  {
    yaw = 0,
    mouth = "idle",
    feet = [0, 0, 0],
    viewer = new Vector3(0, 1.5, -3),
    dt = 0,
    headY = HEAD_M,
    talk,
  }: {
    yaw?: number;
    mouth?: Mouth;
    feet?: Pose["position"];
    viewer?: Vector3;
    dt?: number;
    headY?: number;
    talk?: typeof LOUDEST;
  } = {},
): void {
  figure.update(
    {
      feet,
      head: {
        position: [0, headY, 0],
        rotation: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)],
      },
    },
    dt,
    mouth,
    viewer,
    talk,
  );
}
function boundsOf(figure: TheaterFigure): { low: number; high: number } {
  const { position } = pictureOf(figure).geometry.attributes;
  const ys = Array.from({ length: position!.count }, (_, i) =>
    position!.getY(i),
  );
  return { low: Math.min(...ys), high: Math.max(...ys) };
}
const king = () =>
  createTheaterFigure(paintKingSheet(), { sizeM: SIZE_M, headM: HEAD_M });

describe("the figure of a take", () => {
  it.each([1, 0.4])("is as high as it should be, painted at %d", (painted) => {
    scale = painted;
    const figure = king();
    show(figure);
    const { low, high } = boundsOf(figure);
    const rim = SIZE_M * 0.014;
    expect(low).toBeCloseTo(-rim, 2);
    expect(high).toBeCloseTo(SIZE_M + rim, 2);
  });

  // Why: hair that is cut off hard looks like paper before a camera picture;
  // and without its depth a figure behind would shine through.
  it("blends its soft edge and still hides who is behind it", () => {
    const figure = king();
    const { material } = pictureOf(figure);
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(true);
    expect(material.forceSinglePass).toBe(true);
    expect(material.alphaTest).toBeLessThan(0.05);
    const shadow = figure.object.children.find(
      ({ name }) => name !== "picture",
    )!;
    expect(shadow.renderOrder).toBeLessThan(pictureOf(figure).renderOrder);
  });

  it("stands where it is put and faces the picture to the viewer", () => {
    const figure = king();
    show(figure, { feet: [2, 0.4, 1], viewer: new Vector3(5, 1.5, 1) });
    expect(figure.object.position.toArray()).toEqual([2, 0.4, 1]);
    expect(pictureOf(figure).rotation.y).toBeCloseTo(Math.PI / 2, 9);
  });

  it("is as large as it is put, from its feet up", () => {
    const figure = createTheaterFigure(paintKingSheet(), {
      sizeM: SIZE_M,
      headM: HEAD_M,
    });
    const head = {
      position: [0, HEAD_M, 0] as const,
      rotation: [0, 0, 0, 1] as const,
    };
    const viewer = new Vector3(0, 1.5, 3);
    const placed = {
      feet: [1, 0.4, 2] as [number, number, number],
      head: {
        position: [...head.position] as [number, number, number],
        rotation: [...head.rotation] as [number, number, number, number],
      },
    };
    figure.update({ ...placed, size: 1.5 }, 0.1, "idle", viewer);
    expect(figure.object.scale.toArray()).toEqual([1.5, 1.5, 1.5]);
    expect(figure.object.position.toArray()).toEqual([1, 0.4, 2]);
    figure.update(placed, 0.1, "idle", viewer);
    expect(figure.object.scale.toArray()).toEqual([1, 1, 1]);
  });

  it("speaks with its mouth, and shows its back to who is behind it", () => {
    // Why this test matters: a face at the back of a head that looks away
    // would be the first thing to be seen.
    const figure = king();
    const maps = (["idle", "talk-a", "talk-b"] as const).map((mouth) => {
      show(figure, { mouth });
      return pictureOf(figure).material.map;
    });
    expect(new Set(maps).size).toBe(3);
    show(figure, { mouth: "talk-b", viewer: new Vector3(0, 1.5, 3) });
    const back = pictureOf(figure).material.map;
    expect(maps).not.toContain(back);
    expect(shown.has(back!)).toBe(true);
  });

  // Why this test matters: the back that somebody drew is what they want to see
  // behind the figure. Seen mirrored it has its staff in the other hand.
  it("shows the back that was drawn, the same way round", () => {
    vi.restoreAllMocks();
    vi.mocked(paintFigure).mockImplementation((source) => {
      const front = source as HTMLCanvasElement;
      const { width: figureW, height: figureH } = front;
      return { front, back: front, figureW, figureH, pad: 0 };
    });
    const canvases = pixelCanvases();
    const of = (staff: number) => {
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [60, 120];
      const pixels = drawn(60, 120, [
        oval(30, 16, 12, 14),
        rect(27, 28, 6, 10),
        rect(18, 36, 24, 84),
        rect(staff, 50, 4, 60),
      ]);
      canvases.of(canvas).data.set(pixels.data);
      return canvas;
    };
    // From the front on the left, from behind on the right.
    const [idle, back] = [of(6), of(50)];
    const figure = createTheaterFigure(
      { pictures: { idle, back }, layout: { crownTop: 0, neck: 0.28 } },
      { sizeM: SIZE_M, headM: HEAD_M },
    );
    show(figure, { viewer: new Vector3(0, 1.5, 3) });
    const { geometry, material } = pictureOf(figure);
    const texture = canvases.of(shown.get(material.map!)!);
    const { position, uv } = geometry.attributes as Record<
      string,
      { count: number; getX(i: number): number; getY(i: number): number }
    >;
    // Where on the screen the staff is: at the points whose picture has it.
    const staff: number[] = [];
    for (let i = 0; i < position!.count; i++) {
      const x = Math.min(59, Math.floor(uv!.getX(i) * 60));
      const y = Math.min(119, Math.floor((1 - uv!.getY(i)) * 120));
      const isStaff = Math.abs(x - 30) > 18 && y > 52 && y < 108;
      if (isStaff && texture.data[(y * 60 + x) * 4 + 3]! > 0) {
        staff.push(position!.getX(i));
      }
    }
    expect(staff.length).toBeGreaterThan(5);
    expect(Math.min(...staff)).toBeGreaterThan(0);
  });

  it("jumps off the ground when its head rises", () => {
    const figure = king();
    show(figure, { headY: HEAD_M + 0.3 });
    expect(pictureOf(figure).position.y).toBeGreaterThan(0.2);
    // Its shadow stays on the floor.
    expect(figure.object.position.y).toBe(0);
  });

  it("turns there from frame to frame, but not to another moment", () => {
    // Why this test matters: a play head that is moved must not make the
    // figure spin after it.
    const cornersOf = (figure: TheaterFigure): number[] => [
      ...pictureOf(figure).geometry.attributes["position"]!.array,
    ];
    const settled = king();
    show(settled, { yaw: 1 });
    const figure = king();
    show(figure);
    show(figure, { yaw: 1, dt: 1 / 60 });
    expect(cornersOf(figure)).not.toEqual(cornersOf(settled));
    figure.jump();
    show(figure, { yaw: 1, dt: 1 / 60 });
    expect(cornersOf(figure)).toEqual(cornersOf(settled));
  });

  it("is drawn over the others while it is in front", () => {
    const figure = king();
    const { material } = pictureOf(figure);
    const plain = [0, material.depthFunc];
    figure.takeFront(true);
    expect(pictureOf(figure).renderOrder).toBeGreaterThan(0);
    expect(material.depthFunc).toBe(AlwaysDepth);
    figure.takeFront(false);
    expect([pictureOf(figure).renderOrder, material.depthFunc]).toEqual(plain);
  });

  it("leaves its shadow when its picture is hidden", () => {
    const figure = king();
    figure.showPicture(false);
    expect(pictureOf(figure).visible).toBe(false);
    expect(figure.object.children.filter((o) => o.visible)).toHaveLength(1);
  });
});

describe("a figure that is led", () => {
  const viewer = new Vector3(0, 1.5, -3);
  const head: Pose = { position: [0, HEAD_M, 0], rotation: [0, 0, 0, 1] };
  const shadowY = (figure: TheaterFigure): number => {
    const shadow = figure.object.children.find((o) => o.name !== "picture")!;
    figure.object.updateMatrixWorld(true);
    return shadow.getWorldPosition(new Vector3()).y;
  };
  const inAir = { groundY: 0.45, squash: 0, doing: "flying" as const };

  // Why this test matters: lifted off its shadow by its head, as others are,
  // it would fly the higher the larger it is made.
  it.each([1, 0.4, 2.5])(
    "has its feet where they are and its shadow on the ground, %d times as large",
    (size) => {
      const figure = king();
      const placed = { feet: [1, 0.8, 2] as Pose["position"], head, size };
      figure.update({ ...placed, led: inAir }, 0, "idle", viewer);
      expect(figure.object.position.toArray()).toEqual([1, 0.8, 2]);
      expect(pictureOf(figure).position.y).toBe(0);
      expect(shadowY(figure)).toBeCloseTo(0.45 + 0.006 * size, 9);
      // One that climbs has it at its feet, and so has one that is not led.
      const climbs = { ...inAir, groundY: 0.9 };
      figure.update({ ...placed, led: climbs }, 0, "idle", viewer);
      expect(shadowY(figure)).toBeCloseTo(0.8 + 0.006 * size, 9);
      figure.update(placed, 0, "idle", viewer);
      expect(shadowY(figure)).toBeCloseTo(0.8 + 0.006 * size, 9);
    },
  );

  it("is lower in a duck, and so is the pale one", () => {
    const placed = { feet: [0, 0, 0] as Pose["position"], head };
    const duck = { groundY: 0, squash: 1, doing: "ducked" as const };
    const figure = king();
    figure.update(placed, 0, "idle", viewer);
    const { high } = boundsOf(figure);
    figure.jump();
    figure.update({ ...placed, led: duck }, 0, "idle", viewer);
    const ducked = boundsOf(figure).high;
    expect(ducked).toBeLessThan(0.75 * high);
    const pale = figure.ghost();
    pale.stand({ ...placed, led: duck }, viewer);
    expect(boundsOf(pale as unknown as TheaterFigure).high).toBeCloseTo(
      ducked,
      6,
    );
  });
});

/** One picture and no other, as a single photo gives. */
function drawing(): TheaterFigure {
  const { pictures, layout } = paintKingSheet();
  return createTheaterFigure(
    { pictures: { idle: pictures.idle }, layout },
    { sizeM: SIZE_M, headM: HEAD_M },
  );
}

describe("a figure without mouths", () => {
  it("has a front and a back, and speaks with its head", () => {
    const figure = drawing();
    const maps = (["idle", "talk-a", "talk-b"] as const).map((mouth) => {
      show(figure, { mouth });
      return pictureOf(figure).material.map;
    });
    expect(new Set(maps).size).toBe(1);
    expect(shown.size).toBe(2);
    const silent = boundsOf(figure);
    show(figure, { mouth: "talk-a", talk: LOUDEST });
    const loud = boundsOf(figure);
    expect(loud.high).toBeGreaterThan(silent.high + 0.05);
    // Its head, a third of it, leans as well: one upper corner rises.
    expect(loud.high).toBeLessThan(silent.high * 1.07);
    expect(loud.low).toBeCloseTo(silent.low, 2);
  });

  // Why this test matters: a figure that opens its mouth and stretches as
  // well does twice what the voice does once.
  it("is the only one that stretches", () => {
    const figure = king();
    show(figure);
    const silent = boundsOf(figure);
    show(figure, { mouth: "talk-a", talk: LOUDEST });
    expect(boundsOf(figure)).toEqual(silent);
  });
});

// Why this test matters: a figure is made anew when its picture or its size
// is changed. What stays behind stays on the graphics chip of the phone until
// the page ends.
describe("a figure that is not needed any more", () => {
  it.each([
    ["with mouths", king, 4],
    ["without", drawing, 2],
  ])("%s lets go of each picture and shape once", (_, make, pictures) => {
    const figure = make();
    const gone = vi.fn();
    const own: { addEventListener(type: "dispose", f: () => void): void }[] = [
      ...shown.keys(),
    ];
    expect(own).toHaveLength(pictures);
    figure.object.traverse((o) => {
      const { geometry, material } = o as Mesh;
      if (geometry) own.push(geometry, material as MeshBasicMaterial);
    });
    own.forEach((one) => one.addEventListener("dispose", gone));
    figure.dispose();
    expect(gone).toHaveBeenCalledTimes(own.length);
  });

  it("keeps its pictures when only a ghost of it goes", () => {
    const figure = king();
    const gone = vi.fn();
    for (const map of shown.keys()) map.addEventListener("dispose", gone);
    figure.ghost().dispose();
    expect(gone).not.toHaveBeenCalled();
  });
});

describe("the pale figure of another moment", () => {
  // Why this test matters: it shares the pictures of the figure. If it shared
  // more, one of the two would stand and look as the other does.
  it("stands by itself, without a shadow and without a new picture", () => {
    const figure = king();
    show(figure, { feet: [1, 0, 0] });
    const made = shown.size;
    const pale = figure.ghost();
    const head: Pose = { position: [0, HEAD_M, 0], rotation: [0, 1, 0, 0] };
    pale.stand({ feet: [2, 0.4, 1], size: 1.5, head }, new Vector3(2, 1.5, -3));
    expect(pale.object.position.toArray()).toEqual([2, 0.4, 1]);
    expect(pale.object.scale.x).toBe(1.5);
    expect(figure.object.position.x).toBe(1);
    expect(shown.size).toBe(made);
    const own = pictureOf(figure);
    const other = pale.object.getObjectByName("picture") as typeof own;
    expect(pale.object.children).toHaveLength(1);
    expect(other.geometry).not.toBe(own.geometry);
    expect(other.material.opacity).toBeLessThan(0.5);
    // What is cut away is cut away from the pale picture as well.
    expect(other.material.alphaTest).toBeLessThan(other.material.opacity);
    expect(own.material.opacity).toBe(1);
  });
});
