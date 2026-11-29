/**
 * @vitest-environment jsdom
 *
 * The revisit correction log copy button. Why these tests matter: copying
 * to the clipboard is async I/O that can fail (no clipboard on an http
 * page, a denied permission); the button must show it is busy, then the
 * real outcome, be usable again either way, and a failure must reach the
 * app's error line.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  REVISIT_LOG_COPY_FAILED,
  REVISIT_LOG_COPY_LABELS,
  REVISIT_LOG_EMPTY,
  wireRevisitLogCopy,
} from './revisit-log-copy';

function button() {
  const b = document.createElement('button');
  return b;
}

function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('wireRevisitLogCopy', () => {
  it('success: busy and disabled while writing, then done and usable', async () => {
    const b = button();
    const write = deferred();
    const copyText = vi.fn(() => write.promise);
    const showError = vi.fn();
    const copy = wireRevisitLogCopy({
      button: b,
      getLog: () => 'line 1\nline 2',
      copyText,
      showError,
    });
    expect(b.textContent).toBe(REVISIT_LOG_COPY_LABELS.idle);
    const done = copy.copy();
    expect(b.disabled).toBe(true);
    expect(b.textContent).toBe(REVISIT_LOG_COPY_LABELS.busy);
    write.resolve();
    expect(await done).toBe(true);
    expect(copyText).toHaveBeenCalledWith('line 1\nline 2');
    expect(b.textContent).toBe(REVISIT_LOG_COPY_LABELS.done);
    expect(b.disabled).toBe(false);
    expect(showError).not.toHaveBeenCalled();
  });

  it('failure: busy, then failed, usable again, and the error line says so', async () => {
    const b = button();
    const write = deferred();
    const showError = vi.fn();
    const copy = wireRevisitLogCopy({
      button: b,
      getLog: () => 'x',
      copyText: () => write.promise,
      showError,
    });
    const done = copy.copy();
    expect(b.textContent).toBe(REVISIT_LOG_COPY_LABELS.busy);
    write.reject(new Error('denied'));
    expect(await done).toBe(false);
    expect(b.textContent).toBe(REVISIT_LOG_COPY_LABELS.failed);
    expect(b.disabled).toBe(false);
    expect(showError).toHaveBeenCalledWith(REVISIT_LOG_COPY_FAILED);
  });

  // Why: no clipboard API at all (an http page) must end in the failed
  // state, not stick at busy.
  it('no clipboard: failed, not stuck', async () => {
    const b = button();
    const showError = vi.fn();
    const copy = wireRevisitLogCopy({
      button: b,
      getLog: () => 'x',
      copyText: undefined,
      showError,
    });
    expect(await copy.copy()).toBe(false);
    expect(b.disabled).toBe(false);
    expect(showError).toHaveBeenCalledTimes(1);
  });

  // Why: before any session (or with a log provider that throws) the
  // button still copies something that tells the tester what to do.
  it('copies a hint when there is no log yet', async () => {
    for (const getLog of [
      () => null,
      () => '',
      () => {
        throw new Error('gone');
      },
    ]) {
      const copyText = vi.fn(() => Promise.resolve());
      const copy = wireRevisitLogCopy({
        button: button(),
        getLog,
        copyText,
        showError: vi.fn(),
      });
      expect(await copy.copy()).toBe(true);
      expect(copyText).toHaveBeenCalledWith(REVISIT_LOG_EMPTY);
    }
  });

  it('a click copies; dispose removes the listener', async () => {
    const b = button();
    const copyText = vi.fn(() => Promise.resolve());
    const copy = wireRevisitLogCopy({
      button: b,
      getLog: () => 'a',
      copyText,
      showError: vi.fn(),
    });
    b.click();
    await vi.waitFor(() => expect(copyText).toHaveBeenCalledTimes(1));
    copy.dispose();
    b.click();
    await Promise.resolve();
    expect(copyText).toHaveBeenCalledTimes(1);
  });
});
