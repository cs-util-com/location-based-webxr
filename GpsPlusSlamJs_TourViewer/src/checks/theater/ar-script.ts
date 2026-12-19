/**
 * What the check page asks for inside AR, one thing after the other, and
 * which of it is asked for at a given time.
 *
 * Sidecar: `ar-script.ts.md`.
 */

export type SegmentKind =
  "room" | "speak" | "listen" | "still" | "walk" | "fast" | "rest" | "swing";

export interface Segment {
  readonly id: string;
  readonly kind: SegmentKind;
  readonly seconds: number;
  /** Placeholder characters shown, each with its own sounding tone. */
  readonly characters: number;
  /** The one thing to do, as the screen says it. */
  readonly title: string;
}

/**
 * The first part of each segment is left out of every measurement: the
 * person is still reading, and sound and motion are not aligned yet.
 */
export const LEAD_MS = 1500;

/** The characters a recording may have to play beside it. */
const CAST_SIZES = [0, 2, 5] as const;

function movesWith(characters: number): Segment[] {
  const segment = (
    kind: SegmentKind,
    seconds: number,
    title: string,
  ): Segment => ({
    id: `${kind}-${characters}`,
    kind,
    seconds,
    characters,
    title,
  });
  return [
    segment("still", 5, "Hold the phone still."),
    segment("walk", 7, "Walk around slowly."),
    segment("fast", 8, "Nod and turn the phone FAST, like a wild puppet."),
  ];
}

/** Microphone and motion together; longer than a minute. */
export const MIC_SCRIPT: readonly Segment[] = [
  {
    id: "room",
    kind: "room",
    seconds: 6,
    characters: 0,
    title: "Stay silent and hold still.",
  },
  {
    id: "speak",
    kind: "speak",
    seconds: 6,
    characters: 0,
    title: "Count out loud: one, two, three ...",
  },
  {
    id: "listen",
    kind: "listen",
    seconds: 7,
    characters: 2,
    title: "Stay silent. Listen to the tones.",
  },
  ...CAST_SIZES.flatMap(movesWith),
];

/** One more than the five the answer needs, so one may go wrong. */
const TAKES = 6;

export const TAKE_SCRIPT: readonly Segment[] = Array.from(
  { length: TAKES },
  (_, i): Segment[] => [
    {
      id: `rest-${i + 1}`,
      kind: "rest",
      seconds: 2,
      characters: 0,
      title: `Get ready for swing ${i + 1} of ${TAKES}.`,
    },
    {
      id: `swing-${i + 1}`,
      kind: "swing",
      seconds: 4,
      characters: 0,
      title: "Swing the phone sideways ONCE and stop it hard in your palm.",
    },
  ],
).flat();

export interface ScriptPosition {
  readonly index: number;
  readonly segment: Segment;
  readonly leftMs: number;
}

/** What is asked for `elapsedMs` after the start; `null` after the end. */
export function segmentAt(
  script: readonly Segment[],
  elapsedMs: number,
): ScriptPosition | null {
  let endMs = 0;
  for (const [index, segment] of script.entries()) {
    endMs += segment.seconds * 1000;
    if (elapsedMs < endMs) return { index, segment, leftMs: endMs - elapsedMs };
  }
  return null;
}
