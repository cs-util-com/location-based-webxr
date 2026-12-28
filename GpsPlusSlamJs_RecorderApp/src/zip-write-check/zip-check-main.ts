/**
 * Entry point of `zip-write-check.html`: gives the session and the page the
 * real browser (save dialog, IndexedDB, clipboard).
 *
 * @see zip-check-main.ts.md
 */

import { indexedDbKeyValueStore } from 'gps-plus-slam-app-framework/storage/key-value-db';
import { pickSaveFile } from 'gps-plus-slam-app-framework/storage/save-target';
import { copyWithFeedback } from 'gps-plus-slam-app-framework/utils/copy-with-feedback';
import { createZipCheckPage } from './zip-check-page';
import { createZipCheckSession } from './zip-check-session';
import { createZipCheckStore } from './zip-check-slice';
import {
  reportText,
  requestedMb,
  viewOf,
  type ZipCheckAction,
} from './zip-check-view';

const ZIP = {
  description: 'ZIP file',
  mimeType: 'application/zip',
  extension: '.zip',
} as const;

const store = createZipCheckStore();
const kept = indexedDbKeyValueStore(
  globalThis.indexedDB,
  'gps-plus-slam-zip-write-check',
  'values'
);
if (kept === null) throw new Error('This browser has no IndexedDB');

const session = createZipCheckSession({
  store,
  kept,
  pickFile: () => pickSaveFile(window, 'zip-write-check.zip', ZIP),
  now: () => performance.now(),
  wait: (ms) => new Promise((done) => setTimeout(done, ms)),
});

const wantedMb = requestedMb(location.search);
const page = createZipCheckPage(document, (action) => void run(action));
const render = (): void => page.render(viewOf(store.getState(), wantedMb));

async function run(action: ZipCheckAction): Promise<void> {
  switch (action.do) {
    case 'make':
      return session.make(action.mb, action.where);
    case 'copy':
      return copyResult();
    default:
      return session[action.do]();
  }
}

/** The exact version is asked for: the user agent string hides it. */
async function browserName(): Promise<string> {
  const { userAgentData } = navigator as {
    userAgentData?: {
      getHighEntropyValues(hints: string[]): Promise<Record<string, unknown>>;
    };
  };
  const details = await userAgentData
    ?.getHighEntropyValues(['fullVersionList', 'model', 'platformVersion'])
    .catch(() => undefined);
  return [
    navigator.userAgent,
    ...(details === undefined ? [] : [JSON.stringify(details)]),
  ].join(' ');
}

async function copyResult(): Promise<void> {
  const text = reportText(store.getState(), {
    browser: await browserName(),
    build: globalThis.__BUILD_COMMIT__ ?? 'dev',
  });
  await copyWithFeedback(
    page.primary,
    text,
    navigator.clipboard && ((t) => navigator.clipboard.writeText(t)),
    {
      busy: 'Copying...',
      done: 'Copied',
      failed: 'Copy failed: copy the text below',
      onFailed: () => page.showText(text),
    }
  );
}

async function start(): Promise<void> {
  await session.restore();
  store.subscribe(render);
  render();
}

// One page at a time: a second one would take a write that still runs in
// the first for a cut one. The lock goes with the page that holds it.
void navigator.locks.request('zip-write-check', async () => {
  await start();
  await new Promise<never>(() => {});
});
