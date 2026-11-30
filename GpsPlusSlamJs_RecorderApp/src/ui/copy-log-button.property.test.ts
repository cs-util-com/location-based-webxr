// @vitest-environment jsdom
/**
 * Why this property matters: whatever the log holds (any length, newlines,
 * emoji, markup-like text), what reaches the tester must be that text
 * exactly: the clipboard gets it unchanged when the write works, and the
 * manual-copy box shows it unchanged when the write is refused (a textarea
 * turns CR and CRLF into LF by the HTML spec; nothing else may change). A
 * box that parsed or trimmed the text would hand over a different log.
 */
import { afterEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';

import { wireCopyLogButton } from './copy-log-button';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  document.body.innerHTML = '';
});

describe('wireCopyLogButton (properties)', () => {
  it('hands over the exact text on both outcomes', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.string({ unit: 'grapheme', maxLength: 200 }),
          fc.constantFrom('a\r\nb', 'line\rnext', '<b>&amp;</b>\n')
        ),
        fc.boolean(),
        async (text, refuse) => {
          document.body.innerHTML =
            '<button id="b"></button><div id="h" class="hidden"></div>';
          const written: string[] = [];
          const wired = wireCopyLogButton({
            button: document.getElementById('b') as HTMLButtonElement,
            fallbackHost: document.getElementById('h') as HTMLElement,
            getText: () => text,
            write: (value) => {
              written.push(value);
              return refuse
                ? Promise.reject(new Error('no'))
                : Promise.resolve();
            },
            notify: () => {},
          });
          (document.getElementById('b') as HTMLButtonElement).click();
          await settle();

          expect(written).toEqual([text]);
          const box = document.querySelector('#h textarea');
          expect(box === null ? null : (box as HTMLTextAreaElement).value).toBe(
            refuse ? text.replace(/\r\n?/g, '\n') : null
          );
          wired.dispose();
        }
      ),
      { numRuns: 60 }
    );
  });
});
