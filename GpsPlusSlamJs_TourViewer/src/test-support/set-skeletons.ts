/** Test-only: skeletons that were set by hand, as plain numbers. */

import { skeletonIn, stickOf, type Skeleton } from "../theater/skeleton";

/** A skeleton set by hand for a figure with a tall hat and a staff. The drawn
 *  mage is made to fit it. */
const MAGE = {
  points: {
    crown: [-0.0195, 0.0016],
    neck: [-0.0195, 0.1919],
    hips: [-0.016928, 0.471925],
    shoulderR: [-0.13515, 0.205004],
    elbowR: [-0.1812, 0.3854],
    handR: [-0.1979, 0.5313],
    hipR: [-0.093968, 0.499369],
    kneeR: [-0.114795, 0.732717],
    footR: [-0.1208, 0.95],
    shoulderL: [0.092162, 0.208344],
    elbowL: [0.1263, 0.35129],
    handL: [0.2271, 0.3729],
    hipL: [0.066627, 0.494858],
    kneeL: [0.081176, 0.721814],
    footL: [0.086702, 0.960902],
  },
  limbs: {
    armR: { swings: true, front: true },
    legR: { swings: true, front: false },
    armL: { swings: false, front: true },
    legL: { swings: true, front: true },
  },
  sure: {
    ...{ crown: 0.8, neck: 0.6, hips: 1 },
    ...{ shoulderR: 1, handR: 0.775, elbowR: 0.775 },
    ...{ footR: 0.85, kneeR: 1, hipR: 1 },
    ...{ shoulderL: 1, handL: 0.7333333333333334, elbowL: 1 },
    ...{ footL: 1, kneeL: 1, hipL: 1 },
  },
};

/** It is from before anything could be held. */
export const mageSkeleton = (): Skeleton => skeletonIn(MAGE)!;

/** The held thing and the arms of the drawn guard, put where they are drawn. */
export const guardSkeleton = (guess: Skeleton): Skeleton => {
  const { points, limbs } = guess;
  const still = { swings: false, front: true };
  return {
    ...guess,
    points: {
      ...points,
      ...{ elbowR: [-0.1671, 0.3706], handR: [-0.0782, 0.5027] },
      ...{ elbowL: [0.1456, 0.3868], handL: [0.0674, 0.3976] },
    },
    limbs: { ...limbs, armR: still, armL: still },
    held: { L: stickOf([-0.1482, 0.6833], [0.1779, 0.2601]) },
  };
};
