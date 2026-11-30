/**
 * @vitest-environment jsdom
 */
import { configureStore } from '@reduxjs/toolkit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  pendingExportsLoaded,
  pendingExportsReducer,
  recoveryEnded,
  recoveryProgressed,
  recoveryReady,
  recoveryStarted,
  type PendingExportsState,
} from '../state/pending-exports-slice';
import { createStoreRef } from '../state/store-ref';
import {
  DISMISS_LABEL,
  PACKAGE_BUSY_LABEL,
  PACKAGE_LABEL,
  RECOVERED_ZIP_NOTE,
  SHARE_BUSY_LABEL,
  SHARE_LABEL,
  describePendingExports,
  initPendingExportsView,
  wirePendingExportsView,
} from './pending-exports-view';

const a = { sessionName: 'recording-1', scenarioName: 'Park', recordedAt: 1 };
const b = { sessionName: 'recording-2', scenarioName: 'Park', recordedAt: 2 };

function stateOf(...actions: Parameters<typeof pendingExportsReducer>[1][]) {
  return actions.reduce<PendingExportsState>(
    (s, x) => pendingExportsReducer(s, x),
    pendingExportsReducer(undefined, { type: '@@init' })
  );
}
const makeStore = () =>
  configureStore({ reducer: { pendingExports: pendingExportsReducer } });

beforeEach(() => {
  document.body.innerHTML = `
    <section id="pending-exports" class="hidden">
      <ul id="pending-exports-list"></ul>
    </section>`;
});

describe('describePendingExports', () => {
  // Why: the section only appears when there is something to recover.
  it('is hidden with an empty list', () => {
    expect(describePendingExports(stateOf()).hidden).toBe(true);
  });

  // Why (async-ui in-progress): the busy row says so, and every button is
  // disabled while one row works, so no second job can start.
  it('marks the busy row and disables every row while one is busy', () => {
    const v = describePendingExports(
      stateOf(pendingExportsLoaded([a, b]), recoveryStarted('recording-2'))
    );
    expect(v.hidden).toBe(false);
    expect(v.rows.map((r) => r.packageLabel)).toEqual([
      PACKAGE_LABEL,
      PACKAGE_BUSY_LABEL,
    ]);
    expect(v.rows.every((r) => r.disabled)).toBe(true);
    expect(v.rows[1]!.busy).toBe(true);
  });
});

describe('describePendingExports (progress)', () => {
  // Why (async-ui in-progress): packaging a whole stored recording takes
  // minutes on a phone; the busy row counts the files like the summary
  // does, so it does not read as a hung button.
  it('shows the packaging count on the busy row', () => {
    const v = describePendingExports(
      stateOf(
        pendingExportsLoaded([a, b]),
        recoveryStarted('recording-2'),
        recoveryProgressed({
          sessionName: 'recording-2',
          filesDone: 2,
          filesTotal: 5,
        })
      )
    );
    expect(v.rows[1]!.packageLabel).toBe('Packaging 2 / 5 files…');
    expect(v.rows[0]!.packageLabel).toBe(PACKAGE_LABEL);
  });
});

describe('describePendingExports (ready to share)', () => {
  // Why: a share sheet needs a fresh tap, so a packaged row turns its
  // button into Share (and says Sharing while the sheet is open).
  it('labels a packaged row Share, and Sharing while busy', () => {
    const ready = stateOf(
      pendingExportsLoaded([a, b]),
      recoveryStarted('recording-1'),
      recoveryReady('recording-1'),
      recoveryEnded('recording-1')
    );
    expect(
      describePendingExports(ready).rows.map((r) => r.packageLabel)
    ).toEqual([SHARE_LABEL, PACKAGE_LABEL]);
    const sharing = pendingExportsReducer(
      ready,
      recoveryStarted('recording-1')
    );
    expect(describePendingExports(sharing).rows[0]!.packageLabel).toBe(
      SHARE_BUSY_LABEL
    );
  });
});

describe('initPendingExportsView', () => {
  // Why: a zip rebuilt from the stored files lacks what only live AR made;
  // every row says so before the user shares it.
  it('says what a recovered zip holds on every row', () => {
    const render = initPendingExportsView(
      document.getElementById('pending-exports'),
      { onPackage: vi.fn(), onDismiss: vi.fn() }
    );
    render(describePendingExports(stateOf(pendingExportsLoaded([a, b]))));
    const rows = document.querySelectorAll('#pending-exports-list li');
    expect(rows).toHaveLength(2);
    rows.forEach((li) => expect(li.textContent).toContain(RECOVERED_ZIP_NOTE));
    expect(RECOVERED_ZIP_NOTE).toMatch(/reference points/);
    expect(RECOVERED_ZIP_NOTE).toMatch(
      /not the COLMAP points, QR levels or session log/
    );
  });

  // Why: the rows carry the session in data attributes; a tap must reach
  // the handler with that session, and a disabled button must not.
  it('draws the rows and routes taps to the handlers', () => {
    const onPackage = vi.fn();
    const onDismiss = vi.fn();
    const render = initPendingExportsView(
      document.getElementById('pending-exports'),
      { onPackage, onDismiss }
    );
    render(describePendingExports(stateOf(pendingExportsLoaded([a]))));
    const root = document.getElementById('pending-exports')!;
    expect(root.classList.contains('hidden')).toBe(false);
    const [pkg, dismiss] = Array.from(root.querySelectorAll('button'));
    expect(pkg!.textContent).toBe(PACKAGE_LABEL);
    expect(dismiss!.textContent).toBe(DISMISS_LABEL);
    pkg!.click();
    dismiss!.click();
    expect(onPackage).toHaveBeenCalledWith('recording-1');
    expect(onDismiss).toHaveBeenCalledWith('recording-1');

    render(
      describePendingExports(
        stateOf(pendingExportsLoaded([a]), recoveryStarted('recording-1'))
      )
    );
    const busy = root.querySelector<HTMLButtonElement>(
      'button[data-action="package"]'
    )!;
    expect(busy.disabled).toBe(true);
    expect(busy.getAttribute('aria-busy')).toBe('true');
    busy.click();
    expect(onPackage).toHaveBeenCalledTimes(1);
  });

  // Why: a session name comes from a file; it must be drawn as text, never
  // parsed as markup.
  it('draws names as text', () => {
    const render = initPendingExportsView(
      document.getElementById('pending-exports'),
      { onPackage: vi.fn(), onDismiss: vi.fn() }
    );
    const evil = { ...a, sessionName: '<img src=x onerror=alert(1)>' };
    render({
      hidden: false,
      rows: describePendingExports(stateOf(pendingExportsLoaded([a]))).rows.map(
        (r) => ({ ...r, sessionName: evil.sessionName })
      ),
    });
    expect(document.querySelector('img')).toBeNull();
  });

  it('does nothing without the section', () => {
    const render = initPendingExportsView(null, {
      onPackage: vi.fn(),
      onDismiss: vi.fn(),
    });
    expect(() => render({ hidden: false, rows: [] })).not.toThrow();
  });
});

describe('wirePendingExportsView', () => {
  // Why: each recording gets a fresh store; the list must be reloaded into
  // it and drawn from it, and the old store must stop drawing.
  it('loads and draws on every store swap', () => {
    const first = makeStore();
    const ref = createStoreRef(first);
    const render = vi.fn();
    const onAttached = vi.fn();
    wirePendingExportsView(ref, render, onAttached);
    expect(onAttached).toHaveBeenCalledTimes(1);
    first.dispatch(pendingExportsLoaded([a]));
    expect(render).toHaveBeenLastCalledWith(
      expect.objectContaining({ hidden: false })
    );

    const second = makeStore();
    ref.set(second);
    expect(onAttached).toHaveBeenCalledTimes(2);
    expect(render).toHaveBeenLastCalledWith(
      expect.objectContaining({ hidden: true })
    );
    const calls = render.mock.calls.length;
    first.dispatch(pendingExportsLoaded([b]));
    expect(render).toHaveBeenCalledTimes(calls);
  });
});
