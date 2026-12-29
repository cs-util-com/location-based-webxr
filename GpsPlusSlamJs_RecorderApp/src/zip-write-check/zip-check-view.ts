/**
 * What the zip write check shows for a state: words, colour, buttons.
 *
 * @see zip-check-view.ts.md
 */

import {
  DEFAULT_MB,
  isOver,
  MAX_MB,
  ROUNDS,
  seconds,
  selectLargerMb,
  selectStep,
  selectWaitForSwap,
  type Round,
  type WritePart,
  type ZipCheckState,
} from './zip-check-slice';
import type { Verdict } from './zip-check-verdict';

export type ZipCheckAction =
  | {
      readonly do: 'make';
      readonly mb: number;
      readonly where: 'pick' | 'same';
    }
  | { readonly do: 'add' | 'check' | 'nextRound' | 'startAgain' | 'copy' };

export interface ViewButton {
  readonly label: string;
  readonly action: ZipCheckAction;
}

export interface ZipCheckView {
  readonly tone: 'plain' | 'good' | 'bad' | 'alarm';
  readonly roundLine: string;
  readonly headline: string;
  readonly lines: readonly string[];
  /** 0 to 1, or null for no bar. */
  readonly progress: number | null;
  readonly primary: ViewButton | null;
  readonly secondary: ViewButton | null;
}

const PARTS: Readonly<Record<WritePart, string>> = {
  1: 'copying the old file',
  2: 'adding the new data',
  3: 'putting the new file in place',
};

/** `?mb=`, a whole number from 1 to {@link MAX_MB}; anything else is the
 *  default. */
export function requestedMb(search: string): number {
  const mb = Number(new URLSearchParams(search).get('mb'));
  return Number.isInteger(mb) && mb >= 1 && mb <= MAX_MB ? mb : DEFAULT_MB;
}

export function viewOf(state: ZipCheckState, wantedMb: number): ZipCheckView {
  const view =
    state.busy === null ? idleView(state, wantedMb) : busyView(state);
  return state.message === null
    ? view
    : { ...view, lines: [state.message, ...view.lines] };
}

function roundLine(state: ZipCheckState): string {
  const cut = state.rounds.length;
  const round = state.shown?.counted ? cut : Math.min(cut + 1, ROUNDS);
  return `Round ${round} of ${ROUNDS}. Closed during the write: ${cut}`;
}

function busyView(state: ZipCheckState): ZipCheckView {
  const { kind, done, total } = state.busy ?? {
    kind: 'check',
    done: 0,
    total: 1,
  };
  if (kind === 'write') return writingView(state);
  const making = kind === 'make';
  return {
    tone: 'plain',
    roundLine: roundLine(state),
    headline: making ? 'Making the test file' : 'Checking the file',
    lines: [
      making && done === total
        ? 'Saving it. Please wait.'
        : `${done} of ${total}. Keep this page open.`,
    ],
    progress: done / total,
    primary: null,
    secondary: null,
  };
}

function writingView(state: ZipCheckState): ZipCheckView {
  const { part, seenMs } = state.write ?? { part: 1, seenMs: 0 };
  const wait = selectWaitForSwap(state) && part < 3;
  return {
    tone: wait ? 'plain' : 'alarm',
    roundLine: roundLine(state),
    headline: wait
      ? 'Wait. Do not close Chrome yet.'
      : 'Close Chrome now: open the app overview and swipe it away.',
    lines: [
      `Writing for ${seconds(seenMs)}`,
      `Part ${part} of 3: ${PARTS[part]}`,
    ],
    progress: null,
    primary: null,
    secondary: null,
  };
}

function idleView(state: ZipCheckState, wantedMb: number): ZipCheckView {
  const base = {
    tone: 'plain',
    roundLine: roundLine(state),
    progress: null,
    secondary: null,
  } as const;
  switch (selectStep(state)) {
    case 'make':
      return {
        ...base,
        headline: 'Make a test file',
        lines: [
          `It takes ${wantedMb} MB on this phone, and as much again while it is written. Choose where to save it.`,
        ],
        primary: {
          label: 'Make the test file',
          action: { do: 'make', mb: wantedMb, where: 'pick' },
        },
      };
    case 'add':
      return { ...base, ...addView(state) };
    case 'check':
      return {
        ...base,
        headline: 'Is the file still whole?',
        lines: ['Chrome may ask for permission. Allow it.'],
        primary: { label: 'Check the file', action: { do: 'check' } },
      };
    case 'result':
      return { ...base, ...resultView(state) };
  }
}

function addView(
  state: ZipCheckState
): Pick<ZipCheckView, 'headline' | 'lines' | 'primary' | 'secondary'> {
  const larger = selectLargerMb(state);
  const add = { do: 'add' } as const;
  if (larger !== null) {
    return {
      headline: 'The write is too short to be hit by hand',
      lines: ['A larger file makes it longer. It replaces the test file.'],
      primary: {
        label: `Make it ${larger} MB`,
        action: { do: 'make', mb: larger, where: 'same' },
      },
      secondary: { label: 'Go on with this size', action: add },
    };
  }
  return {
    headline: 'Now add to the file',
    lines: [
      selectWaitForSwap(state)
        ? 'This time wait until the page tells you to close Chrome. Then swipe it away at once.'
        : 'When the writing starts, close Chrome at once: open the app overview and swipe it away.',
      'Then open this page again.',
    ],
    primary: { label: 'Add to the file', action: add },
    secondary: null,
  };
}

const VERDICTS: Readonly<Record<Verdict['kind'], string>> = {
  'old-whole': 'Good: the old file is whole',
  'new-whole': 'Good: the new file is whole',
  broken: 'BROKEN',
  gone: 'GONE',
};

const isGood = (verdict: Verdict): boolean =>
  verdict.kind === 'old-whole' || verdict.kind === 'new-whole';

/** What is wrong, at most five lines of it. */
function problemLines(verdict: Verdict): string[] {
  if (verdict.kind === 'gone') {
    return [`The file cannot be opened. ${verdict.reason}`];
  }
  if (verdict.kind !== 'broken') return [];
  const rest = verdict.problems.length - 5;
  return [
    ...verdict.problems.slice(0, 5),
    ...(rest > 0 ? [`and ${rest} more`] : []),
  ];
}

function resultView(
  state: ZipCheckState
): Pick<ZipCheckView, 'tone' | 'headline' | 'lines' | 'primary' | 'secondary'> {
  const shown = state.shown;
  if (shown === null) throw new Error('no result to show');
  const over = isOver(state);
  return {
    // At the end the colour stands for all rounds, not for the last one.
    tone: (over
      ? state.rounds.map((round) => round.verdict)
      : [shown.verdict]
    ).every(isGood)
      ? 'good'
      : 'bad',
    headline: VERDICTS[shown.verdict.kind],
    lines: [
      ...problemLines(shown.verdict),
      ...(shown.counted ? [] : ['This one does not count as a round.']),
      ...(over ? [summaryLine(state.rounds)] : []),
    ],
    primary: over
      ? { label: 'Copy result', action: { do: 'copy' } }
      : { label: 'Next round', action: { do: 'nextRound' } },
    secondary: over
      ? { label: 'Start again', action: { do: 'startAgain' } }
      : null,
  };
}

/** One line over all rounds. It names part 3, because a run that never cut
 *  it has not tested the moment the old file is replaced. */
function summaryLine(rounds: readonly Round[]): string {
  const count = (kind: Verdict['kind']): number =>
    rounds.filter((round) => round.verdict.kind === kind).length;
  const swaps = rounds.filter((round) => round.part === 3).length;
  return (
    `${rounds.length} rounds: old file whole ${count('old-whole')}, ` +
    `new file whole ${count('new-whole')}, broken ${count('broken')}, ` +
    `gone ${count('gone')}. Closed in the last part of the write: ${swaps}` +
    (swaps === 0 ? ' (that part is not tested).' : '.')
  );
}

/** The text of "Copy result". */
export function reportText(
  state: ZipCheckState,
  environment: { readonly browser: string; readonly build: string }
): string {
  const { file, rounds } = state;
  return [
    'Zip write check',
    `Browser: ${environment.browser}`,
    `Page build: ${environment.build}`,
    summaryLine(rounds),
    ...rounds.map(
      (round, i) =>
        `Round ${i + 1}: ${[VERDICTS[round.verdict.kind], ...problemLines(round.verdict)].join(' | ')}; ` +
        `closed after about ${seconds(round.seenMs)} in part ${round.part} (${PARTS[round.part]}); test file ${round.mb} MB, new entry 1 MB`
    ),
    ...(file === null
      ? []
      : [
          `Last write that finished: ${file.writeMs === null ? 'only the making of the file' : seconds(file.writeMs)}, its part 3 took ${seconds(file.swapMs)}`,
        ]),
  ].join('\n');
}
