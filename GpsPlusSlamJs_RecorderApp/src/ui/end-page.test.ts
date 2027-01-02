// @vitest-environment jsdom
/**
 * Why these tests matter: the page after a recording moves its buttons about
 * while a person looks at them. A tap must always run the action it says, the
 * keyboard must not lose its place, and the page must come back from the 3D
 * view as it was. It runs on the page's own HTML and the real store slices.
 */
import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadFullIndexHtml } from '../test-utils/html-fixtures';
import { endPageReducer, replayOpening } from '../state/end-page-slice';
import { photoPositionsReducer } from '../state/photo-positions-slice';
import { navigateTo, routingReducer } from '../state/routing-slice';
import { scanHandoverReducer } from '../state/scan-handover-slice';
import {
  packagingProgressed,
  packagingStarted,
  packagingSucceeded,
  sessionExportReducer,
  zipShared,
} from '../state/session-export-slice';
import { wireEndPage } from './end-page';

const get = (id: string) => document.getElementById(id)!;
const button = (id: string) => get(id) as HTMLButtonElement;
const main = () => get('summary-main').firstElementChild;
const rows = () => [...get('summary-actions').children].map((row) => row.id);

const startZip = packagingStarted({ sessionName: 'r', zipFilename: 'r.zip' });
const zipReady = packagingSucceeded({
  zipSizeBytes: 5,
  zipFileCount: 1,
  qrAnchors: [],
});

function setup(forSplat = false) {
  const store = configureStore({
    reducer: combineReducers({
      sessionExport: sessionExportReducer,
      photoPositions: photoPositionsReducer,
      scanHandover: scanHandoverReducer,
      endPage: endPageReducer,
      routing: routingReducer,
    }),
  });
  const onShow3d = vi.fn();
  const onCreateSplat = vi.fn();
  const dispose = wireEndPage(store, { forSplat, onShow3d, onCreateSplat });
  store.dispatch(navigateTo('summary'));
  return { store, onShow3d, onCreateSplat, dispose };
}

beforeEach(() => {
  document.body.innerHTML = new DOMParser().parseFromString(
    loadFullIndexHtml(),
    'text/html'
  ).body.innerHTML;
});

describe('wireEndPage', () => {
  // Why: one action stands out, and no action may be there twice or not at
  // all, whichever the main one is.
  it('pins the main action and keeps the other three as rows', () => {
    const { store } = setup();
    store.dispatch(startZip);
    expect(main()?.id).toBe('btn-share-session');
    expect(main()?.classList).toContain('start-go');
    expect(rows()).toEqual([
      'btn-show-3d',
      'btn-create-splat',
      'btn-new-recording',
    ]);
    store.dispatch(zipReady);
    store.dispatch(zipShared('r'));
    expect(main()?.id).toBe('btn-show-3d');
    expect(main()?.textContent).toBe('Show recording in 3D');
    expect(rows()).toEqual([
      'btn-create-splat',
      'btn-share-session',
      'btn-new-recording',
    ]);
    expect(get('summary-footnote').textContent).toBe('The zip was shared.');
  });

  // Why: a grey button without a reason reads as a broken page.
  it('says what each waiting action waits for, and shows the running one', () => {
    const { store } = setup();
    store.dispatch(startZip);
    store.dispatch(packagingProgressed({ filesDone: 1, filesTotal: 3 }));
    const share = button('btn-share-session');
    expect(share.textContent).toBe('Packaging 1 / 3 files…');
    expect(share.disabled).toBe(true);
    expect(share.getAttribute('aria-busy')).toBe('true');
    const show = button('btn-show-3d');
    expect(show.disabled).toBe(true);
    expect(show.getAttribute('aria-busy')).toBe('false');
    expect(show.textContent).toContain('Ready once the zip is packed');
    store.dispatch(zipReady);
    expect(share.disabled).toBe(false);
    expect(show.disabled).toBe(false);
  });

  it('runs its own action on a tap, as a row and as the main button', () => {
    const { store, onShow3d, onCreateSplat } = setup();
    store.dispatch(startZip);
    button('btn-show-3d').click();
    expect(onShow3d).not.toHaveBeenCalled();
    store.dispatch(zipReady);
    button('btn-show-3d').click();
    store.dispatch(zipShared('r'));
    button('btn-show-3d').click();
    expect(onShow3d).toHaveBeenCalledTimes(2);
    // No photos here, so there is no splat to ask for.
    button('btn-create-splat').click();
    expect(onCreateSplat).not.toHaveBeenCalled();
  });

  // Why: the zip counts its files many times a second. A button that is built
  // anew each time loses the press under way and the keyboard's place.
  it('keeps the elements and the focus through changes and moves', () => {
    const { store } = setup();
    store.dispatch(startZip);
    store.dispatch(zipReady);
    const show = button('btn-show-3d');
    const words = show.querySelector('b');
    show.focus();
    store.dispatch(replayOpening());
    expect(show.querySelector('b')).toBe(words);
    expect(show.textContent).toContain('Opening...');
    button('btn-share-session').focus();
    store.dispatch(zipShared('r'));
    expect(document.activeElement).toBe(button('btn-share-session'));
    expect(button('btn-share-session').className).toContain('start-row');
  });

  // Why: the page lies over the picture. It must be out of the way in 3D, and
  // back as it was: hiding it for good would throw its map away.
  it('steps aside while the recording is shown in 3D', () => {
    const { store } = setup();
    const panel = get('session-summary-panel');
    store.dispatch(startZip);
    store.dispatch(zipReady);
    store.dispatch(navigateTo('replay'));
    expect(panel.classList.contains('is-away')).toBe(true);
    expect(panel.hasAttribute('inert')).toBe(true);
    const wayBack = button('btn-replay-back');
    expect(wayBack.classList.contains('hidden')).toBe(false);
    // The browser's own step back, or Back would later lead into the replay.
    const back = vi.spyOn(window.history, 'back').mockReturnValue();
    wayBack.click();
    expect(back).toHaveBeenCalledOnce();
    store.dispatch(navigateTo('summary'));
    expect(panel.classList.contains('is-away')).toBe(false);
    expect(panel.hasAttribute('inert')).toBe(false);
    expect(wayBack.classList.contains('hidden')).toBe(true);
    expect(document.activeElement).toBe(button('btn-show-3d'));
  });

  it('follows nothing any more once disposed', () => {
    const { store, dispose, onShow3d } = setup();
    store.dispatch(startZip);
    store.dispatch(zipReady);
    dispose();
    store.dispatch(zipShared('r'));
    expect(main()?.id).toBe('btn-share-session');
    button('btn-show-3d').click();
    expect(onShow3d).not.toHaveBeenCalled();
  });
});
