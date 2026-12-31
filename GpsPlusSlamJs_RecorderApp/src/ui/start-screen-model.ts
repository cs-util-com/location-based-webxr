/**
 * The start screen as plain data: which rows it lists, what the line above
 * its one main button says, and what that button does. The normal recorder
 * and a scan for a splat are two lists of needs for this one model.
 *
 * Pure: state in, view out. `start-screen.ts` draws it.
 *
 * @see start-screen-model.ts.md
 */

import type {
  OlderRecordingsState,
  StartMode,
  StartPage,
  StartScreenState,
} from '../state/start-screen-slice';
import {
  selectCardsToDecide,
  selectSpaceShortfall,
  selectStartBlock,
  type UnfinishedSheetState,
} from '../state/unfinished-sheet-slice';
import type { RecordingOptions } from '../state/recording-options';
import type { StartIcon } from './start-icons';
import { formatBytes } from './format-bytes';
import { plural } from './plural';
import { photosSummary } from './settings-summaries';

/** Why a start is refused while a zip needs a decision. */
export const UNFINISHED_HINT = 'Decide about the incomplete zips first.';

/** Why a start is refused until the check for incomplete zips answered. */
export const UNFINISHED_CHECKING_HINT = 'Checking for incomplete zips.';

/** Why nothing else starts while a recording is loaded for a replay. */
export const REPLAY_LOADING_HINT = 'Loading the recording.';

/** What a recording cannot start without, or asks for. */
export type StartNeed = 'store' | 'ar' | 'camera' | 'place' | 'file';
type NeedState = 'open' | 'ok' | 'left' | 'blocked' | 'cancelled';

/** What a tap does; `page:` opens a page of the second level. */
export type StartAct =
  | `page:${StartPage}`
  | 'open-folder'
  | 'begin'
  | 'ask'
  | 'file'
  | 'enter'
  | 'reload'
  | 'check-again'
  | 'unfold';

export interface StartRow {
  /** Stable: the same row keeps its place and its element. */
  readonly key: string;
  readonly mark: StartIcon | '1' | '2';
  readonly tone: 'now' | 'ok' | 'no' | 'later' | '';
  readonly name: string;
  readonly text: string;
  readonly act?: StartAct;
  readonly quiet?: boolean;
  /** An arrow at the end: it opens something. */
  readonly arrow?: boolean;
  /** Folded away: kept in the list so that it can fold open again. */
  readonly gone: boolean;
}

/** A settled need, folded into a small sign in the panel's head. */
interface StartSign {
  readonly need: StartNeed;
  readonly left: boolean;
  readonly label: string;
}

export interface StartView {
  readonly mode: StartMode;
  readonly title: string;
  readonly sub: string;
  readonly about: boolean;
  /** The stage is as dark as the moment before the camera picture. */
  readonly dark: boolean;
  /** The first visit's lines take room from the drawing. */
  readonly first: boolean;
  readonly head: string;
  readonly hint: string;
  readonly go: string;
  readonly goAct: StartAct;
  /** The hint then is the reason. */
  readonly goDisabled: boolean;
  readonly rows: readonly StartRow[];
  readonly signs: readonly StartSign[];
  readonly unfolded: boolean;
}

export interface StartViewInput {
  readonly start: StartScreenState;
  readonly unfinished: UnfinishedSheetState;
  readonly scenario: string;
  readonly refPoints: number;
  readonly options: RecordingOptions;
  /** Needs that were settled a moment ago: still listed, not yet a sign. */
  readonly justSettled?: ReadonlySet<StartNeed>;
}

const NEED_NAMES: Record<StartNeed, string> = {
  store: 'Browser storage',
  ar: 'AR and depth',
  camera: 'Camera',
  place: 'Location',
  file: 'Place for the file',
};

interface ModeList {
  readonly title: string;
  readonly sub: string;
  readonly needs: readonly StartNeed[];
  readonly why: Partial<Record<StartNeed, string>>;
  readonly quiet: readonly ('older' | 'scenario' | 'settings')[];
}

/** The two lists for the one screen. */
const MODES: Record<StartMode, ModeList> = {
  record: {
    title: 'Record a walk',
    sub: 'Your phone saves photos, depth and GPS in one zip.',
    needs: ['store', 'ar', 'camera', 'place', 'file'],
    why: {
      ar: 'measures your way and the shapes around',
      camera: 'takes the photos',
      place: 'puts the walk on the map',
      file: 'asked every time, each walk is one zip',
    },
    quiet: ['older', 'scenario', 'settings'],
  },
  splat: {
    title: 'First you scan, then your phone does the rest',
    sub: '',
    needs: ['store', 'ar', 'camera', 'place', 'file'],
    why: {
      ar: 'measures shapes while you walk',
      camera: 'takes the photos',
      place: 'optional, puts the scan on a map',
      file: 'keeps your scan safe, asked every time',
    },
    quiet: [],
  },
};
const ASKED: readonly StartNeed[] = ['ar', 'camera', 'place'];

function permissionState(
  start: StartScreenState,
  need: 'ar' | 'camera' | 'place'
): NeedState {
  const { permissions } = start;
  if (permissions === null) return 'open';
  const { ar, camera, place } = {
    ar: permissions.webxr,
    camera: permissions.camera,
    place: permissions.geolocation,
  };
  const { supported, granted } = { ar, camera, place }[need];
  if (granted === true) return 'ok';
  // A scan needs no position: one that did not come in time, or a question
  // that was dismissed, is not asked again.
  const optional = need === 'place' && start.mode === 'splat';
  if (supported && granted === null && !(optional && start.asked)) {
    return 'open';
  }
  return optional ? 'left' : 'blocked';
}

function storeState({ permissions, storage }: StartScreenState): NeedState {
  const refused = permissions?.fileSystem;
  if (storage === 'failed') return 'blocked';
  if (refused && (!refused.supported || refused.granted === false)) {
    return 'blocked';
  }
  return storage === 'ready' ? 'ok' : 'open';
}

const FILE_STATES = {
  open: 'open',
  chosen: 'ok',
  cancelled: 'cancelled',
  failed: 'blocked',
} as const;

function needState(start: StartScreenState, need: StartNeed): NeedState {
  if (need === 'store') return storeState(start);
  if (need === 'file') return FILE_STATES[start.saveFile.status];
  return permissionState(start, need);
}

const isSettled = (state: NeedState): boolean =>
  state === 'ok' || state === 'left';

/** This device can replay, but not record. */
export function cannotRecord(start: StartScreenState): boolean {
  return start.permissions?.webxr.supported === false;
}

/** Why the incomplete recordings hold the next one, as the screen says it.
 *  A list that is being loaded again is `checking`: its old cards may be
 *  about a zip that is complete by now. */
function holdOf(
  state: UnfinishedSheetState
): 'checking' | 'unread' | 'undecided' | null {
  const block = selectStartBlock(state);
  if (block === null) return null;
  if (state.loadFailed) return 'unread';
  return state.loaded || !state.checking ? block : 'checking';
}

type NextStep =
  | 'unfinished'
  | 'unread'
  | 'device'
  | 'older'
  | 'steps'
  | 'store'
  | 'blocked'
  | 'ask'
  | 'file'
  | 'checking'
  | 'open';

/** The one step that is due. */
function nextStep(input: StartViewInput): NextStep {
  const { start, unfinished } = input;
  const hold = holdOf(unfinished);
  if (hold === 'undecided') return 'unfinished';
  if (hold === 'unread') return 'unread';
  if (start.permissions === null) return 'device';
  if (cannotRecord(start)) return 'older';
  if (start.mode === 'splat' && !start.begun) return 'steps';
  const waiting = hold === 'checking' || start.storage === 'opening';
  return openNeed(start) ?? (waiting ? 'checking' : 'open');
}

/** The step of the first need that is not settled. */
function openNeed(start: StartScreenState): NextStep | null {
  if (needState(start, 'store') === 'blocked') return 'store';
  const asked = ASKED.map((need) => needState(start, need));
  if (asked.includes('blocked')) return 'blocked';
  if (asked.includes('open')) return 'ask';
  return isSettled(needState(start, 'file')) ? null : 'file';
}

type RowBody = Omit<StartRow, 'gone' | 'key'>;

function needRow(
  input: StartViewInput,
  need: StartNeed,
  next: NextStep
): RowBody {
  const { start } = input;
  const state = needState(start, need);
  const name = NEED_NAMES[need];
  const why = MODES[start.mode].why[need] ?? '';
  if (need === 'file') return fileRow(start, state, why, next);
  if (state === 'left') {
    return { mark: 'dash', tone: '', name, text: 'left out, that is fine' };
  }
  if (need === 'store') return storeRow(start, state, name);
  if (state === 'ok') {
    return { mark: 'check', tone: 'ok', name, text: 'allowed' };
  }
  if (state === 'blocked') return blockedRow(start, need, name);
  return {
    mark: need,
    tone: next === 'ask' ? 'now' : 'later',
    name,
    text: why,
  };
}

function storeRow(
  start: StartScreenState,
  state: NeedState,
  name: string
): RowBody {
  switch (state) {
    case 'ok':
      return {
        mark: 'check',
        tone: 'ok',
        name,
        text: 'ready, keeps a copy while you record',
      };
    case 'blocked':
      return {
        mark: 'cross',
        tone: 'no',
        name: 'Browser storage cannot be opened',
        text:
          start.permissions?.fileSystem.error ??
          'The recorder keeps a copy there. Reload the page to try again.',
      };
    default:
      return { mark: 'disk', tone: 'later', name, text: 'being opened' };
  }
}

function blockedRow(
  { permissions, arProbeFailed }: StartScreenState,
  need: 'ar' | 'camera' | 'place',
  name: string
): RowBody {
  const row = { mark: 'cross', tone: 'no' } as const;
  if (need === 'ar' && arProbeFailed) {
    return {
      ...row,
      name: 'AR did not start',
      text: 'It may be busy or being updated.',
    };
  }
  const missing = {
    ar: false,
    camera: permissions?.camera.supported === false,
    place: permissions?.geolocation.supported === false,
  }[need];
  return missing
    ? {
        ...row,
        name: `${name} is missing`,
        text: 'This browser does not offer it.',
      }
    : {
        ...row,
        name: `${name} is blocked`,
        text: 'Tap the sign beside the web address and allow it there.',
      };
}

function fileRow(
  start: StartScreenState,
  state: NeedState,
  why: string,
  next: NextStep
): RowBody {
  if (start.saveFile.status === 'chosen') {
    return {
      mark: 'check',
      tone: 'ok',
      name: 'The file has its place',
      text: `${start.saveFile.name}. Tap to change.`,
      act: 'file',
    };
  }
  if (start.saveFile.status === 'failed') {
    return {
      mark: 'cross',
      tone: 'no',
      name: 'The file has no place',
      text: start.saveFile.reason,
    };
  }
  if (state === 'cancelled') {
    return {
      mark: 'file',
      tone: 'now',
      name: 'No place chosen yet',
      text: 'Without one, the recording could get lost.',
    };
  }
  return {
    mark: 'file',
    tone: next === 'file' ? 'now' : 'later',
    name: NEED_NAMES.file,
    text: why,
  };
}

function olderText(older: OlderRecordingsState): string {
  if (older.folder.status === 'none' || older.folder.status === 'failed') {
    return 'replay them, or see them on a map';
  }
  return `${plural(older.recordings.length, 'recording')}, replay or see on a map`;
}

/** What the scenario row says under its name. */
function scenarioText(input: StartViewInput): string {
  const { start, refPoints } = input;
  const points =
    refPoints > 0
      ? plural(refPoints, 'reference point')
      : start.firstVisit
        ? 'groups walks at the same place'
        : 'no reference points saved';
  return start.notes.trim() === '' ? points : `${points}, with notes`;
}

function quietRow(
  input: StartViewInput,
  key: 'older' | 'scenario' | 'settings'
): RowBody {
  const common = { tone: '', quiet: true, arrow: true } as const;
  switch (key) {
    case 'older':
      return {
        ...common,
        mark: 'play',
        name: 'Older recordings',
        text: olderText(input.start.older),
        act: 'page:older',
      };
    case 'scenario':
      return {
        ...common,
        mark: 'group',
        name: `Scenario: ${input.scenario}`,
        text: scenarioText(input),
        act: 'page:scenario',
      };
    case 'settings':
      return {
        ...common,
        mark: 'tune',
        name: 'Settings',
        text: photosSummary(input.options),
        act: 'page:settings',
      };
  }
}

/** The space warning, one line; null when there is room or nothing known. */
export function spaceText(state: UnfinishedSheetState): string | null {
  const shortfall = selectSpaceShortfall(state);
  if (shortfall === null) return null;
  const what = shortfall.includesRewrite
    ? 'complete a zip and record 20 minutes'
    : 'record 20 minutes';
  return `${formatBytes(shortfall.freeBytes)} free, about ${formatBytes(shortfall.neededBytes)} needed to ${what}`;
}

/** The warnings above the needs; each is gone while it does not hold. */
function warningRows(input: StartViewInput, next: NextStep): StartRow[] {
  const { start, unfinished } = input;
  const open = selectCardsToDecide(unfinished).length;
  const space = spaceText(unfinished);
  return [
    {
      key: 'unfinished',
      gone: next !== 'unfinished',
      mark: 'warn',
      tone: 'no',
      name:
        open === 0
          ? 'Complete copies wait to be freed'
          : open === 1
            ? '1 recording is not safe yet'
            : `${open} recordings are not safe yet`,
      text:
        open === 0
          ? 'their zips are complete'
          : 'part of it may be only in this browser',
      act: 'page:unfinished',
      arrow: true,
    },
    {
      key: 'unread',
      gone: next !== 'unread',
      mark: 'warn',
      tone: 'no',
      name: 'Browser storage could not be read',
      text: unfinished.failedAgain
        ? 'It failed again. Nothing was deleted. Reload the page if this stays.'
        : 'Nothing was deleted.',
    },
    {
      key: 'space',
      gone: space === null,
      mark: 'disk',
      tone: 'now',
      name: 'Phone storage is low',
      text: space ?? '',
    },
    {
      key: 'ar-failed',
      gone: start.ar !== 'failed',
      mark: 'cross',
      tone: 'no',
      name: 'AR did not open',
      text: start.arReason,
    },
    {
      key: 'noar',
      gone: !cannotRecord(start),
      mark: 'dash',
      tone: '',
      name: 'This device cannot record',
      text: 'Recording needs Chrome on an Android phone with AR. No iPhone or iPad browser has it.',
    },
  ];
}

function stepRows(start: StartScreenState, next: NextStep): StartRow[] {
  if (start.mode !== 'splat') return [];
  const gone = next !== 'steps';
  return [
    {
      key: 'step1',
      gone,
      mark: '1',
      tone: 'now',
      name: 'You scan',
      text: 'walk and look, about two minutes',
    },
    {
      key: 'step2',
      gone,
      mark: '2',
      tone: '',
      name: 'Your phone makes it 3D',
      text: 'by itself, about 12 minutes',
    },
  ];
}

interface Words {
  readonly head: string;
  readonly hint: string;
  readonly go: string;
  readonly goAct: StartAct;
  readonly goDisabled?: boolean;
}

const COUNTS = ['', 'one short question', 'two short questions'] as const;

function askWords(start: StartScreenState, splat: boolean): Words {
  const open = ASKED.filter((n) => needState(start, n) === 'open').length;
  const hint = start.asking
    ? 'Your browser asks you now.'
    : start.stillRefused
      ? 'A question was not answered yet.'
      : `Your browser now asks you ${COUNTS[open] ?? 'three short questions'}.`;
  return {
    head: splat ? 'Before you scan' : 'Before you record',
    hint,
    go: 'Allow access',
    goAct: 'ask',
    goDisabled: start.asking,
  };
}

function blockedWords(start: StartScreenState, splat: boolean): Words {
  const blocked = ASKED.filter((n) => needState(start, n) === 'blocked');
  const several = blocked.length > 1;
  const onlyProbe = !several && blocked[0] === 'ar' && start.arProbeFailed;
  return {
    head: several ? 'Some things are in the way' : 'One thing is in the way',
    hint: start.asking
      ? 'Your browser is asked again.'
      : start.stillRefused && !onlyProbe
        ? 'It is still blocked. Allow it at the sign beside the web address.'
        : cannotRun(splat),
    go: 'Try again',
    goAct: 'ask',
    goDisabled: start.asking,
  };
}

function openWords(start: StartScreenState, splat: boolean): Words {
  if (start.ar === 'failed') {
    return {
      head: 'Not open yet',
      hint: 'Nothing is lost. The place for your file is kept.',
      go: 'Try again',
      goAct: 'enter',
    };
  }
  return {
    head: splat ? 'Ready to scan' : 'Ready to record',
    hint:
      start.ar === 'opening'
        ? 'AR is opening.'
        : 'The screen is black for a moment, then you see the camera.',
    go: 'Open AR',
    goAct: 'enter',
    goDisabled: start.ar === 'opening',
  };
}

function olderWords(older: OlderRecordingsState): Words {
  const open =
    older.folder.status === 'open' || older.folder.status === 'reading';
  return {
    head: 'Replay only',
    hint: open
      ? 'Your folder is open.'
      : 'Your recordings stay on this device.',
    go: open ? 'Choose a recording' : 'Open recordings folder',
    goAct: open ? 'page:older' : 'open-folder',
  };
}

const cannotRun = (splat: boolean): string =>
  `${splat ? 'The scan' : 'A recording'} cannot run without it.`;

function unfinishedWords({ unfinished }: StartViewInput): Words {
  const open = selectCardsToDecide(unfinished).length;
  return {
    head: 'Save these first',
    hint: 'A new recording can start once each one has a decision.',
    go: open <= 1 ? 'Look at it' : `Look at the ${open} recordings`,
    goAct: 'page:unfinished',
  };
}

function unreadWords({ unfinished }: StartViewInput): Words {
  return {
    head: 'One check is missing',
    hint: unfinished.checking
      ? UNFINISHED_CHECKING_HINT
      : 'A new recording waits until the check for incomplete zips has run.',
    go: 'Try again',
    goAct: 'check-again',
    goDisabled: unfinished.checking,
  };
}

/** The panel's words for each step. */
const WORDS: Record<
  NextStep,
  (input: StartViewInput, splat: boolean) => Words
> = {
  unfinished: unfinishedWords,
  unread: unreadWords,
  device: (_, splat) => ({
    head: splat ? 'Before you scan' : 'Before you record',
    hint: 'Checking what this device can do.',
    go: 'Allow access',
    goAct: 'ask',
    goDisabled: true,
  }),
  older: ({ start }) => olderWords(start.older),
  steps: () => ({
    head: 'Two steps',
    hint: 'Nothing is uploaded. It all happens on this phone.',
    go: 'Start scanning',
    goAct: 'begin',
  }),
  store: (_, splat) => ({
    head: 'One thing is in the way',
    hint: cannotRun(splat),
    go: 'Reload the page',
    goAct: 'reload',
  }),
  blocked: ({ start }, splat) => blockedWords(start, splat),
  ask: ({ start }, splat) => askWords(start, splat),
  file: (_, splat) => ({
    head: splat ? 'Almost ready' : 'One tap missing',
    hint: 'Your phone now shows its folders. Just tap Save.',
    go: 'Choose where to save',
    goAct: 'file',
  }),
  checking: ({ start }, splat) => ({
    ...openWords({ ...start, ar: 'closed' }, splat),
    head: 'Almost ready',
    hint: UNFINISHED_CHECKING_HINT,
    goDisabled: true,
  }),
  open: ({ start }, splat) => openWords(start, splat),
};

/** A need is folded away once it is settled, but the file of a recording,
 *  which says where the walk goes, and one that was settled just now. */
function isFolded(input: StartViewInput, need: StartNeed): boolean {
  const { start, justSettled } = input;
  if (need === 'store') return needState(start, need) !== 'blocked';
  if (need === 'file' && start.mode === 'record') return false;
  return isSettled(needState(start, need)) && !justSettled?.has(need);
}

function signOf(start: StartScreenState, need: StartNeed): StartSign {
  const left = needState(start, need) === 'left';
  return {
    need,
    left,
    label: `${NEED_NAMES[need]} ${left ? 'left out' : 'settled'}`,
  };
}

function titleOf(start: StartScreenState, next: NextStep): string {
  if (cannotRecord(start)) return 'Replay a walk';
  if (start.mode === 'splat' && !start.begun && next !== 'unfinished') {
    return 'Scan something and get it in 3D';
  }
  return MODES[start.mode].title;
}

function rowsOf(
  input: StartViewInput,
  next: NextStep,
  isGone: (need: StartNeed) => boolean
): StartRow[] {
  const { start } = input;
  const mode = MODES[start.mode];
  return [
    ...warningRows(input, next),
    ...stepRows(start, next),
    ...mode.needs.map((need) => ({
      ...needRow(input, need, next),
      key: need,
      gone: isGone(need),
    })),
    ...mode.quiet.map((key) => ({
      ...quietRow(input, key),
      key,
      gone: key === 'scenario' && cannotRecord(start),
    })),
  ];
}

function wordsOf(input: StartViewInput, next: NextStep): Words {
  const words = WORDS[next](input, input.start.mode === 'splat');
  return words.goAct === 'enter' && input.start.replay === 'loading'
    ? { ...words, hint: REPLAY_LOADING_HINT, goDisabled: true }
    : words;
}

/** Everything the start screen shows for this state. */
export function startView(input: StartViewInput): StartView {
  const { start } = input;
  const mode = MODES[start.mode];
  const next = nextStep(input);
  const splat = start.mode === 'splat';
  const listed = !cannotRecord(start) && !(splat && !start.begun);
  const folded = mode.needs.filter(
    (need) => need !== 'store' && isFolded(input, need)
  );
  const foldable = listed && folded.length > 0;
  const unfolded = start.unfolded && foldable;
  const words = wordsOf(input, next);
  return {
    mode: start.mode,
    title: titleOf(start, next),
    sub: start.firstVisit ? mode.sub : '',
    about: !splat,
    dark: next === 'open' && start.ar !== 'failed',
    first: start.firstVisit || splat,
    ...words,
    // A disabled button's hint is its reason, so a problem waits for it.
    hint: words.goDisabled ? words.hint : (start.problem ?? words.hint),
    goDisabled: words.goDisabled ?? false,
    unfolded,
    signs: foldable ? folded.map((need) => signOf(start, need)) : [],
    rows: rowsOf(
      input,
      next,
      (need) => !listed || (isFolded(input, need) && !unfolded)
    ),
  };
}

/** The needs that are settled, for the drawing to tell which just became
 *  so. The storage never shows as one. */
export function settledNeeds(start: StartScreenState): StartNeed[] {
  return MODES[start.mode].needs.filter(
    (need) => need !== 'store' && isSettled(needState(start, need))
  );
}
