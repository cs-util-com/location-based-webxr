/**
 * What a worker posts, for whatever it throws.
 *
 * Why these tests matter: any value can be thrown, and nobody lists them all
 * by hand. One that cannot be posted would raise the next error inside the
 * error handler, and the content of an object is data nobody chose to report.
 */
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { forwardWorkerErrors, type WorkerErrorMessage } from './worker-errors';

const handlers = new Map<string, (event: object) => void>();
const posted: WorkerErrorMessage[] = [];

beforeAll(() => {
  vi.stubGlobal('document', undefined);
  vi.stubGlobal(
    'addEventListener',
    (type: string, handler: (event: object) => void) =>
      handlers.set(type, handler)
  );
  // As a browser does: what cannot be cloned throws here.
  vi.stubGlobal('postMessage', (message: WorkerErrorMessage) =>
    posted.push(structuredClone(message))
  );
  forwardWorkerErrors();
});
afterAll(() => {
  vi.unstubAllGlobals();
});

/** Rejects with `reason` in the worker and gives what reached the page. */
function told(reason: unknown): WorkerErrorMessage | undefined {
  posted.length = 0;
  handlers.get('unhandledrejection')?.({ reason });
  return posted[0];
}

describe('forwardWorkerErrors, for any thrown value', () => {
  it('always posts a message with a text', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.anything({ withBigInt: true, withDate: true, withMap: true }),
          fc.func(fc.anything()),
          fc.string().map((text) => Symbol(text))
        ),
        (reason) => {
          expect(typeof told(reason)?.error.message).toBe('string');
        }
      )
    );
  });

  // Why: an error's cause can be anything, also something that cannot be
  // posted or that holds data.
  it('posts an error without its cause, whichever event brings it', () => {
    fc.assert(
      fc.property(fc.anything(), fc.func(fc.anything()), (value, func) => {
        for (const cause of [value, func, { value, func }]) {
          const error = new Error('broken', { cause });
          const { name, message, stack } = error;
          expect(told(error)?.error).toEqual({
            name,
            message,
            stack,
            isRejection: true,
          });
          posted.length = 0;
          handlers.get('error')?.({ error, message });
          expect(posted[0]?.error).toEqual({
            name,
            message,
            stack,
            isRejection: false,
          });
        }
      })
    );
  });

  it('never posts the content of an object', () => {
    fc.assert(
      fc.property(
        fc.object({ key: fc.uuid(), values: [fc.uuid()] }),
        (reason) => {
          expect(told(reason)?.error).toEqual({
            name: 'UnhandledRejection',
            message: 'a value that is no error',
            isRejection: true,
          });
        }
      )
    );
  });
});
