/**
 * The page "Older recordings": the opened folder on a map and in a list, the
 * way of the chosen recording, and its replay. Everything it narrows by is in
 * the store's `startScreen.older`.
 *
 * @see start-page-older.ts.md
 */
import type { RecorderStore } from '../state/recorder-store';
import {
  loopClosuresIgnored,
  olderNarrowed,
  recordingChosen,
  selectChosenRecording,
  selectListedRecordings,
  selectStartScreen,
  type OlderRecordingsState,
  type PointsImport,
  type RecordingSummary,
} from '../state/start-screen-slice';
import type { OlderRecordings } from './older-recordings';
import { plural } from './plural';
import { createRecordingsMap, type RecordingsMap } from './recordings-map';
import {
  drawRows,
  el,
  fadeEnd,
  pageFrame,
  say,
  startRow,
} from './start-elements';
import type { StartPageView } from './start-screen';
import { cannotRecord } from './start-screen-model';

export interface OlderPageDeps {
  readonly store: RecorderStore;
  readonly recordings: OlderRecordings;
  readonly openFolder: () => Promise<void>;
  readonly replay: (id: number) => Promise<void>;
}

/** When a recording was made, in the reader's own way of writing it. */
function recordedText(recording: RecordingSummary): string {
  if (recording.recordedAt === null) return recording.filename;
  return new Date(recording.recordedAt).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** How the import of reference points stands, in one line. */
function pointsText(points: PointsImport): string {
  switch (points.kind) {
    case 'running':
      return `Reading reference points, ${points.done} of ${plural(points.total, 'recording')}`;
    case 'done':
      return points.points === 0
        ? `Reference points are up to date, ${plural(points.zips, 'recording')} read`
        : `${plural(points.points, 'reference point')} read from ${plural(points.zips, 'recording')}`;
    case 'failed':
      return `Reference points could not be read: ${points.reason}`;
  }
}

/** The folder row's second line. */
function folderText(older: OlderRecordingsState): string {
  const { recordings, total, pointsImport, folder } = older;
  if (folder.status === 'reading') {
    return total === null
      ? 'Reading the folder'
      : `Read ${recordings.length} of ${plural(total, 'recording')}`;
  }
  if (pointsImport !== null) return pointsText(pointsImport);
  const scenarios = new Set(recordings.map((r) => r.scenario)).size;
  return `${plural(recordings.length, 'recording')}, ${plural(scenarios, 'scenario')}. Tap for another folder.`;
}

function mapDataRow(older: OlderRecordingsState): HTMLElement | null {
  const count = older.recordings.filter((r) => r.lacksMapData).length;
  if (count === 0 || older.folder.status !== 'open') return null;
  const common = { mark: 'tool', quiet: true } as const;
  const { mapData } = older;
  switch (mapData.kind) {
    case 'idle':
      return startRow({
        ...common,
        name: 'Open this folder faster next time',
        text: `writes map data into ${plural(count, 'older zip')}`,
        act: 'map-data',
        arrow: true,
      });
    case 'running':
      return startRow({
        ...common,
        name: 'Writing map data',
        text: `into ${plural(count, 'recording')}`,
      });
    case 'refused':
      return startRow({
        ...common,
        tone: 'no',
        name: 'Write access denied',
        text: 'tap to try again',
        act: 'map-data',
        arrow: true,
      });
    case 'done':
      if (mapData.failed > 0) {
        return startRow({
          ...common,
          tone: 'no',
          mark: 'warn',
          name: `${plural(mapData.failed, 'recording')} could not be written`,
          text: `written into ${mapData.written}, tap to try again`,
          act: 'map-data',
          arrow: true,
        });
      }
      return startRow({
        ...common,
        tone: 'ok',
        mark: 'check',
        name: 'Map data written',
        text: `into ${plural(mapData.written, 'recording')}`,
      });
  }
}

const isClosed = ({ folder }: OlderRecordingsState): boolean =>
  folder.status === 'none' || folder.status === 'failed';

/** Why the folder could not be read, or what the page is for. */
function introOf(state: OlderRecordingsState, records: boolean): HTMLElement[] {
  const parts: HTMLElement[] = [];
  if (state.folder.status === 'failed') {
    parts.push(
      startRow({
        mark: 'cross',
        tone: 'no',
        name: 'The folder could not be read',
        text: state.folder.reason,
      })
    );
  }
  if (!isClosed(state) || state.recordings.length > 0) return parts;
  parts.push(
    el(
      'p',
      '',
      'Open the folder with your zips. You then see them on a map and in a list, and can replay each one.'
    )
  );
  if (records) {
    parts.push(
      el(
        'p',
        '',
        'Reference points in them are read too, so a new recording knows them again.'
      )
    );
  }
  return parts;
}

/** The opened folder, and that it is empty. */
function folderRows(state: OlderRecordingsState): HTMLElement[] {
  const { name, status } = state.folder;
  const empty = state.recordings.length === 0;
  if (name === '' || (isClosed(state) && empty)) return [];
  const row = startRow({
    mark: 'file',
    name,
    text: folderText(state),
    act: 'folder',
    quiet: true,
    arrow: true,
  });
  if (status !== 'open' || !empty) return [row];
  return [
    row,
    startRow({
      mark: 'dash',
      name: 'No recording in this folder',
      text: 'It has no zip of this recorder, also not in its subfolders.',
    }),
  ];
}

export function createOlderPage(
  root: HTMLElement,
  deps: OlderPageDeps
): StartPageView {
  const { store, recordings } = deps;
  const frame = pageFrame(root, 'Older recordings');
  frame.go.dataset.testid = 'older-go';

  const intro = el('div');
  const folder = el('div');
  const found = el('div');
  const mapBox = el('div', 'start-map');
  mapBox.dataset.testid = 'recordings-map';
  const scenarios = el('select');
  scenarios.dataset.testid = 'older-scenario';
  const scenarioField = el('label', 'start-set', 'Scenario');
  scenarioField.append(scenarios);
  const find = el('input');
  find.type = 'search';
  find.placeholder = 'Find by file name';
  find.setAttribute('aria-label', 'Find by file name');
  find.dataset.testid = 'older-find';
  const count = el('b');
  count.dataset.testid = 'older-count';
  const showAll = el('button', 'start-quiet', 'Show all');
  showAll.type = 'button';
  const countLine = el('div', 'start-line');
  countLine.append(count, showAll);
  const list = el('div');
  list.dataset.testid = 'older-list';
  list.setAttribute('role', 'radiogroup');
  list.setAttribute('aria-label', 'Recordings');
  const loops = el('input');
  loops.type = 'checkbox';
  loops.id = 'replay-ignore-loop-closures';
  loops.setAttribute('role', 'switch');
  const loopsField = el('label', 'start-set start-tick');
  loopsField.append(el('span', '', 'Ignore loop closures'), loops);
  const mapData = el('div');
  mapData.dataset.testid = 'older-map-data';
  found.append(
    mapBox,
    scenarioField,
    find,
    countLine,
    list,
    loopsField,
    el(
      'p',
      'start-help',
      'Replays without the recorded drift corrections on revisits. Relocalizations still apply.'
    ),
    mapData
  );
  frame.body.append(intro, folder, found);

  let map: RecordingsMap | null = null;
  let wayOf: number | null = null;
  let drawnList = '';
  let drawnScenarios = '';
  const older = (): OlderRecordingsState =>
    selectStartScreen(store.getState()).older;

  /** The scenario and the name narrow the map too; the place does not. */
  const onMap = (state: OlderRecordingsState): readonly RecordingSummary[] =>
    selectListedRecordings({ ...state, place: null });

  function drawIntro(state: OlderRecordingsState): void {
    const records = !cannotRecord(selectStartScreen(store.getState()));
    intro.replaceChildren(...introOf(state, records));
    drawRows(folder, folderRows(state));
  }

  function drawScenarios(state: OlderRecordingsState): void {
    const names = [...new Set(state.recordings.map((r) => r.scenario))].sort();
    const what = JSON.stringify(names);
    if (what !== drawnScenarios) {
      drawnScenarios = what;
      const all = new Option('All scenarios', '');
      scenarios.replaceChildren(all, ...names.map((n) => new Option(n, n)));
    }
    scenarios.value = state.scenario;
  }

  function drawList(
    listed: readonly RecordingSummary[],
    chosen: RecordingSummary | null
  ): void {
    const what = JSON.stringify([listed.map((r) => r.id), chosen?.id]);
    if (what === drawnList) return;
    drawnList = what;
    const focused = list.contains(document.activeElement);
    list.replaceChildren(
      ...listed.map((r) => {
        const row = startRow({
          name: recordedText(r),
          text: `${r.scenario}, ${r.filename}`,
          act: `recording:${r.id}`,
          checked: r === chosen,
          quiet: true,
        });
        row.dataset.filename = r.filename;
        return row;
      })
    );
    if (focused) {
      list.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    }
  }

  function drawMap(
    state: OlderRecordingsState,
    chosen: RecordingSummary | null
  ): void {
    const covered = state.recordings.some((r) => r.cells.length > 0);
    mapBox.hidden = !covered;
    if (!covered) {
      map?.destroy();
      map = null;
      wayOf = null;
      return;
    }
    map ??= createRecordingsMap(mapBox, (ids) =>
      store.dispatch(olderNarrowed({ place: ids }))
    );
    map?.show(onMap(state), state.place);
    // While the folder is read, the newest one changes with every zip.
    if (state.folder.status === 'reading' && state.chosen === null) return;
    drawWay(chosen?.id ?? null);
  }

  function drawWay(wanted: number | null): void {
    if (wanted === wayOf) return;
    wayOf = wanted;
    map?.showWay([]);
    if (wanted === null) return;
    void recordings.wayOf(wanted).then((way) => {
      if (wayOf === wanted) map?.showWay(way);
    });
  }

  function drawFoot(
    state: OlderRecordingsState,
    chosen: RecordingSummary | null
  ): void {
    const { problem, replay } = selectStartScreen(store.getState());
    const loading = replay === 'loading';
    frame.go.setAttribute('aria-busy', String(loading));
    if (loading) {
      frame.go.disabled = true;
      say(frame.hint, 'A long one takes a moment.');
      say(frame.go, 'Loading the recording');
      return;
    }
    const { status } = state.folder;
    const none = state.recordings.length === 0;
    frame.go.disabled = status === 'reading' && none;
    if (none) {
      say(
        frame.hint,
        status === 'reading'
          ? 'Reading the folder.'
          : 'The zips are only read, never changed.'
      );
      say(
        frame.go,
        status === 'open' ? 'Open another folder' : 'Open recordings folder'
      );
      return;
    }
    if (chosen === null) {
      say(frame.hint, 'No recording fits. Show all to see them again.');
      say(frame.go, 'Show all');
      return;
    }
    say(
      frame.hint,
      problem ??
        (chosen.cells.length > 0
          ? 'The marked way on the map is this recording.'
          : 'This recording has no GPS way to show on the map.')
    );
    say(frame.go, `Replay ${recordedText(chosen)}`);
  }

  function draw(): void {
    const state = older();
    const listed = selectListedRecordings(state);
    const chosen = selectChosenRecording(state);
    drawIntro(state);
    found.hidden = state.recordings.length === 0;
    drawScenarios(state);
    if (find.value !== state.find) find.value = state.find;
    say(
      count,
      `${listed.length} of ${plural(state.recordings.length, 'recording')}`
    );
    showAll.hidden = listed.length === state.recordings.length;
    drawList(listed, chosen);
    loops.checked = state.ignoreLoopClosures;
    const offer = mapDataRow(state);
    drawRows(mapData, offer === null ? [] : [offer]);
    drawFoot(state, chosen);
    drawMap(state, chosen);
    fadeEnd(frame.body);
  }

  const everything = (): void => {
    store.dispatch(olderNarrowed({ place: null, scenario: '', find: '' }));
  };
  frame.go.addEventListener('click', () => {
    const state = older();
    const chosen = selectChosenRecording(state);
    if (state.recordings.length === 0) void deps.openFolder();
    else if (chosen === null) everything();
    else void deps.replay(chosen.id);
  });
  showAll.addEventListener('click', everything);
  scenarios.addEventListener('change', () => {
    store.dispatch(olderNarrowed({ scenario: scenarios.value, place: null }));
  });
  find.addEventListener('input', () => {
    store.dispatch(olderNarrowed({ find: find.value, place: null }));
  });
  loops.addEventListener('change', () => {
    store.dispatch(loopClosuresIgnored(loops.checked));
  });
  frame.body.addEventListener('click', (event) => {
    const row = (event.target as Element).closest<HTMLElement>('[data-act]');
    const act = row?.dataset.act;
    if (act === 'folder') void deps.openFolder();
    else if (act === 'map-data') void recordings.writeMapData();
    else if (act?.startsWith('recording:')) {
      store.dispatch(recordingChosen(Number(act.slice(10))));
    }
  });

  return { root, draw, opened: () => map?.resized() };
}
