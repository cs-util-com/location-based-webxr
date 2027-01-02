/**
 * What is seen: the theater's own figures on a simple stage, and the camera
 * before it.
 *
 * Sidecar: `try-out-stage.ts.md`.
 */

import {
  CircleGeometry,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import { createIdle, idleFrom } from "../../theater/idle-motion";
import type { PlacedFigure } from "../../theater/figure-place";
import type { HeadOffset } from "../../theater/quiet-stretches";
import type { StageColours } from "../../theater/stage-colours";
import { createStageShow } from "../../theater/stage-show";
import {
  createTheaterFigure,
  type TheaterFigure,
} from "../../theater/theater-figure";
import { mouthOf } from "../../theater/voice-loudness";
import {
  makeActedFigure,
  type ActedFigure,
  type ActedSheet,
  type ActedWay,
} from "./acted-figure";
import { placeCamera, type CameraWay, type Extent } from "./framing";
import { LIMITS, type FigurePart, type HeadAngles } from "./head-angles";
import type { Performer } from "../../theater/library-sheet";
import { madeUpVoice, PLAY_SPOTS, type Role } from "./small-play";

const FOV_DEG = 30;
const LOOK_DOWN = 0.12;
const SPOT = { radius: 0.5, liftM: 0.002 } as const;

/** Someone to be shown in a frame. */
export interface Shown {
  readonly id: string;
  readonly role: Role;
  /** Times the height of a person; 1 unless given. */
  readonly part?: number;
}

interface ActedNow {
  readonly playS: number;
  readonly isSeen: boolean;
}

export interface TryOutStage {
  /** Lets somebody be shown under `id`. Takes a moment. */
  add(id: string, performer: Performer): void;
  has(id: string): boolean;
  /** Begins to make the one with a skeleton for somebody who was added. */
  act(
    id: string,
    sheet: ActedSheet,
    way: Omit<ActedWay, "sizeM"> & Required<Pick<Shown, "part">>,
  ): void;
  /** Goes on with it for about `ms`; whether all that were begun are made. */
  work(ms: number): boolean;
  /** One figure alone, seen from the front. */
  showOne(one: Shown, dt: number, second: number): void;
  /** Several on the stage, seen from `way`. `acted`: at which second of the
   *  play, and whether those are seen whose skeleton is made. */
  showPlay(
    all: readonly Shown[],
    dt: number,
    second: number,
    way: CameraWay,
    acted?: ActedNow,
  ): void;
  /** The next frame is another moment. */
  jump(): void;
  /** What of the one figure is at the height `clientY` of the screen. */
  partAt(clientY: number): FigurePart;
  /** How tall it is on the screen, px. */
  spanPx(): number;
}

const NO_OFFSET: HeadOffset = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };

/** Somebody who only stands there with the head at `angles`. */
export const standing = (angles: HeadAngles, isSpeaking: boolean): Role => ({
  ...{ x: 0, z: 0, isSpeaking },
  offset: { ...NO_OFFSET, ...angles },
});

/** The picture of a figure at `placed`, seen from the front. */
function placedIn(
  { size, scale }: Performer,
  part: number,
  role: Role,
  breath: HeadOffset,
): PlacedFigure {
  const times = scale * part;
  const { offset } = role;
  return idleFrom(
    {
      feet: [role.x, 0, role.z],
      // A phone at rest looks along -z: half a turn, and it faces the front.
      head: { position: [0, size.headM, 0], rotation: [0, 1, 0, 0] },
      size: times,
    },
    {
      ...offset,
      // The play is in metres of the stage, the figure in those of its own.
      y: offset.y / times + breath.y,
      pitch: offset.pitch + breath.pitch,
    },
  );
}

/** The largest tilts of the small play. */
const IN_PLAY = { pitch: 0.36, roll: 0.36 } as const;

type Reach = Pick<Extent, "tallM" | "halfWideM">;

/** How far a figure's picture reaches in every pose that is asked of it here,
 *  in metres of the stage: read from the bent picture itself, since a hat, an
 *  arm and a tail reach further than any size says. */
function reachOf(
  figure: TheaterFigure,
  performer: Performer,
  most: Pick<HeadAngles, "pitch" | "roll">,
): Reach {
  const viewer = new Vector3(0, 1, 5);
  const picture = figure.object.getObjectByName("picture") as Mesh;
  const corners = picture.geometry.getAttribute("position");
  let [tall, wide] = [0, 0];
  for (const yaw of [0, 1, -1, Math.PI]) {
    for (const pitch of [0, most.pitch, -most.pitch]) {
      for (const roll of [0, most.roll, -most.roll]) {
        const role = standing({ yaw, pitch, roll }, false);
        figure.jump();
        figure.update(
          placedIn(performer, 1, role, NO_OFFSET),
          0,
          "idle",
          viewer,
        );
        for (let i = 0; i < corners.count; i++) {
          tall = Math.max(tall, corners.getY(i));
          wide = Math.max(wide, Math.abs(corners.getX(i)));
        }
      }
    }
  }
  figure.jump();
  return { tallM: tall * performer.scale, halfWideM: wide * performer.scale };
}

export function createTryOutStage(
  canvas: HTMLCanvasElement,
  colours: Pick<StageColours, "stage" | "mark"> & { readonly spot: string },
): TryOutStage {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV_DEG, 1, 0.05, 60);

  const performers = new Map<string, Performer>();
  const figures = new Map<string, TheaterFigure>();
  const acted = new Map<string, ActedFigure>();
  const making = new Map<string, Generator<undefined, ActedFigure>>();
  const reaches = new Map<string, Record<"alone" | "inPlay", Reach>>();
  const show = createStageShow((id) => figures.get(id)!, colours);
  const spot = new Mesh(
    new CircleGeometry(SPOT.radius, 48).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({
      ...{ color: colours.spot, transparent: true, opacity: 0.5 },
      depthWrite: false,
    }),
  );
  spot.position.y = SPOT.liftM;
  scene.add(spot, show.object);

  function fit(): void {
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    if (w === 0 || h === 0) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(fit).observe(canvas);
  fit();

  function draw(
    all: readonly Shown[],
    dt: number,
    second: number,
    extent: Extent,
    way: CameraWay,
    now?: ActedNow,
  ): void {
    placeCamera(camera, extent, way);
    const shown = all.map(({ id, role, part = 1 }) => {
      const performer = performers.get(id)!;
      const breath = createIdle([], performer.size.headM)(second);
      return {
        ...{ actorId: id, libraryId: id, isYou: false },
        placed: placedIn(performer, part, role, breath),
        mouth: mouthOf(role.isSpeaking ? madeUpVoice(second) : 0),
      };
    });
    show.frame(shown, dt, camera.position);
    for (const { object } of acted.values()) object.visible = false;
    // Both go on every frame, so that one takes over where the other is.
    for (const { actorId, placed, mouth } of now ? shown : []) {
      const figure = acted.get(actorId);
      figure?.update(placed, dt, mouth, camera.position, now!.playS);
      if (figure === undefined || !now!.isSeen) continue;
      figure.object.visible = true;
      // Its shadow stays.
      figures.get(actorId)!.showPicture(false);
    }
    renderer.render(scene, camera);
  }

  let alone: string | null = null;
  /** The screen's y of a height above the one figure's feet. */
  function yOf(heightM: number): number {
    const at = new Vector3(0, heightM, 0).project(camera);
    const { top, height } = canvas.getBoundingClientRect();
    return top + ((1 - at.y) / 2) * height;
  }
  const own = (part: number): number => {
    const performer = performers.get(alone ?? "");
    return performer ? part * performer.size.sizeM * performer.scale : 0;
  };

  return {
    add(id, performer) {
      const figure = createTheaterFigure(performer.sheet, performer.size);
      performers.set(id, performer);
      figures.set(id, figure);
      reaches.set(id, {
        alone: reachOf(figure, performer, LIMITS),
        inPlay: reachOf(figure, performer, IN_PLAY),
      });
    },
    has: (id) => figures.has(id),
    act(id, sheet, { part, ...way }) {
      const { size, scale } = performers.get(id)!;
      const sizeM = size.sizeM * scale * part;
      making.set(id, makeActedFigure(sheet, size, { ...way, sizeM }));
    },
    work(ms) {
      const until = performance.now() + ms;
      for (const [id, work] of making) {
        while (performance.now() < until) {
          const { done, value } = work.next();
          if (!done) continue;
          making.delete(id);
          acted.set(id, value);
          scene.add(value.object);
          break;
        }
      }
      return making.size === 0;
    },
    showOne(one, dt, second) {
      alone = one.id;
      spot.visible = true;
      show.showEdge(false);
      const extent = { ...reaches.get(one.id)!.alone, spots: [{ x: 0, z: 0 }] };
      draw([one], dt, second, extent, { yaw: 0, pitch: LOOK_DOWN });
    },
    showPlay(all, dt, second, way, now) {
      alone = null;
      spot.visible = false;
      show.showEdge(true);
      const reach = all.map(({ id, part = 1 }) => {
        const { tallM, halfWideM } = reaches.get(id)!.inPlay;
        return { tallM: part * tallM, halfWideM: part * halfWideM };
      });
      const extent = {
        tallM: Math.max(...reach.map((r) => r.tallM)),
        halfWideM: Math.max(...reach.map((r) => r.halfWideM)),
        spots: PLAY_SPOTS,
      };
      draw(all, dt, second, extent, way, now);
    },
    jump() {
      show.jump();
      for (const figure of acted.values()) figure.jump();
    },
    partAt(clientY) {
      const neck = performers.get(alone ?? "")?.sheet.layout.neck ?? 0;
      return clientY < yOf(own(1 - neck)) ? "head" : "body";
    },
    spanPx: () => Math.max(1, yOf(0) - yOf(own(1))),
  };
}
