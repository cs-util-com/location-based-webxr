/** Everything the page says. No word about splats, files' insides or decibels
 *  on the front of a print; the numbers are on its back. */

const VERDICT = { good: "Good", weak: "Weak", poor: "Not good enough" };
const SHORT = { good: "good", weak: "weak", poor: "not good" };

const metres = (m) => String(Math.round(m));
const span = ({ fromM, toM }) => `${metres(fromM)} to ${metres(toM)} m`;

export const isGone = (stretch) => stretch.limits === null;

/** The handwriting on the paper's edge: the verdict and, when weak, why. */
export function verdictLine({ info, damaged }) {
  if (damaged) return "Damaged in this file";
  if (info.splat === null) return "Not in this file";
  const word = VERDICT[info.verdict] ?? "Not judged";
  const why = info.verdict === "good" ? [] : (info.reasons ?? []);
  return why.length > 0 ? `${word}: ${why.join(", ")}` : word;
}

export function shortWord(stretch) {
  if (isGone(stretch)) return "missing";
  return SHORT[stretch.info.verdict] ?? "";
}

export const whichLine = ({ info }, count) => `Stretch ${info.number} of ${count}, ${span(info)}`;

export function walkLine(stretches) {
  const n = (test) => stretches.filter(test).length;
  const parts = [
    [n((s) => !isGone(s) && s.info.verdict === "good"), "good"],
    [n((s) => !isGone(s) && s.info.verdict === "weak"), "weak"],
    [n((s) => !isGone(s) && s.info.verdict === "poor"), "not good enough"],
    [n(isGone), "missing"],
  ].filter(([count]) => count > 0);
  return parts.map(([count, word]) => `${count} ${word}`).join(", ");
}

export function walkLength(stretches) {
  const [a, b] = [stretches[0].info.fromM, stretches.at(-1).info.toM];
  return `${metres(b - a)} m in ${stretches.length} ${stretches.length === 1 ? "stretch" : "stretches"}`;
}

/** The back of a print, as [title, rows]. */
export function backOf(stretch, count) {
  const { info } = stretch;
  const db = (v) => (typeof v === "number" ? `${v.toFixed(1)} dB` : "not measured");
  return [
    verdictLine(stretch),
    [
      ["Where", `${span(info)}, stretch ${info.number} of ${count}`],
      ["Photos used", String(info.photos ?? "unknown")],
      ["Times trained", String(info.attempts ?? "unknown")],
      ["Match with its own photos", db(info.atCameraDb)],
      ["Match with photos kept back", db(info.heldOutDb)],
    ],
  ];
}

export const NOTES = {
  border: "It only looks right near where you walked",
  goesOn: (n) => `The walk goes on in stretch ${n}`,
  cameFrom: (n) => `Before this comes stretch ${n}`,
  ended: "Here your walk ended",
  began: "Here your walk began",
  stillOnly: "Only still pictures here. This browser cannot show depth.",
  offline: "Only still pictures for now. The part that shows depth did not load.",
  guessed: "The file does not say where you walked. This line is a guess.",
};

export const REFUSALS = {
  "not-a-package": [
    "This is not a saved walk",
    "Choose the zip file that the trainer page saved. Its name ends in -splat.zip. If it is that one, it may not have finished copying.",
  ],
  practice: [
    "This file is from a practice run",
    "A practice run saves no pictures. Train the walk for real and save it again.",
  ],
  newer: [
    "This file is newer than this page",
    "Reload the page to get its latest version, then open the file again.",
  ],
  damaged: [
    "This file is damaged",
    "It may have been cut short while copying. Copy it again from the computer that saved it.",
  ],
  empty: [
    "There is no finished stretch in here",
    "Let the trainer finish at least one stretch, then save the walk again.",
  ],
};
