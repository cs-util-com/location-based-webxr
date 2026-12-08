import { describe, expect, it } from 'vitest';
import { resetSlamAppState } from 'gps-plus-slam-app-framework/state';
import {
  autoFreeEnded,
  autoFreeStarted,
  autoFreeStopped,
  busyPickRefused,
  selectBusyPickNotice,
  cardSettled,
  cardStatsFound,
  cardZipMatched,
  cardZipRechecked,
  dialogOpened,
  lossStarted,
  matchScanFinished,
  matchScanNoticed,
  matchScanProgressed,
  matchScanStarted,
  queueStarted,
  queueStopped,
  selectAutoFree,
  selectCardsToDecide,
  selectShownCards,
  selectSpaceShortfall,
  selectStartBlock,
  selectUnfinishedSheet,
  sheetClosed,
  spaceChecked,
  unfinishedLoaded,
  unfinishedLoadFailed,
  unfinishedLoadStarted,
  unfinishedSheetReducer as reduce,
  writeProgressed,
  writeStarted,
  type CardZipMatch,
  type UnfinishedSheetState,
} from './unfinished-sheet-slice';

const A = { scenarioName: 'park', sessionName: 'recording-1000' };
const B = { scenarioName: 'park', sessionName: 'recording-2000' };
const C = { scenarioName: 'yard', sessionName: 'recording-1000' };
const keyA = 'scenarios/park/recording-1000';
const keyB = 'scenarios/park/recording-2000';
const keyC = 'scenarios/yard/recording-1000';
const ok = { kind: 'ok' as const, text: 'done' };

function loaded(): UnfinishedSheetState {
  return reduce(
    undefined,
    unfinishedLoaded({
      entries: [
        { ...A, recordedAt: 5000, fileName: 'a.zip' },
        { ...B, recordedAt: 6000 },
      ],
      unlisted: [{ ...C, recordedAt: 1000 }],
    })
  );
}

describe('unfinished sheet slice', () => {
  // Why this test matters: the reset at a new recording drops every load
  // still running (its answer counts for nothing). A sheet left
  // `checking` after it would show Retry as "Checking…" and disabled with
  // no load running; the list is unknown again, so Start stays blocked as
  // `checking` until the next load answers.
  it('makes the list unknown at the reset, with no load counted as running', () => {
    const running = reduce(loaded(), unfinishedLoadStarted());
    expect(running.checking).toBe(true);
    const s = reduce(running, resetSlamAppState());
    expect(s.checking).toBe(false);
    expect(s.loaded).toBe(false);
    expect(s.cards).toEqual(running.cards);
    expect(selectStartBlock(s)).toBe('undecided');
    expect(
      selectStartBlock(
        reduce(reduce(undefined, unfinishedLoadStarted()), resetSlamAppState())
      )
    ).toBe('checking');
  });

  // Why this test matters: Start must stay blocked until a load has said
  // what is unfinished; "not known yet" and "load failed" are not "none".
  it('blocks the next recording until a load finds nothing undecided', () => {
    const initial = reduce(undefined, { type: 'init' });
    const empty = reduce(
      initial,
      unfinishedLoaded({ entries: [], unlisted: [] })
    );
    expect(selectStartBlock(reduce(empty, unfinishedLoadFailed()))).toBe(
      'undecided'
    );
    expect(selectUnfinishedSheet({ unfinishedSheet: initial })).toEqual(
      initial
    );
    // Why this check matters: every caller of selectUnfinishedSheet passes a
    // store state that carries the slice; refusing a missing slice at compile
    // time prevents silent fallback to an empty initial state.
    const missingSlice = () =>
      selectUnfinishedSheet(
        // @ts-expect-error the state has no unfinishedSheet slice
        {}
      );
    expect(missingSlice).toBeTypeOf('function');
    // The hint tells "still checking" from "a decision is needed".
    expect(selectStartBlock(initial)).toBe('checking');
    expect(selectStartBlock(empty)).toBeNull();
    expect(selectStartBlock(loaded())).toBe('undecided');
    expect(selectStartBlock(reduce(initial, unfinishedLoadFailed()))).toBe(
      'undecided'
    );
  });

  // Why this test matters: the retry must show that it runs, and a retry
  // that fails as well must say so, or a tap on "Try again" looks dead.
  it('tracks a running load and a load that failed again', () => {
    let s = reduce(undefined, unfinishedLoadStarted());
    expect(s.checking).toBe(true);
    s = reduce(s, unfinishedLoadFailed());
    expect(s).toMatchObject({ checking: false, failedAgain: false });
    s = reduce(reduce(s, unfinishedLoadStarted()), unfinishedLoadFailed());
    expect(s).toMatchObject({ loadFailed: true, failedAgain: true });
    s = reduce(s, unfinishedLoaded({ entries: [], unlisted: [] }));
    expect(s).toMatchObject({
      loadFailed: false,
      failedAgain: false,
      checking: false,
    });
  });

  // Why this test matters: an accepted loss deletes in the background; its
  // cards must show that and stay undecided, and nothing else may start
  // (no second confirm, no write) until each one settles.
  it('marks a confirmed loss as deleting until it settles', () => {
    let s = reduce(loaded(), dialogOpened({ kind: 'loss', keys: [keyA] }));
    s = reduce(s, lossStarted([keyA, keyB]));
    expect(s.dialog).toBeNull();
    expect(s.cards.map((c) => c.phase)).toEqual([
      'deleting',
      'deleting',
      'open',
    ]);
    expect(selectStartBlock(s)).toBe('undecided');
    expect(reduce(s, writeStarted(keyC))).toBe(s);
    expect(reduce(s, lossStarted([keyC]))).toBe(s);
    expect(reduce(s, dialogOpened({ kind: 'guide', key: keyC })).dialog).toBe(
      null
    );
    s = reduce(s, cardSettled({ key: keyA, phase: 'lost', notice: ok }));
    s = reduce(s, cardSettled({ key: keyB, phase: 'open', notice: ok }));
    expect(s.cards.map((c) => c.phase)).toEqual(['lost', 'open', 'open']);
  });

  // Why this test matters: one card per recording folder, the same session
  // name in two scenarios included; unlisted folders get a card too, a
  // released entry never does, and junk payloads change nothing.
  it('makes one card per recording, listed and unlisted', () => {
    const s = loaded();
    expect(s.cards.map((c) => [c.key, c.listed, c.fileName])).toEqual([
      [keyA, true, 'a.zip'],
      [keyB, true, null],
      [keyC, false, null],
    ]);
    const withReleased = reduce(
      undefined,
      unfinishedLoaded({
        entries: [{ ...A, recordedAt: 1, released: true }],
        unlisted: [{ sessionName: '..', scenarioName: '', recordedAt: null }],
      })
    );
    expect(withReleased.cards).toEqual([]);
    expect(reduce(s, unfinishedLoaded(null as never))).toBe(s);
  });

  // Why this test matters: a reload while a write runs or after a decision
  // must not drop the card on screen or its counts.
  it('keeps counts, writing and decided cards across a reload', () => {
    let s = reduce(
      loaded(),
      cardStatsFound({ key: keyA, images: 3, bytes: 9 })
    );
    s = reduce(s, writeStarted(keyB));
    s = reduce(s, cardSettled({ key: keyC, phase: 'lost', notice: ok }));
    s = reduce(
      s,
      unfinishedLoaded({
        entries: [
          { ...A, recordedAt: 5000 },
          { ...B, recordedAt: 6000 },
        ],
        unlisted: [],
      })
    );
    expect(s.cards.map((c) => [c.key, c.phase, c.stats])).toEqual([
      [keyA, 'open', { images: 3, bytes: 9 }],
      [keyB, 'writing', null],
      [keyC, 'lost', null],
    ]);
  });

  // Why this test matters: one write at a time, and progress never runs
  // backwards or past its total.
  it('writes one card at a time with forward-only progress', () => {
    let s = reduce(loaded(), writeStarted(keyA));
    expect(reduce(s, writeStarted(keyB))).toBe(s);
    s = reduce(s, writeProgressed({ key: keyA, filesDone: 4, filesTotal: 10 }));
    s = reduce(s, writeProgressed({ key: keyA, filesDone: 2, filesTotal: 10 }));
    s = reduce(
      s,
      writeProgressed({ key: keyA, filesDone: 11, filesTotal: 10 })
    );
    expect(s.cards[0]?.progress).toEqual({ filesDone: 4, filesTotal: 10 });
    s = reduce(s, cardSettled({ key: keyA, phase: 'open', notice: ok }));
    expect(s.cards[0]).toMatchObject({ phase: 'open', progress: null });
    expect(s.cards[0]?.notice).toEqual(ok);
  });

  // Why this test matters: "Complete all" moves past each decided card and
  // stops, with a note, at the first card that stays open.
  it('runs the queue and stops it at a failure', () => {
    let s = reduce(loaded(), queueStarted([keyB, keyA, 'nope']));
    expect(s.queue).toEqual([keyB, keyA]);
    s = reduce(s, writeStarted(keyB));
    s = reduce(s, cardSettled({ key: keyB, phase: 'done', notice: ok }));
    expect(s.queue).toEqual([keyA]);
    s = reduce(s, writeStarted(keyA));
    s = reduce(s, cardSettled({ key: keyA, phase: 'open', notice: ok }));
    expect(s.queue).toBeNull();
    expect(s.queueStop).toEqual({ at: keyA });
    s = reduce(reduce(s, queueStarted([keyA])), queueStopped());
    expect(s.queueStop).toEqual({ at: null });
  });

  // Why this test matters: a dialog may only be about open cards, and none
  // opens over a running write.
  it('opens dialogs for open cards only', () => {
    let s = reduce(
      loaded(),
      dialogOpened({ kind: 'loss', keys: [keyA, keyC] })
    );
    expect(s.dialog).toEqual({ kind: 'loss', keys: [keyA, keyC] });
    s = reduce(s, writeStarted(keyA));
    expect(s.dialog).toBeNull();
    expect(reduce(s, dialogOpened({ kind: 'guide', key: keyB })).dialog).toBe(
      null
    );
    s = reduce(s, cardSettled({ key: keyA, phase: 'done', notice: ok }));
    expect(reduce(s, dialogOpened({ kind: 'guide', key: keyA })).dialog).toBe(
      null
    );
    expect(
      reduce(s, dialogOpened({ kind: 'loss', keys: [] })).dialog
    ).toBeNull();
  });

  // Why this test matters: the sheet only closes once each card has a
  // decision; a decided card never goes back to open.
  it('closes only when every card is decided', () => {
    let s = loaded();
    expect(reduce(s, sheetClosed())).toBe(s);
    for (const key of [keyA, keyB, keyC]) {
      s = reduce(s, cardSettled({ key, phase: 'lost', notice: ok }));
    }
    expect(selectStartBlock(s)).toBeNull();
    expect(
      reduce(s, cardSettled({ key: keyA, phase: 'open', notice: ok }))
    ).toBe(s);
    expect(reduce(s, sheetClosed()).cards).toEqual([]);
  });

  // Why this test matters: the space check stores the measured free bytes
  // (dropping invalid values) and computes both the shortfall figure and
  // whether a zip rewrite is included from the same state snapshot.
  it('keeps valid free bytes, drops junk, and derives shortfall from current cards', () => {
    const mb = 1024 * 1024;
    let s = reduce(loaded(), spaceChecked(100 * mb));
    expect(s.freeBytes).toBe(100 * mb);
    expect(selectSpaceShortfall(s)).toEqual({
      freeBytes: 100 * mb,
      neededBytes: 600 * mb,
      includesRewrite: false,
    });
    s = reduce(s, cardStatsFound({ key: keyA, images: 5, bytes: 200 * mb }));
    expect(selectSpaceShortfall(s)?.includesRewrite).toBe(true);
    expect(selectSpaceShortfall(s)?.neededBytes).toBeGreaterThan(600 * mb);
    expect(reduce(s, spaceChecked(-1)).freeBytes).toBeNull();
    expect(reduce(s, spaceChecked(null)).freeBytes).toBeNull();
    expect(selectSpaceShortfall(reduce(s, spaceChecked(null)))).toBeNull();
  });

  // Why this test matters: a rescan of the same zip after a sync wrote to it
  // finds the same files with a new size; the card must show that later
  // reading, since the space estimate is computed from it.
  it('lets an equal match replace the earlier one, so a rescan refreshes the size', () => {
    const complete = (zipBytes: number) =>
      cardZipMatched({
        key: keyA,
        match: {
          status: 'complete',
          identity: 'same',
          fileName: 'a.zip',
          zipBytes,
          filesChecked: 5,
          filesFound: 5,
        },
      });
    let s = reduce(loaded(), complete(100));
    s = reduce(s, complete(120));
    expect(s.cards[0]?.zipMatch).toMatchObject({ zipBytes: 120 });
  });

  // Why this test matters: zip matching tracks progress, upgrades card match
  // state without ever downgrading a complete match, marks unmatched open
  // cards as none only when a scan finishes uncancelled, frees only complete
  // open cards, and feeds matched sizes into the space shortfall.
  it('tracks zip matching, upgrades matches, frees only complete cards, and refines space', () => {
    const mb = 1024 * 1024;
    let s = reduce(loaded(), matchScanStarted(10));
    expect(s.matchScan).toMatchObject({ running: true, checked: 0, total: 10 });
    s = reduce(s, matchScanProgressed({ checked: 4, total: 10 }));
    expect(s.matchScan?.checked).toBe(4);

    // Incomplete match then upgraded to complete; downgrade ignored.
    s = reduce(
      s,
      cardZipMatched({
        key: keyA,
        match: {
          status: 'incomplete',
          identity: 'same',
          fileName: 'a.zip',
          zipBytes: 100 * mb,
          filesChecked: 5,
          filesFound: 3,
          missingImages: 2,
          missingOther: 0,
        },
      })
    );
    s = reduce(
      s,
      cardZipMatched({
        key: keyA,
        match: {
          status: 'complete',
          identity: 'same',
          fileName: 'a-full.zip',
          zipBytes: 200 * mb,
          filesChecked: 5,
          filesFound: 5,
        },
      })
    );
    s = reduce(
      s,
      cardZipMatched({
        key: keyA,
        match: {
          status: 'incomplete',
          identity: 'same',
          fileName: 'a-partial.zip',
          zipBytes: 50 * mb,
          filesChecked: 5,
          filesFound: 1,
          missingImages: 4,
          missingOther: 0,
        },
      })
    );
    expect(s.cards[0]?.zipMatch).toMatchObject({
      status: 'complete',
      fileName: 'a-full.zip',
    });

    s = reduce(
      s,
      cardZipMatched({
        key: keyB,
        match: {
          status: 'incomplete',
          identity: 'same',
          fileName: 'b.zip',
          zipBytes: 80 * mb,
          filesChecked: 4,
          filesFound: 2,
          missingImages: 2,
          missingOther: 0,
          allExistingSizesMatch: true,
        },
      })
    );
    s = reduce(
      s,
      matchScanFinished({
        checked: 10,
        total: 10,
        unreadable: 1,
        cancelled: false,
        comparedKeys: [keyA, keyB, keyC],
        notice: 'Checked 10 zips.',
      })
    );
    expect(s.cards[2]?.zipMatch).toEqual({ status: 'none' });

    // Space uses append (~2x oldZipBytes + missing tail) for matched incomplete card B and skips complete card A.
    s = reduce(s, cardStatsFound({ key: keyA, images: 10, bytes: 500 * mb }));
    s = reduce(s, cardStatsFound({ key: keyB, images: 2, bytes: 100 * mb }));
    s = reduce(s, spaceChecked(100 * mb));
    expect(selectSpaceShortfall(s)).toEqual({
      freeBytes: 100 * mb,
      neededBytes: 600 * mb + (80 * mb * 2 + 20 * mb),
      includesRewrite: true,
    });

    // The free takes the complete card and leaves the incomplete one open.
    s = reduce(s, autoFreeStarted([keyA, keyB]));
    expect(s.cards[0]?.phase).toBe('deleting');
    expect(s.cards[1]?.phase).toBe('open');
  });

  // Why this test matters: Free dispatches this once per card it did not
  // free, and it is the card's only way out of `deleting`; a payload the
  // slice cannot take (a match reason the matcher added later) must still
  // open the card, never strand it busy on a blocking sheet.
  it('opens a rechecked card also when its match cannot be taken', () => {
    let s = reduce(
      loaded(),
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
    s = reduce(s, autoFreeStarted([keyA]));
    expect(s.cards[0]?.phase).toBe('deleting');

    s = reduce(
      s,
      cardZipRechecked({
        key: keyA,
        match: { status: 'uncomparable', reason: 'later-reason' },
        notice: { kind: 'warn', text: 'a.zip changed' },
      } as unknown as Parameters<typeof cardZipRechecked>[0])
    );

    expect(s.cards[0]?.phase).toBe('open');
    expect(s.cards[0]?.zipMatch).toEqual({ status: 'none' });
    expect(s.cards[0]?.notice?.text).toBe('a.zip changed');
  });

  // Why this test matters: when an incomplete matched card has a known old zip
  // size while its browser copy stats are still null, oldZipBytes contributes
  // to neededBytes; includesRewrite must be true so the space line never says
  // "needed to record 20 minutes" over a figure that includes the zip rewrite.
  it('sets includesRewrite true whenever oldZipBytes raises neededBytes above the walk budget', () => {
    const mb = 1024 * 1024;
    let s = reduce(
      undefined,
      unfinishedLoaded({
        entries: [{ ...A, recordedAt: 1000, fileName: 'a.zip' }],
        unlisted: [],
      })
    );
    s = reduce(
      s,
      cardZipMatched({
        key: keyA,
        match: {
          status: 'incomplete',
          identity: 'same',
          fileName: 'a.zip',
          zipBytes: 80 * mb,
          filesChecked: 4,
          filesFound: 2,
          missingImages: 2,
          missingOther: 0,
          allExistingSizesMatch: true,
        },
      })
    );
    // stats is still null, so browserBytes is 0 while oldZipBytes is 80 MB (2x for append).
    s = reduce(s, spaceChecked(100 * mb));
    expect(selectSpaceShortfall(s)).toEqual({
      freeBytes: 100 * mb,
      neededBytes: 600 * mb + 80 * mb * 2,
      includesRewrite: true,
    });
  });

  // Why this test matters: a write attempt runs prepare() which can drop empty
  // files and add session.json without changing the folder's file count; if
  // the write then fails, a pre-write "complete" match would pass the file
  // count check and delete the browser copy while the zip still lacks
  // session.json. Clearing zipMatch on writeStarted forces a fresh match.
  it('clears zipMatch when a write starts so a failed write cannot be freed by a stale match', () => {
    let s = reduce(
      undefined,
      unfinishedLoaded({
        entries: [{ ...A, recordedAt: 1000, fileName: 'a.zip' }],
        unlisted: [],
      })
    );
    s = reduce(
      s,
      cardZipMatched({
        key: keyA,
        match: {
          status: 'complete',
          identity: 'same',
          fileName: 'a.zip',
          zipBytes: 1024,
          filesChecked: 3,
          filesFound: 3,
        },
      })
    );
    expect(s.cards[0]?.zipMatch?.status).toBe('complete');

    s = reduce(s, writeStarted(keyA));
    expect(s.cards[0]?.phase).toBe('writing');
    expect(s.cards[0]?.zipMatch).toBeNull();

    s = reduce(
      s,
      cardSettled({
        key: keyA,
        phase: 'open',
        notice: { kind: 'err', text: 'Writing failed.' },
      })
    );
    expect(s.cards[0]?.zipMatch).toBeNull();
    expect(reduce(s, autoFreeStarted([keyA])).cards[0]?.phase).toBe('open');
  });

  // Why this test matters: sessions whose folder could not be opened or whose
  // first action could not be read were never compared against any zip; they
  // must get status 'uncomparable' with the reason, never 'none', and cards
  // omitted from both lists stay unchecked (null).
  it('stamps none only on comparedKeys and marks uncomparable sessions with their reason', () => {
    let s = loaded();
    s = reduce(
      s,
      matchScanFinished({
        checked: 3,
        total: 3,
        unreadable: 0,
        cancelled: false,
        comparedKeys: [keyA],
        uncomparable: { [keyB]: 'no-first-action' },
        notice: 'Checked 3 zips.',
      })
    );
    expect(s.cards[0]?.zipMatch).toEqual({ status: 'none' });
    expect(s.cards[1]?.zipMatch).toEqual({
      status: 'uncomparable',
      reason: 'no-first-action',
    });
    expect(s.cards[2]?.zipMatch).toBeNull();
  });
  // Why this test matters: a card stamped "No zip found" by one scan must move
  // to "Could not compare" when a later scan could not compare it; otherwise
  // the sheet keeps claiming no zip exists for a recording it did not check.
  it('lets a later scan move a none card to uncomparable', () => {
    const finished = (
      comparedKeys: string[],
      uncomparable: Record<string, 'folder-unreadable'>
    ) =>
      matchScanFinished({
        checked: 1,
        total: 1,
        unreadable: 0,
        cancelled: false,
        comparedKeys,
        uncomparable,
        notice: 'Checked 1 zip.',
      });
    let s = reduce(loaded(), finished([keyA], {}));
    expect(s.cards[0]?.zipMatch).toEqual({ status: 'none' });

    s = reduce(s, matchScanStarted(1));
    s = reduce(s, finished([], { [keyA]: 'folder-unreadable' }));
    expect(s.cards[0]?.zipMatch).toEqual({
      status: 'uncomparable',
      reason: 'folder-unreadable',
    });
  });

  // Why this test matters: an incomplete zip whose existing entries all keep
  // their sizes uses the ~2x in-place append path, while one with a size
  // mismatch falls back to the ~3x full rebuild; selectSpaceShortfall must
  // cost each path accurately.
  it('uses the 2x append estimate when existing sizes match and 3x rebuild otherwise', () => {
    const MB = 1024 * 1024;
    const browserBytes = 100 * MB;
    const zipBytes = 80 * MB;
    const base = reduce(
      reduce(
        loaded(),
        cardStatsFound({ key: keyA, images: 10, bytes: browserBytes })
      ),
      spaceChecked(10 * MB)
    );

    const appendState = reduce(
      base,
      cardZipMatched({
        key: keyA,
        match: {
          status: 'incomplete',
          identity: 'same',
          fileName: 'a.zip',
          zipBytes,
          filesChecked: 10,
          filesFound: 8,
          missingImages: 2,
          missingOther: 0,
          allExistingSizesMatch: true,
        },
      })
    );
    const rebuildState = reduce(
      base,
      cardZipMatched({
        key: keyA,
        match: {
          status: 'incomplete',
          identity: 'same',
          fileName: 'a.zip',
          zipBytes,
          filesChecked: 10,
          filesFound: 8,
          missingImages: 2,
          missingOther: 0,
          allExistingSizesMatch: false,
        },
      })
    );

    const appendNeed = selectSpaceShortfall(appendState)!.neededBytes;
    const rebuildNeed = selectSpaceShortfall(rebuildState)!.neededBytes;
    // Append needs ~2x zip (180 MB) + recording budget; rebuild needs 2*browser + oldZip (280 MB) + budget.
    expect(rebuildNeed - appendNeed).toBe(100 * MB);
  });

  // Why this test matters: a zip can be deleted or replaced by an older copy
  // after the first scan. A rescan that compared the recording must replace
  // the card's match with what it found, also when that is worse; a card
  // that kept its earlier "complete" would let the free delete the browser
  // copy on evidence that no longer holds.
  it('replaces an earlier match with a finished rescan result, also a worse one', () => {
    const complete: CardZipMatch = {
      status: 'complete',
      identity: 'same',
      fileName: 'a.zip',
      zipBytes: 1024,
      filesChecked: 3,
      filesFound: 3,
    };
    const older: CardZipMatch = {
      status: 'incomplete',
      identity: 'same',
      fileName: 'a.zip',
      zipBytes: 512,
      filesChecked: 3,
      filesFound: 2,
      missingImages: 1,
      missingOther: 0,
    };
    const finished = (
      matches: Record<string, CardZipMatch>,
      cancelled = false
    ) =>
      matchScanFinished({
        checked: 1,
        total: 1,
        unreadable: 0,
        cancelled,
        comparedKeys: [keyA],
        uncomparable: {},
        matches,
        notice: 'Checked 1 zip.',
      });
    const first = reduce(
      reduce(loaded(), cardZipMatched({ key: keyA, match: complete })),
      finished({ [keyA]: complete })
    );
    expect(first.cards[0]?.zipMatch).toEqual(complete);

    // The rescan finds an older copy: the card shows it.
    let s = reduce(first, matchScanStarted(1));
    s = reduce(s, cardZipMatched({ key: keyA, match: older }));
    s = reduce(s, finished({ [keyA]: older }));
    expect(s.cards[0]?.zipMatch).toEqual(older);

    // The rescan finds no zip of the recording: the card shows none.
    s = reduce(reduce(first, matchScanStarted(1)), finished({}));
    expect(s.cards[0]?.zipMatch).toEqual({ status: 'none' });
    expect(reduce(s, autoFreeStarted([keyA])).cards[0]?.phase).toBe('open');

    // A cancelled rescan proves nothing: the earlier match stays.
    s = reduce(reduce(first, matchScanStarted(1)), finished({}, true));
    expect(s.cards[0]?.zipMatch).toEqual(complete);
  });

  // Why this test matters: picking the folder the zips used to be in, after
  // they were deleted, finds no zip at all. Keeping the earlier "complete"
  // then would let the free delete the browser copy on a zip that is gone, so
  // a finished scan of no zips settles the compared cards like any other.
  it('clears an earlier complete match when a finished scan found no zips', () => {
    const complete: CardZipMatch = {
      status: 'complete',
      identity: 'same',
      fileName: 'a.zip',
      zipBytes: 1024,
      filesChecked: 3,
      filesFound: 3,
    };
    const first = reduce(
      loaded(),
      cardZipMatched({ key: keyA, match: complete })
    );
    const s = reduce(
      reduce(first, matchScanStarted(0)),
      matchScanFinished({
        checked: 0,
        total: 0,
        unreadable: 0,
        cancelled: false,
        comparedKeys: [keyA],
        uncomparable: {},
        matches: {},
        notice: 'No .zip files were found there.',
      })
    );
    expect(s.cards[0]?.zipMatch).toEqual({ status: 'none' });
  });

  // Why this test matters: a running scan only ever upgrades a card's match,
  // so a card stays "complete" from an earlier scan even when its zip was
  // replaced by an older copy since. Freeing then would delete the browser
  // copy on evidence the running scan may overturn, so the slice refuses
  // the free until the scan has settled, finished or cancelled; a loss
  // needs no zip evidence, so its confirm stays open to a scan.
  it('refuses freeing complete copies while a zip scan runs', () => {
    const complete: CardZipMatch = {
      status: 'complete',
      identity: 'same',
      fileName: 'a.zip',
      zipBytes: 1024,
      filesChecked: 3,
      filesFound: 3,
    };
    const matched = reduce(
      loaded(),
      cardZipMatched({ key: keyA, match: complete })
    );
    const done = (cancelled: boolean) =>
      matchScanFinished({
        checked: 0,
        total: 1,
        unreadable: 0,
        cancelled,
        notice: null,
      });
    const phaseAfterFree = (s: UnfinishedSheetState) =>
      reduce(s, autoFreeStarted([keyA])).cards[0]?.phase;

    const scanning = reduce(matched, matchScanStarted(1));
    expect(phaseAfterFree(scanning)).toBe('open');
    expect(
      reduce(scanning, dialogOpened({ kind: 'loss', keys: [keyA] })).dialog
    ).toEqual({ kind: 'loss', keys: [keyA] });
    expect(phaseAfterFree(reduce(scanning, done(true)))).toBe('deleting');
    expect(phaseAfterFree(reduce(scanning, done(false)))).toBe('deleting');
  });

  // Why this test matters: a pick the browser refuses while a scan runs must
  // still say so, yet must not settle that scan, or Free would open again on
  // matches the scan may overturn. Without a running scan the action does
  // nothing: the pick's own settle shows the notice then.
  it('shows a pick problem under a running scan without settling it', () => {
    const scanning = reduce(loaded(), matchScanStarted(1));
    const noticed = reduce(scanning, matchScanNoticed('Could not open it.'));
    expect(noticed.matchScan).toMatchObject({
      running: true,
      notice: 'Could not open it.',
    });
    // A notice shows under a running scan, so a new scan must not carry an
    // earlier one over, where it would read as the new scan's result.
    expect(reduce(noticed, matchScanStarted(1)).matchScan?.notice).toBeNull();
    expect(reduce(loaded(), matchScanNoticed('Could not open it.'))).toEqual(
      loaded()
    );
  });

  // Why this test matters: if a later scan discovers another session with a
  // byte-equal first action, the earlier "complete" match can no longer prove
  // which browser copy the zip belongs to; stamping "ambiguous" must clear it.
  it('clears a stale complete match when a later scan finds the session ambiguous', () => {
    let s = reduce(
      loaded(),
      cardZipMatched({
        key: keyA,
        match: {
          status: 'complete',
          identity: 'same',
          fileName: 'a.zip',
          zipBytes: 1024,
          filesChecked: 3,
          filesFound: 3,
        },
      })
    );
    expect(s.cards[0]?.zipMatch?.status).toBe('complete');

    s = reduce(
      s,
      matchScanFinished({
        checked: 1,
        total: 1,
        unreadable: 0,
        cancelled: false,
        comparedKeys: [],
        uncomparable: { [keyA]: 'ambiguous' },
        notice: 'Checked 1 zip.',
      })
    );

    expect(s.cards[0]?.zipMatch).toEqual({
      status: 'uncomparable',
      reason: 'ambiguous',
    });
    expect(reduce(s, autoFreeStarted([keyA])).cards[0]?.phase).toBe('open');
  });
});

describe('complete copies are freed, not listed', () => {
  const completeMatch: CardZipMatch = {
    status: 'complete',
    identity: 'same',
    fileName: 'a.zip',
    zipBytes: 1024,
    filesChecked: 3,
    filesFound: 3,
  };
  const keysOf = (cards: readonly { key: string }[]) => cards.map((c) => c.key);

  // Why this test matters: a recording whose zip already holds every file
  // needs no decision; listing it, or counting it in the title, sends the
  // user to decide about copies the sheet frees by itself. It comes back
  // only when its free failed, with the reason on its card.
  it('lists no complete card and counts only the cards that need a decision', () => {
    let s = reduce(
      loaded(),
      cardZipMatched({ key: keyA, match: completeMatch })
    );
    expect(keysOf(selectShownCards(s))).toEqual([keyB, keyC]);
    expect(keysOf(selectCardsToDecide(s))).toEqual([keyB, keyC]);

    s = reduce(s, autoFreeStarted([keyA]));
    expect(s.cards[0]?.phase).toBe('deleting');
    expect(keysOf(selectShownCards(s))).toEqual([keyB, keyC]);

    const kept = reduce(
      s,
      cardSettled({
        key: keyA,
        phase: 'open',
        notice: { kind: 'warn', text: 'a.zip was not read in time' },
      })
    );
    expect(keysOf(selectShownCards(kept))).toEqual([keyA, keyB, keyC]);
    expect(keysOf(selectCardsToDecide(kept))).toEqual([keyA, keyB, keyC]);

    const freed = reduce(
      s,
      cardSettled({ key: keyA, phase: 'done', notice: ok })
    );
    expect(keysOf(selectShownCards(freed))).toEqual([keyB, keyC]);
    expect(keysOf(selectCardsToDecide(freed))).toEqual([keyB, keyC]);
  });

  // Why this test matters: the free runs on its own, so the sheet must say
  // how far it is and, afterwards, how many copies it freed; a complete
  // card a stopped scan left behind is counted as waiting for the next
  // finished scan, not silently held.
  it('counts the copies being freed, the freed ones and the waiting ones', () => {
    let s = reduce(
      loaded(),
      cardZipMatched({ key: keyA, match: completeMatch })
    );
    s = reduce(
      s,
      cardZipMatched({
        key: keyB,
        match: { ...completeMatch, fileName: 'b.zip' },
      })
    );
    expect(selectAutoFree(s)).toEqual({ left: 0, freed: 0, waiting: 2 });

    s = reduce(s, autoFreeStarted([keyA, keyB, keyC]));
    expect(s.cards.map((c) => c.phase)).toEqual([
      'deleting',
      'deleting',
      'open',
    ]);
    expect(selectAutoFree(s)).toEqual({ left: 2, freed: 0, waiting: 0 });

    s = reduce(s, cardSettled({ key: keyA, phase: 'done', notice: ok }));
    expect(selectAutoFree(s)).toEqual({ left: 1, freed: 1, waiting: 0 });
  });

  // Why this test matters: a running scan only upgrades matches, so a
  // "complete" may rest on a zip replaced since; nothing is freed until the
  // scan has settled. A guide or loss confirm about a card being freed
  // closes, since its card is no longer open.
  it('frees nothing while a scan runs and closes a dialog about a freed card', () => {
    const matched = reduce(
      loaded(),
      cardZipMatched({ key: keyA, match: completeMatch })
    );
    const scanning = reduce(matched, matchScanStarted(1));
    expect(reduce(scanning, autoFreeStarted([keyA])).cards[0]?.phase).toBe(
      'open'
    );

    const guide = reduce(matched, dialogOpened({ kind: 'guide', key: keyA }));
    expect(reduce(guide, autoFreeStarted([keyA])).dialog).toBeNull();
    const other = reduce(matched, dialogOpened({ kind: 'guide', key: keyB }));
    expect(reduce(other, autoFreeStarted([keyA])).dialog).toEqual({
      kind: 'guide',
      key: keyB,
    });
  });

  // Why this test matters: a complete copy whose free was refused stays
  // listed with Accept loss. That delete is the user's own decision, not
  // the free: its card must stay listed while it runs and once it is lost,
  // so its confirmation shows and the decided count includes it, and the
  // free's progress and summary must not count it.
  it('keeps a confirmed loss of a kept complete copy listed and out of the free', () => {
    let s = reduce(
      loaded(),
      cardZipMatched({ key: keyA, match: completeMatch })
    );
    s = reduce(s, autoFreeStarted([keyA]));
    s = reduce(
      s,
      cardSettled({
        key: keyA,
        phase: 'open',
        notice: { kind: 'warn', text: 'a.zip is open in another tab' },
      })
    );
    s = reduce(s, lossStarted([keyA]));
    expect(s.cards[0]?.phase).toBe('deleting');
    expect(keysOf(selectShownCards(s))).toEqual([keyA, keyB, keyC]);
    expect(selectAutoFree(s)).toEqual({ left: 0, freed: 0, waiting: 0 });

    const lost = reduce(
      s,
      cardSettled({ key: keyA, phase: 'lost', notice: ok })
    );
    expect(keysOf(selectShownCards(lost))).toEqual([keyA, keyB, keyC]);
    expect(keysOf(selectCardsToDecide(lost))).toEqual([keyB, keyC]);
    expect(selectAutoFree(lost)).toEqual({ left: 0, freed: 0, waiting: 0 });
  });

  // Why this test matters: a long free holds every other button off, so
  // it must stop on request. Stopping cuts off no card: the one in progress
  // finishes, and the free's end puts the cards it never reached back to
  // waiting (hidden, freed after the next finished scan), so no card stays
  // busy and the buttons come back.
  it('stops a free at once, lets a started release finish and puts the rest back to waiting', () => {
    let s = reduce(
      loaded(),
      cardZipMatched({ key: keyA, match: completeMatch })
    );
    s = reduce(
      s,
      cardZipMatched({
        key: keyB,
        match: { ...completeMatch, fileName: 'b.zip' },
      })
    );
    // No free runs: there is nothing to stop.
    expect(reduce(s, autoFreeStopped()).autoFreeStatus).toBeNull();

    s = reduce(s, autoFreeStarted([keyA, keyB]));
    s = reduce(s, autoFreeStopped());
    expect(s.autoFreeStatus).toBe('stopping');
    expect(s.cards.map((c) => c.phase)).toEqual([
      'deleting',
      'deleting',
      'open',
    ]);

    s = reduce(s, cardSettled({ key: keyA, phase: 'done', notice: ok }));
    s = reduce(s, autoFreeEnded());
    expect(s.autoFreeStatus).toBeNull();
    expect(s.cards.map((c) => c.phase)).toEqual(['done', 'open', 'open']);
    expect(s.cards[1]?.notice).toBeNull();
    expect(keysOf(selectShownCards(s))).toEqual([keyC]);
    expect(selectAutoFree(s)).toEqual({ left: 0, freed: 1, waiting: 1 });
  });

  // Why this test matters: a write started between a scan and its free
  // makes the free refuse (one attempt at a time). That refusal must be
  // remembered, so the copies are freed once the write settles instead of
  // waiting for a scan the user may never start. A free refused by a
  // running scan is that scan's own to do, and a free that starts clears
  // the mark.
  it('remembers a free refused by a busy card, not one refused by a running scan', () => {
    const matched = reduce(
      loaded(),
      cardZipMatched({ key: keyA, match: completeMatch })
    );
    const scanning = reduce(matched, matchScanStarted(1));
    expect(reduce(scanning, autoFreeStarted([keyA])).autoFreeStatus).toBeNull();

    let s = reduce(matched, writeStarted(keyB));
    // Nothing complete to free: nothing waits.
    expect(reduce(s, autoFreeStarted([keyC])).autoFreeStatus).toBeNull();
    s = reduce(s, autoFreeStarted([keyA]));
    expect(s.cards[0]?.phase).toBe('open');
    expect(s.autoFreeStatus).toBe('deferred');

    s = reduce(s, cardSettled({ key: keyB, phase: 'done', notice: ok }));
    s = reduce(s, autoFreeStarted([keyA]));
    expect(s.cards[0]?.phase).toBe('deleting');
    expect(s.autoFreeStatus).toBeNull();
  });

  // Why this test matters: a deferred mark left behind once nothing
  // complete waits any more would tell the user, after a later cancelled
  // scan, that a write in progress holds copies off when none does.
  it('clears a deferred free when a later free finds nothing complete to hold off', () => {
    let s = reduce(
      loaded(),
      cardZipMatched({ key: keyA, match: completeMatch })
    );
    s = reduce(s, writeStarted(keyB));
    s = reduce(s, autoFreeStarted([keyA]));
    expect(s.autoFreeStatus).toBe('deferred');
    // The complete card is gone from the keys (dropped by a load), while
    // the write still runs.
    expect(reduce(s, autoFreeStarted([])).autoFreeStatus).toBeNull();
  });

  // Why this test matters: a pick refused while a card is busy says why;
  // the sentence must stay true while it shows (no "tap Stop" once Stop was
  // tapped) and go once nothing is busy, instead of claiming copies are
  // still being freed after the free ended.
  it('words a pick refused while busy by what runs now, and drops it once nothing is busy', () => {
    const matched = reduce(
      reduce(loaded(), cardZipMatched({ key: keyA, match: completeMatch })),
      cardZipMatched({ key: keyB, match: completeMatch })
    );
    // Nothing busy: nothing to refuse.
    expect(selectBusyPickNotice(reduce(matched, busyPickRefused()))).toBeNull();

    let s = reduce(matched, autoFreeStarted([keyA, keyB]));
    s = reduce(s, busyPickRefused());
    expect(selectBusyPickNotice(s)).toBe(
      'Complete copies are still being freed, so no scan was started. Pick again once that is done, or tap Stop.'
    );
    s = reduce(s, autoFreeStopped());
    expect(selectBusyPickNotice(s)).toBe(
      'Complete copies are still being freed, so no scan was started. Pick again once that is done.'
    );
    s = reduce(s, cardSettled({ key: keyA, phase: 'done', notice: ok }));
    expect(selectBusyPickNotice(s)).not.toBeNull();
    s = reduce(s, autoFreeEnded());
    expect(selectBusyPickNotice(s)).toBeNull();

    let w = reduce(loaded(), writeStarted(keyC));
    w = reduce(w, busyPickRefused());
    expect(selectBusyPickNotice(w)).toBe(
      'A zip is still being written or a browser copy deleted, so no scan was started. Pick again once that is done.'
    );
    w = reduce(w, cardSettled({ key: keyC, phase: 'done', notice: ok }));
    expect(selectBusyPickNotice(w)).toBeNull();
    // A later write, with no pick refused during it, says nothing.
    w = reduce(w, writeStarted(keyA));
    expect(selectBusyPickNotice(w)).toBeNull();
    s = reduce(s, writeStarted(keyB));
    expect(selectBusyPickNotice(s)).toBeNull();
  });
});
