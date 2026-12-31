/**
 * The words of the skeleton page: what each point is called and for, and what
 * the settings of an arm or a leg ask.
 *
 * Sidecar: `skeleton-words.ts.md`.
 */

import {
  handOf,
  isUnsure,
  limbOf,
  type LimbName,
  type LimbSettings,
  type Side,
  type Skeleton,
  type SpotName,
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
  end: ["Held: end", "What the hand holds begins here."],
  tip: ["Held: tip", "What the hand holds ends here."],
  side: [
    "Held: side",
    "The corner of a blade. For a stick it lies between the two ends.",
  ],
  arm: ["arm", ""],
  leg: ["leg", ""],
};
/** At a copy whose drawing its skeleton cannot bend. */
export const OTHER_STANCE = "Another stance: shown as drawn";
/** Its new cut takes its place in a moment. */
export const beingSaved = (name: string): string =>
  `${name} is being saved. Try it again in a moment.`;
const GUESSED = "This one is only a guess. Please check it.";

/** The figure's own right and left. */
export function nameOf(name: SpotName | LimbName): string {
  const side = /^(.*)([RL])$/.exec(name);
  if (side === null) return PARTS[name]![0];
  const [part, own] = [side[1]!, side[2] === "R" ? "Right" : "Left"];
  // Short, since the widest name decides how large the figure is. Its colour
  // says which hand it is.
  if (part === "end" || part === "tip" || part === "side") {
    return PARTS[part]![0];
  }
  return `${own} ${PARTS[part]![0]}`;
}
/** The same for a screen reader, which cannot tell the hands apart by their
 *  colours. */
export function spokenNameOf(name: SpotName): string {
  const held = /^(?:end|tip|side)([RL])$/.exec(name);
  if (held === null) return nameOf(name);
  return `${nameOf(name)}, ${held[1] === "R" ? "right" : "left"} hand`;
}
const useOf = (name: SpotName): string => PARTS[name.replace(/[RL]$/, "")]![1];

/** `holds`: whether the hand of the arm holds something stiff. */
type Setting = keyof Pick<LimbSettings, "swings" | "front"> | "holds";
interface Choice {
  readonly setting: Setting;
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
  { limbs, held }: Skeleton,
  effects: Effects | null,
  hand: Side | null,
): Choice[] {
  const { swings, front, isHeldStill } = limbs[limb];
  const isLittle =
    !swings && !isHeldStill && effects?.[limb].movesUnasked === true;
  const isArm = limb.startsWith("arm");
  const choice = (
    setting: Setting,
    asks: string,
    now: boolean | null,
    [yes, no]: readonly [string, string],
  ): Choice => ({
    setting,
    asks,
    options: [
      { label: yes, value: true, isChosen: now === true },
      { label: no, value: false, isChosen: now === false },
    ],
  });
  return [
    ...(hand === null
      ? []
      : [
          choice("holds", "This hand holds", held?.[hand] !== undefined, [
            "something stiff",
            "nothing",
          ]),
        ]),
    ...(effects?.[limb].swings
      ? [
          isArm
            ? choice(
                "swings",
                isLittle
                  ? "When walking (now it swings a little), this arm"
                  : "When walking, this arm",
                isLittle ? null : swings,
                ["swings", "is held still (it carries something)"],
              )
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
  const hand = limb === null ? null : handOf(limb);
  /** What is asked there. On a phone a card with all of it covers the figure:
   *  the whole of it is at the arm. */
  const isAsked = ({ setting }: Choice): boolean => {
    if (selected.is === "limb") return true;
    if (/^(end|tip|side)/.test(name)) return setting === "holds";
    const isAtHand = name.startsWith("hand");
    return isAtHand ? setting !== "front" : setting !== "holds";
  };
  return {
    title: nameOf(name),
    text,
    limb,
    choices:
      limb === null
        ? []
        : choicesOf(limb, skeleton, effects, hand).filter(isAsked),
  };
}
