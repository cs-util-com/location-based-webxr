/**
 * A stretch's job on corrected camera positions: the planned job with
 * everything that hangs on a camera moved by its photo's way from the recorded
 * to the corrected pose. Pure.
 *
 * @see corrected-job.ts.md
 */

import type { PhotoPosesOutcome } from "gps-plus-slam-app-framework/ar/photo-poses";
import {
  composePose,
  invertPose,
} from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import type { DepthSample } from "gps-plus-slam-app-framework/state";

import { whyLensUnusable, type LensBend } from "./camera-lens.js";
import {
  splatCamera,
  type CameraPose,
  type WindowJob,
  type WindowPhoto,
} from "./splat-inputs.js";

/** Corrected poses and the lens they belong to. */
type Corrected = Pick<
  Extract<PhotoPosesOutcome, { readonly used: true }>,
  "photos" | "lens"
>;

export type CorrectedJob =
  | {
      readonly kind: "corrected";
      readonly job: WindowJob;
      /** What the photos must be freed from before they are trained on. */
      readonly bend: LensBend;
    }
  | { readonly kind: "unusable"; readonly why: string };

/** `sample` where it lies once the photo it was taken with stands at `to`
 *  instead of `from`. */
function movedSample(
  sample: DepthSample,
  from: CameraPose,
  to: CameraPose,
): DepthSample {
  const seen = composePose(invertPose(copy(from)), {
    position: sample.cameraPos,
    rotation: sample.cameraRot,
  });
  const { position, rotation } = composePose(copy(to), seen);
  return { ...sample, cameraPos: position, cameraRot: rotation };
}

const copy = (p: CameraPose) => ({
  position: p.position,
  rotation: p.rotation,
});

/**
 * `job` on the poses and the lens of `corrected`, whose photos are those of
 * `job` numbered by their place in it. `given` is the size the photos have as
 * files: the lens counts in its pixels, the job's cameras in those the
 * recording names. A held-out photo that found no place of its own leaves the
 * job; when none is left, the answer is unusable. Lengths, steps and limits stay.
 */
export function correctedJob(
  job: WindowJob,
  corrected: Corrected,
  given: { readonly width: number; readonly height: number },
): CorrectedJob {
  const poses = new Map(corrected.photos.map((p) => [p.index, p]));
  const { lens } = corrected;
  const bend = { k: lens.k, k2: lens.k2 };
  const photos: WindowPhoto[] = [];
  for (const [i, p] of job.photos.entries()) {
    const pose = poses.get(i);
    if (pose === undefined) {
      return { kind: "unusable", why: "a photo came back without a position" };
    }
    const { width, height } = p.camera;
    const [sx, sy] = [width / given.width, height / given.height];
    // The worker counts pixel centres as whole numbers, a camera as halves.
    const K = {
      fx: lens.fx * sx,
      fy: lens.fy * sy,
      cx: (lens.cx + 0.5) * sx,
      cy: (lens.cy + 0.5) * sy,
    };
    const why = whyLensUnusable(K, bend, width, height);
    if (why !== null) return { kind: "unusable", why };
    if (!p.train && pose.carried) continue;
    const to: CameraPose = {
      position: [...pose.position],
      rotation: [...pose.rotation],
    };
    photos.push({
      ...p,
      camera: splatCamera(p.name, to, K, width, height),
      pose: to,
      depth: p.depth.map((s) => movedSample(s, p.pose, to)),
    });
  }
  if (job.photos.some((p) => !p.train) && photos.every((p) => p.train)) {
    // Nothing would be left to judge the splat by.
    return {
      kind: "unusable",
      why: "no held-out photo found a place of its own",
    };
  }
  return {
    kind: "corrected",
    job: {
      ...job,
      photos,
      evalFrames: photos.filter((p) => !p.train).map((p) => p.name),
      trainPositions: photos.filter((p) => p.train).map((p) => p.pose.position),
    },
    bend,
  };
}
