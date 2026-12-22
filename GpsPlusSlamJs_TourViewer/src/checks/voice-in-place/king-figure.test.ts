/**
 * Why these tests matter: the figure tells where the voice speaks to. One
 * that faces the other way, or whose pictures all look at the viewer, shows
 * a direction the ears then contradict.
 */
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import {
  Euler,
  Mesh,
  type Object3D,
  Quaternion,
  Texture,
  Vector3,
} from "three";
import { describe, expect, it } from "vitest";
import { createKing } from "./king-figure";

const DEG = Math.PI / 180;

function phone(yaw: number, pitch = 0, roll = 0): Pose {
  const q = new Quaternion().setFromEuler(
    new Euler(pitch * DEG, yaw * DEG, roll * DEG, "YXZ"),
  );
  return { position: [2, 1.5, -3], rotation: [q.x, q.y, q.z, q.w] };
}

const picture = { texture: new Texture(), widthM: 0.5, heightM: 1 };
const sides = { front: picture, back: picture, side: picture };
const king = createKing({ head: sides, body: sides });

/** Where a part's own `axis` points in the world. */
const points = (part: Object3D, axis: [number, number, number]): Vector3 => {
  king.object.updateMatrixWorld(true);
  return new Vector3(...axis).transformDirection(part.matrixWorld);
};
const part = (name: string): Object3D => king.object.getObjectByName(name)!;
/** How far apart two directions are. */
const apart = (a: Vector3, b: [number, number, number]): number =>
  a.distanceTo(new Vector3(...b));

describe("the king", () => {
  it("speaks from where the phone was", () => {
    king.pose(phone(90));
    king.object.updateMatrixWorld(true);
    expect(part("head").getWorldPosition(new Vector3()).toArray()).toEqual([
      2, 1.5, -3,
    ]);
  });

  it("faces where the phone's camera looked", () => {
    king.pose(phone(90));
    expect(apart(points(part("head"), [0, 0, 1]), [-1, 0, 0])).toBeLessThan(
      1e-6,
    );
    expect(apart(points(part("body"), [0, 0, 1]), [-1, 0, 0])).toBeLessThan(
      1e-6,
    );
  });

  it("nods and tilts its head, on a body that stays upright", () => {
    king.pose(phone(0, -30));
    expect(
      apart(points(part("head"), [0, 0, 1]), [
        0,
        -Math.sin(30 * DEG),
        -Math.cos(30 * DEG),
      ]),
    ).toBeLessThan(1e-6);
    expect(apart(points(part("body"), [0, 1, 0]), [0, 1, 0])).toBeLessThan(
      1e-6,
    );
    // Turned left by the listener's view: the phone's top leans to its left.
    king.pose(phone(0, 0, 20));
    expect(
      apart(points(part("head"), [0, 1, 0]), [
        -Math.sin(20 * DEG),
        Math.cos(20 * DEG),
        0,
      ]),
    ).toBeLessThan(1e-6);
    expect(apart(points(part("body"), [0, 1, 0]), [0, 1, 0])).toBeLessThan(
      1e-6,
    );
  });

  // A flat card seen from its edge is a line: each part also has a card
  // that shows its profile, whose nose points to the front.
  it.each(["head", "body"])("shows its %s from every side", (name) => {
    king.pose(phone(0));
    const cards = part(name).children.filter((c) => c instanceof Mesh);
    const seen = cards.map((card) =>
      points(card, [0, 0, 1]).toArray().map(Math.round),
    );
    expect(seen).toContainEqual([0, 0, -1]);
    expect(seen.some(([x]) => Math.abs(x!) === 1)).toBe(true);
    const profile = cards.find(
      (card) => Math.abs(points(card, [0, 0, 1]).x) > 0.5,
    )!;
    // The right edge of its picture is at the front, which is -z here.
    expect(apart(points(profile, [1, 0, 0]), [0, 0, -1])).toBeLessThan(1e-6);
  });
});
