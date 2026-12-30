/**
 * The words of the camera to AR check: the way from the address, the times
 * of a try and the text of the Copy button.
 *
 * @see camera-to-ar-view.ts.md
 */

import type { CheckState, Entry, Try, Way } from './camera-to-ar-slice';

/** The way from `?way=`; anything unknown is the default. */
export function requestedWay(search: string): Way {
  return new URLSearchParams(search).get('way') === 'stop-after'
    ? 'stop-after'
    : 'stop-first';
}

const WAYS: Record<Way, string> = {
  'stop-first': 'camera stopped first',
  'stop-after': 'camera stopped after AR started',
};

const time = (ms: number | null): string =>
  ms === null ? 'not reached' : `${(ms / 1000).toFixed(2)} s`;

export function timesText(t: Try): string {
  return [
    `Tap to session: ${time(t.sessionMs)}`,
    `Tap to first frame: ${time(t.frameMs)}`,
    `Tap to first pose: ${time(t.poseMs)}`,
  ].join('\n');
}

function blackText(t: Try): string {
  if (t.black === null) return 'Black in between: not answered';
  return `Black in between: ${t.black ? 'yes' : 'no'}`;
}

/** One text per entry, the tries numbered. */
export function entryTexts(entries: readonly Entry[]): string[] {
  let tries = 0;
  return entries.map((e) => {
    if (e.kind === 'camera-error') return `Camera error: ${e.error}`;
    tries++;
    return [
      `Try ${tries}, ${WAYS[e.way]}`,
      timesText(e),
      ...(e.frameMs === null ? [] : [blackText(e)]),
      ...(e.error === null ? [] : [`Error: ${e.error}`]),
    ].join('\n');
  });
}

/** What the browser granted is only in the copied text: it is for the
 *  reader of the result, not for the person with the phone. */
export function reportText(
  state: Pick<CheckState, 'entries'>,
  environment: { readonly browser: string; readonly build: string }
): string {
  const granted = state.entries.flatMap((e) =>
    e.kind === 'try' && e.sessionMs !== null
      ? [`Granted: ${e.features?.join(', ') ?? 'not reported'}`]
      : []
  );
  return [
    'Camera to AR check',
    `Browser: ${environment.browser}`,
    `Build: ${environment.build}`,
    ...entryTexts(state.entries),
    ...new Set(granted),
  ].join('\n\n');
}
