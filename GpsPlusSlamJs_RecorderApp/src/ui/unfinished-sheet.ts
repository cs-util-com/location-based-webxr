/**
 * The setup screen's blocking sheet of recordings whose zip on the phone is
 * incomplete or unknown: read-only zip matching controls ("Pick zips folder",
 * "Pick zip files") with progress and Cancel, cards grouped by match status
 * (or by listed vs status-unknown before matching), a foot with "Complete all"
 * and "Accept loss for all", progress and summary text for the complete copies
 * freed after a finished scan (never listed as cards), and two dialogs (the
 * guide that names the file to pick, and the loss confirm). Drawn from the
 * store's `unfinishedSheet` slice with `textContent` only; every button
 * carries `data-act` and `data-key`, and one delegated click calls the actions.
 *
 * @see unfinished-sheet.ts.md
 */

import { recordingStartOf } from 'gps-plus-slam-app-framework/storage/orphan-session-metadata';
import {
  isBusy,
  isUndecided,
  selectAutoFree,
  selectBusyPickNotice,
  selectCardsToDecide,
  selectShownCards,
  selectSpaceShortfall,
  selectUnfinishedSheet,
  type CardZipMatch,
  type StartBlock,
  type UnfinishedCard,
  type UnfinishedSheetState,
} from '../state/unfinished-sheet-slice';
import { followRecordings } from '../state/recording-counter';
import type {
  UnfinishedSheetActions,
  UnfinishedSheetStore,
  UnfinishedSheetStoreState,
} from '../recording/unfinished-sheet-actions';
import {
  ZIP_NAME_HINT_REASON,
  zipNameHintForSession,
} from '../recording/zip-name-hint';

/** The roots in `index.html`. */
export interface UnfinishedSheetRoots {
  readonly backdrop: HTMLElement;
  readonly sheet: HTMLElement;
  readonly scrim: HTMLElement;
  readonly dialog: HTMLElement;
  /** The setup screen's own space line. */
  readonly setupSpaceLine: HTMLElement | null;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Icon paths (constant markup, no data): the prototype's icon set. */
const ICON_PATHS: Record<string, readonly string[]> = {
  warn: [
    'M10.3 3.9 1.8 18.3A2 2 0 0 0 3.5 21h17a2 2 0 0 0 1.7-2.7L13.7 3.9a2 2 0 0 0-3.4 0z',
    'M12 9v4.5M12 17.2v.1',
  ],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  info: ['M12 11v6M12 7.5v.2', 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z'],
  x: ['M9 9l6 6M15 9l-6 6', 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z'],
  folder: [
    'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  ],
  disk: [
    'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z',
    'M7 15h.01M11 15h6',
  ],
  lock: [
    'M7 11h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z',
    'M8 11V8a4 4 0 0 1 8 0v3',
  ],
  zip: ['M6 3h9l4 4v14H6z', 'M11 5h2M11 8h2M11 11h2M10.5 14h3v3h-3z'],
};

function icon(name: keyof typeof ICON_PATHS): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ICON_PATHS[name] ?? []) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(
  className: string,
  act: string,
  label: string,
  key?: string,
  disabled = false
): HTMLButtonElement {
  const b = el('button', className, label);
  b.type = 'button';
  b.dataset.act = act;
  if (key !== undefined) b.dataset.key = key;
  b.disabled = disabled;
  return b;
}

/** A byte count as the cards show it. */
export function formatBytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  if (mb >= 100) return `${Math.round(mb)} MB`;
  return `${mb.toFixed(1)} MB`;
}

function formatDate(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

/** The card's title (when it was recorded) and its duration, when known. */
export function cardHeading(card: UnfinishedCard): {
  title: string;
  duration: string;
} {
  const start = recordingStartOf(card.sessionName);
  const at = start ?? card.recordedAt;
  const title = at === null ? card.sessionName : formatDate(at);
  if (start === null || card.recordedAt === null)
    return { title, duration: '' };
  const ms = card.recordedAt - start;
  if (ms <= 0) return { title, duration: '' };
  const minutes = Math.round(ms / 60_000);
  return { title, duration: minutes < 1 ? 'under 1 min' : `${minutes} min` };
}

function countsText(card: UnfinishedCard): string {
  if (card.stats === null) return 'Counting the browser copy…';
  const { images, bytes } = card.stats;
  return `${images} image${images === 1 ? '' : 's'}, ${formatBytes(bytes)} in the browser copy`;
}

/** The space warning, one line; null when there is room or nothing known. */
function spaceLine(state: UnfinishedSheetState): string | null {
  const shortfall = selectSpaceShortfall(state);
  if (shortfall === null) return null;
  const what = shortfall.includesRewrite
    ? 'complete a zip and record 20 minutes'
    : 'record 20 minutes';
  return `Phone storage is low: ${formatBytes(shortfall.freeBytes)} free, about ${formatBytes(shortfall.neededBytes)} needed to ${what}.`;
}

/** Whether the sheet shows: on the setup screen, while it has a card or
 *  the load failed. */
export function sheetShown(
  state: UnfinishedSheetState,
  screen: string
): boolean {
  return screen === 'setup' && (state.cards.length > 0 || state.loadFailed);
}

/** The cards that need a decision, split: listed ones are known
 *  incomplete; unlisted ones have status unknown and may well be complete.
 *  A complete copy being freed, or waiting to be, needs none. */
function undecidedCounts(state: UnfinishedSheetState): {
  incomplete: number;
  unknown: number;
} {
  const open = selectCardsToDecide(state);
  const incomplete = open.filter((c) => c.listed).length;
  return { incomplete, unknown: open.length - incomplete };
}

/** The sheet's title: it counts only what it can say truly. */
function headTitle(state: UnfinishedSheetState): string {
  const { incomplete, unknown } = undecidedCounts(state);
  if (incomplete > 0) {
    return incomplete === 1
      ? '1 zip on your phone is incomplete'
      : `${incomplete} zips on your phone are incomplete`;
  }
  if (unknown > 0) {
    return unknown === 1
      ? '1 recording needs a decision'
      : `${unknown} recordings need a decision`;
  }
  // Left are only complete copies: being freed, or waiting to be.
  if (selectAutoFree(state).left > 0) return 'Freeing complete copies';
  if (state.cards.some(isUndecided)) return 'Complete copies wait to be freed';
  return state.loadFailed
    ? 'The browser storage could not be read'
    : 'No incomplete zips left';
}

function head(state: UnfinishedSheetState): HTMLElement {
  const open = state.cards.filter(isUndecided).length;
  const blocked = open > 0 || state.loadFailed;
  const box = el('div', blocked ? 'head' : 'head ok');
  const iconBox = el('div', 'head-icon');
  iconBox.append(icon(blocked ? 'warn' : 'check'));
  const text = el('div', 'head-text');
  text.append(
    el('div', 'kicker', blocked ? 'Before the next recording' : 'All decided')
  );
  const h1 = el('h1', '', headTitle(state));
  h1.id = 'uz-title';
  h1.tabIndex = -1;
  text.append(h1);
  box.append(iconBox, text);
  return box;
}

/** The intro once nothing needs a decision. */
function decidedIntro(state: UnfinishedSheetState): string {
  if (state.loadFailed) {
    return 'The recorder could not check for incomplete zips, so a new recording waits until it can.';
  }
  // Every copy may have been freed by itself: then no card is below.
  return selectShownCards(state).length === 0
    ? 'Nothing left to decide. You can start the next recording.'
    : 'Every recording below has a decision. You can start the next recording.';
}

function intro(state: UnfinishedSheetState): HTMLElement[] {
  const p = el('p', 'intro');
  p.id = 'uz-intro';
  if (
    selectCardsToDecide(state).length === 0 &&
    state.cards.some(isUndecided)
  ) {
    p.textContent =
      'The browser copies whose zip is complete are freed after a finished zip scan. The next recording can start once that is done.';
    return [p];
  }
  if (!state.cards.some(isUndecided)) {
    p.textContent = decidedIntro(state);
    return [p];
  }
  const { incomplete, unknown } = undecidedCounts(state);
  if (incomplete === 0) {
    p.append(
      unknown === 1
        ? 'This recording was made before the recorder tracked finished zips, so its zip may be complete or not. '
        : 'These recordings were made before the recorder tracked finished zips, so their zips may be complete or not. ',
      el(
        'strong',
        '',
        unknown === 1
          ? "Its browser copy is still in this browser's temporary storage"
          : "Their browser copies are still in this browser's temporary storage"
      ),
      ', which the browser may clear at any time. Write each into its zip to be sure, or accept the loss.'
    );
    return [p];
  }
  p.append(
    unknown > 0
      ? 'Part of each recording under "Zip incomplete" never reached its zip. '
      : 'Part of each recording never reached its zip. ',
    el(
      'strong',
      '',
      "The missing part is still in this browser's temporary storage"
    ),
    ', which the browser may clear at any time. Write it into the zip now, or accept the loss.'
  );
  if (unknown > 0) {
    p.append(
      ' The ones under "Status unknown" were made before the recorder tracked finished zips: their zip may be complete.'
    );
  }
  const why = el('details', 'why');
  why.append(
    el('summary', '', 'Why can this happen?'),
    el(
      'p',
      '',
      'The recorder saves into the zip every minute and once more at Stop. If the browser is closed or stopped by the phone while a save runs, the last part does not reach the zip. Nothing you did wrong: the recorder now checks this before every start.'
    )
  );
  return [p, why];
}

function notice(kind: string, text: string): HTMLElement {
  const box = el('div', `notice n-${kind}`);
  box.setAttribute('role', 'status');
  box.append(
    icon(kind === 'ok' ? 'check' : kind === 'err' ? 'x' : 'info'),
    el('p', '', text)
  );
  return box;
}

function progress(card: UnfinishedCard): HTMLElement {
  const box = el('div', 'progress');
  const p = card.progress;
  const pct =
    p && p.filesTotal > 0 ? Math.floor((p.filesDone / p.filesTotal) * 100) : 0;
  const ptext = el('div', 'ptext');
  ptext.append(
    el(
      'span',
      '',
      p ? `Writing file ${p.filesDone} of ${p.filesTotal}` : 'Opening the file…'
    ),
    el('span', '', p ? `${pct}%` : '')
  );
  const bar = el('div', 'bar');
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-label', `Writing ${card.fileName ?? 'the zip'}`);
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', '100');
  bar.setAttribute('aria-valuenow', String(pct));
  const fill = el('span');
  fill.style.width = `${pct}%`;
  bar.append(fill);
  box.append(
    ptext,
    bar,
    el('p', 'phint', 'Keep this screen open until it is done.')
  );
  return box;
}

/** The line a card shows while its accepted loss is being deleted. */
function deleting(): HTMLElement {
  const line = el('div', 'progress');
  line.setAttribute('role', 'status');
  line.append(el('div', 'ptext', 'Deleting the browser copy…'));
  return line;
}

function cardActions(card: UnfinishedCard, busy: boolean): HTMLElement[] {
  if (card.notice === null) {
    const row = el('div', 'actions');
    row.append(
      button('btn btn-primary', 'guide', 'Complete zip', card.key, busy),
      button('btn btn-loss', 'loss', 'Accept loss', card.key, busy)
    );
    return [
      row,
      button(
        'link-btn',
        'new-file',
        'Old zip not in the picker? Save a new complete file',
        card.key,
        busy
      ),
    ];
  }
  if (card.notice.noRetry) {
    const row = el('div', 'actions');
    row.append(
      button(
        'btn btn-outline',
        'new-file',
        'Save as a new file',
        card.key,
        busy
      ),
      button('btn btn-loss', 'loss', 'Accept loss', card.key, busy)
    );
    return [row];
  }
  const row = el('div', 'actions three');
  row.append(
    button(
      'btn btn-primary',
      'guide',
      'Try again: pick the zip',
      card.key,
      busy
    ),
    button('btn btn-outline', 'new-file', 'Save as a new file', card.key, busy),
    button('btn btn-loss', 'loss', 'Accept loss', card.key, busy)
  );
  return [row];
}

function matchedFileName(card: UnfinishedCard): string | null {
  if (
    card.zipMatch &&
    (card.zipMatch.status === 'complete' ||
      card.zipMatch.status === 'incomplete')
  ) {
    return card.zipMatch.fileName;
  }
  return card.fileName;
}

function missingMatchText(
  match: Extract<CardZipMatch, { status: 'incomplete' }>
): string {
  if (match.missingOther === 0) {
    return `Zip misses ${match.missingImages} image${match.missingImages === 1 ? '' : 's'}`;
  }
  const total = match.missingImages + match.missingOther;
  const imgPart =
    match.missingImages > 0
      ? ` (${match.missingImages} image${match.missingImages === 1 ? '' : 's'})`
      : '';
  return `Zip misses ${total} file${total === 1 ? '' : 's'}${imgPart}`;
}

function cardFileBox(card: UnfinishedCard): HTMLElement {
  const file = el('div', 'file');
  const names = el('div');
  const knownName = matchedFileName(card);
  const hint =
    knownName === null ? zipNameHintForSession(card.sessionName) : null;
  names.append(
    el('span', 'fname mono', knownName ?? hint ?? 'Zip name not known'),
    el('span', 'fsub', countsText(card))
  );
  if (hint !== null) {
    names.append(el('span', 'fsub', ZIP_NAME_HINT_REASON));
  }
  file.append(icon('zip'), names);
  return file;
}

function uncomparableText(
  match: Extract<CardZipMatch, { status: 'uncomparable' }>
): string {
  switch (match.reason) {
    case 'folder-unreadable':
      return "Could not compare: this recording's folder could not be opened.";
    case 'no-first-action':
      return "Could not compare: this recording's first action cannot be read.";
    case 'ambiguous':
      return 'Could not compare: more than one recording has the same first action.';
  }
}

function cardMatchLine(card: UnfinishedCard): HTMLElement | null {
  if (card.zipMatch?.status === 'complete') {
    const label = card.zipMatch.endMarkerOnly
      ? 'Complete, only the end marker is missing.'
      : `All ${card.zipMatch.filesFound} files matched in this zip.`;
    return el('div', 'meta', label);
  }
  if (card.zipMatch?.status === 'incomplete') {
    const line = el('div', 'missing');
    line.append(icon('warn'), el('span', '', missingMatchText(card.zipMatch)));
    return line;
  }
  if (card.zipMatch?.status === 'uncomparable') {
    return el('div', 'meta', uncomparableText(card.zipMatch));
  }
  return null;
}

function showCardActions(card: UnfinishedCard): boolean {
  if (card.phase !== 'open') return false;
  if (card.zipMatch?.status === 'complete' && card.notice === null) {
    return false;
  }
  return true;
}

function cardClassName(card: UnfinishedCard): string {
  const tone =
    card.zipMatch?.status === 'complete'
      ? ' matched-ok'
      : card.listed
        ? ''
        : ' calm';
  return `card st-${card.phase}${tone}`;
}

function cardPhaseSection(card: UnfinishedCard, busy: boolean): HTMLElement[] {
  if (card.phase === 'writing') return [progress(card)];
  if (card.phase === 'deleting') return [deleting()];
  return showCardActions(card) ? cardActions(card, busy) : [];
}

function cardElement(card: UnfinishedCard, busy: boolean): HTMLElement {
  const box = el('article', cardClassName(card));
  box.dataset.key = card.key;
  const { title, duration } = cardHeading(card);
  const top = el('div', 'card-top');
  top.append(el('h3', '', title), el('span', 'dur', duration));
  box.append(
    top,
    el('div', 'meta', `Scenario: ${card.scenarioName || 'none (older layout)'}`)
  );
  if (!card.listed && card.zipMatch === null) {
    box.append(
      el(
        'div',
        'meta',
        'Status unknown: recorded before the recorder tracked finished zips, so its zip may be complete or not.'
      )
    );
  }
  if (isUndecided(card)) {
    box.append(cardFileBox(card));
    const matchLine = cardMatchLine(card);
    if (matchLine !== null) box.append(matchLine);
  }
  if (card.notice) box.append(notice(card.notice.kind, card.notice.text));
  box.append(...cardPhaseSection(card, busy));
  return box;
}

function dotsOf(state: UnfinishedSheetState): HTMLElement {
  const dots = el('span', 'dots');
  dots.setAttribute('aria-hidden', 'true');
  for (const c of selectShownCards(state)) {
    dots.append(el('i', isUndecided(c) ? '' : 'on'));
  }
  return dots;
}

/** The foot once nothing needs a decision: a retry, or "Continue". */
function decidedFoot(state: UnfinishedSheetState): HTMLElement[] {
  if (state.loadFailed) {
    return [
      button(
        'btn btn-white btn-big',
        'retry',
        state.checking ? 'Checking…' : 'Try again',
        undefined,
        state.checking
      ),
    ];
  }
  const close = button('btn btn-white btn-big', 'close', 'Continue to setup');
  const shown = selectShownCards(state).length;
  // Over an empty list (every copy freed by itself) a count says nothing.
  if (shown === 0) return [close];
  const meta = el('div', 'foot-meta');
  meta.append(dotsOf(state), el('span', '', `All ${shown} decided`));
  return [meta, close];
}

function completeAllLabel(
  state: UnfinishedSheetState,
  open: number,
  busy: boolean
): string {
  // "Accept loss for all" deletes several cards one by one: the count shows
  // the run moves on. The complete copies freed meanwhile count apart.
  const deletingCount = selectShownCards(state).filter(
    (c) => c.phase === 'deleting'
  ).length;
  if (deletingCount > 1) return `Deleting, ${deletingCount} left…`;
  if (deletingCount === 1) return 'Deleting…';
  if (busy) {
    if (state.queue) return `Completing, ${state.queue.length} left…`;
    return state.cards.some((c) => c.phase === 'writing')
      ? 'Writing…'
      : 'Freeing complete copies…';
  }
  return open === 1 ? 'Complete the last zip' : `Complete all ${open}`;
}

/** Why "Complete all" stopped, naming the card by its title. */
function queueStopText(state: UnfinishedSheetState): string | null {
  if (state.queueStop === null) return null;
  // A complete copy freed by itself needs no decision: not counted.
  const left = selectCardsToDecide(state).length;
  const still = `${left} still need${left === 1 ? 's' : ''} a decision.`;
  const at = state.cards.find((c) => c.key === state.queueStop?.at);
  return at === undefined
    ? `"Complete all" stopped. ${still}`
    : `"Complete all" stopped at ${cardHeading(at).title}. ${still}`;
}

/** The foot while a card needs a decision. */
function blockingFoot(state: UnfinishedSheetState): HTMLElement[] {
  const shown = selectShownCards(state);
  const parts: HTMLElement[] = [];
  // While only complete copies are left (waiting or being freed) the list
  // is empty: a count over it says nothing, and no button applies to it.
  if (shown.length > 0) {
    const decided = shown.filter((c) => !isUndecided(c)).length;
    const meta = el('div', 'foot-meta');
    meta.append(
      dotsOf(state),
      el('span', '', `${decided} of ${shown.length} decided`)
    );
    parts.push(meta);
  }
  const stopNote = queueStopText(state);
  if (stopNote !== null) {
    const note = el('p', 'foot-note', stopNote);
    note.setAttribute('role', 'status');
    parts.push(note);
  }
  const row = footRow(state, shown);
  if (row !== null) parts.push(row);
  const lock = el('p', 'foot-lock');
  lock.append(
    icon('lock'),
    'A new recording can start once each one has a decision.'
  );
  parts.push(lock);
  return parts;
}

/** The foot's buttons, or null when none applies (an empty list, or one
 *  of decided cards only while hidden copies are freed): an empty row
 *  would still take its gap in the foot. */
function footRow(
  state: UnfinishedSheetState,
  shown: readonly UnfinishedCard[]
): HTMLElement | null {
  const open = shown.filter((c) => c.phase === 'open').length;
  const openComplete = shown.filter(
    (c) => c.phase === 'open' && c.zipMatch?.status === 'complete'
  ).length;
  const openToComplete = open - openComplete;
  const busy = state.cards.some(isBusy);
  const shownBusy = shown.some(isBusy);
  // Each button below needs a listed busy card or a listed open one.
  if (!shownBusy && open === 0) return null;
  const off = busy || open === 0;
  const row = el('div', 'foot-row');
  if (shownBusy || openToComplete > 0) {
    row.append(
      button(
        'btn btn-primary btn-big',
        'complete-all',
        completeAllLabel(state, openToComplete, busy),
        undefined,
        off || openToComplete === 0
      )
    );
  }
  // With no open card left (the last ones deleting) there is nothing to
  // accept a loss for, so the link goes rather than offer "all 0".
  if (open > 0) {
    row.append(
      button(
        'link-btn danger-link',
        'loss-all',
        open === 1 ? 'Accept loss…' : `Accept loss for all ${open}…`,
        undefined,
        off
      )
    );
  }
  return row;
}

function foot(state: UnfinishedSheetState): HTMLElement {
  const outer = el('div', 'foot');
  const inner = el('div', 'foot-inner');
  inner.append(
    ...(state.cards.some(isUndecided)
      ? blockingFoot(state)
      : decidedFoot(state))
  );
  outer.append(inner);
  return outer;
}

function groupTitle(label: string, count: number, tone = ''): HTMLElement {
  const group = el('h2', tone ? `group-title ${tone}` : 'group-title');
  group.append(
    el('span', '', label),
    el('span', 'count', `${count} recording${count === 1 ? '' : 's'}`)
  );
  return group;
}

function matchProgressLabel(
  scan: NonNullable<UnfinishedSheetState['matchScan']>
): string {
  if (scan.phase === 'indexing' && scan.total > 0) {
    return `Reading recording ${scan.checked} of ${scan.total}…`;
  }
  if (scan.phase === 'zips' && scan.total > 0) {
    const filesPart =
      scan.sessionFilesRead > 0
        ? ` (${scan.sessionFilesRead} file${scan.sessionFilesRead === 1 ? '' : 's'} read)`
        : '';
    return `Checked ${scan.checked} of ${scan.total} zip${scan.total === 1 ? '' : 's'}${filesPart}`;
  }
  return 'Reading zips…';
}

function matchSection(
  state: UnfinishedSheetState,
  busy: boolean
): HTMLElement[] {
  const hasOpen = state.cards.some((c) => c.phase === 'open');
  // The free's line, then why a pick started no scan (only while a card
  // is busy, so the sentence stays true).
  const freeLines = [autoFreeLine(state), busyPickLine(state)].filter(
    (line): line is HTMLElement => line !== null
  );
  if (!hasOpen && state.matchScan === null) return freeLines;
  const parts: HTMLElement[] = [];
  if (hasOpen) {
    const row = el('div', 'actions match-actions');
    row.append(
      button(
        'btn btn-outline',
        'match-folder',
        'Pick zips folder',
        undefined,
        busy
      ),
      button(
        'btn btn-outline',
        'match-files',
        'Pick zip files',
        undefined,
        busy
      )
    );
    parts.push(row);
  }
  parts.push(...scanLines(state.matchScan), ...freeLines);
  return parts;
}

/** Why a pick started no scan while a card is busy. The sheet is redrawn
 *  as each card settles: only the free's line announces meanwhile, so the
 *  sentence is visible but not repeated by a screen reader. */
function busyPickLine(state: UnfinishedSheetState): HTMLElement | null {
  const refused = selectBusyPickNotice(state);
  if (refused === null) return null;
  const line = notice('info', refused);
  line.removeAttribute('role');
  return line;
}

/** The running scan's progress with Cancel, and its notice. */
function scanLines(scan: UnfinishedSheetState['matchScan']): HTMLElement[] {
  if (!scan?.running) return scan?.notice ? [notice('info', scan.notice)] : [];
  const bar = el('div', 'notice n-info match-progress');
  bar.setAttribute('role', 'status');
  bar.append(
    el('p', '', matchProgressLabel(scan)),
    button('btn btn-outline match-cancel', 'match-cancel', 'Cancel')
  );
  if (!scan.notice) return [bar];
  // Redrawn on every progress step: only the bar announces meanwhile.
  const note = notice('info', scan.notice);
  note.removeAttribute('role');
  return [bar, note];
}

/** The free in progress, with Stop. Stop stays usable while the pick
 *  buttons are disabled: it ends the free at once, and only a delete
 *  already started finishes first. */
function freeingLine(state: UnfinishedSheetState, left: number): HTMLElement {
  const stopping = state.autoFreeStatus === 'stopping';
  const line = el('div', 'notice n-info match-progress');
  line.setAttribute('role', 'status');
  line.append(
    el(
      'p',
      '',
      stopping
        ? 'Stopping: a copy already being deleted finishes first…'
        : `Freeing complete copies, ${left} left…`
    )
  );
  if (!stopping) {
    line.append(button('btn btn-outline match-cancel', 'stop-free', 'Stop'));
  }
  return line;
}

/** When the complete copies that wait are freed. A free a busy card held
 *  off runs once no card is busy and "Complete all" has ended; the line
 *  names what holds it now, not what held it once. */
function waitingUntil(state: UnfinishedSheetState): string {
  if (state.autoFreeStatus === 'deferred') {
    if (state.cards.some(isBusy)) {
      return 'once the write or delete in progress ends';
    }
    if (state.queue !== null) return 'once "Complete all" ends';
  }
  return 'after the next finished scan';
}

/** The complete copies freed by themselves after a finished scan: how many
 *  are left while it runs, how many were freed once it is done, and how
 *  many wait for the next finished scan (a stopped scan frees nothing). */
function autoFreeLine(state: UnfinishedSheetState): HTMLElement | null {
  const { left, freed, waiting } = selectAutoFree(state);
  if (left > 0) return freeingLine(state, left);
  const sentences: string[] = [];
  if (freed > 0) {
    sentences.push(
      freed === 1
        ? '1 recording was complete in its zip and was freed.'
        : `${freed} recordings were complete in their zip and were freed.`
    );
  }
  // While a scan runs, it is the one that frees them: none waits yet.
  if (waiting > 0 && state.matchScan?.running !== true) {
    const when = waitingUntil(state);
    sentences.push(
      waiting === 1
        ? `1 complete copy is freed ${when}.`
        : `${waiting} complete copies are freed ${when}.`
    );
  }
  return sentences.length > 0 ? notice('ok', sentences.join(' ')) : null;
}

function appendCardGroup(
  parts: HTMLElement[],
  label: string,
  cards: readonly UnfinishedCard[],
  busy: boolean,
  tone = ''
): void {
  if (cards.length === 0) return;
  parts.push(
    groupTitle(label, cards.length, tone),
    ...cards.map((c) => cardElement(c, busy))
  );
}

function matchedCardGroups(
  state: UnfinishedSheetState,
  busy: boolean
): HTMLElement[] {
  const parts: HTMLElement[] = [];
  // Complete copies are freed by themselves and never listed; one is here
  // only when it was not freed, with the reason on its card.
  const shown = selectShownCards(state);
  const undecided = shown.filter(isUndecided);
  const withMatch = (status: CardZipMatch['status']) =>
    undecided.filter((c) => c.zipMatch?.status === status);
  const unchecked = undecided.filter((c) => c.zipMatch === null);
  const decided = shown.filter((c) => !isUndecided(c));
  appendCardGroup(
    parts,
    'Zip complete, copy kept',
    withMatch('complete'),
    busy
  );
  appendCardGroup(parts, 'Zip misses files', withMatch('incomplete'), busy);
  const none = withMatch('none');
  const uncomparable = withMatch('uncomparable');
  appendCardGroup(parts, 'No zip found', none, busy, 'calm');
  appendCardGroup(parts, 'Could not compare', uncomparable, busy, 'calm');
  appendCardGroup(parts, 'Not checked yet', unchecked, busy, 'calm');
  appendCardGroup(parts, 'Decided', decided, busy, 'ok');
  return parts;
}

function cardGroups(state: UnfinishedSheetState, busy: boolean): HTMLElement[] {
  if (state.cards.some((c) => c.zipMatch !== null)) {
    return matchedCardGroups(state, busy);
  }
  const parts: HTMLElement[] = [];
  const shown = selectShownCards(state);
  const listed = shown.filter((c) => c.listed);
  const unknown = shown.filter((c) => !c.listed);
  if (listed.length > 0) {
    parts.push(
      groupTitle('Zip incomplete', listed.length),
      ...listed.map((c) => cardElement(c, busy))
    );
  }
  if (unknown.length > 0) {
    parts.push(
      groupTitle('Status unknown, maybe complete', unknown.length, 'calm'),
      ...unknown.map((c) => cardElement(c, busy))
    );
  }
  return parts;
}

/** Draw the sheet itself (not its dialog). */
function renderSheet(sheet: HTMLElement, state: UnfinishedSheetState): void {
  const scrollTop = sheet.querySelector('.body')?.scrollTop ?? 0;
  const busy = state.cards.some(isBusy);
  const inner = el('div', 'body-inner');
  inner.append(...intro(state), ...matchSection(state, busy));
  if (state.loadFailed) {
    inner.append(
      notice(
        'err',
        state.failedAgain
          ? 'Checking failed again: the list of unfinished recordings still cannot be read. Try again, or reload the page; nothing was deleted.'
          : 'The list of unfinished recordings could not be read. Try again; nothing was deleted.'
      )
    );
  }
  inner.append(...cardGroups(state, busy));
  const space = spaceLine(state);
  if (space !== null) {
    const line = el('div', 'notice n-warn space-line');
    line.append(icon('disk'), el('p', '', space));
    inner.append(line);
  }
  const body = el('div', 'body');
  body.append(inner);
  sheet.replaceChildren(head(state), body, foot(state));
  body.scrollTop = scrollTop;
}

function guideDialog(
  state: UnfinishedSheetState,
  card: UnfinishedCard
): HTMLElement {
  const box = el('section', 'sheet2');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', 'uz-dialog-title');
  const inner = el('div', 'sheet2-inner');
  const title = el('h2', '', 'Pick this zip on the next screen');
  title.id = 'uz-dialog-title';
  title.tabIndex = -1;
  const big = el('div', 'bigfile');
  const guideName =
    matchedFileName(card) ??
    zipNameHintForSession(card.sessionName) ??
    "This recording's zip";
  big.append(
    el('div', 'name mono', guideName),
    el('div', 'sub', `Incomplete. ${cardHeading(card).title}`)
  );
  const col = el('div', 'btn-col');
  const notNow = button('link-btn', 'guide-cancel', 'Not now');
  notNow.style.alignSelf = 'center';
  col.append(
    button('btn btn-primary btn-big', 'pick', 'Continue', card.key),
    button(
      'btn btn-outline',
      'new-file',
      'Save as a new file instead',
      card.key
    ),
    notNow
  );
  inner.append(
    el('div', 'grab'),
    el(
      'div',
      'kicker',
      state.queue ? `Complete zip: ${state.queue.length} left` : 'Complete zip'
    ),
    title,
    big,
    el(
      'p',
      '',
      'If Android opens its file picker, choose this file: the recorder writes the missing part into it. Android may ask again after the page was reloaded.'
    ),
    col
  );
  box.append(inner);
  return box;
}

function lossDialog(cards: readonly UnfinishedCard[]): HTMLElement {
  const many = cards.length > 1;
  const box = el('section', 'sheet2 danger');
  box.setAttribute('role', 'alertdialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', 'uz-dialog-title');
  const inner = el('div', 'sheet2-inner');
  const title = el(
    'h2',
    '',
    many
      ? `Delete the browser copies of all ${cards.length}?`
      : `Delete the browser copy of ${cardHeading(cards[0] as UnfinishedCard).title}?`
  );
  title.id = 'uz-dialog-title';
  title.tabIndex = -1;
  const list = el('ul', 'losslist');
  for (const c of cards) {
    const li = el('li');
    if (many) li.append(el('strong', '', cardHeading(c).title));
    const what = el('ul');
    what.append(el('li', '', countsText(c)));
    li.append(what);
    if (c.fileName) {
      const stays = el('div', 'stays', 'Stays on your phone as it is: ');
      stays.append(el('span', 'mono', c.fileName));
      li.append(stays);
    }
    list.append(li);
  }
  const check = el('label', 'check-row');
  const tick = el('input');
  tick.type = 'checkbox';
  tick.dataset.role = 'loss-tick';
  check.append(tick, el('span', '', 'I understand this cannot be undone'));
  const confirm = button(
    'btn btn-danger btn-big',
    'loss-confirm',
    many
      ? `Delete all ${cards.length} and accept the loss`
      : 'Delete and accept the loss',
    undefined,
    true
  );
  tick.addEventListener('change', () => {
    confirm.disabled = !tick.checked;
  });
  const col = el('div', 'btn-col');
  col.append(
    confirm,
    button(
      'btn btn-outline btn-big',
      'dialog-back',
      `Keep ${many ? 'them' : 'it'}, go back`
    )
  );
  const lead = el('p', '', 'What is in no zip yet is ');
  lead.append(el('strong', '', 'lost for good'), ':');
  inner.append(
    el('div', 'grab'),
    el(
      'div',
      'kicker',
      many ? `Accept loss: ${cards.length} recordings` : 'Accept loss'
    ),
    title,
    lead,
    list,
    check,
    col
  );
  box.append(inner);
  return box;
}

/** The cards the open dialog is about that the list still holds. A load
 *  can drop them while the dialog is open (the sheet hidden meanwhile). */
function dialogCards(state: UnfinishedSheetState): UnfinishedCard[] {
  const d = state.dialog;
  if (d === null) return [];
  const keys = d.kind === 'guide' ? [d.key] : d.keys;
  return keys
    .map((k) => state.cards.find((c) => c.key === k))
    .filter((c) => c !== undefined);
}

/** The open dialog's identity over the cards it still has; '' for none
 *  (no dialog, or no card left to talk about: the wiring closes it). */
function dialogKeyOf(
  state: UnfinishedSheetState,
  cards: readonly UnfinishedCard[]
): string {
  const d = state.dialog;
  if (d === null || cards.length === 0) return '';
  if (d.kind === 'guide') {
    return `guide:${d.key}:${state.queue?.length ?? ''}`;
  }
  return `${d.kind}:${cards.map((c) => c.key).join(',')}`;
}

/** On the setup screen, close a dialog whose cards a load dropped, shown
 *  or not (a load that drops every card hides the sheet too). True when it
 *  did. */
function closeOrphanDialog(
  onSetup: boolean,
  s: UnfinishedSheetState,
  actions: UnfinishedSheetActions
): boolean {
  if (!onSetup || s.dialog === null || dialogCards(s).length > 0) return false;
  if (s.dialog.kind === 'guide') actions.closeGuide();
  else actions.closeDialog();
  return true;
}

/** Draw the open dialog; returns its identity, so a redraw that would not
 *  change it keeps the tick and the focus. */
function renderDialog(
  root: HTMLElement,
  scrim: HTMLElement,
  state: UnfinishedSheetState,
  shownKey: string
): string {
  const d = state.dialog;
  const cards = dialogCards(state);
  const key = dialogKeyOf(state, cards);
  scrim.classList.toggle('hidden', key === '');
  if (key === shownKey) return key;
  root.replaceChildren();
  if (d === null || key === '') return key;
  if (d.kind === 'guide') {
    root.append(guideDialog(state, cards[0] as UnfinishedCard));
  } else {
    root.append(lossDialog(cards));
  }
  root
    .querySelector<HTMLElement>('#uz-dialog-title')
    ?.focus({ preventScroll: true });
  return key;
}

/** What each `data-act` does, given the button's `data-key`. */
const CLICK_ACTS: Record<
  string,
  (actions: UnfinishedSheetActions, key: string) => unknown
> = {
  guide: (a, key) => a.openGuide(key),
  pick: (a, key) => a.complete(key, 'same-file'),
  'new-file': (a, key) => a.complete(key, 'new-file'),
  'guide-cancel': (a) => a.closeGuide(),
  loss: (a, key) => a.askLoss([key]),
  'loss-all': (a) => a.askLoss([]),
  'loss-confirm': (a) => a.confirmLoss(),
  'match-folder': (a) => a.matchFolder(),
  'match-files': (a) => a.matchFiles(),
  'match-cancel': (a) => a.cancelMatch(),
  'stop-free': (a) => a.stopFree(),
  'dialog-back': (a) => a.closeDialog(),
  'complete-all': (a) => a.completeAll(),
  retry: (a) => a.refresh(),
  close: (a) => a.close(),
};

/** One delegated click: `data-act` and `data-key` to the actions. The
 *  actions that return a promise never reject. */
function handleSheetClick(
  target: EventTarget | null,
  actions: UnfinishedSheetActions
): void {
  const b = (target as Element | null)?.closest?.(
    'button[data-act]'
  ) as HTMLButtonElement | null;
  if (!b || b.disabled) return;
  const act = CLICK_ACTS[b.dataset.act ?? ''];
  if (act) void act(actions, b.dataset.key ?? '');
}

/** The store the view draws from: the sheet's store plus the screen, since
 *  the sheet shows and loads only on the setup screen. */
type SheetViewStore = UnfinishedSheetStore<
  UnfinishedSheetStoreState & {
    readonly routing: { readonly currentScreen: string };
  }
>;

/** The slice and the screen of a store. */
function readSheet(store: SheetViewStore): {
  s: UnfinishedSheetState;
  screen: string;
} {
  const root = store.getState();
  return {
    s: selectUnfinishedSheet(root),
    screen: root.routing.currentScreen,
  };
}

function focusTitle(sheet: HTMLElement): void {
  sheet.querySelector<HTMLElement>('#uz-title')?.focus({ preventScroll: true });
}

function drawSpaceLine(
  line: HTMLElement | null,
  state: UnfinishedSheetState
): void {
  if (!line) return;
  const text = spaceLine(state);
  line.textContent = text ?? '';
  line.classList.toggle('hidden', text === null);
}

/** Show or hide the sheet and its backdrop; a hidden sheet is emptied. */
function drawSheet(
  roots: UnfinishedSheetRoots,
  s: UnfinishedSheetState,
  shown: boolean
): void {
  roots.sheet.classList.toggle('hidden', !shown);
  roots.backdrop.classList.toggle('hidden', !shown);
  if (shown) renderSheet(roots.sheet, s);
  else roots.sheet.replaceChildren();
}

/**
 * Draw the sheet from the store and follow every new recording (the store
 * reset); each recording loads the list once, when the store first shows
 * the setup screen (the list may have changed since the last load, and a
 * load counts every recording folder, which a recording that starts at
 * once does not need). `onBlocking` hears
 * why the next recording must wait, after each change.
 */
export function wireUnfinishedSheet<T extends SheetViewStore>(
  liveStore: T,
  roots: UnfinishedSheetRoots,
  actions: UnfinishedSheetActions,
  onBlocking: (block: StartBlock) => void,
  blockOf: (state: UnfinishedSheetState) => StartBlock
): () => void {
  const onClick = (e: Event): void => handleSheetClick(e.target, actions);
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    const d = selectUnfinishedSheet(liveStore.getState()).dialog;
    // Escape leaves a dialog; the blocking sheet itself stays.
    if (d?.kind === 'guide') actions.closeGuide();
    else if (d?.kind === 'loss') actions.closeDialog();
  };
  roots.sheet.addEventListener('click', onClick);
  roots.dialog.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey);
  const stop = followRecordings(liveStore, (store) => {
    let last: UnfinishedSheetState | null = null;
    let lastScreen = '';
    let dialogKey = '';
    let wasShown = false;
    let loadAsked = false;
    const draw = (): void => {
      const { s, screen } = readSheet(store);
      if (s === last && screen === lastScreen) return;
      last = s;
      lastScreen = screen;
      onBlocking(blockOf(s));
      drawSpaceLine(roots.setupSpaceLine, s);
      const shown = sheetShown(s, screen);
      drawSheet(roots, s, shown);
      const visible = shown ? s : { ...s, dialog: null };
      dialogKey = renderDialog(roots.dialog, roots.scrim, visible, dialogKey);
      // Focus the title when the sheet first shows (a dialog takes it).
      if (shown && !wasShown && s.dialog === null) focusTitle(roots.sheet);
      wasShown = shown;
      // A dialog whose cards a load dropped is closed; the close draws
      // again inside this call, so nothing of this draw may run after it.
      if (closeOrphanDialog(screen === 'setup', s, actions)) return;
      // Last: the load dispatches at once, which draws again inside this
      // call, so nothing of this draw may run after it.
      if (screen === 'setup' && !loadAsked) {
        loadAsked = true;
        void actions.refresh();
      }
    };
    draw();
    return store.subscribe(draw);
  });
  return () => {
    stop();
    roots.sheet.removeEventListener('click', onClick);
    roots.dialog.removeEventListener('click', onClick);
    document.removeEventListener('keydown', onKey);
  };
}
