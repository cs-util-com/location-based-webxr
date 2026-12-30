/**
 * The worker's side: what it posts to its page.
 *
 * Why these tests matter: the page sees nothing of a rejection in a worker and
 * no stack of an error, so what is not posted here is never known. And a post
 * that throws inside the error handler would raise the next error.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { forwardWorkerErrors, type WorkerErrorMessage } from './worker-errors';

type Handler = (event: object) => void;
const handlers = new Map<string, Handler>();
const posted: WorkerErrorMessage[] = [];

beforeEach(() => {
  handlers.clear();
  posted.length = 0;
  vi.stubGlobal('document', undefined);
  vi.stubGlobal('addEventListener', (type: string, handler: Handler) =>
    handlers.set(type, handler)
  );
  vi.stubGlobal('postMessage', (message: WorkerErrorMessage) =>
    posted.push(structuredClone(message))
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('forwardWorkerErrors', () => {
  it('posts an uncaught error and a rejection with their stack', () => {
    forwardWorkerErrors();
    const error = new TypeError('broken');
    handlers.get('error')?.({ error, message: 'Uncaught' });
    handlers.get('unhandledrejection')?.({ reason: error });
    const same = { name: 'TypeError', message: 'broken', stack: error.stack };
    expect(posted.map((message) => message.error)).toEqual([
      { ...same, isRejection: false },
      { ...same, isRejection: true },
    ]);
  });

  it('posts the ids by which the source maps are found', () => {
    // Why: without them the stack stays unreadable in the error service.
    vi.stubGlobal('_sentryDebugIds', { 'Error at w.js:1:2': 'an-id' });
    forwardWorkerErrors();
    handlers.get('error')?.({ error: new Error('x') });
    expect(posted[0]?.debugIds).toEqual({ 'Error at w.js:1:2': 'an-id' });
  });

  it('posts a value that is no error without its content', () => {
    // Why: a function cannot be posted at all, and an object may hold what
    // nobody chose to send.
    forwardWorkerErrors();
    for (const reason of [{ lat: 1 }, () => 1, 'late', undefined]) {
      handlers.get('unhandledrejection')?.({ reason });
    }
    expect(posted.map(({ error }) => error.message)).toEqual([
      'a value that is no error',
      'a value that is no error',
      'late',
      'undefined',
    ]);
  });

  it('does nothing on a page', () => {
    // Why: a page that imports a worker's file would post to itself.
    vi.stubGlobal('document', {});
    forwardWorkerErrors();
    expect(handlers.size).toBe(0);
  });
});
