import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { TOWN_PLAN, createTownPlan, type TownPlanView } from "./town-plan.js";

interface Drawn {
  readonly into: unknown;
  readonly meshes: THREE.Mesh[];
  readonly shadows: boolean;
  readonly matrices: number[][];
}

/** A renderer that notes what is drawn into what, without a GPU. */
function recorder(extensions = ["EXT_color_buffer_float"]) {
  const drawn: Drawn[] = [];
  const state = {
    target: "the canvas" as unknown,
    colour: new THREE.Color(0x123456),
    alpha: 0.5,
    fails: false,
  };
  const renderer = {
    domElement: new EventTarget(),
    autoClear: false,
    shadowMap: { autoUpdate: true, needsUpdate: true },
    extensions: { has: (name: string) => extensions.includes(name) },
    getRenderTarget: () => state.target,
    setRenderTarget: (to: unknown) => {
      state.target = to;
    },
    getClearColor: (into: THREE.Color) => into.copy(state.colour),
    getClearAlpha: () => state.alpha,
    setClearColor: (colour: THREE.Color, alpha: number) => {
      state.colour = colour.clone();
      state.alpha = alpha;
    },
    render: (scene: THREE.Scene) => {
      if (state.fails) throw new Error("lost");
      const meshes = scene.children as THREE.Mesh[];
      drawn.push({
        into: state.target,
        meshes: [...meshes],
        shadows:
          renderer.shadowMap.autoUpdate || renderer.shadowMap.needsUpdate,
        matrices: meshes.map((m) => m.matrix.elements.slice(12, 15)),
      });
    },
  };
  return { renderer, drawn, state };
}

function house(x = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(10, 12, 10),
    new THREE.MeshStandardMaterial(),
  );
  mesh.position.set(x, 6, 0);
  return mesh;
}

function town(rec: ReturnType<typeof recorder>, buildings = [house()]) {
  return {
    renderer: rec.renderer as unknown as THREE.WebGLRenderer,
    target: new THREE.Vector3(3.2, 41.4, -7.6),
    ground: new THREE.Mesh(new THREE.PlaneGeometry(10, 10)),
    buildings,
  } satisfies TownPlanView;
}

describe("town plan", () => {
  // WHY: the order carries the picture: heights first, then the shares read
  // from them, and the target a surface reads holds the finished one.
  it("draws heights, shares and the softened picture, and hands it out", () => {
    const rec = recorder();
    const plan = createTownPlan();
    const view = town(rec, [house(20), house(40)]);
    expect(plan.follow(view)).toBe(true);
    expect(rec.drawn).toHaveLength(3);
    const [heights, shares, soft] = rec.drawn;
    expect(heights!.meshes.map((m) => m.geometry)).toEqual([
      view.ground.geometry,
      ...view.buildings.map((b) => b.geometry),
    ]);
    expect(heights!.matrices[1]).toEqual([20, 6, 0]);
    expect(shares!.into).not.toBe(heights!.into);
    expect(soft!.into).toBe(heights!.into);
    expect(plan.picture.value).toBe(
      (soft!.into as THREE.WebGLRenderTarget).texture,
    );
    expect(plan.square.value.toArray()).toEqual([3, -8, TOWN_PLAN.halfM, 41]);
  });

  // WHY: this is what makes it cheap: a view at rest, or one panning a
  // street, must draw nothing at all.
  it("draws again only for other houses or a view that has moved on", () => {
    const rec = recorder();
    const plan = createTownPlan();
    const view = town(rec);
    plan.follow(view);
    expect(plan.follow(view)).toBe(false);
    view.target.x += TOWN_PLAN.moveM - 1;
    expect(plan.follow(view)).toBe(false);
    view.target.x += 2;
    expect(plan.follow(view)).toBe(true);
    expect(
      plan.follow({ ...view, buildings: [...view.buildings, house(30)] }),
    ).toBe(true);
    const [first] = view.buildings;
    first!.position.x += 5;
    expect(plan.follow({ ...view, buildings: view.buildings })).toBe(true);
  });

  // WHY: it draws in the middle of the app's frame: a target, a clear colour
  // or a due shadow map left changed would spoil that frame.
  it("leaves the renderer as it was, also when a draw throws", () => {
    for (const fails of [false, true]) {
      const rec = recorder();
      rec.state.fails = fails;
      const plan = createTownPlan();
      let thrown: unknown;
      try {
        plan.follow(town(rec));
      } catch (error) {
        thrown = error;
      }
      expect(thrown !== undefined).toBe(fails);
      expect(rec.state.target).toBe("the canvas");
      expect(rec.state.colour.getHex()).toBe(0x123456);
      expect(rec.state.alpha).toBe(0.5);
      expect(rec.renderer.autoClear).toBe(false);
      expect(rec.renderer.shadowMap).toEqual({
        autoUpdate: true,
        needsUpdate: true,
      });
      expect(rec.drawn.every((d) => !d.shadows)).toBe(true);
    }
  });

  // WHY: a renderer that cannot draw into half floats would give a picture of
  // nothing, which darkens the whole town; off is right there.
  it("stays off without houses and without half float targets", () => {
    for (const [rec, buildings] of [
      [recorder([]), [house()]],
      [recorder(), []],
    ] as const) {
      const plan = createTownPlan();
      expect(plan.follow(town(rec, [...buildings]))).toBe(false);
      expect(plan.square.value.z).toBe(0);
      expect(rec.drawn).toHaveLength(0);
    }
  });

  // WHY: a phone takes the graphics context away from a page in the
  // background. The picture comes back empty, which reads as no sky at all.
  it("draws again after the graphics context was lost", () => {
    const rec = recorder();
    const plan = createTownPlan();
    const view = town(rec);
    plan.follow(view);
    rec.renderer.domElement.dispatchEvent(new Event("webglcontextrestored"));
    expect(plan.follow(view)).toBe(true);
    expect(plan.follow(view)).toBe(false);
  });

  // WHY: a disposed texture that is still read fails silently in three.js.
  it("hands out nothing after dispose", () => {
    const plan = createTownPlan();
    plan.follow(town(recorder()));
    plan.dispose();
    expect(plan.picture.value).toBeNull();
    expect(plan.square.value.z).toBe(0);
  });
});
