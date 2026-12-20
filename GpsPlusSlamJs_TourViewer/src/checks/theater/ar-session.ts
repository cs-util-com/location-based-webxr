/**
 * One AR session that walks a person through a script and keeps every
 * frame's head pose. The WebXR objects and the three.js scene arrive through
 * small structural interfaces, so the run is testable with fakes.
 *
 * Sidecar: `ar-session.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Quaternion, Vector3 } from "three";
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

/** AR that has no place after this long is in the dark or covered. */
const FLOOR_SEARCH_MS = 60_000;

/** The characters' middle, from where the head was when they were placed. */
const CHARACTERS_M = 1.8;
/** This far from where an upright phone points, half of them are not drawn. */
const OUT_OF_VIEW_RAD = (20 * Math.PI) / 180;
/** Further away they are too small to cost what they should. */
const TOO_FAR_M = 4;

/** Where the phone points, one metre long. */
function ahead({ rotation }: Pose): Vector3 {
  return new Vector3(0, 0, -1).applyQuaternion(new Quaternion(...rotation));
}

/**
 * Characters that were put in front of `placed` are out of sight. Up and
 * down count too: a cast that nobody sees costs nothing to draw, and the
 * motion beside it would pass for a size it was never measured with.
 */
function isOutOfView(placed: Pose, now: Pose): boolean {
  const toMiddle = new Vector3(...placed.position)
    .addScaledVector(ahead(placed), CHARACTERS_M)
    .sub(new Vector3(...now.position));
  return (
    toMiddle.length() > TOO_FAR_M ||
    toMiddle.angleTo(ahead(now)) > OUT_OF_VIEW_RAD
  );
}

/**
 * Runs the script from the first tracked pose on. Call it within a few
 * seconds of a click: the browser starts AR only then. Rejects when AR cannot
 * start or does not find its place.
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

  let gaveUp = false;
  const search = setTimeout(() => {
    // Stop was pressed and the end is only slow: no reason to complain.
    gaveUp = !ending && startedAt === null;
    if (gaveUp) end();
  }, FLOOR_SEARCH_MS);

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
    if (gaveUp) {
      throw new Error(
        "AR did not find the floor within a minute. Go to a brighter place and press the button again.",
      );
    }
  } catch (error) {
    end();
    await ended;
    throw error;
  } finally {
    clearTimeout(search);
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
