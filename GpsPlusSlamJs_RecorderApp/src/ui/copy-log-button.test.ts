// @vitest-environment jsdom
/**
 * Why these tests matter: Copy log is how a tester hands the session log
 * over from a phone. Both async outcomes must end visibly: a resolved write
 * says so on the button and as a toast; a refused one says so and shows the
 * text pre-selected, so it can still be copied by hand. The button must be
 * usable again either way.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  COPY_LOG_LABELS,
  COPY_LOG_MESSAGES,
  wireCopyLogButton,
} from './copy-log-button';

function setup(write: ((text: string) => Promise<void>) | undefined) {
  document.body.innerHTML = `
    <button id="b">${COPY_LOG_LABELS.idle}</button>
    <div id="host" class="hidden"></div>
  `;
  const button = document.getElementById('b') as HTMLButtonElement;
  const fallbackHost = document.getElementById('host') as HTMLElement;
  const notify = vi.fn();
  const getText = vi.fn(() => '# 2 log lines\nline a\nline b\n');
  const wired = wireCopyLogButton({
    button,
    fallbackHost,
    getText,
    write,
    notify,
  });
  return { button, fallbackHost, notify, getText, wired };
}

/** Settles the copy's promise chain. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('wireCopyLogButton', () => {
  it('copies the text read at the tap, shows Copied and a toast, then the idle label', async () => {
    const write = vi.fn(() => Promise.resolve());
    const { button, notify, fallbackHost } = setup(write);

    button.click();
    expect(button.disabled).toBe(true);
    expect(button.textContent).toBe(COPY_LOG_LABELS.busy);
    vi.useRealTimers();
    await settle();

    expect(write).toHaveBeenCalledWith('# 2 log lines\nline a\nline b\n');
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe(COPY_LOG_LABELS.done);
    expect(notify).toHaveBeenCalledWith(COPY_LOG_MESSAGES.done, 'info');
    expect(fallbackHost.querySelector('textarea')).toBeNull();
  });

  it('returns to the idle label after the confirmation', async () => {
    const { button } = setup(() => Promise.resolve());
    button.click();
    await vi.waitFor(() =>
      expect(button.textContent).toBe(COPY_LOG_LABELS.done)
    );
    vi.advanceTimersByTime(2500);
    expect(button.textContent).toBe(COPY_LOG_LABELS.idle);
  });

  it('on a refused copy says so and shows the text pre-selected for a manual copy', async () => {
    const { button, notify, fallbackHost } = setup(() =>
      Promise.reject(new Error('NotAllowedError'))
    );

    button.click();
    vi.useRealTimers();
    await settle();

    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe(COPY_LOG_LABELS.failed);
    expect(notify).toHaveBeenCalledWith(COPY_LOG_MESSAGES.failed, 'error');
    const box = fallbackHost.querySelector('textarea');
    expect(box?.value).toBe('# 2 log lines\nline a\nline b\n');
    expect(box?.readOnly).toBe(true);
    expect(fallbackHost.classList.contains('hidden')).toBe(false);
    expect(document.activeElement).toBe(box);
    expect(box?.selectionStart).toBe(0);
    expect(box?.selectionEnd).toBe(box?.value.length);
  });

  it('fails the same way where the page has no clipboard', async () => {
    const { button, fallbackHost } = setup(undefined);
    button.click();
    vi.useRealTimers();
    await settle();
    expect(button.textContent).toBe(COPY_LOG_LABELS.failed);
    expect(fallbackHost.querySelector('textarea')).not.toBeNull();
  });

  it('removes the manual-copy box after a later copy works, and on reset', async () => {
    let refuse = true;
    const { button, fallbackHost, wired } = setup(() =>
      refuse ? Promise.reject(new Error('no')) : Promise.resolve()
    );
    vi.useRealTimers();
    button.click();
    await settle();
    expect(fallbackHost.querySelector('textarea')).not.toBeNull();

    refuse = false;
    button.click();
    await settle();
    expect(fallbackHost.querySelector('textarea')).toBeNull();
    expect(fallbackHost.classList.contains('hidden')).toBe(true);

    refuse = true;
    button.click();
    await settle();
    wired.reset();
    expect(fallbackHost.querySelector('textarea')).toBeNull();
    expect(button.textContent).toBe(COPY_LOG_LABELS.idle);
  });

  it('says so when the log cannot be read, and writes nothing', () => {
    const write = vi.fn(() => Promise.resolve());
    const { button, notify, getText } = setup(write);
    getText.mockImplementation(() => {
      throw new Error('broken');
    });
    button.click();
    expect(write).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(COPY_LOG_MESSAGES.unreadable, 'error');
    expect(button.disabled).toBe(false);
  });

  it('stops listening on dispose', () => {
    const write = vi.fn(() => Promise.resolve());
    const { button, wired } = setup(write);
    wired.dispose();
    button.click();
    expect(write).not.toHaveBeenCalled();
  });
});
