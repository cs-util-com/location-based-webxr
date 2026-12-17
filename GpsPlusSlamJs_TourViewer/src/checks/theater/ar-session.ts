/**
 * One AR session that walks a person through a script and keeps every
 * frame's head pose. The WebXR objects and the three.js scene arrive through
 * small structural interfaces, so the run is testable with fakes.
 *
 * Sidecar: `ar-session.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { segmentAt, type ScriptPosition, type Segment } from "./ar-script";
import type { PoseSample } from "./pose-measures";

interface XrTransformLike {
  readonly position: { x: number; y: number; z: number };
  readonly orientation: { x: number; y: number; z: number; w: number };
}

export interface XrFrameLike {
  // Method syntax: checked bivariantly, so the real XRFrame fits.
  getViewerPose(
    space: unknown,
  ):
    | { transform: XrTransformLike; emulatedPosition: boolean }
    | null
    | undefined;
}

interface XrSessionLike {
  readonly supportedFrameRates?: ArrayLike<number>;
  addEventListener(type: "end", listener: () => void): void;
  end(): Promise<void>;
}

export interface XrSystemLike {
  isSessionSupported(mode: "immersive-ar"): Promise<boolean>;
  requestSession(mode: "immersive-ar", init: object): Promise<XrSessionLike>;
}

/** The three.js side: renders the session and shows the characters. */
export interface ArScene {
  /** Render `session`; call `onFrame` every frame with the local space. */
  start(
    session: XrSessionLike,
    onFrame: (t: number, frame: XrFrameLike, space: unknown) => void,
  ): Promise<void>;
  /** Put the characters in front of `pose`. */
  place(pose: Pose): void;
  showCharacters(count: number): void;
  /** The listener follows the head. */
  moveListener(pose: Pose): void;
  stop(): void;
}

export interface SegmentTime {
  readonly segment: Segment;
  readonly fromMs: number;
  readonly toMs: number;
}

export interface ArRun {
  readonly samples: readonly PoseSample[];
  readonly segments: readonly SegmentTime[];
  /** Every segment was entered, and the frames never paused. */
  readonly complete: boolean;
  /** The longest time between two frames, ms. */
  readonly longestGapMs: number;
  readonly supportedFrameRates: readonly number[] | null;
  readonly frameErrors: number;
  readonly firstError: string | null;
}

export interface ArRunDeps {
  readonly xr: XrSystemLike;
  readonly overlayRoot: unknown;
  readonly scene: ArScene;
  readonly script: readonly Segment[];
  /** Aborting ends the session; what was measured is still returned. */
  readonly signal: AbortSignal;
  /** The next segment begins; `null` when the session is over. */
  readonly onSegment: (segment: Segment | null) => void;
  /** Every frame; `null` while AR looks for the floor. */
  readonly onTick: (position: ScriptPosition | null) => void;
}

function viewerPose(frame: XrFrameLike, space: unknown): Pose | null {
  const viewer = frame.getViewerPose(space);
  if (!viewer || viewer.emulatedPosition) return null;
  const { position: p, orientation: q } = viewer.transform;
  return { position: [p.x, p.y, p.z], rotation: [q.x, q.y, q.z, q.w] };
}

/**
 * A call or a locked screen stops the frames while the clock runs on. No
 * slow frame takes this long.
 */
const PAUSE_MS = 1000;

/** The characters' middle, from where the head was when they were placed. */
const CHARACTERS_M = 1.8;
/** Further to the side of where the phone points, nothing is drawn. */
const OUT_OF_VIEW_RAD = Math.PI / 3;
/** Further away they are too small to cost what they should. */
const TOO_FAR_M = 4;

/** Where the phone points, seen from above. Short when it points down. */
function ahead({ rotation: [x, y, z, w] }: Pose): [number, number] {
  return [-2 * (x * z + w * y), 2 * (x * x + y * y) - 1];
}

/** Characters that were put in front of `placed` are out of sight. */
function isOutOfView(placed: Pose, now: Pose): boolean {
  const from = ahead(placed);
  const size = Math.hypot(...from) || 1;
  const x = placed.position[0] + (CHARACTERS_M * from[0]) / size;
  const z = placed.position[2] + (CHARACTERS_M * from[1]) / size;
  const toX = x - now.position[0];
  const toZ = z - now.position[2];
  const away = Math.hypot(toX, toZ);
  if (away > TOO_FAR_M) return true;
  const to = ahead(now);
  const reach = Math.hypot(...to);
  // A phone that points at the floor points nowhere, seen from above.
  if (reach < 0.3) return false;
  const along = (toX * to[0] + toZ * to[1]) / (away * reach || 1);
  return along < Math.cos(OUT_OF_VIEW_RAD);
}

/**
 * Runs the script from the first tracked pose on. Call it within a few
 * seconds of a click: the browser starts AR only then. Rejects when AR cannot
 * start.
 */
export async function runArScript(deps: ArRunDeps): Promise<ArRun> {
  const { scene, script } = deps;
  const session = await deps.xr
    .requestSession("immersive-ar", {
      // Without the overlay nobody could read what to do.
      requiredFeatures: ["dom-overlay"],
      domOverlay: { root: deps.overlayRoot },
    })
    .catch((error: unknown) => {
      scene.stop();
      throw error;
    });

  const samples: PoseSample[] = [];
  const segments: { segment: Segment; fromMs: number; toMs: number }[] = [];
  let startedAt: number | null = null;
  let index = -1;
  let lastFrameAt: number | null = null;
  let longestGapMs = 0;
  let placedFrom: Pose | null = null;
  let complete = false;
  let ending = false;
  let frameErrors = 0;
  let firstError: string | null = null;

  let markEnded = (): void => {};
  const ended = new Promise<void>((resolve) => (markEnded = resolve));
  session.addEventListener("end", () => markEnded());
  const end = (): void => {
    if (ending) return;
    ending = true;
    // A rejected end() may never fire "end".
    session.end().catch(() => markEnded());
  };

  const frameBody = (t: number, frame: XrFrameLike, space: unknown): void => {
    const pose = viewerPose(frame, space);
    if (startedAt === null) {
      if (pose === null) {
        deps.onTick(null);
        return;
      }
      startedAt = t;
    }
    longestGapMs = Math.max(longestGapMs, t - (lastFrameAt ?? t));
    lastFrameAt = t;
    const position = segmentAt(script, t - startedAt);
    if (position === null) {
      complete = segments.length === script.length && longestGapMs <= PAUSE_MS;
      end();
      return;
    }
    samples.push({ t, pose });
    if (position.index !== index) {
      index = position.index;
      segments.push({ segment: position.segment, fromMs: t, toMs: t });
      scene.showCharacters(position.segment.characters);
      deps.onSegment(position.segment);
    }
    segments.at(-1)!.toMs = t;
    if (pose !== null) {
      if (placedFrom === null || isOutOfView(placedFrom, pose)) {
        placedFrom = pose;
        scene.place(pose);
      }
      scene.moveListener(pose);
    }
    deps.onTick(position);
  };

  try {
    deps.signal.addEventListener("abort", end, { once: true });
    await scene.start(session, (t, frame, space) => {
      if (ending) return;
      try {
        frameBody(t, frame, space);
      } catch (error) {
        // An exception here would stop the render loop for good.
        frameErrors++;
        firstError ??= error instanceof Error ? error.message : String(error);
      }
    });
    if (deps.signal.aborted) end();
    await ended;
  } catch (error) {
    end();
    await ended;
    throw error;
  } finally {
    deps.signal.removeEventListener("abort", end);
    scene.stop();
    deps.onSegment(null);
  }
  return {
    samples,
    segments,
    complete,
    longestGapMs,
    supportedFrameRates: session.supportedFrameRates
      ? Array.from(session.supportedFrameRates)
      : null,
    frameErrors,
    firstError,
  };
}
