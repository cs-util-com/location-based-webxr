/**
 * @vitest-environment jsdom
 */
import { configureStore } from '@reduxjs/toolkit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UnfinishedSheetActions } from '../recording/unfinished-sheet-actions';
import {
  autoFreeEnded,
  autoFreeStarted,
  autoFreeStopped,
  busyPickRefused,
  cardSettled,
  cardStatsFound,
  cardZipMatched,
  dialogOpened,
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
import { resetSlamAppState } from 'gps-plus-slam-app-framework/state';
import { recordingCounterReducer } from '../state/recording-counter';
import {
  startPageClosed,
  startPageOpened,
  startScreenReducer,
} from '../state/start-screen-slice';
import {
  cardHeading,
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
      startScreen: startScreenReducer,
      // The recorder keeps the slices above across its reset; the counter
      // is what the reset moves.
      recordingCounter: recordingCounterReducer,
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
    stopFree: vi.fn(),
    closeDialog: vi.fn(),
    close: vi.fn(),
  };
}

function roots(): UnfinishedSheetRoots {
  document.body.innerHTML = `
    <section id="sheet" class="uz hidden"></section>
    <div id="scrim" class="hidden"></div><div id="dlg" class="uz"></div>`;
  const get = (id: string) => document.getElementById(id) as HTMLElement;
  return {
    sheet: get('sheet'),
    scrim: get('scrim'),
    dialog: get('dlg'),
  };
}

function setup() {
  const store = makeStore();
  const r = roots();
  const actions = fakeActions();
  store.dispatch(startPageOpened('unfinished'));
  wireUnfinishedSheet(store, r, actions);
  const block = () => selectStartBlock(store.getState().unfinishedSheet);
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
  const newRecording = () => store.dispatch(resetSlamAppState());
  return { store, newRecording, r, actions, block, load, click };
}

const text = (node: Element) => node.textContent ?? '';

describe('unfinished sheet view', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  // Why this test matters: the sheet is a page of the start screen; it must
  // never lie over a recording or over another page.
  it('shows only as the open page of the start screen', () => {
    expect(sheetShown('setup', 'unfinished')).toBe(true);
    expect(sheetShown('setup', null)).toBe(false);
    expect(sheetShown('setup', 'settings')).toBe(false);
    expect(sheetShown('ar', 'unfinished')).toBe(false);
  });

  // Why this test matters: a recording without a date or a file name must
  // still be told apart from the others.
  it('heads a card without a date with the name of the recording', () => {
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
        autoFree: false,
        notice: null,
        progress: null,
      }).title
    ).toBe('recording-a');
  });

  // Why this test matters: the page loads the list on attach and again for
  // each new recording (the store reset: the recording just made may be
  // unfinished), and blocks Enter AR until the load is known and every card
  // is decided; until then the hint says it is still checking, not that a
  // decision is needed. The sheet's slice is kept across the reset, so its
  // cards stay on screen until the reload answers.
  it('loads on attach and reports blocking', () => {
    const t = setup();
    expect(t.actions.refresh).toHaveBeenCalledTimes(1);
    expect(t.block()).toBe('checking');
    t.load();
    expect(t.r.sheet.classList.contains('hidden')).toBe(false);
    expect(t.block()).toBe('undecided');
    t.newRecording();
    expect(t.actions.refresh).toHaveBeenCalledTimes(2);
    expect(t.r.sheet.classList.contains('hidden')).toBe(false);
  });

  // Why this test matters: the view reads the store's unfinishedSheet slice
  // on every draw. Without that slice the first draw fails, so a store
  // missing it must be refused by the type checker where it is wired. The
  // directive below fails the test typecheck if that store is accepted; the
  // call is never run.
  it('refuses a store without the sheet slice at compile time', () => {
    const bare = configureStore({
      reducer: {
        routing: routingReducer,
        startScreen: startScreenReducer,
        recordingCounter: recordingCounterReducer,
      },
    });
    const wire = () =>
      wireUnfinishedSheet(
        // @ts-expect-error the store has no unfinishedSheet slice
        bare,
        roots(),
        fakeActions()
      );
    expect(wire).toBeTypeOf('function');
  });

  // Why this test matters: the view reads `routing.currentScreen` on every
  // draw so it loads the list only once the store shows the setup screen
  // (a recording that starts in AR does not pay for counting every
  // recording folder). Without the routing slice the first draw fails, so a
  // store missing it must be refused by the type checker where it is wired.
  // The call is never run.
  it('refuses a store without the routing slice at compile time', () => {
    const noRouting = configureStore({
      reducer: {
        unfinishedSheet: unfinishedSheetReducer,
        startScreen: startScreenReducer,
        recordingCounter: recordingCounterReducer,
      },
    });
    const wire = () =>
      wireUnfinishedSheet(
        // @ts-expect-error the store has no routing slice
        noRouting,
        roots(),
        fakeActions()
      );
    expect(wire).toBeTypeOf('function');
  });

  // Why this test matters: the open page says whether the sheet shows, so a
  // store without the start screen's slice must be refused the same way.
  // The call is never run.
  it('refuses a store without the start screen slice at compile time', () => {
    const noPage = configureStore({
      reducer: {
        unfinishedSheet: unfinishedSheetReducer,
        routing: routingReducer,
        recordingCounter: recordingCounterReducer,
      },
    });
    const wire = () =>
      wireUnfinishedSheet(
        // @ts-expect-error the store has no startScreen slice
        noPage,
        roots(),
        fakeActions()
      );
    expect(wire).toBeTypeOf('function');
  });

  // Why this test matters: a load counts every recording folder in the
  // browser storage; a recording that starts away from the setup screen
  // (Start, in AR) must not pay for it, and loads once it shows the setup
  // screen.
  it('loads only once the store shows the setup screen', () => {
    const t = setup();
    const recording = t.store;
    recording.dispatch({ type: 'screen', payload: 'ar' });
    t.newRecording();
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
    expect(text(t.r.sheet.querySelector('#uz-title') as Element)).toBe(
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
    expect(text(sheet.querySelector('#uz-title') as Element)).toBe(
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
    // Only the way back to the start screen stays: it starts nothing.
    const enabled = [...t.r.sheet.querySelectorAll('button')]
      .filter((b) => !b.disabled)
      .map((b) => b.dataset.act);
    expect(enabled).toEqual(['close']);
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
    // Only the way back to the start screen stays: it starts nothing.
    const enabled = [...t.r.sheet.querySelectorAll('button')]
      .filter((b) => !b.disabled)
      .map((b) => b.dataset.act);
    expect(enabled).toEqual(['close']);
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
    f.store.dispatch(autoFreeStarted([keyA, keyB]));
    expect(text(f.r.sheet)).toContain('Freeing complete copies, 2 left…');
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

  // Why this test matters: a load can drop every card while the page is
  // left. The dialog must still close then, or it stays open in the store
  // and comes back over nothing when the page is opened again.
  it('closes a dialog whose cards all went, though the sheet is hidden', () => {
    const t = setup();
    t.load();
    t.store.dispatch(dialogOpened({ kind: 'guide', key: keyA }));
    t.store.dispatch(startPageClosed());
    expect(t.r.sheet.classList.contains('hidden')).toBe(true);
    expect(t.actions.closeGuide).not.toHaveBeenCalled();
    t.store.dispatch(unfinishedLoaded({ entries: [], unlisted: [] }));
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
    expect(t.block()).toBe(null);
    expect(text(t.r.sheet.querySelector('#uz-title') as Element)).toBe(
      'No incomplete zips left'
    );
    t.store.dispatch(startPageClosed());
    expect(t.actions.close).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: closing forgets the cards, also what a scan of
  // the zips found about them. While one still needs a decision, a look at
  // the start screen and back must cost nothing.
  it('keeps the cards when the page is left with a decision open', () => {
    const t = setup();
    t.load();
    t.store.dispatch(startPageClosed());
    expect(t.r.sheet.classList.contains('hidden')).toBe(true);
    expect(t.actions.close).not.toHaveBeenCalled();
    t.store.dispatch(startPageOpened('unfinished'));
    expect(t.r.sheet.querySelectorAll('article.card')).toHaveLength(2);
  });

  // Why this test matters: too little space can cost the next recording or
  // the zip being completed; the sheet must say so where it is decided.
  it('writes the space line', () => {
    const t = setup();
    t.load();
    t.store.dispatch(
      cardStatsFound({ key: keyA, images: 4, bytes: 50 * 1024 * 1024 })
    );
    t.store.dispatch(spaceChecked(100 * 1024 * 1024));
    const line = t.r.sheet.querySelector('.space-line')?.textContent;
    expect(line).toContain('100 MB free');
    expect(line).toContain('complete a zip and record 20 minutes');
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
    expect(t.r.sheet.querySelector('.space-line')?.textContent).toBe(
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
    const before = t.r.sheet.querySelector('.space-line')?.textContent ?? '';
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
    expect(t.r.sheet.querySelector('.space-line')?.textContent).toBe(
      'Phone storage is low: 100 MB free, about 600 MB needed to record 20 minutes.'
    );
  });

  // Why this test matters: a failed load shows a retry, never an empty
  // screen, and keeps blocking; the retry shows that it runs, and a retry
  // that fails as well says so, or a tap on it looks dead.
  it('offers a retry after a failed load', () => {
    const t = setup();
    t.store.dispatch(unfinishedLoadFailed());
    expect(t.block()).toBe('undecided');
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
  // cards usable, and group the matched cards; a complete card is not
  // listed, since it is freed by itself, and nothing offers to free it.
  it('renders zip matching controls, progress with cancel, and the matched groups without complete cards', () => {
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
    expect(groups).toEqual(['Zip misses files', 'No zip found']);
    expect(t.r.sheet.querySelector(`article[data-key="${keyA}"]`)).toBeNull();
    expect(t.r.sheet.querySelector('button[data-act^="free"]')).toBeNull();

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
  });

  // Why this test matters: complete copies are freed with no tap, so the
  // sheet is the only sign of it: it must count down while the copies are
  // freed, then say how many were freed, and never list them as cards or
  // in a "Zip complete" group the user would have to act on.
  it('shows the freeing progress, then how many complete copies were freed', () => {
    const t = setup();
    t.load();
    for (const key of [keyA, keyB]) {
      t.store.dispatch(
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
    t.store.dispatch(
      matchScanFinished({
        checked: 2,
        total: 2,
        unreadable: 0,
        cancelled: false,
        notice: 'Checked 2 zips: 2 complete.',
      })
    );
    t.store.dispatch(autoFreeStarted([keyA, keyB]));
    expect(text(t.r.sheet)).toContain('Freeing complete copies, 2 left…');
    expect(t.r.sheet.querySelectorAll('article')).toHaveLength(0);
    const groups = [...t.r.sheet.querySelectorAll('h2.group-title')].map(
      (g) => g.firstChild?.textContent
    );
    expect(groups).not.toContain('Zip complete');
    expect(t.r.sheet.querySelector('button[data-act^="free"]')).toBeNull();

    t.store.dispatch(
      cardSettled({
        key: keyA,
        phase: 'done',
        notice: { kind: 'ok', text: 'x' },
      })
    );
    expect(text(t.r.sheet)).toContain('Freeing complete copies, 1 left…');
    t.store.dispatch(
      cardSettled({
        key: keyB,
        phase: 'done',
        notice: { kind: 'ok', text: 'x' },
      })
    );
    expect(text(t.r.sheet)).not.toContain('Freeing complete copies');
    expect(text(t.r.sheet)).toContain(
      '2 recordings were complete in their zip and were freed'
    );
    expect(t.r.sheet.querySelectorAll('article')).toHaveLength(0);
  });

  // Why this test matters: the summary is read at a glance; with one copy
  // freed it must not say "1 recordings were".
  it('words the summary for one freed copy', () => {
    const t = setup();
    t.load();
    t.store.dispatch(
      cardZipMatched({
        key: keyA,
        match: {
          status: 'complete',
          identity: 'same',
          fileName: 'a.zip',
          zipBytes: 1024,
          filesChecked: 5,
          filesFound: 5,
        },
      })
    );
    t.store.dispatch(autoFreeStarted([keyA]));
    t.store.dispatch(
      cardSettled({
        key: keyA,
        phase: 'done',
        notice: { kind: 'ok', text: 'x' },
      })
    );
    expect(text(t.r.sheet)).toContain(
      '1 recording was complete in its zip and was freed'
    );
  });

  // Why this test matters: a complete copy whose zip could not be read again
  // in time was not freed, so it needs the user again: it comes back into
  // the list with the reason, and the title counts it, while the copies
  // being freed are not counted as needing a decision.
  it('lists a complete card that was not freed with its reason, and counts only cards to decide', () => {
    const t = setup();
    t.load();
    t.store.dispatch(
      cardZipMatched({
        key: keyA,
        match: {
          status: 'complete',
          identity: 'same',
          fileName: 'a.zip',
          zipBytes: 1024,
          filesChecked: 5,
          filesFound: 5,
        },
      })
    );
    t.store.dispatch(autoFreeStarted([keyA]));
    // A (listed, so counted as an incomplete zip before) is being freed:
    // only B is left to decide.
    expect(text(t.r.sheet.querySelector('#uz-title') as Element)).toBe(
      '1 recording needs a decision'
    );
    t.store.dispatch(
      cardSettled({
        key: keyA,
        phase: 'open',
        notice: {
          kind: 'warn',
          text: 'a.zip was not read in time, so nothing was freed. It is read again after the next scan.',
        },
      })
    );
    const cardA = t.r.sheet.querySelector(
      `article[data-key="${keyA}"]`
    ) as Element;
    expect(text(cardA)).toContain('was not read in time');
    expect(text(cardA)).toContain('All 5 files matched in this zip.');
    const groups = [...t.r.sheet.querySelectorAll('h2.group-title')].map(
      (g) => g.firstChild?.textContent
    );
    expect(groups[0]).toBe('Zip complete, copy kept');
    expect(text(t.r.sheet.querySelector('#uz-title') as Element)).toBe(
      '1 zip on your phone is incomplete'
    );
  });

  // Why this test matters: a stopped scan frees nothing, so a complete copy
  // it found waits; the sheet must say why it is still there, or the user
  // cannot tell what blocks the next recording.
  it('says that complete copies wait for a finished scan after a cancelled one', () => {
    const t = setup();
    t.load();
    t.store.dispatch(matchScanStarted(2));
    t.store.dispatch(
      cardZipMatched({
        key: keyA,
        match: {
          status: 'complete',
          identity: 'same',
          fileName: 'a.zip',
          zipBytes: 1024,
          filesChecked: 5,
          filesFound: 5,
        },
      })
    );
    // While the scan that frees it still runs, it is not waiting for another.
    expect(text(t.r.sheet)).not.toContain('after the next finished scan');
    t.store.dispatch(
      matchScanFinished({
        checked: 1,
        total: 2,
        unreadable: 0,
        cancelled: true,
        notice: 'Stopped.',
      })
    );
    expect(text(t.r.sheet)).toContain(
      '1 complete copy is freed after the next finished scan'
    );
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
  // complete cards remain open, there is no Free button and no disabled
  // "Complete all 0".
  it('words non-image missing counts as files and offers nothing for complete cards in the foot', () => {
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
    expect(t.r.sheet.querySelector('button[data-act^="free"]')).toBeNull();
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
    // B, complete, is freed by itself and not listed.
    expect(groups).toEqual(['Decided']);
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
    expect(groups).toEqual(['Decided']);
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
    expect(groups).toEqual(['Not checked yet']);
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
  // counts as complete; when its copy was kept, the card line must tell the
  // user that only the end marker is missing.
  it('shows a kept endMarkerOnly complete card with the end-marker wording', () => {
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
    t.store.dispatch(
      cardSettled({
        key: keyA,
        phase: 'open',
        notice: { kind: 'warn', text: 'The browser copy was kept.' },
      })
    );
    const cardA = t.r.sheet.querySelector(
      `article[data-key="${keyA}"]`
    ) as Element;
    expect(text(cardA)).toContain('Complete, only the end marker is missing.');
  });
});

function matchComplete(t: ReturnType<typeof setup>, key: string): void {
  t.store.dispatch(
    cardZipMatched({
      key,
      match: {
        status: 'complete',
        identity: 'same',
        fileName: 'a.zip',
        zipBytes: 1024,
        filesChecked: 5,
        filesFound: 5,
      },
    })
  );
}

describe('unfinished sheet view: stopping and waiting frees', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  const pickButton = (t: ReturnType<typeof setup>) =>
    t.r.sheet.querySelector<HTMLButtonElement>(
      'button[data-act="match-folder"]'
    );

  // Why this test matters: a long free disables the pick buttons, so the
  // user needs a way out that stays usable; Stop must call the action, say
  // what stopping does (the free ends at once, only a delete already
  // started finishes; not "after the copy in progress", which would make a
  // stalled read look like a wait), and the buttons must come back once it
  // ends.
  it('offers Stop while copies are freed and gives the buttons back after', () => {
    const t = setup();
    t.load();
    matchComplete(t, keyA);
    t.store.dispatch(autoFreeStarted([keyA]));
    const stop = t.r.sheet.querySelector<HTMLButtonElement>(
      'button[data-act="stop-free"]'
    );
    expect(stop?.disabled).toBe(false);
    expect(pickButton(t)?.disabled).toBe(true);
    t.click('stop-free');
    expect(t.actions.stopFree).toHaveBeenCalledTimes(1);

    t.store.dispatch(autoFreeStopped());
    expect(text(t.r.sheet)).toContain(
      'Stopping: a copy already being deleted finishes first…'
    );
    expect(text(t.r.sheet)).not.toContain('after the copy in progress');
    expect(t.r.sheet.querySelector('button[data-act="stop-free"]')).toBeNull();

    t.store.dispatch(
      cardSettled({
        key: keyA,
        phase: 'done',
        notice: { kind: 'ok', text: 'x' },
      })
    );
    t.store.dispatch(autoFreeEnded());
    expect(text(t.r.sheet)).not.toContain('Stopping');
    expect(pickButton(t)?.disabled).toBe(false);
  });

  // Why this test matters: a pick refused during the free says why next to
  // the free's line; once the free ended the sentence would be false
  // ("still being freed"), so it must go with it.
  it('shows a pick refused during the free only while the free runs', () => {
    const t = setup();
    t.load();
    matchComplete(t, keyA);
    t.store.dispatch(autoFreeStarted([keyA]));
    t.store.dispatch(busyPickRefused());
    expect(text(t.r.sheet)).toContain(
      'Complete copies are still being freed, so no scan was started. Pick again once that is done, or tap Stop.'
    );
    // Only the free's line is a live region: the sheet is redrawn as each
    // card settles, and the sentence must not be announced each time.
    expect(t.r.sheet.querySelectorAll('[role="status"]')).toHaveLength(1);
    t.store.dispatch(
      cardSettled({
        key: keyA,
        phase: 'done',
        notice: { kind: 'ok', text: 'x' },
      })
    );
    t.store.dispatch(autoFreeEnded());
    expect(text(t.r.sheet)).not.toContain('no scan was started');
  });

  // Why this test matters: a free held off by a write does not wait for a
  // scan; telling the user to scan again would send them the wrong way.
  it('says a held-off free runs once the write in progress ends', () => {
    const t = setup();
    t.load();
    matchComplete(t, keyA);
    t.store.dispatch(writeStarted(keyB));
    t.store.dispatch(autoFreeStarted([keyA]));
    expect(text(t.r.sheet)).toContain(
      '1 complete copy is freed once the write or delete in progress ends'
    );
    expect(text(t.r.sheet)).not.toContain('after the next finished scan');
  });

  // Why this test matters: a held-off free runs once no card is busy and
  // "Complete all" has ended; while only "Complete all" holds it, the line
  // must name that, not a write that is no longer running.
  it('names what holds a deferred free off: a busy card or "Complete all"', () => {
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
    matchComplete(t, keyA);
    t.store.dispatch(queueStarted([keyB, keyC]));
    t.store.dispatch(writeStarted(keyB));
    t.store.dispatch(autoFreeStarted([keyA]));
    expect(text(t.r.sheet)).toContain(
      '1 complete copy is freed once the write or delete in progress ends.'
    );
    // The write settled, and "Complete all" still has a card to do.
    t.store.dispatch(
      cardSettled({
        key: keyB,
        phase: 'done',
        notice: { kind: 'ok', text: 'x' },
      })
    );
    expect(text(t.r.sheet)).toContain(
      '1 complete copy is freed once "Complete all" ends.'
    );
    expect(text(t.r.sheet)).not.toContain('in progress ends');
  });

  // Why this test matters: the title must not claim copies are being freed
  // while they only wait for the next scan.
  it('titles waiting copies apart from copies being freed', () => {
    const t = setup();
    t.load();
    matchComplete(t, keyA);
    t.store.dispatch(lossStarted([keyB]));
    t.store.dispatch(
      cardSettled({
        key: keyB,
        phase: 'lost',
        notice: { kind: 'gone', text: 'gone' },
      })
    );
    const title = () => text(t.r.sheet.querySelector('#uz-title') as Element);
    expect(title()).toBe('Complete copies wait to be freed');
    t.store.dispatch(autoFreeStarted([keyA]));
    expect(title()).toBe('Freeing complete copies');
  });

  // Why this test matters: while only complete copies are left (waiting or
  // being freed) the list is empty; a "0 of 0 decided" count over it says
  // nothing, as "All 0 decided" did once the copies were freed. No button
  // applies to an empty list either, and an empty button row would still
  // take its gap in the foot.
  it('shows no decided count and no button row over an empty list while copies wait or are freed', () => {
    const t = setup();
    t.load();
    matchComplete(t, keyA);
    matchComplete(t, keyB);
    expect(t.r.sheet.querySelectorAll('article')).toHaveLength(0);
    expect(text(t.r.sheet)).not.toContain('0 of 0 decided');
    expect(t.r.sheet.querySelector('.foot-meta')).toBeNull();
    expect(t.r.sheet.querySelector('.foot-row')).toBeNull();
    expect(t.r.sheet.querySelector('.foot-lock')).not.toBeNull();
    t.store.dispatch(autoFreeStarted([keyA, keyB]));
    expect(text(t.r.sheet)).not.toContain('0 of 0 decided');
    expect(t.r.sheet.querySelector('.foot-meta')).toBeNull();
    expect(t.r.sheet.querySelector('.foot-row')).toBeNull();
  });

  // Why this test matters: a listed card can be decided while the copies
  // still being freed are hidden; then no foot button applies either, and
  // an empty button row would add the same stray gap under the count.
  it('shows no button row while only decided cards are listed and copies are freed', () => {
    const t = setup();
    t.load();
    t.store.dispatch(writeStarted(keyA));
    t.store.dispatch(
      cardSettled({
        key: keyA,
        phase: 'done',
        notice: { kind: 'ok', text: 'x' },
      })
    );
    matchComplete(t, keyB);
    t.store.dispatch(autoFreeStarted([keyB]));
    expect(text(t.r.sheet)).toContain('1 of 1 decided');
    expect(t.r.sheet.querySelector('.foot-row')).toBeNull();
  });

  // Why this test matters: the stop note counts what the user must still
  // decide; a complete copy that only waits to be freed is not one of them.
  it('counts only cards to decide in the "Complete all" stop note', () => {
    const t = setup();
    t.load();
    matchComplete(t, keyA);
    t.store.dispatch(queueStarted([keyB]));
    t.store.dispatch(writeStarted(keyB));
    t.store.dispatch(
      cardSettled({
        key: keyB,
        phase: 'open',
        notice: { kind: 'warn', text: 'x' },
      })
    );
    expect(text(t.r.sheet.querySelector('.foot-note') as Element)).toBe(
      '"Complete all" stopped at recording-b. 1 still needs a decision.'
    );
  });

  // Why this test matters: once every card was freed the list is empty, and
  // "All 0 decided" or "Every recording below" would describe nothing.
  it('says nothing is left to decide over an empty list', () => {
    const t = setup();
    t.load();
    matchComplete(t, keyA);
    matchComplete(t, keyB);
    t.store.dispatch(autoFreeStarted([keyA, keyB]));
    for (const key of [keyA, keyB]) {
      t.store.dispatch(
        cardSettled({ key, phase: 'done', notice: { kind: 'ok', text: 'x' } })
      );
    }
    expect(text(t.r.sheet)).toContain('Nothing left to decide');
    expect(text(t.r.sheet)).not.toContain('All 0 decided');
    expect(text(t.r.sheet)).not.toContain('Every recording below');

    const u = setup();
    u.load();
    matchComplete(u, keyA);
    u.store.dispatch(autoFreeStarted([keyA]));
    u.store.dispatch(
      cardSettled({
        key: keyA,
        phase: 'done',
        notice: { kind: 'ok', text: 'x' },
      })
    );
    u.store.dispatch(lossStarted([keyB]));
    u.store.dispatch(
      cardSettled({
        key: keyB,
        phase: 'lost',
        notice: { kind: 'gone', text: 'g' },
      })
    );
    expect(text(u.r.sheet)).toContain('All 1 decided');
  });
});
