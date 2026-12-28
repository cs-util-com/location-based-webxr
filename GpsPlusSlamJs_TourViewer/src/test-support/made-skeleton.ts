/** Test-only: a skeleton with plain numbers. */

import {
  LIMBS,
  POINTS,
  type PointName,
  type Skeleton,
  type Spot,
} from "../theater/skeleton";

const SPOTS: Readonly<Record<PointName, Spot>> = {
  ...{ crown: [0, 0.05], neck: [0, 0.25], hips: [0, 0.58] },
  ...{ shoulderR: [-0.1, 0.3], elbowR: [-0.15, 0.42], handR: [-0.16, 0.55] },
  ...{ shoulderL: [0.1, 0.3], elbowL: [0.15, 0.42], handL: [0.16, 0.55] },
  ...{ hipR: [-0.05, 0.55], kneeR: [-0.06, 0.77], footR: [-0.07, 0.96] },
  ...{ hipL: [0.05, 0.55], kneeL: [0.06, 0.77], footL: [0.07, 0.96] },
};

export const madeSkeleton = (): Skeleton => ({
  points: SPOTS,
  limbs: Object.fromEntries(
    LIMBS.map((limb) => [limb, { swings: true, front: limb !== "legR" }]),
  ) as unknown as Skeleton["limbs"],
  sure: Object.fromEntries(
    POINTS.map((name) => [name, 0.4]),
  ) as unknown as Skeleton["sure"],
});
