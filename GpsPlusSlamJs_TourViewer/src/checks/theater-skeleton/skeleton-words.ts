/**
 * The words of the skeleton page: what each point is called and for, and what
 * the settings of an arm or a leg ask.
 *
 * Sidecar: `skeleton-words.ts.md`.
 */

import {
  isUnsure,
  limbOf,
  type LimbName,
  type LimbSettings,
  type PointName,
  type Skeleton,
} from "../../theater/skeleton";
import type { Effects, Selected } from "./skeleton-slice";

const PARTS: Readonly<Record<string, readonly [name: string, use: string]>> = {
  crown: ["Top of the head", "The head ends here."],
  neck: ["Neck", "The head turns and nods on this point."],
  hips: [
    "Hips",
    "The body leans from here. Both hip joints move along with it.",
  ],
  shoulder: ["shoulder", "The arm turns around this point."],
  elbow: ["elbow", "The arm bends here."],
  hand: ["hand", "The arm ends here. What it holds moves along."],
  hip: ["hip joint", "The leg turns around this point."],
  knee: ["knee", "The leg bends here."],
  foot: ["foot", "The leg ends here and stands on the ground."],
  arm: ["arm", ""],
  leg: ["leg", ""],
};
const GUESSED = "This one is only a guess. Please check it.";

/** The figure's own right and left. */
export function nameOf(name: PointName | LimbName): string {
  const side = /^(.*)([RL])$/.exec(name);
  if (side === null) return PARTS[name]![0];
  return `${side[2] === "R" ? "Right" : "Left"} ${PARTS[side[1]!]![0]}`;
}
const useOf = (name: PointName): string => PARTS[name.replace(/[RL]$/, "")]![1];

export interface Choice {
  readonly setting: keyof LimbSettings;
  readonly asks: string;
  readonly options: readonly {
    readonly label: string;
    readonly value: boolean;
    readonly isChosen: boolean;
  }[];
}

export interface Panel {
  readonly title: string;
  /** One or two short sentences. */
  readonly text: string;
  readonly limb: LimbName | null;
  readonly choices: readonly Choice[];
}

/** The settings of a limb that change anything on this figure. */
function choicesOf(
  limb: LimbName,
  { limbs }: Skeleton,
  effects: Effects | null,
): Choice[] {
  const { swings, front } = limbs[limb];
  const isArm = limb.startsWith("arm");
  const choice = (
    setting: keyof LimbSettings,
    asks: string,
    now: boolean,
    [yes, no]: readonly [string, string],
  ): Choice => ({
    setting,
    asks,
    options: [
      { label: yes, value: true, isChosen: now },
      { label: no, value: false, isChosen: !now },
    ],
  });
  return [
    ...(effects?.[limb].swings
      ? [
          isArm
            ? choice("swings", "When walking, this arm", swings, [
                "swings",
                "is held still (it carries something)",
              ])
            : choice("swings", "When walking, this leg", swings, [
                "takes steps",
                "is held still",
              ]),
        ]
      : []),
    ...(effects?.[limb].front
      ? [
          choice(
            "front",
            isArm
              ? "Where it overlaps the body, this arm is"
              : "Where the legs cross, this leg is",
            front,
            ["in front", "behind"],
          ),
        ]
      : []),
  ];
}

/** What is said of what is selected; `null` when nothing is that has any
 *  words. */
export function panelOf(
  selected: Selected | null,
  skeleton: Skeleton | null,
  effects: Effects | null,
): Panel | null {
  if (skeleton === null || selected === null || selected.is === "copy") {
    return null;
  }
  const { name } = selected;
  const limb = selected.is === "limb" ? selected.name : limbOf(selected.name);
  const text =
    selected.is === "limb"
      ? ""
      : [
          useOf(selected.name),
          ...(isUnsure(skeleton, selected.name) ? [GUESSED] : []),
        ].join(" ");
  return {
    title: nameOf(name),
    text,
    limb,
    choices: limb === null ? [] : choicesOf(limb, skeleton, effects),
  };
}
