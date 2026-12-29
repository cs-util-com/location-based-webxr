/**
 * The live splat page's switches, from its address: each part of the trainer
 * that is new here can be switched off alone, so that a bad result on a device
 * can be traced to one of them. Pure.
 *
 * @see live-switches.ts.md
 */

export interface LiveSwitches {
  /** Flat discs from the depth readings as start splats (`discs=0`: the
   *  library's round clouds). */
  readonly discs: boolean;
  /** Photos of half the size for the first part of the first round
   *  (`small=0`). */
  readonly small: boolean;
  /** Larger step sizes that fall over the first round (`steps=0`). */
  readonly steps: boolean;
  /** No splat gets so flat that it draws a line when seen from its edge
   *  (`round=0`). */
  readonly round: boolean;
  /** What lies beyond the reach of the recording is shown and saved too
   *  (`far=0`). */
  readonly far: boolean;
  /** All colour terms from the start (`colour=full`), not only those the first
   *  round can reach. */
  readonly fullColour: boolean;
  /** The graphics programs are built when the page opens (`early=0`: when a
   *  recording is). */
  readonly early: boolean;
  readonly besideAr?: true;
}

/** Everything is on unless the address says exactly the value that ends it. */
export function liveSwitches(search: string): LiveSwitches {
  const q = new URLSearchParams(search);
  const on = (key: string): boolean => !q.getAll(key).includes("0");
  return {
    discs: on("discs"),
    small: on("small"),
    steps: on("steps"),
    round: on("round"),
    far: on("far"),
    fullColour: q.get("colour") === "full",
    early: on("early"),
    ...(q.get("beside") === "ar" ? { besideAr: true } : {}),
  };
}

/** Whether the photos' positions are corrected before training: always, unless
 *  the address says exactly `positions=recorded`. */
export const exactPositions = (search: string): boolean =>
  !new URLSearchParams(search).getAll("positions").includes("recorded");

/** For the log. */
export function switchesText(s: LiveSwitches, exact: boolean): string {
  const word = (on: boolean): string => (on ? "on" : "off");
  return `switches: discs ${word(s.discs)}, small photos ${word(s.small)}, step sizes ${word(s.steps)}, no thin discs ${word(s.round)}, far background ${word(s.far)}, colour ${s.fullColour ? "full" : "as used"}, early ${word(s.early)}, positions ${exact ? "exact" : "as recorded"}${s.besideAr ? ", beside=ar" : ""}`;
}
