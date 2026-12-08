/**
 * The page's one live recorder store, built from the recording options:
 * the compass and revisit alignment opt-ins are read from them each time a
 * recording applies them, so a settings change reaches the next recording.
 *
 * Sidecar: `live-recorder-store.ts.md`.
 */
import {
  createRecorderStore,
  type RecorderStore,
  type RecorderStoreOptions,
} from './recorder-store';
import { liveStoreOptions, type RecordingOptions } from './recording-options';

export interface LiveRecorderStoreOptions extends Omit<
  RecorderStoreOptions,
  'readCompassOptions'
> {
  /** The recording options as they stand when a recording starts. */
  readonly readRecordingOptions: () => RecordingOptions;
}

/** `createRecorderStore` with the opt-ins of `liveStoreOptions`. */
export function createLiveRecorderStore(
  options: LiveRecorderStoreOptions
): RecorderStore {
  const { readRecordingOptions, ...rest } = options;
  return createRecorderStore({
    ...rest,
    readCompassOptions: () => liveStoreOptions(readRecordingOptions()),
  });
}
