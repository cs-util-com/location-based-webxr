/**
 * Rebuilding `session.json` for a recording folder whose page never wrote
 * one (the tab was killed while recording), from the folder's own files, as
 * a live save builds it from what it wrote. Both the Tour Viewer and the
 * Recorder rebuild their killed recordings with it.
 *
 * @see orphan-session-metadata.ts.md
 */

import { recordedGpsEventPayloads } from '../utils/gps-event-actions';
import type { BuildInfo } from '../utils/build-info';
import { formatTimestamp } from './file-system-utils';
import {
  buildSessionMetadataRecord,
  type SessionMetadataRecord,
} from './session-metadata-record';

/** The metadata file's name in a recording folder. */
export const SESSION_METADATA_FILE = 'session.json';
const ACTIONS_DIR = 'actions';

const FOLDER_NAME =
  /^recording-(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})utc(?:-\d+)?$/;

/**
 * The start time a recording folder's name carries (`recording-<formatTimestamp>`,
 * with a `-N` suffix on a collision), or null for any other name, a
 * calendar-impossible date included, which is why the parse is checked by
 * formatting it back.
 */
export function recordingStartOf(name: string): number | null {
  const m = FOLDER_NAME.exec(name);
  if (m === null) return null;
  const [year, month, day, hour, minute, second] = m
    .slice(1, 7)
    .map((part) => Number(part));
  const ms = Date.UTC(
    year ?? 0,
    (month ?? 0) - 1,
    day ?? 0,
    hour ?? 0,
    minute ?? 0,
    second ?? 0
  );
  const stamp = name.slice('recording-'.length).replace(/-\d+$/, '');
  return formatTimestamp(new Date(ms)) === stamp ? ms : null;
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * A recorded GPS action's fixes, in order: one for a `recordGpsEvent`,
 * every event of a `recordGpsEventBatch`, none for anything else. A fix
 * without finite coordinates is skipped alone. Each keeps its source stamp,
 * so the session record counts every sample but only device fixes as
 * coverage.
 */
export function recordedFixes(
  action: unknown
): { latitude: number; longitude: number; source?: string }[] {
  const fixes: { latitude: number; longitude: number; source?: string }[] = [];
  for (const event of recordedGpsEventPayloads(action)) {
    const point = (
      event as {
        rawGpsPoint?: {
          latitude?: unknown;
          longitude?: unknown;
          source?: unknown;
        };
      } | null
    )?.rawGpsPoint;
    const latitude = finiteOrNull(point?.latitude);
    const longitude = finiteOrNull(point?.longitude);
    if (latitude === null || longitude === null) continue;
    const source = point?.source;
    // A stamp that is not a string cannot be a known source: it becomes
    // 'unknown' (as the core reads it), never dropped; absent reads device.
    fixes.push(
      source === undefined
        ? { latitude, longitude }
        : {
            latitude,
            longitude,
            source: typeof source === 'string' ? source : 'unknown',
          }
    );
  }
  return fixes;
}

/** What the page that saves an orphan knows about itself. */
export interface RecordingEnvironment {
  userAgent: string;
  pageUrl: string | undefined;
  /** The page's build stamp; may throw where it was never injected. */
  getBuildInfo?: () => BuildInfo;
}

/** What a folder tells about how it was recorded, for the caller's tag. */
export interface RecordingTagEvidence {
  /** The `contextTag` an earlier `session.json` in the folder carries,
   *  or undefined (none, unreadable, or no such field). */
  readonly earlierTag: unknown;
  /** The `type` of every action that parsed. */
  readonly actionTypes: ReadonlySet<string>;
}

/** The tag an earlier save wrote into the folder, or undefined. */
async function earlierContextTag(
  folder: FileSystemDirectoryHandle
): Promise<unknown> {
  try {
    const text = await (
      await (await folder.getFileHandle(SESSION_METADATA_FILE)).getFile()
    ).text();
    return (JSON.parse(text) as { contextTag?: unknown } | null)?.contextTag;
  } catch {
    return undefined;
  }
}

/** What the folder's action files tell, in file order. */
interface ActionScan {
  fixes: { latitude: number; longitude: number; source?: string }[];
  actionTypes: Set<string>;
  /** The newest action file's modification time, at least the start. */
  endTime: number;
}

async function actionsFolderOf(
  folder: FileSystemDirectoryHandle
): Promise<FileSystemDirectoryHandle | null> {
  try {
    return await folder.getDirectoryHandle(ACTIONS_DIR);
  } catch {
    return null; // No actions directory: an empty recording.
  }
}

async function scanActions(
  folder: FileSystemDirectoryHandle,
  startedAtMs: number
): Promise<ActionScan> {
  const scan: ActionScan = {
    fixes: [],
    actionTypes: new Set<string>(),
    endTime: startedAtMs,
  };
  const actions = await actionsFolderOf(folder);
  if (actions === null) return scan;
  const names: string[] = [];
  for await (const name of actions.keys()) {
    if (name.endsWith('.json')) names.push(name);
  }
  for (const name of names.sort()) {
    const file = await (await actions.getFileHandle(name)).getFile();
    scan.endTime = Math.max(scan.endTime, file.lastModified);
    let action: unknown;
    try {
      action = JSON.parse(await file.text());
    } catch {
      continue;
    }
    const type = (action as { type?: unknown } | null)?.type;
    if (typeof type === 'string') scan.actionTypes.add(type);
    scan.fixes.push(...recordedFixes(action));
  }
  return scan;
}

/**
 * `session.json` for a folder whose page never wrote one:
 * - the start from `startedAtMs` (the folder's name), the end from the
 *   newest action file's modification time;
 * - the coverage and count from its GPS actions;
 * - the tag from `chooseTag`, given an earlier save's tag and the types of
 *   the folder's actions;
 * - `frameCount` from the caller (the folder's image count; 0 for an app
 *   that records no images).
 * An action file that does not parse is skipped: a killed tab can leave a
 * truncated last write, which the loaders skip the same way.
 */
export async function buildOrphanSessionMetadata(
  folder: FileSystemDirectoryHandle,
  startedAtMs: number,
  environment: RecordingEnvironment,
  chooseTag: (evidence: RecordingTagEvidence) => string,
  frameCount = 0
): Promise<SessionMetadataRecord> {
  const { fixes, actionTypes, endTime } = await scanActions(
    folder,
    startedAtMs
  );
  const contextTag = chooseTag({
    earlierTag: await earlierContextTag(folder),
    actionTypes,
  });
  return buildSessionMetadataRecord({
    startTime: startedAtMs,
    endTime,
    contextTag,
    gpsPositions: fixes,
    frameCount,
    userAgent: environment.userAgent,
    pageUrl: environment.pageUrl,
    ...(environment.getBuildInfo === undefined
      ? {}
      : { getBuildInfo: environment.getBuildInfo }),
  });
}
