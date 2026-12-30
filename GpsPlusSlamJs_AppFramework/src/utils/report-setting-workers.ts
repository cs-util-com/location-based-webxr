/**
 * The switch for error reports inside the site's workers, which have no
 * `localStorage`: a page answers them, and they hear every change.
 *
 * @see report-setting-workers.ts.md
 */

import {
  openReportChannel,
  reportsAreOn,
  type ReportChannelMessage,
} from './report-setting';

let answering: BroadcastChannel | undefined;

/** Answers, from now on, the workers that ask whether reports are on. */
export function answerWorkers(): void {
  if (answering !== undefined) return;
  const channel = openReportChannel();
  if (channel === undefined) return;
  answering = channel;
  channel.addEventListener('message', ({ data }: MessageEvent) => {
    if ((data as ReportChannelMessage).kind !== 'ask') return;
    channel.postMessage({
      kind: 'answer',
      on: reportsAreOn(),
    } satisfies ReportChannelMessage);
  });
}

/** The setting as a worker knows it. */
export interface FollowedSetting {
  readonly isOn: () => boolean;
  /** Resolves with the page's first word; nothing may be sent before it. */
  readonly settled: Promise<void>;
}

/**
 * Follows the setting from inside a worker: asks the page once, then hears
 * every change.
 *
 * @returns undefined where the browser has no `BroadcastChannel`
 */
export function followReportSetting(): FollowedSetting | undefined {
  const channel = openReportChannel();
  if (channel === undefined) return undefined;
  let isOn = true;
  const settled = new Promise<void>((settle) => {
    channel.addEventListener('message', ({ data }: MessageEvent) => {
      const message = data as ReportChannelMessage;
      if (message.kind === 'ask') return;
      // Several tabs may answer; one "off" among them counts.
      isOn = message.kind === 'change' ? message.on : isOn && message.on;
      settle();
    });
  });
  channel.postMessage({ kind: 'ask' } satisfies ReportChannelMessage);
  return { isOn: () => isOn, settled };
}
