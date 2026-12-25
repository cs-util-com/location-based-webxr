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
import type { Mouth } from "./voice-loudness";
import { paintKingSheet } from "./king-sheet";
import { createTheaterFigure, type TheaterFigure } from "./theater-figure";

vi.mock("../character-canvas");
/** Which canvas a texture shows. */
const shown = new Map<Texture, HTMLCanvasElement>();
vi.mock("../world-part", () => ({
  canvasTexture: (canvas: HTMLCanvasElement) => {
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
  }: {
    yaw?: number;
    mouth?: Mouth;
    feet?: Pose["position"];
    viewer?: Vector3;
    dt?: number;
    headY?: number;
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
