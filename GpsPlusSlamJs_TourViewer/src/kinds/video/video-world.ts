/**
 * A free video's part in the world (`screen`, `cutout`, `porthole`,
 * `window`, `standHere`): its look (`video-look.ts`) fed by a `<video>`
 * element, and the rules of `video-rules.ts` driven by the camera frame.
 * The creator's trigger starts it once (on entering, within a distance,
 * when looked at, or on a tap); leaving pauses it and coming back resumes it; a finished video
 * stays finished and a tap replays it. It starts with its sound when the
 * visitor's remembered choice, else the creator's, says so - and only
 * after the visitor has touched the page; a start the browser still
 * refuses is muted and said. While the visitor is there its card
 * (`video-card.ts`) is on the page's screen with play, the sound switch
 * (remembered for every video), the hint and, with captions, a CC switch
 * (remembered the same way) over a caption strip; a porthole's tap opens the clip large in that
 * card. A looping video plays again on the element itself. A stand-here
 * video ignores the trigger: footprints stand at its viewpoint, and its
 * projection develops from a faint ghost while the visitor stands on them
 * facing it (`stand-here.ts`), starting once developed; the card says
 * where to stand until then, and its captions wait for it. Without a
 * viewpoint it develops wherever the visitor stands. In the editor: the
 * same look, still and silent, its first frame or its poster (a
 * stand-here projection whole, its footprints undeveloped).
 *
 * @see video-world.ts.md
 */

import type { TourVideoBlock } from "gps-plus-slam-app-framework/ar/tour-kinds";
import {
  Group,
  Matrix4,
  SRGBColorSpace,
  Texture,
  Vector3,
  VideoTexture,
} from "three";

import { inheritedScaleOf } from "../../placement/place-scale.js";
import { clockText } from "../../read-along.js";
import {
  loadVisitorPrefs,
  saveVisitorPrefs,
  type PrefsStorage,
} from "../../visitor-prefs.js";
import type { WorldEnv, WorldPart } from "../../world-part.js";
import {
  STAND_HERE_PLAYS_AT,
  standHereCaptions,
  standHereDevelop,
  standHereGuide,
  standHereTarget,
} from "./stand-here.js";
import { videoCap, type CapSeat, type VideoCap } from "./video-cap.js";
import { captionAt, readCaptions } from "./video-captions.js";
import {
  videoCard,
  type VideoCaptionControls,
  type VideoCard,
} from "./video-card.js";
import {
  standHereSpot,
  VIDEO_DEFAULT_ASPECT,
  videoLook,
  type StandHereSpot,
  type VideoLook,
  type VideoWorldView,
} from "./video-look.js";
import {
  decideStartSound,
  lookDwell,
  startFires,
  VIDEO_SOUND_REFUSED_MS,
  videoCaptionsChoice,
  videoHint,
  videoReachM,
  videoSoundChoice,
  videoStartOf,
  videoStep,
  videoThere,
  withVideoCaptions,
  withVideoSound,
  type VideoAction,
  type VideoEvent,
  type VideoState,
} from "./video-rules.js";

/** What the part uses of a `<video>` element. */
export interface ClipPlayer {
  src: string;
  muted: boolean;
  loop: boolean;
  currentTime: number;
  readonly paused: boolean;
  readonly duration: number;
  readonly videoWidth: number;
  readonly videoHeight: number;
  play(): Promise<void>;
  pause(): void;
  load(): void;
  removeAttribute(name: string): void;
  addEventListener(type: string, listener: () => void): void;
}

/** What the part needs of the page; the defaults are the browser's. */
export interface VideoDeps {
  /** A muted, inline player; null on a page with none (Node). */
  makePlayer(): ClipPlayer | null;
  /** The player's frames as a texture. */
  clipTexture(player: ClipPlayer): Texture;
  /** The poster file as a texture; null when it cannot be read. */
  posterTexture(blob: Blob): Promise<Texture | null>;
  url(blob: Blob): string;
  revoke(url: string): void;
  /** Whether the visitor has touched the page (sound may play). */
  activated(): boolean;
  /** Where the visitor's choices are kept; none: for the visit only. */
  storage(): PrefsStorage | undefined;
  /** The player as a page element, for a porthole's card; null: none. */
  element(player: ClipPlayer): HTMLElement | null;
  /** The play cap every free video of the page shares (`video-cap.ts`). */
  readonly cap: VideoCap;
}

/**
 * The page's one play cap. A module value, not store state: it counts
 * the page's playing `<video>` elements, a resource like the elements
 * themselves, and a phone's decoders are the page's, whichever station
 * a video stands in.
 */
const PAGE_CAP = videoCap();

/** The browser's: a `<video>`, its frames, `createImageBitmap`, object
 *  URLs, `navigator.userActivation` and `localStorage`. */
function browserVideoDeps(): VideoDeps {
  const g = globalThis as {
    document?: Document;
    navigator?: { userActivation?: { hasBeenActive?: boolean } };
    createImageBitmap?: typeof createImageBitmap;
    localStorage?: Storage;
  };
  return {
    makePlayer() {
      const video = g.document?.createElement("video");
      if (video === undefined) return null;
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      video.className = "video-card-clip";
      return video;
    },
    clipTexture(player) {
      const texture = new VideoTexture(player as HTMLVideoElement);
      texture.colorSpace = SRGBColorSpace;
      return texture;
    },
    async posterTexture(blob) {
      if (g.createImageBitmap === undefined) return null;
      try {
        const bitmap = await g.createImageBitmap(blob, {
          imageOrientation: "flipY",
        });
        const texture = new Texture(bitmap);
        texture.flipY = false;
        texture.colorSpace = SRGBColorSpace;
        texture.needsUpdate = true;
        return texture;
      } catch {
        return null;
      }
    },
    url: (blob) => URL.createObjectURL(blob),
    revoke: (url) => {
      URL.revokeObjectURL(url);
    },
    activated: () => g.navigator?.userActivation?.hasBeenActive === true,
    storage() {
      try {
        return g.localStorage;
      } catch {
        return undefined;
      }
    },
    element: (player) =>
      typeof HTMLElement !== "undefined" && player instanceof HTMLElement
        ? player
        : null,
    cap: PAGE_CAP,
  };
}

const WORLD_VIEWS: ReadonlySet<string> = new Set([
  "screen",
  "cutout",
  "porthole",
  "window",
  "standHere",
]);

/** Scratch for the viewer in a part's own frame. */
const toLocal = new Matrix4();
const viewerLocal = new Vector3();

/** The note when the browser kept a wanted sound off. */
export const SOUND_REFUSED_NOTE = "The browser kept the sound off";

/** The card's line while it waits for a place under the play cap; its
 *  look stays as it is (the poster, or the frame it was paused on). */
export const VIDEO_WAITING_NOTE = "Waiting for another video to stop";

/** How long a switch's note (Sound, CC) holds the card's line (s)
 *  before the line says again what it said: long enough to read four
 *  words, short enough not to hide a guide the visitor needs. */
export const VIDEO_SWITCH_NOTE_S = 3;

/** The note when the browser refused to play it at all, even muted. */
const PLAY_REFUSED_NOTE = "The browser did not start it. Tap to play";

/**
 * `block`'s part: null in a view that stands nothing in the station (the
 * card) or with no width. Its `ready` settles once the clip's size is
 * known (or at once on a page with no player), and rejects when the clip
 * cannot be read or played.
 */
export function videoWorld(
  block: TourVideoBlock,
  env: WorldEnv,
  deps: VideoDeps = browserVideoDeps(),
): WorldPart | null {
  const widthM = block.widthM;
  if (!WORLD_VIEWS.has(block.view) || widthM === undefined) return null;
  const view = block.view as VideoWorldView;
  const play = env.mode === "play";
  const start = videoStartOf(block);
  const reachM = videoReachM(block);
  const object = new Group();
  const build = (aspect: number): VideoLook =>
    videoLook({
      view,
      widthM,
      aspect,
      stacked: block.alpha === "stacked",
      liftM: block.pose?.position[1] ?? 0,
      edit: !play,
      canvasTexture: (canvas) => env.canvasTexture(canvas),
    });
  let aspect = VIDEO_DEFAULT_ASPECT;
  let look = build(aspect);
  object.add(look.object);
  // The ground is where it is drawn: its height in the station's metres,
  // over the scale its folders draw it at in its own. Both move while a
  // folder's scale is dragged, the pose it was built with does not.
  const groundLook = (): void => {
    look.ground(
      block.groundM === undefined
        ? object.position.y / inheritedScaleOf(object)
        : -block.groundM,
    );
  };

  let gone = false;
  let player: ClipPlayer | null = null;
  let clip: Texture | null = null;
  let poster: Texture | null = null;
  let url: string | null = null;
  let hasFrame = false;
  let state: VideoState = "waiting";
  let there = false;
  let dwell = 0;
  let seconds = 0;
  let lastSeconds: number | null = null;
  let distanceM = Number.POSITIVE_INFINITY;
  /** The sound was wanted but the page was not touched yet. */
  let blocked = false;
  let soundDecided = false;
  let note: string | null = null;
  let playAskedAt: number | null = null;
  // A stand-here video's footprints, kept in the station's frame by an
  // anchor that undoes the part's own pose; how far it has developed.
  const standHere = view === "standHere";
  const viewpoint = standHere ? block.viewpoint : undefined;
  let develop = 0;
  /** Started from the card's Play: it develops whole wherever the
   *  visitor stands, until he leaves. */
  let cardPlayed = false;
  let spotM = Number.POSITIVE_INFINITY;
  let spot: StandHereSpot | null = null;
  const anchor = new Group();
  if (viewpoint !== undefined) {
    spot = standHereSpot(viewpoint, (canvas) => env.canvasTexture(canvas));
    anchor.matrixAutoUpdate = false;
    // Hidden until the first frame places it: its identity matrix
    // would draw the footprints under the video's pose.
    anchor.visible = false;
    anchor.add(spot.object);
    object.add(anchor);
  }
  // Captions, as the visitor's remembered CC choice says (on when he
  // never chose), read again whenever the card opens, so a choice made
  // on another video holds here too; none offered when the text reads
  // to no cue.
  const cues = readCaptions(block.captions).cues;
  let captionsOn = true;
  /** The remembered CC choice, or this video's own when none can be
   *  read (no storage, or nothing kept): a card opened again must not
   *  undo the visitor's switch on a page that cannot remember it. */
  const rememberedCaptions = (): boolean => {
    const choice = videoCaptionsChoice(loadVisitorPrefs(deps.storage()));
    return choice === null ? captionsOn : choice !== "off";
  };
  /** A switch's note (Sound, CC) and when it was said: it holds the
   *  card's line for `VIDEO_SWITCH_NOTE_S`, then the line says again
   *  what it said (a stand-here guide above all). */
  let switchNote: { readonly text: string; readonly at: number } | null = null;
  const freshSwitchNote = (): string | null =>
    switchNote !== null && seconds - switchNote.at < VIDEO_SWITCH_NOTE_S
      ? switchNote.text
      : null;
  const captions: VideoCaptionControls | undefined =
    cues.length === 0
      ? undefined
      : {
          text: () =>
            standHere && !standHereCaptions(develop)
              ? ""
              : captionAt(cues, player?.currentTime ?? 0),
          on: () => captionsOn,
          toggle: () => {
            captionsOn = !captionsOn;
            const storage = deps.storage();
            const kept = saveVisitorPrefs(
              storage,
              withVideoCaptions(
                loadVisitorPrefs(storage),
                captionsOn ? "on" : "off",
              ),
            );
            switchNote = {
              text: `Captions ${captionsOn ? "on" : "off"}${kept ? " for every video" : ""}`,
              at: seconds,
            };
          },
        };

  /** The event that waits for a place under the cap (its start, its
   *  return, the visitor's tap), sent again once the cap lets it play. */
  let pending: VideoEvent | null = null;
  const seat: CapSeat = {
    granted: () => {
      const waited = pending;
      pending = null;
      if (waited !== null && !gone) event(waited);
      card?.render();
    },
    // Another video took the sound: muted where it is, still playing.
    muted: () => {
      if (player !== null) player.muted = true;
    },
    // The browser kept the one that took it muted: heard again.
    unmuted: () => {
      if (player !== null) player.muted = false;
    },
  };
  /** The player muted or not, and the cap told who is heard. */
  const setMuted = (muted: boolean): void => {
    const p = player;
    if (p === null) return;
    p.muted = muted;
    if (muted) deps.cap.quiet(seat);
    else deps.cap.heard(seat);
  };
  /** It neither plays nor waits any more: its place goes to the next. */
  const release = (): void => {
    pending = null;
    deps.cap.leave(seat);
  };
  /** Each `play()` is a try; only the newest may answer, so a refusal
   *  that arrives after a later try never stops that one. */
  let tries = 0;
  const tryPlay = (p: ClipPlayer): void => {
    const thisTry = ++tries;
    p.play().catch(() => {
      if (thisTry === tries) refused();
    });
  };
  const startPlaying = (): void => {
    const p = player;
    if (p === null) return;
    playAskedAt = seconds;
    if (note === PLAY_REFUSED_NOTE) note = null;
    // Before `play()`: a start with sound mutes the one heard so far.
    if (!p.muted) deps.cap.heard(seat);
    tryPlay(p);
  };
  /** The browser refused to play: with sound, muted and tried again;
   *  muted already, stopped - paused, said, and the visitor's tap is the
   *  next try - so the part never counts as playing while nothing plays. */
  const refused = (): void => {
    const p = player;
    if (gone || p === null || state !== "playing") return;
    playAskedAt = null;
    if (p.muted) {
      state = "paused";
      note = PLAY_REFUSED_NOTE;
      release();
      return;
    }
    // Muted, and the sound this start took goes back where it was.
    p.muted = true;
    deps.cap.refused(seat);
    note = SOUND_REFUSED_NOTE;
    tryPlay(p);
  };
  const decideSound = (): void => {
    if (soundDecided || player === null) return;
    soundDecided = true;
    const decided = decideStartSound({
      chosen: videoSoundChoice(loadVisitorPrefs(deps.storage())),
      creator: block.sound,
      activated: deps.activated(),
    });
    player.muted = !decided.sound;
    blocked = decided.blocked;
  };
  const apply = (action: VideoAction): void => {
    const p = player;
    if (p === null) return;
    switch (action) {
      case "none":
        return;
      case "play":
      case "replay":
        p.currentTime = 0;
        decideSound();
        startPlaying();
        return;
      case "resume":
        startPlaying();
        return;
      case "pause":
        playAskedAt = null;
        p.pause();
        return;
    }
  };
  /**
   * One event through the playing rule. A step that would set it playing
   * asks the cap first; while no place is free it changes nothing and
   * waits as `pending`. A step that leaves it not playing (a leave, a
   * pause, an end) gives up its wait or its place, after its own pause,
   * so a waiter never plays beside it. A tap while it waits is a wish
   * to play it, which it waits for already: the wait is kept.
   */
  const event = (e: VideoEvent): void => {
    if (pending !== null && e === "tap") return;
    const step = videoStep(state, e);
    const starts =
      step.action === "play" ||
      step.action === "resume" ||
      step.action === "replay";
    if (starts && !deps.cap.ask(seat)) {
      pending = e;
      return;
    }
    if (starts) pending = null;
    state = step.state;
    apply(step.action);
    if (state !== "playing") release();
  };

  let card: VideoCard | null = null;
  let closeCard: (() => void) | null = null;
  let overlay = false;
  /** The visitor's tap on the video, or on the card's play. */
  const toggle = (): void => {
    const p = player;
    // A start that wanted sound before the page was touched: this tap
    // touches it, and turns the sound on rather than pausing.
    if (state === "playing" && blocked && p !== null && p.muted) {
      setMuted(false);
      blocked = false;
      note = null;
      return;
    }
    event("tap");
  };
  const toggleSound = (): void => {
    const p = player;
    if (p === null) return;
    const on = p.muted;
    setMuted(!on);
    blocked = false;
    // The visitor's own switch says the last word on a refused sound.
    if (note === SOUND_REFUSED_NOTE) note = null;
    const storage = deps.storage();
    const kept = saveVisitorPrefs(
      storage,
      withVideoSound(loadVisitorPrefs(storage), on ? "on" : "off"),
    );
    switchNote = {
      text: `Sound ${on ? "on" : "off"}${kept ? " for every video" : ""}`,
      at: seconds,
    };
  };
  const openCard = (): void => {
    if (env.screen === undefined || closeCard !== null) return;
    if (captions !== undefined) captionsOn = rememberedCaptions();
    const element = overlay && player !== null ? deps.element(player) : null;
    closeCard = env.screen.show((host) => {
      card = videoCard(
        host,
        block,
        {
          // The card's Play plays a waiting stand-here video at once (an
          // in-world tap waits for the spot), and it then develops whole.
          toggle: () => {
            if (standHere && state === "waiting") cardPlayed = true;
            toggle();
          },
          toggleSound,
          playing: () => state === "playing",
          sound: () => player !== null && !player.muted,
          timeMs: () => (player?.currentTime ?? 0) * 1000,
          durationMs: () => durationOf(player) * 1000,
          line: () =>
            (pending !== null ? VIDEO_WAITING_NOTE : null) ??
            freshSwitchNote() ??
            note ??
            (standHere
              ? standHereGuide(develop, spotM, viewpoint !== undefined)
              : videoHint(start, state, distanceM, reachM)),
          ...(captions === undefined ? {} : { captions }),
        },
        element === null
          ? null
          : {
              element,
              onClose: () => {
                overlay = false;
                shutCard();
                if (there) openCard();
              },
            },
      );
      return () => {
        card?.dispose();
        card = null;
      };
    });
  };
  const shutCard = (): void => {
    const close = closeCard;
    closeCard = null;
    close?.();
  };

  const ready = env.loadAsset(block.video).then(async (blob) => {
    if (block.poster !== undefined) {
      const posterBlob = await env.loadAsset(block.poster).catch(() => null);
      const texture =
        posterBlob === null ? null : await deps.posterTexture(posterBlob);
      if (gone) texture?.dispose();
      else poster = texture;
    }
    if (gone) return;
    const p = deps.makePlayer();
    if (p === null) return;
    player = p;
    p.loop = block.loop === "on";
    url = deps.url(blob);
    await new Promise<void>((resolve, reject) => {
      p.addEventListener("loadedmetadata", () => {
        resolve();
      });
      p.addEventListener("error", () => {
        reject(new Error(`the video "${block.video}" cannot be played here`));
      });
      p.src = url ?? "";
      p.load();
    });
    if (gone) return;
    p.addEventListener("loadeddata", () => {
      hasFrame = true;
    });
    p.addEventListener("playing", () => {
      playAskedAt = null;
      hasFrame = true;
    });
    p.addEventListener("ended", () => {
      event("ended");
    });
    clip = deps.clipTexture(p);
    // The clip's own shape (a stacked clip's picture is its upper half).
    const own =
      p.videoWidth > 0 && p.videoHeight > 0
        ? p.videoHeight / (block.alpha === "stacked" ? 2 : 1) / p.videoWidth
        : aspect;
    if (Math.abs(own - aspect) > 0.01) {
      aspect = own;
      look.dispose();
      look = build(aspect);
      object.add(look.object);
      // Built from the pose: the folders may draw it elsewhere already.
      groundLook();
    }
    // A trigger that fired while the file was read starts it now.
    if (play && state === "playing") apply("play");
  });

  const showLook = (viewer: readonly [number, number, number] | null): void => {
    const p = player;
    const duration = durationOf(p);
    const time = p?.currentTime ?? 0;
    look.show({
      clip: hasFrame ? clip : null,
      poster,
      started: state !== "waiting",
      playing: state === "playing",
      progress: duration > 0 ? time / duration : 0,
      time: `${clockText(time * 1000)} / ${clockText(duration * 1000)}`,
      sound: p !== null && !p.muted,
      seconds,
      viewer,
      ...(standHere && play ? { develop } : {}),
    });
  };
  /** The footprints back where the viewpoint stands, under the part's
   *  pose of this frame. */
  const placeSpot = (): void => {
    if (spot === null) return;
    object.updateMatrix();
    anchor.matrix.copy(object.matrix).invert();
    anchor.matrixWorldNeedsUpdate = true;
    anchor.visible = true;
    spot.show(play ? develop : 0, seconds);
  };

  return {
    object,
    // The look in hand: one rebuilt to the clip's shape is the one tapped.
    get tapTarget() {
      return look.tapTarget;
    },
    ready,
    update(frame) {
      groundLook();
      seconds = frame.seconds;
      const dt = lastSeconds === null ? 0 : seconds - lastSeconds;
      lastSeconds = seconds;
      if (!play) {
        placeSpot();
        showLook(null);
        return;
      }
      const [x, y, z] = frame.viewer;
      const { position } = object;
      // In its own metres: a folder that draws it larger widens its reach.
      distanceM =
        Math.hypot(x - position.x, z - position.z) / inheritedScaleOf(object);
      if (standHere) {
        spotM =
          viewpoint === undefined
            ? 0
            : Math.hypot(x - viewpoint.position[0], z - viewpoint.position[2]);
      }
      // A stand-here visitor is there near the video or near its spot, so
      // a spot typed beyond the station's reach still starts it.
      // Both in the video's own metres, as its reach is.
      const thereM =
        standHere && viewpoint !== undefined
          ? Math.min(distanceM, spotM / inheritedScaleOf(object))
          : distanceM;
      const now = videoThere(thereM, reachM, there);
      if (now !== there) {
        there = now;
        if (there) openCard();
        else shutCard();
        if (!there) cardPlayed = false;
        event(there ? "return" : "leave");
      }
      // Degrees between the view's middle and the video's centre; 0
      // with no facing in the frame.
      const offDeg = (): number => {
        if (frame.facing === undefined) return 0;
        const to = [position.x - x, position.y - y, position.z - z];
        const length = Math.hypot(to[0] ?? 0, to[1] ?? 0, to[2] ?? 0);
        const [fx, fy, fz] = frame.facing;
        const cos =
          length > 0
            ? ((to[0] ?? 0) * fx + (to[1] ?? 0) * fy + (to[2] ?? 0) * fz) /
              length
            : 1;
        return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
      };
      if (standHere) {
        const target =
          viewpoint === undefined || (cardPlayed && state === "playing")
            ? 1
            : standHereTarget(spotM, offDeg());
        develop = standHereDevelop(develop, target, dt);
        // A turn in line is for a visitor on the spot: stepped off it, he
        // gives it up, and asks again once it develops past the start.
        if (
          state === "waiting" &&
          pending !== null &&
          !cardPlayed &&
          develop < STAND_HERE_PLAYS_AT
        ) {
          release();
        }
        if (state === "waiting" && there && develop > STAND_HERE_PLAYS_AT) {
          event("start");
        }
      } else {
        if (start === "look" && frame.facing !== undefined) {
          dwell = lookDwell(dwell, offDeg(), dt);
        }
        if (state === "waiting" && startFires(start, there, dwell)) {
          event("start");
        }
      }
      // A start with sound that the browser has not played after a
      // second: muted, and said. A muted one may only be slow to load, and
      // is left to its own promise.
      if (
        playAskedAt !== null &&
        player !== null &&
        !player.muted &&
        player.paused &&
        (seconds - playAskedAt) * 1000 >= VIDEO_SOUND_REFUSED_MS
      ) {
        refused();
      }
      // The look turns in its own frame: the viewer brought into it.
      object.updateMatrix();
      toLocal.copy(object.matrix).invert();
      viewerLocal.set(x, y, z).applyMatrix4(toLocal);
      showLook([viewerLocal.x, viewerLocal.y, viewerLocal.z]);
      placeSpot();
      card?.render();
    },
    tap() {
      if (!play) return;
      // Not yet developed, a stand-here video waits for its spot.
      if (standHere && state === "waiting") return;
      if (view === "porthole") {
        overlay = true;
        shutCard();
        openCard();
        if (state !== "playing") event("tap");
        return;
      }
      toggle();
      card?.render();
    },
    dispose() {
      gone = true;
      shutCard();
      release();
      const p = player;
      player = null;
      if (p !== null) {
        p.pause();
        p.removeAttribute("src");
        p.load();
      }
      if (url !== null) deps.revoke(url);
      url = null;
      clip?.dispose();
      poster?.dispose();
      spot?.dispose();
      look.dispose();
    },
  };
}

/** The player's length (s); 0 while unknown or endless. */
function durationOf(player: ClipPlayer | null): number {
  const d = player?.duration ?? 0;
  return Number.isFinite(d) && d > 0 ? d : 0;
}
