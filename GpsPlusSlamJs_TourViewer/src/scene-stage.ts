/**
 * What a story shows in AR at its station: a character
 * (a PNG figure such as the castle's knight) standing at his place in the
 * station, at his pose in the session's GPS-world NUE. On the scene root,
 * or, given an anchor parent (the AR world group), in a pose-free wrapper
 * that shares his station's deferred anchor (`anchor-root.ts`,
 * `stationAnchorKey`): he holds his place in view and lands with his
 * station's content in the same pass. A model in a story is not the
 * stage's: it stands placed in the world through its row once reached.
 *
 * One thing at a time: a new figure replaces the previous one, and
 * `clear` removes it (the story ended or was stopped). A decode that lands
 * after the stage moved on is disposed, never shown. A station with no
 * position yet does not fail the show: what was decoded waits for it, and
 * the show's `onWaiting` says so (the guide holds the pose back until the
 * alignment has a heading, which can take a walk).
 *
 * The figure follows its station's presence (visitor plan 2026-10-18-2349,
 * "the figure fades, the audio plays on"): `follow` is told each tick
 * which stations' content shows; a figure whose station stops showing fades
 * out and leaves the scene, kept decoded, and fades back in when the
 * visitor steps back. One decoded while its station is not shown waits off
 * the scene. The story panel and its sound are not the stage's: they play
 * on (`scene-view.ts`).
 *
 * The character's size and placement are the K4 build agent's choice, not
 * the owner's (the plan leaves them open; revised by K4 review R6): 1.7 m
 * tall, its feet at the station's altitude plus his pose's height.
 *
 * A character in one of his views (`bubble`, `speak`, `two-stations`,
 * `portrait`, `popup`; tour format 4.2) stands as a character LOOK
 * (`character-look.ts`): a die-cut figure that turns itself, with its
 * bubble, name tag, ring or pop-up stage, updated every rendered frame
 * against the viewer's camera while it shows. Its fade is the look's own
 * presence (`setSubtreeOpacity` caches material opacities the look changes
 * every frame), and its holder is never turned. It stands at the block's
 * pose in the station's frame and rests at the block's facing, which the
 * pop-up keeps; the other views face the visitor fully.
 *
 * After his step a look stays (`release`, the story ended): idle,
 * beckoning in two stations, until his station stops showing; then he
 * fades out and is let go for good, so he does not come back on a return.
 * A look still loading or not in the scene when the story ends leaves with
 * it.
 */

import { disposeObject3D } from "gps-plus-slam-app-framework/visualization/three-dispose";

import { CONTENT_FADE_MS, stepAlpha } from "./content-fade.js";
import {
  createCharacterLook,
  paintPoses,
  type CharacterBeckon,
  type CharacterLook,
  type CharacterPainters,
  type CharacterVoice,
} from "./character-look.js";
import type { FigureSource, PaintedFigure } from "./character-canvas.js";
import type { FigureMemo } from "./figure-memo.js";
import { restYawOf, type StageCharacterView } from "./character-views.js";
import { cutAtGround } from "./ground-cut.js";
import { drawInherited } from "./placement/place-scale.js";
import { anchorRoot, type AnchoredRoot } from "./anchor-root.js";
import { stationAnchorKey } from "./station-content.js";
import {
  Group,
  Quaternion,
  Vector3,
  type Camera,
  type Object3D,
  type Texture,
} from "three";

/** What a character speaks in one of the story views. */
export interface StageCharacterLook {
  readonly view: StageCharacterView;
  readonly name: string;
  /** The step's caption: the bubble's or the scroll's line. */
  readonly line: string;
  /** The line has a voice, which a tap plays; default false. */
  readonly voiced?: boolean;
  /** No card shows the line: he stands outside a story. Default false. */
  readonly noCard?: boolean;
  /** The image is his frames sheet (four poses in one row), which the look
   *  slices; default false (one pose). */
  readonly sheet?: boolean;
  /** How much larger than his own size to draw him: the scale of the
   *  folders holding him; absent: 1. */
  readonly scale?: number;
  /** Where the ground meets him, over his pose, where he was pushed into it
   *  (the block's `groundM`): what is lower is hidden. */
  readonly groundM?: number;
  /** The block's pose in the station's frame (NUE m, a quaternion [x, y,
   *  z, w]); absent: on the station's spot, facing its +Z. */
  readonly pose?: {
    readonly position: readonly [number, number, number];
    readonly rotation: readonly [number, number, number, number];
  };
}

/** A cut-out character's height (m): a standing adult. */
export const CHARACTER_HEIGHT_M = 1.7;

export interface StagePose {
  readonly positionNue: readonly [number, number, number];
  readonly rotationNue: readonly [number, number, number, number];
}

export interface SceneStageDeps {
  getScene(): Object3D | null;
  /** Where a figure stands as his station's deferred anchor instead of on
   *  the scene: the AR world group; read each time he enters. Absent or
   *  null: on the scene, as a plain child. */
  getAnchorParent?(): Object3D | null;
  /** The station's pose at the scene root, or null when it cannot be
   *  placed yet (no GPS zero, or no heading yet: the guide's
   *  `figurePoseOf`). */
  poseOf(stationId: string): StagePose | null;
  /** Decode a figure within the decode caps (`station-prefetch.ts`
   *  `decodeFigure`: its size read from its own header). */
  decodeTexture(blob: Blob): Promise<Texture | null>;
  /** The page clock (ms) for the figure's fade; default `Date.now`. */
  now?(): number;
  /** The fade's length (ms); default `CONTENT_FADE_MS`, as the station's
   *  own content. */
  readonly fadeMs?: number;
  /** Register a per-rendered-frame callback (the AR frame loop) while a
   *  fade runs; returns its unregister. Absent: the fade advances on
   *  `follow` calls only. */
  registerFrame?(fn: () => void): () => void;
  /** The viewer's camera, which a character look turns and opens to;
   *  absent or null: the look stands still until it has one. */
  getCamera?(): Camera | null;
  /** Where a character at this station beckons (the next station, as an
   *  NUE offset from his own pose, and its title), or null for none. */
  beckonOf?(stationId: string): CharacterBeckon | null;
  /** The look's painters (tests run without a canvas); default the
   *  canvas ones. */
  readonly lookPainters?: CharacterPainters;
  /** What was painted before, shared between stages; absent: every figure
   *  paints. */
  readonly figures?: FigureMemo;
}

export interface SceneStage {
  /** Settles once the figure stands (or the stage moved on). `onWaiting`
   *  is called once if, decoded, it waits for the station's pose. The
   *  figure stands as `look`, his view's character look. */
  showCharacter(
    stationId: string,
    image: Blob,
    onWaiting: (() => void) | undefined,
    look: StageCharacterLook,
  ): Promise<void>;
  /** The step's voice: a look's ring, footer and beckon follow it. Kept
   *  across a figure's replacement (the voice may start first). It
   *  reaches a released look too: a tap on him after his story plays his
   *  voice again (a new story clears the stage first). `durationMs`: the
   *  voice's length, when known (`CharacterLook.setVoice`). */
  setVoice(voice: CharacterVoice, durationMs?: number): void;
  clear(): void;
  /** The story ended: a standing character look stays, heard, until its
   *  station stops showing, then goes for good; anything else is cleared
   *  as by `clear`. */
  release(): void;
  /** The standing look's visible parts, for the visitor's tap
   *  (`CharacterLook.tapTargets`); none while no look stands in the
   *  scene. */
  characterTapTargets(): Object3D[];
  /** A tap on the bubble view's look: its bubble shuts, or opens again. */
  toggleBubble(): void;
  /** The visitor moved (NUE): a figure that waits for its station's
   *  position stands once it has one. A look turns itself, against the
   *  camera, every frame. */
  faceVisitor(visitorNue: readonly [number, number, number]): void;
  /** Which stations' content shows now (the present one, or all): the
   *  figure fades in or out with its station. Every tick. */
  follow(isShown: (stationId: string) => boolean): void;
}

export function createSceneStage(deps: SceneStageDeps): SceneStage {
  const now = (): number => deps.now?.() ?? Date.now();
  const fadeMs = deps.fadeMs ?? CONTENT_FADE_MS;
  /** The scene it was added to, kept: the e2e scene root is a stub that
   *  sets no `parent`. `inScene` and `alpha`: the presence fade. */
  let shown: Shown | null = null;
  interface Shown {
    root: Object3D;
    scene: Object3D;
    /** Its wrapper while it stands as its station's anchor. */
    anchored: AnchoredRoot | null;
    stationId: string;
    inScene: boolean;
    alpha: number;
    target: number;
    lastMs: number;
    look: CharacterLook;
    /** The look's offset from the station's own position (NUE m), which
     *  its beckon starts from. */
    offset: Vector3;
    /** Released (`release`): it goes for good once faded out. */
    released: boolean;
  }
  /** Which stations' content shows (`follow`); everything until told. */
  let isShown: (stationId: string) => boolean = () => true;
  let unregisterFrame: (() => void) | null = null;
  /** The look's per-frame update, registered while a look stands. */
  let unregisterLook: (() => void) | null = null;
  let voice: CharacterVoice = "idle";
  let voiceMs: number | undefined;
  let token = 0;
  /** Decoded and waiting for the station's position (no GPS zero yet, or
   *  no heading yet): mounted on
   *  the next visitor update that has one (K4 review R8: it used to fail
   *  for good, and the story said "could not be loaded"). */
  let waiting: {
    mine: number;
    stationId: string;
    look: CharacterLook;
    lookPose: StageCharacterLook["pose"];
    settle: () => void;
  } | null = null;

  function clear(): void {
    token += 1;
    if (waiting !== null) {
      waiting.look.dispose();
      disposeObject3D(waiting.look.root);
      waiting.settle();
      waiting = null;
    }
    if (shown === null) return;
    if (shown.inScene) leave(shown);
    shown.look.dispose();
    disposeObject3D(shown.root);
    shown = null;
    stopFrames();
    unregisterLook?.();
    unregisterLook = null;
  }

  /** Into the scene: in a wrapper of his station's anchor under the
   *  anchor parent, else (or when it refuses) on the scene. */
  function enter(s: Shown): void {
    const parent = deps.getAnchorParent?.() ?? null;
    if (parent !== null) {
      const wrapper = new Group();
      wrapper.name = `station-stage-anchor:${s.stationId}`;
      wrapper.add(s.root);
      // Placed in view (a code lock, a window), the look turns and opens
      // against his new place in that frame: the page's tick saw the old.
      s.anchored = anchorRoot(
        parent,
        stationAnchorKey(s.stationId),
        wrapper,
        tickLook,
      );
      if (s.anchored !== null) return;
    }
    s.scene.add(s.root);
  }

  function leave(s: Shown): void {
    if (s.anchored === null) {
      s.scene.remove(s.root);
      return;
    }
    s.anchored.release();
    s.anchored = null;
  }

  function stopFrames(): void {
    unregisterFrame?.();
    unregisterFrame = null;
  }

  /** The look's frame: it turns, opens and beckons against the camera. */
  function tickLook(): void {
    if (shown === null || !shown.inScene) return;
    const camera = deps.getCamera?.() ?? null;
    if (camera === null) return;
    shown.look.setBeckon(beckonFrom(shown.stationId, shown.offset));
    shown.look.update({ nowMs: now(), camera });
  }

  /** The station's beckon, from the look's own place (it may stand off
   *  the station's position). */
  function beckonFrom(
    stationId: string,
    offset: Vector3,
  ): CharacterBeckon | null {
    const b = deps.beckonOf?.(stationId) ?? null;
    if (b === null) return null;
    return { dx: b.dx - offset.x, dz: b.dz - offset.z, title: b.title };
  }

  /** Keep the look's frame registered (a session's end clears the
   *  registry; registering is idempotent per function). Without a frame
   *  loop the look follows the page's ticks. */
  function keepLookTicking(): void {
    if (shown === null) return;
    if (deps.registerFrame === undefined) tickLook();
    else unregisterLook = deps.registerFrame(tickLook);
  }

  /** Fade the figure towards its station's presence; it leaves the scene
   *  once faded out and comes back (from 0) when its station shows again. */
  function advance(): void {
    if (shown === null) return;
    const t = now();
    const target = isShown(shown.stationId) ? 1 : 0;
    if (target !== shown.target) {
      shown.target = target;
      shown.lastMs = t;
    }
    if (target === 1 && !shown.inScene) {
      enter(shown);
      shown.inScene = true;
    }
    const before = shown.alpha;
    shown.alpha = stepAlpha(shown.alpha, target, t - shown.lastMs, fadeMs);
    shown.lastMs = t;
    // The page follows on every tick: a settled figure writes no material.
    if (shown.alpha !== before) shown.look.setPresence(shown.alpha);
    if (target === 0 && shown.alpha <= 0 && shown.inScene) {
      if (shown.released) {
        clear();
        return;
      }
      leave(shown);
      shown.inScene = false;
    }
    if (shown.alpha === target) {
      stopFrames();
    } else if (deps.registerFrame !== undefined) {
      // Idempotent per function: a session's end clears the registry, and
      // the next fade registers again.
      unregisterFrame = deps.registerFrame(advance);
    }
  }

  /** Mount `look` at the station, unless the stage moved on meanwhile;
   *  settles once it is mounted (or dropped). */
  function mount(
    mine: number,
    stationId: string,
    look: CharacterLook,
    onWaiting: (() => void) | undefined,
    lookPose: StageCharacterLook["pose"],
  ): Promise<void> {
    if (mine !== token) {
      look.dispose();
      disposeObject3D(look.root);
      return Promise.resolve();
    }
    if (tryMount(stationId, look, lookPose)) return Promise.resolve();
    return new Promise((settle) => {
      waiting = { mine, stationId, look, lookPose, settle };
      onWaiting?.();
    });
  }

  /** Mount now if the scene and the station's pose exist. */
  function tryMount(
    stationId: string,
    look: CharacterLook,
    lookPose: StageCharacterLook["pose"],
  ): boolean {
    const scene = deps.getScene();
    const pose = deps.poseOf(stationId);
    if (scene === null || pose === null) return false;
    const holder = new Group();
    holder.name = `station-stage:${stationId}`;
    holder.position.set(...pose.positionNue);
    // A look stands at its block's pose in the station's frame, its
    // holder never turned (the look turns itself from its rest facing).
    const offset = new Vector3();
    const stationQ = new Quaternion(...pose.rotationNue).normalize();
    if (lookPose !== undefined && lookPose.position.every(Number.isFinite)) {
      offset.set(...lookPose.position).applyQuaternion(stationQ);
    }
    holder.position.add(offset);
    // He rests at the block's facing in the scene: the station's
    // rotation, then the block's own.
    const blockQ = new Quaternion(
      ...(lookPose?.rotation ?? [0, 0, 0, 1]),
    ).normalize();
    look.setRestYaw(restYawOf(stationQ.multiply(blockQ).toArray()));
    holder.add(look.root);
    // At once where its station shows (the story's start); off the scene,
    // faded out, where it does not.
    const visible = isShown(stationId);
    if (!visible) look.setPresence(0);
    look.setVoice(voice, voiceMs);
    shown = {
      root: holder,
      scene,
      anchored: null,
      stationId,
      inScene: visible,
      alpha: visible ? 1 : 0,
      target: visible ? 1 : 0,
      lastMs: now(),
      look,
      offset,
      released: false,
    };
    if (visible) enter(shown);
    // The first frame snaps: the look opens where it stands, no ease-in.
    const camera = deps.getCamera?.() ?? null;
    if (camera !== null) {
      look.setBeckon(beckonFrom(stationId, offset));
      look.update({ nowMs: now(), camera, snap: true });
    }
    keepLookTicking();
    return true;
  }

  /** A visitor update: mount what waits for its position, if it has one. */
  function retryWaiting(): void {
    if (waiting === null || waiting.mine !== token) return;
    const w = waiting;
    if (!tryMount(w.stationId, w.look, w.lookPose)) return;
    waiting = null;
    w.settle();
  }

  /** His die-cut poses: painted before, else decoded and painted now, which
   *  a figure of the same file decoding meanwhile saves. Null: the stage
   *  moved on. */
  async function posesOf(
    image: Blob,
    sheet: boolean,
    mine: number,
  ): Promise<readonly PaintedFigure[] | null> {
    const known = deps.figures?.get(image, sheet) ?? null;
    if (known !== null) return known;
    const texture = await deps.decodeTexture(image);
    if (texture === null) throw new Error("the figure did not decode");
    const meanwhile = deps.figures?.get(image, sheet) ?? null;
    if (mine !== token || meanwhile !== null) {
      texture.dispose();
      return mine === token ? meanwhile : null;
    }
    const poses = paintPoses(
      texture.image as FigureSource,
      sheet,
      deps.lookPainters,
      // The decoder leaves a bitmap flipped for WebGL; a canvas keeps it.
      !texture.flipY,
    );
    texture.dispose();
    deps.figures?.set(image, sheet, poses);
    return poses;
  }

  return {
    async showCharacter(stationId, image, onWaiting, lookSpec) {
      clear();
      const mine = token;
      const poses = await posesOf(image, lookSpec.sheet === true, mine);
      if (poses === null) return;
      const look = createCharacterLook({
        view: lookSpec.view,
        name: lookSpec.name,
        line: lookSpec.line,
        poses,
        heightM: CHARACTER_HEIGHT_M,
        voiced: lookSpec.voiced === true,
        noCard: lookSpec.noCard === true,
        ...(deps.lookPainters === undefined
          ? {}
          : { painters: deps.lookPainters }),
      });
      look.root.name = "station-character";
      drawInherited(look.root, lookSpec.scale ?? 1);
      cutAtGround(look.root, lookSpec.groundM ?? null, "hidden");
      await mount(mine, stationId, look, onWaiting, lookSpec.pose);
    },
    clear,
    release() {
      if (waiting !== null || shown === null || !shown.inScene) {
        clear();
        return;
      }
      // A late decode of this story lands on nothing; the look keeps its
      // frames and its presence fade, heard.
      token += 1;
      voice = "idle";
      voiceMs = undefined;
      shown.released = true;
      shown.look.setVoice("spoken");
    },
    characterTapTargets() {
      if (shown === null || !shown.inScene) return [];
      return shown.look.tapTargets();
    },
    toggleBubble() {
      shown?.look.toggleBubble();
    },
    setVoice(next, durationMs) {
      voice = next;
      voiceMs = durationMs;
      shown?.look.setVoice(next, durationMs);
    },
    faceVisitor() {
      retryWaiting();
    },
    follow(next) {
      isShown = next;
      advance();
      keepLookTicking();
    },
  };
}
