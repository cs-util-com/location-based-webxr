/**
 * The recordings of the opened folder: reads them into the store's
 * `startScreen.older` one by one, and keeps what a store cannot hold (the
 * file handles, the running read, the ways read so far) by the recording's
 * id.
 *
 * @see older-recordings.ts.md
 */

import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import {
  loadGpsPathFromBlob,
  type GpsPathCoord,
} from 'gps-plus-slam-app-framework/storage/zip-reader';
import type { RecorderStore } from '../state/recorder-store';
import {
  folderFailed,
  folderRead,
  mapDataMoved,
  recordingRead,
  recordingsCounted,
  selectStartScreen,
} from '../state/start-screen-slice';
import {
  backfillCoverageIntoZips,
  type BackfillCandidate,
} from '../storage/coverage-backfill';
import {
  listScenariosFromFolder,
  listSessionZipsInScenario,
  type SessionEntry,
} from '../storage/recording-discovery';
import {
  loadCoverageCellsForEntry,
  streamRecordingIndex,
  type RecordingCoverage,
} from './recording-index';

const log = createLogger('OlderRecordings');

export interface OlderRecordings {
  /** Read a folder that was just picked; a read still running is dropped.
   *  Never rejects: a failure is in the store. */
  read(folder: FileSystemDirectoryHandle): Promise<void>;
  /** The file of a listed recording; null once another folder is open. */
  entryOf(id: number): SessionEntry | null;
  /** The recorded GPS way; empty when it has none or cannot be read. */
  wayOf(id: number): Promise<readonly GpsPathCoord[]>;
  /** Write map data into the zips that carry none. A tap must start it: the
   *  browser asks for the right to write. Never rejects. */
  writeMapData(): Promise<void>;
  /** Open no further zip until `resume`: AR needs the phone for itself. At
   *  most the few zips already being read are finished. */
  pause(): void;
  /** Go on where `pause` held the reading or the writing. */
  resume(): void;
  /** Drop a running read, before a replay or at the end. */
  stop(): void;
}

/** The zips in the folder's own subfolders, one per scenario. */
async function zipsInSubfolders(
  folder: FileSystemDirectoryHandle
): Promise<{ scenario: string; entry: SessionEntry }[]> {
  const found: { scenario: string; entry: SessionEntry }[] = [];
  for (const scenario of await listScenariosFromFolder(folder)) {
    const handle = await folder.getDirectoryHandle(scenario);
    for (const entry of await listSessionZipsInScenario(handle)) {
      found.push({ scenario, entry });
    }
  }
  return found;
}

export function createOlderRecordings(
  getStore: () => RecorderStore
): OlderRecordings {
  let folder: FileSystemDirectoryHandle | null = null;
  let reading: AbortController | null = null;
  let entries: SessionEntry[] = [];
  /** Pending while paused; awaited before each zip is opened. */
  let unpaused = Promise.resolve();
  let release: (() => void) | null = null;
  let ways = new Map<number, Promise<readonly GpsPathCoord[]>>();

  function add(recording: RecordingCoverage, writable: boolean): void {
    const id = entries.push(recording.entry) - 1;
    getStore().dispatch(
      recordingRead({
        id,
        filename: recording.entry.filename,
        recordedAt: recording.entry.date?.getTime() ?? null,
        scenario: recording.scenario,
        cells: recording.cells,
        lacksMapData:
          writable && recording.backfilled && recording.cells.length > 0,
      })
    );
  }

  async function read(picked: FileSystemDirectoryHandle): Promise<void> {
    reading?.abort();
    const mine = new AbortController();
    reading = mine;
    folder = picked;
    entries = [];
    ways = new Map();
    const { dispatch } = getStore();
    const ready = async () => {
      await unpaused;
      // A read dropped during the pause must not go on after it.
      mine.signal.throwIfAborted();
    };
    try {
      const inSubfolders = await zipsInSubfolders(picked);
      if (mine.signal.aborted) return;
      await streamRecordingIndex(picked, {
        onTotal: (total) => {
          // Another folder may have been picked while this one was counted.
          if (mine.signal.aborted) return;
          dispatch(recordingsCounted(total + inSubfolders.length));
        },
        onRecording: (recording) => add(recording, true),
        signal: mine.signal,
        ready,
      });
      for (const { scenario, entry } of inSubfolders) {
        await ready();
        const coverage = await loadCoverageCellsForEntry(entry);
        // Another folder may have been picked while the zip was read.
        if (mine.signal.aborted) return;
        add({ entry, scenario, ...coverage }, false);
      }
      if (!mine.signal.aborted) dispatch(folderRead());
    } catch (err) {
      if (mine.signal.aborted) return;
      log.error('Reading the recordings folder failed:', err);
      dispatch(folderFailed('Its recordings could not be read.'));
    }
  }

  async function loadWay(id: number): Promise<readonly GpsPathCoord[]> {
    const entry = entries[id];
    if (!entry) return [];
    try {
      return await loadGpsPathFromBlob(await entry.fileHandle.getFile());
    } catch (err) {
      log.warn('Loading the way of a recording failed:', err);
      return [];
    }
  }

  async function writeMapData(): Promise<void> {
    const { dispatch, getState } = getStore();
    const { older } = selectStartScreen(getState());
    if (!folder || older.mapData.kind === 'running') return;
    const candidates: BackfillCandidate[] = older.recordings.flatMap((r) => {
      const entry = entries[r.id];
      if (!r.lacksMapData || !entry) return [];
      return [
        {
          fileHandle: entry.fileHandle,
          filename: r.filename,
          cells: r.cells,
        },
      ];
    });
    const mine = folder;
    dispatch(mapDataMoved({ kind: 'running' }));
    try {
      const result = await backfillCoverageIntoZips(folder, candidates, {
        ...(reading ? { signal: reading.signal } : {}),
        ready: () => unpaused,
      });
      if (folder !== mine) return;
      dispatch(
        mapDataMoved(
          result.permissionDenied
            ? { kind: 'refused' }
            : { kind: 'done', written: result.embedded, failed: result.failed }
        )
      );
    } catch (err) {
      log.error('Writing map data failed:', err);
      if (folder !== mine) return;
      dispatch(
        mapDataMoved({ kind: 'done', written: 0, failed: candidates.length })
      );
    }
  }

  return {
    read,
    entryOf: (id) => entries[id] ?? null,
    wayOf(id) {
      const known = ways.get(id) ?? loadWay(id);
      ways.set(id, known);
      return known;
    },
    writeMapData,
    pause() {
      if (release) return;
      unpaused = new Promise((resolve) => (release = resolve));
    },
    resume() {
      release?.();
      release = null;
    },
    stop: () => reading?.abort(),
  };
}
