/**
 * @vitest-environment jsdom
 */
import { configureStore } from '@reduxjs/toolkit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UnfinishedSheetActions } from '../recording/unfinished-sheet-actions';
import {
  cardSettled,
  cardStatsFound,
  cardZipMatched,
  dialogOpened,
  freeCompleteStarted,
  lossStarted,
  matchScanFinished,
  matchScanNoticed,
  matchScanProgressed,
  matchScanStarted,
  queueStarted,
  queueStopped,
  selectStartBlock,
  spaceChecked,
  unfinishedLoaded,
  unfinishedLoadFailed,
  unfinishedLoadStarted,
  unfinishedSheetReducer,
  writeProgressed,
  writeStarted,
} from '../state/unfinished-sheet-slice';
import { createStoreRef } from '../state/store-ref';
import {
  cardHeading,
  formatBytes,
  sheetShown,
  wireUnfinishedSheet,
  type UnfinishedSheetRoots,
} from './unfinished-sheet';

const A = { scenarioName: 'park', sessionName: 'recording-a' };
const B = { scenarioName: 'park', sessionName: 'recording-b' };
const keyA = 'scenarios/park/recording-a';
const keyB = 'scenarios/park/recording-b';

function routingReducer(
  state = { currentScreen: 'setup' },
  action: { type: string; payload?: string }
) {
  return action.type === 'screen'
    ? { currentScreen: action.payload ?? 'setup' }
    : state;
}

function makeStore() {
  return configureStore({
    reducer: {
      unfinishedSheet: unfinishedSheetReducer,
      routing: routingReducer,
    },
  });
}

function fakeActions(): UnfinishedSheetActions {
  return {
    refresh: vi.fn(() => Promise.resolve()),
    complete: vi.fn(() => Promise.resolve()),
    completeAll: vi.fn(),
    openGuide: vi.fn(),
    closeGuide: vi.fn(),
    askLoss: vi.fn(),
    confirmLoss: vi.fn(() => Promise.resolve()),
    matchFolder: vi.fn(() => Promise.resolve()),
    matchFiles: vi.fn(() => Promise.resolve()),
    cancelMatch: vi.fn(),
    askFreeComplete: vi.fn(),
    confirmFreeComplete: vi.fn(() => Promise.resolve()),
    closeDialog: vi.fn(),
    close: vi.fn(),
  };
}

function roots(): UnfinishedSheetRoots {
  document.body.innerHTML = `
    <div id="bd" class="hidden"></div><section id="sheet" class="uz hidden"></section>
    <div id="scrim" class="hidden"></div><div id="dlg" class="uz"></div>
    <p id="space" class="hidden"></p>`;
  const get = (id: string) => document.getElementById(id) as HTMLElement;
  return {
    backdrop: get('bd'),
    sheet: get('sheet'),
    scrim: get('scrim'),
    dialog: get('dlg'),
    setupSpaceLine: get('space'),
  };
}

function setup() {
  const store = makeStore();
  const ref = createStoreRef(store);
  const r = roots();
  const actions = fakeActions();
  const blocking = vi.fn();
  wireUnfinishedSheet(ref, r, actions, blocking, selectStartBlock);
  const load = () =>
    store.dispatch(
      unfinishedLoaded({
        entries: [{ ...A, recordedAt: 5000, fileName: 'a.zip' }],
        unlisted: [{ ...B, recordedAt: null }],
      })
    );
  const click = (act: string, key?: string) => {
    const sel = `button[data-act="${act}"]${key ? `[data-key="${key}"]` : ''}`;
    const b = document.querySelector<HTMLButtonElement>(sel);
    if (!b) throw new Error(`no button ${sel}`);
    b.click();
  };
  return { store, ref, r, actions, blocking, load, click };
}

const text = (node: Element) => node.textContent ?? '';

describe('unfinished sheet view', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  // Why this test matters: the sheet blocks only where Enter AR is, and a
  // failed load must show (and block), not leave an empty screen.
  it('shows on the setup screen with cards or a failed load', () => {
    const empty = unfinishedSheetReducer(undefined, { type: 'x' });
    expect(sheetShown(empty, 'setup')).toBe(false);
    const failed = unfinishedSheetReducer(empty, unfinishedLoadFailed());
    expect(sheetShown(failed, 'setup')).toBe(true);
    expect(sheetShown(failed, 'ar')).toBe(false);
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB');
    expect(formatBytes(1536 * 1024 * 1024)).toBe('1.5 GB');
    expect(
      cardHeading({
        ...A,
        key: keyA,
        listed: true,
        recordedAt: null,
        fileName: null,
        stats: null,
        zipMatch: null,
        phase: 'open',
        notice: null,
        progress: null,
      }).title
    ).toBe('recording-a');
  });

  // Why this test matters: the page loads the list on each store attach and
  // blocks Enter AR until the load is known and every card is decided;
  // until then the hint says it is still checking, not that a decision
  // is needed.
  it('loads on attach and reports blocking', () => {
    const t = setup();
    expect(t.actions.refresh).toHaveBeenCalledTimes(1);
    expect(t.blocking).toHaveBeenLastCalledWith('checking');
    t.load();
    expect(t.r.sheet.classList.contains('hidden')).toBe(false);
    expect(t.r.backdrop.classList.contains('hidden')).toBe(false);
    expect(t.blocking).toHaveBeenLastCalledWith('undecided');
    t.ref.set(makeStore());
    expect(t.actions.refresh).toHaveBeenCalledTimes(2);
    expect(t.r.sheet.classList.contains('hidden')).toBe(true);
  });

  // Why this test matters: a load counts every recording folder in the
  // browser storage; a store that goes to recording at once (Start) must
  // not pay for it, and loads once it shows the setup screen.
  it('loads only once the store shows the setup screen', () => {
    const t = setup();
    const recording = makeStore();
    recording.dispatch({ type: 'screen', payload: 'ar' });
    t.ref.set(recording);
    expect(t.actions.refresh).toHaveBeenCalledTimes(1);
    recording.dispatch({ type: 'screen', payload: 'setup' });
    expect(t.actions.refresh).toHaveBeenCalledTimes(2);
    recording.dispatch({ type: 'screen', payload: 'ar' });
    recording.dispatch({ type: 'screen', payload: 'setup' });
    expect(t.actions.refresh).toHaveBeenCalledTimes(2);
  });

  // Why this test matters: each card names the zip first, fills its counts
  // later, labels an unlisted folder "Status unknown", and offers the
  // three ways out.
  it('draws cards with names first and counts later', () => {
    const t = setup();
    t.load();
    const cards = t.r.sheet.querySelectorAll('article.card');
    expect(cards).toHaveLength(2);
    expect(text(t.r.sheet.querySelector('h1') as Element)).toBe(
      '1 zip on your phone is incomplete'
    );
    expect(text(cards[0] as Element)).toContain('a.zip');
    expect(text(cards[0] as Element)).toContain('Counting the browser copy');
    expect(text(cards[1] as Element)).toContain('Status unknown');
    expect(cards[1]?.classList.contains('calm')).toBe(true);
    t.store.dispatch(
      cardStatsFound({ key: keyA, images: 4, bytes: 2 * 1024 * 1024 })
    );
    expect(text(t.r.sheet)).toContain('4 images, 2.0 MB in the browser copy');
    t.click('guide', keyA);
    expect(t.actions.openGuide).toHaveBeenCalledWith(keyA);
    t.click('new-file', keyA);
    expect(t.actions.complete).toHaveBeenCalledWith(keyA, 'new-file');
    t.click('loss', keyB);
    expect(t.actions.askLoss).toHaveBeenCalledWith([keyB]);
    t.click('complete-all');
    expect(t.actions.completeAll).toHaveBeenCalled();
    t.click('loss-all');
    expect(t.actions.askLoss).toHaveBeenLastCalledWith([]);
  });

  // Why this test matters: a folder without a list entry may well hold a
  // complete zip; the sheet must not count or word it as incomplete. It
  // sits under its own calmer group, and the title and intro stay true
  // for a mix and for unknown ones alone.
  it('words status-unknown recordings apart from incomplete ones', () => {
    const t = setup();
    t.load();
    const groups = [...t.r.sheet.querySelectorAll('h2.group-title')].map(
      (g) => g.firstChild?.textContent
    );
    expect(groups).toEqual([
      'Zip incomplete',
      'Status unknown, maybe complete',
    ]);
    const intro = text(t.r.sheet.querySelector('#uz-intro') as Element);
    expect(intro).toContain('Part of each recording under "Zip incomplete"');
    expect(intro).toContain('their zip may be complete');

    const unknownOnly = setup();
    unknownOnly.store.dispatch(
      unfinishedLoaded({
        entries: [],
        unlisted: [
          { ...A, recordedAt: null },
          { ...B, recordedAt: null },
        ],
      })
    );
    const sheet = unknownOnly.r.sheet;
    expect(text(sheet.querySelector('h1') as Element)).toBe(
      '2 recordings need a decision'
    );
    expect(text(sheet.querySelector('#uz-intro') as Element)).toContain(
      'their zips may be complete or not'
    );
    expect(text(sheet)).not.toContain('incomplete');
    expect(sheet.querySelector('details.why')).toBeNull();
  });

  // Why this test matters: an unmatched card with no stored zip name must
  // show a UTC name hint derived from its folder timestamp instead of "Zip
  // name not known", along with the short explanation of why it is not exact.
  it('shows a UTC name hint and reason line on unmatched cards with a start time', () => {
    const t = setup();
    const timed = {
      scenarioName: 'park',
      sessionName: 'recording-2026-11-24_00-05-00utc',
    };
    t.store.dispatch(
      unfinishedLoaded({
        entries: [],
        unlisted: [{ ...timed, recordedAt: Date.UTC(2026, 10, 24, 0, 5, 0) }],
      })
    );
    const card = t.r.sheet.querySelector('article.card') as Element;
    expect(text(card)).toContain(
      'probably named 2026-11-23_23-… or 2026-11-24_00-…utc.zip'
    );
    expect(text(card)).not.toContain('Zip name not known');
    expect(text(card)).toContain('UTC');
    expect(text(card)).toContain('save dialog');
    expect(text(card)).toContain('rename');
  });

  // Why this test matters: while a zip is written the user sees progress
  // and no other action can start.
  it('shows progress and disables every action while writing', () => {
    const t = setup();
    t.load();
    t.store.dispatch(writeStarted(keyA));
    expect(text(t.r.sheet)).toContain('Opening the file');
    t.store.dispatch(
      writeProgressed({ key: keyA, filesDone: 3, filesTotal: 4 })
    );
    expect(text(t.r.sheet)).toContain('Writing file 3 of 4');
    expect(
      t.r.sheet
        .querySelector('[role="progressbar"]')
        ?.getAttribute('aria-valuenow')
    ).toBe('75');
    const enabled = [...t.r.sheet.querySelectorAll('button')].filter(
      (b) => !b.disabled
    );
    expect(enabled).toEqual([]);
  });

  // Why this test matters: an accepted loss deletes in the background; its
  // card must say so and no button may start anything until it settles.
  it('shows the deleting cards and disables every action', () => {
    const t = setup();
    t.load();
    t.store.dispatch(lossStarted([keyB]));
    const card = t.r.sheet.querySelector(
      `article[data-key="${keyB}"]`
    ) as Element;
    expect(text(card)).toContain('Deleting the browser copy');
    expect(card.querySelector('[role="status"]')).not.toBeNull();
    const enabled = [...t.r.sheet.querySelectorAll('button')].filter(
      (b) => !b.disabled
    );
    expect(enabled).toEqual([]);
    expect(text(t.r.sheet)).toContain('Deleting…');
  });

  // Why this test matters: freeing several browser copies reads each zip
  // again first, which takes a while per card, and a loss for all deletes
  // one card after the other; the foot says how many are left so the sheet
  // does not look stalled.
  it('counts the cards left while several browser copies are deleted', () => {
    const t = setup();
    t.load();
    t.store.dispatch(lossStarted([keyA, keyB]));
    expect(text(t.r.sheet)).toContain('Deleting, 2 left…');

    const f = setup();
    f.load();
    for (const key of [keyA, keyB]) {
      f.store.dispatch(
        cardZipMatched({
          key,
          match: {
            status: 'complete',
            identity: 'same',
            fileName: `${key}.zip`,
            zipBytes: 1024,
            filesChecked: 5,
            filesFound: 5,
          },
        })
      );
    }
    f.store.dispatch(freeCompleteStarted([keyA, keyB]));
    expect(text(f.r.sheet)).toContain('Deleting, 2 left…');
  });

  // Why this test matters: a load can drop the cards an open dialog is
  // about (it was opened, the sheet hidden, and the recordings went). The
  // sheet must not break drawing it, and the dialog must close.
  it('closes a dialog whose cards a load dropped', () => {
    const t = setup();
    t.load();
    t.store.dispatch(dialogOpened({ kind: 'loss', keys: [keyB] }));
    expect(text(t.r.dialog)).toContain('Delete the browser copy');
    expect(() =>
      t.store.dispatch(
        unfinishedLoaded({
          entries: [{ ...A, recordedAt: 5000, fileName: 'a.zip' }],
          unlisted: [],
        })
      )
    ).not.toThrow();
    expect(t.r.dialog.childElementCount).toBe(0);
    expect(t.r.scrim.classList.contains('hidden')).toBe(true);
    expect(t.actions.closeDialog).toHaveBeenCalled();
  });

  // Why this test matters: a load that drops every card hides the sheet
  // too. The dialog must still close then, or it stays open in the store
  // and comes back over nothing when a later card shows the sheet again.
  it('closes a dialog whose cards all went, though the sheet hides', () => {
    const t = setup();
    t.load();
    t.store.dispatch(dialogOpened({ kind: 'guide', key: keyA }));
    t.store.dispatch(unfinishedLoaded({ entries: [], unlisted: [] }));
    expect(t.r.sheet.classList.contains('hidden')).toBe(true);
    expect(t.actions.closeGuide).toHaveBeenCalled();
  });

  // Why this test matters: the foot's loss link must name what it acts on:
  // all of several, the one left, and nothing at all once every open card
  // is deleting (never "Accept loss for all 0").
  it('labels the foot loss link by the open cards left', () => {
    const t = setup();
    t.load();
    const link = () =>
      t.r.sheet.querySelector<HTMLButtonElement>('button[data-act="loss-all"]');
    expect(link()?.textContent).toBe('Accept loss for all 2…');
    t.store.dispatch(lossStarted([keyB]));
    t.store.dispatch(
      cardSettled({
        key: keyB,
        phase: 'lost',
        notice: { kind: 'gone', text: 'gone' },
      })
    );
    expect(link()?.textContent).toBe('Accept loss…');
    t.store.dispatch(lossStarted([keyA]));
    expect(link()).toBeNull();
  });

  // Why this test matters: the note of a stopped "Complete all" names the
  // card the way the card itself is titled, not by its folder name.
  it('names the card "Complete all" stopped at by its title', () => {
    const t = setup();
    t.load();
    t.store.dispatch(queueStarted([keyA, keyB]));
    t.store.dispatch(writeStarted(keyA));
    t.store.dispatch(
      cardSettled({
        key: keyA,
        phase: 'open',
        notice: { kind: 'warn', text: 'x' },
      })
    );
    const title = new Date(5000).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    expect(text(t.r.sheet.querySelector('.foot-note') as Element)).toBe(
      `"Complete all" stopped at ${title}. 2 still need a decision.`
    );
    t.store.dispatch(queueStarted([keyB]));
    t.store.dispatch(queueStopped());
    expect(text(t.r.sheet)).toContain(
      '"Complete all" stopped. 2 still need a decision.'
    );
  });

  // Why this test matters: after a failure the card says the zip on the
  // phone is unchanged and offers try again, a new file and the loss.
  it('offers the three ways out after a failure', () => {
    const t = setup();
    t.load();
    t.store.dispatch(writeStarted(keyA));
    t.store.dispatch(
      cardSettled({
        key: keyA,
        phase: 'open',
        notice: { kind: 'warn', text: 'Nothing was written. Unchanged.' },
      })
    );
    const card = t.r.sheet.querySelector(
      `article[data-key="${keyA}"]`
    ) as Element;
    expect(text(card)).toContain('Nothing was written. Unchanged.');
    expect(
      [...card.querySelectorAll('button')].map((b) => b.textContent)
    ).toEqual(['Try again: pick the zip', 'Save as a new file', 'Accept loss']);
  });

  // Why this test matters: when the recorder cannot tell whether a zip is
  // the recording's own, picking the zip again cannot succeed; the card must
  // offer only Save as a new file and Accept loss.
  it('offers only Save as a new file and Accept loss when retry cannot help', () => {
    const t = setup();
    t.load();
    t.store.dispatch(writeStarted(keyA));
    t.store.dispatch(
      cardSettled({
        key: keyA,
        phase: 'open',
        notice: {
          kind: 'warn',
          text: 'Cannot tell whether a.zip is this recording.',
          noRetry: true,
        },
      })
    );
    const card = t.r.sheet.querySelector(
      `article[data-key="${keyA}"]`
    ) as Element;
    expect(text(card)).toContain('Cannot tell whether a.zip');
    expect(
      [...card.querySelectorAll('button')].map((b) => b.textContent)
    ).toEqual(['Save as a new file', 'Accept loss']);
  });

  // Why this test matters: the guide names the file to pick and its main
  // button starts the write in the same click (the picker needs it).
  it('guides one pick and closes on Escape', () => {
    const t = setup();
    t.load();
    t.store.dispatch(queueStarted([keyA, keyB]));
    t.store.dispatch(dialogOpened({ kind: 'guide', key: keyA }));
    expect(t.r.scrim.classList.contains('hidden')).toBe(false);
    expect(text(t.r.dialog)).toContain('Pick this zip on the next screen');
    expect(text(t.r.dialog)).toContain('a.zip');
    expect(text(t.r.dialog)).toContain('Complete zip: 2 left');
    t.click('pick', keyA);
    expect(t.actions.complete).toHaveBeenCalledWith(keyA, 'same-file');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(t.actions.closeGuide).toHaveBeenCalled();
  });

  // Why this test matters: a loss needs the tick before its confirm works,
  // and Escape backs out of it but never closes the blocking sheet.
  it('confirms a loss only after the tick', () => {
    const t = setup();
    t.load();
    t.store.dispatch(dialogOpened({ kind: 'loss', keys: [keyA, keyB] }));
    expect(text(t.r.dialog)).toContain('Delete the browser copies of all 2?');
    const confirm = t.r.dialog.querySelector<HTMLButtonElement>(
      'button[data-act="loss-confirm"]'
    ) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    const tick = t.r.dialog.querySelector<HTMLInputElement>(
      'input[type="checkbox"]'
    ) as HTMLInputElement;
    tick.click();
    expect(confirm.disabled).toBe(false);
    t.store.dispatch(cardStatsFound({ key: keyA, images: 1, bytes: 1 }));
    expect(tick.checked).toBe(true);
    confirm.click();
    expect(t.actions.confirmLoss).toHaveBeenCalled();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(t.actions.closeDialog).toHaveBeenCalled();
    expect(t.r.sheet.classList.contains('hidden')).toBe(false);
  });

  // Why this test matters: once each card is decided the sheet unblocks
  // and offers "Continue to setup".
  it('unblocks once every card is decided', () => {
    const t = setup();
    t.load();
    for (const key of [keyA, keyB]) {
      t.store.dispatch(
        cardSettled({
          key,
          phase: 'lost',
          notice: { kind: 'gone', text: 'gone' },
        })
      );
    }
    expect(t.blocking).toHaveBeenLastCalledWith(null);
    expect(text(t.r.sheet.querySelector('h1') as Element)).toBe(
      'No incomplete zips left'
    );
    t.click('close');
    expect(t.actions.close).toHaveBeenCalled();
  });

  // Why this test matters: low space is one line, on the sheet and on the
  // setup screen.
  it('writes the space line in both places', () => {
    const t = setup();
    t.load();
    t.store.dispatch(
      cardStatsFound({ key: keyA, images: 4, bytes: 50 * 1024 * 1024 })
    );
    t.store.dispatch(spaceChecked(100 * 1024 * 1024));
    expect(t.r.setupSpaceLine?.classList.contains('hidden')).toBe(false);
    expect(t.r.setupSpaceLine?.textContent).toContain('100 MB free');
    expect(t.r.sheet.querySelector('.space-line')?.textContent).toContain(
      'complete a zip and record 20 minutes'
    );
  });

  // Why this test matters: once every zip is decided no zip is left to
  // complete; the line must name only what still needs the room.
  it('names only the recording in the space line when no zip is left', () => {
    const t = setup();
    t.load();
    for (const key of [keyA, keyB]) {
      t.store.dispatch(
        cardSettled({
          key,
          phase: 'lost',
          notice: { kind: 'gone', text: 'gone' },
        })
      );
    }
    t.store.dispatch(spaceChecked(100 * 1024 * 1024));
    expect(t.r.setupSpaceLine?.textContent).toBe(
      'Phone storage is low: 100 MB free, about 600 MB needed to record 20 minutes.'
    );
  });

  // Why this test matters: right after the last card is decided, before a
  // new storage estimate returns, the space line must recompute both its
  // number and its sentence from the same state so it never pairs "needed to
  // record 20 minutes" with a figure that still includes the zip rewrite.
  it('recomputes the space figure and sentence together when the last card settles', () => {
    const t = setup();
    t.load();
    t.store.dispatch(
      cardStatsFound({ key: keyA, images: 4, bytes: 300 * 1024 * 1024 })
    );
    t.store.dispatch(
      cardStatsFound({ key: keyB, images: 2, bytes: 50 * 1024 * 1024 })
    );
    t.store.dispatch(spaceChecked(100 * 1024 * 1024));
    const before = t.r.setupSpaceLine?.textContent ?? '';
    expect(before).toContain('complete a zip and record 20 minutes');
    expect(before).not.toContain('600 MB needed');

    for (const key of [keyA, keyB]) {
      t.store.dispatch(
        cardSettled({
          key,
          phase: 'lost',
          notice: { kind: 'gone', text: 'gone' },
        })
      );
    }
    // No second spaceChecked yet: the single paint right after settling must
    // already drop the zip rewrite from the figure as well as the sentence.
    expect(t.r.setupSpaceLine?.textContent).toBe(
      'Phone storage is low: 100 MB free, about 600 MB needed to record 20 minutes.'
    );
  });

  // Why this test matters: a failed load shows a retry, never an empty
  // screen, and keeps blocking; the retry shows that it runs, and a retry
  // that fails as well says so, or a tap on it looks dead.
  it('offers a retry after a failed load', () => {
    const t = setup();
    t.store.dispatch(unfinishedLoadFailed());
    expect(t.blocking).toHaveBeenLastCalledWith('undecided');
    t.click('retry');
    expect(t.actions.refresh).toHaveBeenCalledTimes(2);
    t.store.dispatch(unfinishedLoadStarted());
    const retry = t.r.sheet.querySelector(
      'button[data-act="retry"]'
    ) as HTMLButtonElement;
    expect(retry.textContent).toBe('Checking…');
    expect(retry.disabled).toBe(true);
    t.store.dispatch(unfinishedLoadFailed());
    expect(text(t.r.sheet)).toContain('Checking failed again');
  });

  // Why this test matters: the sheet must offer both folder and multi-file
  // read-only matching buttons, show live progress with Cancel while keeping
  // cards usable, render the three matched groups without per-card buttons on
  // complete cards, and confirm freeing complete copies in one dialog.
  it('renders zip matching controls, progress with cancel, three groups, and free-complete confirm', () => {
    const t = setup();
    const C = { scenarioName: 'park', sessionName: 'recording-c' };
    const keyC = 'scenarios/park/recording-c';
    t.store.dispatch(
      unfinishedLoaded({
        entries: [{ ...A, recordedAt: 5000, fileName: 'a.zip' }],
        unlisted: [
          { ...B, recordedAt: null },
          { ...C, recordedAt: null },
        ],
      })
    );

    t.click('match-folder');
    expect(t.actions.matchFolder).toHaveBeenCalledTimes(1);
    t.click('match-files');
    expect(t.actions.matchFiles).toHaveBeenCalledTimes(1);

    // Progress while matching keeps card buttons enabled and offers Cancel.
    t.store.dispatch(matchScanStarted(189));
    t.store.dispatch(
      matchScanProgressed({ phase: 'indexing', checked: 12, total: 50 })
    );
    expect(text(t.r.sheet)).toContain('Reading recording 12 of 50');
    t.store.dispatch(
      matchScanProgressed({
        phase: 'zips',
        checked: 40,
        total: 189,
        sessionFilesRead: 120,
      })
    );
    expect(text(t.r.sheet)).toContain(
      'Checked 40 of 189 zips (120 files read)'
    );
    const completeBtn = t.r.sheet.querySelector<HTMLButtonElement>(
      `button[data-act="guide"][data-key="${keyA}"]`
    );
    expect(completeBtn?.disabled).toBe(false);
    t.click('match-cancel');
    expect(t.actions.cancelMatch).toHaveBeenCalledTimes(1);

    // Three groups after matching.
    t.store.dispatch(
      cardZipMatched({
        key: keyA,
        match: {
          status: 'complete',
          identity: 'same',
          fileName: 'real-a.zip',
          zipBytes: 1024,
          filesChecked: 5,
          filesFound: 5,
        },
      })
    );
    t.store.dispatch(
      cardZipMatched({
        key: keyB,
        match: {
          status: 'incomplete',
          identity: 'same',
          fileName: 'real-b.zip',
          zipBytes: 512,
          filesChecked: 6,
          filesFound: 4,
          missingImages: 2,
          missingOther: 0,
        },
      })
    );
    t.store.dispatch(
      matchScanFinished({
        checked: 189,
        total: 189,
        unreadable: 0,
        cancelled: false,
        comparedKeys: [keyA, keyB, keyC],
        notice: 'Checked 189 zips.',
      })
    );

    const groups = [...t.r.sheet.querySelectorAll('h2.group-title')].map(
      (g) => g.firstChild?.textContent
    );
    expect(groups).toEqual([
      'Zip complete',
      'Zip misses files',
      'No zip found',
    ]);

    const cardA = t.r.sheet.querySelector(
      `article[data-key="${keyA}"]`
    ) as Element;
    expect(text(cardA)).toContain('real-a.zip');
    expect(cardA.querySelectorAll('button')).toHaveLength(0);

    const cardB = t.r.sheet.querySelector(
      `article[data-key="${keyB}"]`
    ) as Element;
    expect(text(cardB)).toContain('real-b.zip');
    expect(text(cardB)).toContain('Zip misses 2 images');
    expect(
      cardB.querySelector(`button[data-act="guide"][data-key="${keyB}"]`)
    ).not.toBeNull();
    expect(
      t.r.sheet.querySelector(
        `article[data-key="${keyC}"] button[data-act="guide"]`
      )
    ).not.toBeNull();

    // Sheet-wide button opens confirm dialog; confirming calls confirmFreeComplete.
    const freeBtn = t.r.sheet.querySelector<HTMLButtonElement>(
      'button[data-act="free-complete"]'
    );
    expect(freeBtn?.textContent).toBe(
      'Free 1 browser copy whose zip is complete'
    );
    t.click('free-complete');
    expect(t.actions.askFreeComplete).toHaveBeenCalledTimes(1);

    t.store.dispatch(dialogOpened({ kind: 'free-complete', keys: [keyA] }));
    expect(text(t.r.dialog)).toContain('Free 1 browser copy?');
    t.click('free-complete-confirm');
    expect(t.actions.confirmFreeComplete).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(t.actions.closeDialog).toHaveBeenCalled();
  });

  // Why this test matters: while a zip scan runs, a card's "complete" may
  // rest on a zip that has since been replaced by an older copy, and the
  // slice refuses to free on it. The button must say so and be disabled
  // rather than offer a tap that does nothing, and it must come back once
  // the scan has finished or was cancelled.
  it('disables Free with a reason while a zip scan runs', () => {
    const t = setup();
    t.load();
    t.store.dispatch(
      cardZipMatched({
        key: keyA,
        match: {
          status: 'complete',
          identity: 'same',
          fileName: 'real-a.zip',
          zipBytes: 1024,
          filesChecked: 5,
          filesFound: 5,
        },
      })
    );
    const freeBtn = () =>
      t.r.sheet.querySelector<HTMLButtonElement>(
        'button[data-act="free-complete"]'
      );
    const label = 'Free 1 browser copy whose zip is complete';
    const finish = (cancelled: boolean) =>
      t.store.dispatch(
        matchScanFinished({
          checked: 0,
          total: 1,
          unreadable: 0,
          cancelled,
          notice: null,
        })
      );
    expect(freeBtn()?.disabled).toBe(false);

    t.store.dispatch(matchScanStarted(1));
    expect(freeBtn()?.disabled).toBe(true);
    expect(freeBtn()?.textContent).toBe('Checking zips…');

    finish(true);
    expect(freeBtn()?.disabled).toBe(false);
    expect(freeBtn()?.textContent).toBe(label);

    t.store.dispatch(matchScanStarted(1));
    expect(freeBtn()?.disabled).toBe(true);
    finish(false);
    expect(freeBtn()?.disabled).toBe(false);
    expect(freeBtn()?.textContent).toBe(label);
  });

  // Why this test matters: the pick buttons stay usable while a scan runs.
  // A pick the browser refuses then must still show a sentence, next to the
  // progress that keeps running, instead of a tap with no visible outcome,
  // and without a second live region that a screen reader would repeat.
  it('shows a refused pick next to the running scan progress', () => {
    const t = setup();
    t.load();
    t.store.dispatch(matchScanStarted(1));
    t.store.dispatch(matchScanNoticed('Could not open those zip files.'));
    expect(t.r.sheet.querySelector('.match-progress')).not.toBeNull();
    expect(t.r.sheet.textContent).toContain('Could not open those zip files.');
    // The sheet is redrawn on every progress step; only the progress bar is
    // a live region then, so the sentence is not announced again each time.
    expect(t.r.sheet.querySelectorAll('[role="status"]')).toHaveLength(1);
  });

  // Why this test matters: when non-image files are missing from a matched
  // zip, the card must say "misses N files" (not images); and when only
  // complete cards remain open, there must be a single free-complete button
  // (no duplicate in the foot) and no disabled "Complete all 0".
  it('words non-image missing counts as files and shows one free-complete button without a duplicate in the foot', () => {
    const t = setup();
    t.load();
    t.store.dispatch(
      cardZipMatched({
        key: keyA,
        match: {
          status: 'incomplete',
          identity: 'same',
          fileName: 'a.zip',
          zipBytes: 256,
          filesChecked: 5,
          filesFound: 2,
          missingImages: 1,
          missingOther: 2,
        },
      })
    );
    t.store.dispatch(
      cardZipMatched({
        key: keyB,
        match: {
          status: 'complete',
          identity: 'same',
          fileName: 'b.zip',
          zipBytes: 512,
          filesChecked: 3,
          filesFound: 3,
        },
      })
    );
    expect(text(t.r.sheet)).toContain('Zip misses 3 files (1 image)');

    t.store.dispatch(
      cardSettled({
        key: keyA,
        phase: 'done',
        notice: { kind: 'ok', text: 'done' },
      })
    );
    const freeButtons = t.r.sheet.querySelectorAll<HTMLButtonElement>(
      'button[data-act="free-complete"]'
    );
    expect(freeButtons).toHaveLength(1);
    expect(freeButtons[0]?.textContent).toBe(
      'Free 1 browser copy whose zip is complete'
    );
    expect(
      t.r.sheet.querySelector('.foot button[data-act="complete-all"]')
    ).toBeNull();
  });

  // Why this test matters: a card already decided before zip matching keeps
  // zipMatch === null; matched grouping must never file a completed or lost
  // recording under "No zip found".
  it('keeps cards decided before matching out of the No zip found group', () => {
    const t = setup();
    t.load();
    t.store.dispatch(
      cardSettled({
        key: keyA,
        phase: 'done',
        notice: { kind: 'ok', text: 'Zip complete: a.zip.' },
      })
    );
    t.store.dispatch(
      cardZipMatched({
        key: keyB,
        match: {
          status: 'complete',
          identity: 'same',
          fileName: 'b.zip',
          zipBytes: 512,
          filesChecked: 3,
          filesFound: 3,
        },
      })
    );
    t.store.dispatch(
      matchScanFinished({
        checked: 1,
        total: 1,
        unreadable: 0,
        cancelled: false,
        notice: 'Checked 1 zip: 1 complete, 0 missing files, 0 not found.',
      })
    );
    const groups = [...t.r.sheet.querySelectorAll('h2.group-title')].map(
      (g) => g.firstChild?.textContent
    );
    expect(groups).not.toContain('No zip found');
    expect(groups).toEqual(['Zip complete', 'Decided']);
  });

  // Why this test matters: completing an incomplete-matched card must move it
  // to "Decided" and drop its stale "Zip misses..." warning line so the card
  // never shows "Zip misses 2 images" right above "Zip complete".
  it('moves cards decided after matching to Decided and hides their stale match line', () => {
    const t = setup();
    t.load();
    t.store.dispatch(
      cardZipMatched({
        key: keyA,
        match: {
          status: 'incomplete',
          identity: 'same',
          fileName: 'a.zip',
          zipBytes: 512,
          filesChecked: 5,
          filesFound: 3,
          missingImages: 2,
          missingOther: 0,
        },
      })
    );
    t.store.dispatch(
      cardZipMatched({
        key: keyB,
        match: {
          status: 'complete',
          identity: 'same',
          fileName: 'b.zip',
          zipBytes: 512,
          filesChecked: 3,
          filesFound: 3,
        },
      })
    );
    t.store.dispatch(
      cardSettled({
        key: keyA,
        phase: 'done',
        notice: {
          kind: 'ok',
          text: 'Zip complete: a.zip. Browser copy deleted.',
        },
      })
    );

    const groups = [...t.r.sheet.querySelectorAll('h2.group-title')].map(
      (g) => g.firstChild?.textContent
    );
    expect(groups).toEqual(['Zip complete', 'Decided']);
    const cardA = t.r.sheet.querySelector(
      `article[data-key="${keyA}"]`
    ) as Element;
    expect(text(cardA)).not.toContain('Zip misses');
    expect(text(cardA)).toContain('Zip complete: a.zip');
  });

  // Why this test matters: after a cancelled scan (or while a scan is still
  // running) cards that have not been reached keep zipMatch === null; filing
  // them under "No zip found" falsely implies their zips do not exist on the
  // phone. They must be grouped under "Not checked yet".
  it('groups unchecked cards under Not checked yet when a scan is cancelled or running', () => {
    const t = setup();
    t.load();
    t.store.dispatch(matchScanStarted(50));
    t.store.dispatch(
      cardZipMatched({
        key: keyA,
        match: {
          status: 'complete',
          identity: 'same',
          fileName: 'a.zip',
          zipBytes: 512,
          filesChecked: 3,
          filesFound: 3,
        },
      })
    );
    t.store.dispatch(
      matchScanFinished({
        checked: 1,
        total: 50,
        unreadable: 0,
        cancelled: true,
        notice: 'Stopped after checking 1 of 50 zips.',
      })
    );

    const groups = [...t.r.sheet.querySelectorAll('h2.group-title')].map(
      (g) => g.firstChild?.textContent
    );
    expect(groups).not.toContain('No zip found');
    expect(groups).toEqual(['Zip complete', 'Not checked yet']);
  });

  // Why this test matters: recordings that were skipped from comparison must
  // sit under "Could not compare" with a clear reason, never under "No zip
  // found" which invites accepting loss.
  it('groups uncomparable cards under Could not compare with the reason', () => {
    const t = setup();
    t.load();
    t.store.dispatch(
      matchScanFinished({
        checked: 2,
        total: 2,
        unreadable: 0,
        cancelled: false,
        comparedKeys: [],
        uncomparable: {
          [keyA]: 'no-first-action',
          [keyB]: 'folder-unreadable',
        },
        notice:
          'Checked 2 zips: 0 complete, 0 missing files, 0 not found, 2 could not be compared.',
      })
    );

    const groups = [...t.r.sheet.querySelectorAll('h2.group-title')].map(
      (g) => g.firstChild?.textContent
    );
    expect(groups).toEqual(['Could not compare']);
    expect(groups).not.toContain('No zip found');
    const cardA = t.r.sheet.querySelector(
      `article[data-key="${keyA}"]`
    ) as Element;
    const cardB = t.r.sheet.querySelector(
      `article[data-key="${keyB}"]`
    ) as Element;
    expect(text(cardA)).toContain('first action cannot be read');
    expect(text(cardB)).toContain('folder could not be opened');
  });

  // Why this test matters: a zip missing only the recording/endSession marker
  // belongs in "Zip complete" with its single confirm, and its card line must
  // tell the user that only the end marker is missing.
  it('shows endMarkerOnly complete cards in Zip complete with the end-marker wording', () => {
    const t = setup();
    t.load();
    t.store.dispatch(
      cardZipMatched({
        key: keyA,
        match: {
          status: 'complete',
          identity: 'same',
          endMarkerOnly: true,
          fileName: 'a.zip',
          zipBytes: 512,
          filesChecked: 4,
          filesFound: 3,
        },
      })
    );
    const cardA = t.r.sheet.querySelector(
      `article[data-key="${keyA}"]`
    ) as Element;
    expect(text(cardA)).toContain('Complete, only the end marker is missing.');
    expect(
      t.r.sheet.querySelector('button[data-act="free-complete"]')?.textContent
    ).toBe('Free 1 browser copy whose zip is complete');
  });
});
