/**
 * The start of error reports, seen from the network: every test counts the
 * requests that leave, never the calls of a hook.
 *
 * Why: the privacy page promises when nothing is sent. The SDK has ways out
 * that pass no hook (its counts of dropped events, buffered numbers), so only
 * the requests themselves can hold that promise.
 *
 * @vitest-environment jsdom
 * @vitest-environment-options {"url":"https://gps.csutil.com/tour/?t=1"}
 */

import * as Sentry from '@sentry/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  reportWorkerErrors,
  startMonitor,
  startWorkerMonitor,
  workerReportName,
  type MonitorStart,
} from './app-monitor';
import { createLogger } from './logger';
import {
  openReportChannel,
  REPORT_SETTING_KEY,
  setReportsOn,
} from './report-setting';
import { SENTRY_TEST_MESSAGE, sentryOptions } from './sentry-options';

interface SentEvent {
  readonly message?: string;
  readonly level?: string;
  readonly release?: string;
  readonly environment?: string;
  readonly tags?: Record<string, string>;
  readonly fingerprint?: string[];
  readonly breadcrumbs?: { category?: string; message?: string }[];
  readonly exception?: { values: { type: string; value: string }[] };
}

/** The body of every request that left. */
const bodies: string[] = [];
// One function for all tests: the SDK keeps the first `fetch` it finds.
const send = vi.fn((_url: unknown, init?: { body?: unknown }) => {
  bodies.push(String(init?.body));
  return Promise.resolve(new Response('{}', { status: 200 }));
});

/** The error reports among the requests. */
function sentEvents(): SentEvent[] {
  return bodies.flatMap((body) => {
    const [, ...lines] = body.split('\n');
    return lines.flatMap((line, index) =>
      line.includes('"type":"event"')
        ? [JSON.parse(lines[index + 1] ?? '{}') as SentEvent]
        : []
    );
  });
}

const settle = (): Promise<unknown> => Sentry.flush(200);

/** An error nobody caught, as the browser reports it. */
function crash(error: Error): void {
  globalThis.onerror?.(
    error.message,
    'https://gps.csutil.com/a.js',
    1,
    1,
    error
  );
}

const TOUR: MonitorStart = { app: 'tour-viewer', prod: true };

beforeEach(() => {
  localStorage.clear();
  setReportsOn(true);
  bodies.length = 0;
  vi.stubGlobal('fetch', send);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  Sentry.getCurrentScope().setClient(undefined);
  Sentry.getIsolationScope().clear();
  Sentry.getGlobalScope().clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** The page at another address. */
function at(hostname: string): void {
  vi.stubGlobal('location', {
    hostname,
    host: hostname,
    href: `https://${hostname}/`,
    search: '',
  });
}

describe('who sends', () => {
  it('sends an uncaught error of the live site, with app and version', async () => {
    startMonitor({ ...TOUR, release: 'a'.repeat(40) });
    crash(new Error('broken'));
    await settle();
    expect(sentEvents()).toEqual([
      expect.objectContaining({
        release: 'a'.repeat(40),
        environment: 'production',
        tags: { app: 'tour-viewer' },
      }),
    ]);
  });

  it('sends with a profile that has no hooks of its own', async () => {
    // Why: hooks are optional in the SDK's options. Without this, such an app
    // would look switched on and never send anything.
    startMonitor({
      ...TOUR,
      profile: () => ({ dsn: sentryOptions().dsn, defaultIntegrations: false }),
    });
    Sentry.addBreadcrumb({ category: 'step', message: 'opened' });
    Sentry.captureException(new Error('broken'));
    await settle();
    expect(sentEvents()).toEqual([
      expect.objectContaining({
        breadcrumbs: [expect.objectContaining({ message: 'opened' })],
      }),
    ]);
  });

  it('sends nothing from a browser that a program drives', async () => {
    // Why: our own checks open every page after each deploy; their errors
    // would fill the monthly quota and look like a visitor's.
    vi.stubGlobal('navigator', { webdriver: true, userAgent: 'x' });
    expect(startMonitor(TOUR)).toBe(false);
    crash(new Error('broken'));
    await settle();
    expect(bodies).toEqual([]);
  });

  it.each(['example.org', 'gps.csutil.com.example.org', 'localhost'])(
    'sends nothing from %s',
    async (host) => {
      // Why: the apps are open source and get copied. The visitors of a copy
      // were never told that their errors come to us.
      at(host);
      expect(startMonitor(TOUR)).toBe(false);
      crash(new Error('broken'));
      await settle();
      expect(bodies).toEqual([]);
    }
  );

  it('sends from a branch preview, and from a host the app names as its own', async () => {
    at('r943-gps-plus-slam.csutil.workers.dev');
    startMonitor(TOUR);
    crash(new Error('one'));
    await settle();
    Sentry.getCurrentScope().setClient(undefined);
    at('game.example.org');
    startMonitor({ ...TOUR, hosts: ['game.example.org'] });
    crash(new Error('two'));
    await settle();
    expect(sentEvents().map((e) => e.environment)).toEqual([
      'preview',
      'production',
    ]);
  });

  it('sends nothing outside a production build', () => {
    expect(startMonitor({ ...TOUR, prod: false })).toBe(false);
    expect(Sentry.getClient()).toBeUndefined();
  });
});

describe('the switch', () => {
  it('stops this page at once, also when an error happens and the page is then hidden', async () => {
    // Why: the SDK counts what it dropped and sends that count when the page
    // is hidden, past every hook.
    startMonitor(TOUR);
    setReportsOn(false);
    crash(new Error('while off'));
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(bodies).toEqual([]);
  });

  it("stops the Recorder's timings too", async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    startMonitor({ app: 'recorder', prod: true, profile: sentryOptions });
    setReportsOn(false);
    Sentry.startSpan({ name: 'load', forceTransaction: true }, () => {});
    await settle();
    expect(bodies).toEqual([]);
    setReportsOn(true);
    Sentry.startSpan({ name: 'load', forceTransaction: true }, () => {});
    await settle();
    expect(bodies).toHaveLength(1);
  });

  it("obeys an 'off' of another tab, which this page heard nothing of", async () => {
    startMonitor(TOUR);
    localStorage.setItem(REPORT_SETTING_KEY, 'off');
    crash(new Error('while off'));
    await settle();
    expect(bodies).toEqual([]);
  });

  it('starts nothing after a reload while off, and starts when switched on', async () => {
    // Why: a box that shows "on" while nothing is sent until the next visit
    // would be as untrue as the other way round.
    setReportsOn(false);
    startMonitor(TOUR);
    expect(Sentry.getClient()).toBeUndefined();
    setReportsOn(true);
    crash(new Error('after on'));
    await settle();
    expect(sentEvents()).toHaveLength(1);
  });

  it('takes no step of the time while off into a later report', async () => {
    startMonitor(TOUR);
    setReportsOn(false);
    Sentry.addBreadcrumb({ category: 'navigation', message: 'step while off' });
    setReportsOn(true);
    crash(new Error('after on'));
    await settle();
    expect(sentEvents()).toHaveLength(1);
    expect(bodies.join()).not.toContain('step while off');
  });
});

describe('the limit of one page load', () => {
  it('sends the same error once', async () => {
    // Why: an error in a frame loop comes 60 times a second and would use up
    // the month in a minute and a half.
    startMonitor(TOUR);
    const error = new Error('in every frame');
    for (let i = 0; i < 3; i++) {
      crash(Object.assign(new Error(error.message), { stack: error.stack }));
      crash(new Error('between'));
    }
    await settle();
    expect(sentEvents().map((e) => e.exception?.values[0]?.value)).toEqual([
      'in every frame',
      'between',
    ]);
  });

  it('lets ten warnings not hide a crash', async () => {
    startMonitor(TOUR);
    const log = createLogger('Tour');
    const words = 'abcdefghij'.split('');
    for (const word of words) log.warn(`warning ${word}`);
    crash(new Error('the crash'));
    await settle();
    expect(sentEvents()).toHaveLength(6);
    expect(sentEvents().at(-1)?.exception?.values[0]?.value).toBe('the crash');
  });

  it('counts an error that was caught and logged with the warnings', async () => {
    // Why: `log.error` with an Error looks like a crash in the report, but a
    // loop of failed requests must not use up the crashes' share either.
    startMonitor(TOUR);
    const log = createLogger('Tour');
    for (const word of 'abcdefghij')
      log.error('failed', new Error(`caught ${word}`));
    crash(new Error('the crash'));
    await settle();
    expect(sentEvents()).toHaveLength(6);
  });

  it('ends at ten reports', async () => {
    startMonitor(TOUR);
    for (const word of 'abcdefghijkl') crash(new Error(`crash ${word}`));
    await settle();
    expect(sentEvents()).toHaveLength(10);
  });
});

describe('fixed messages and no click notes', () => {
  const OWN_WORDS: MonitorStart = {
    app: 'game',
    prod: true,
    fixedMessages: true,
    noClicks: true,
  };

  it('replaces every text the app wrote, causes and groups included', async () => {
    // Why: an app whose errors name what a player made must not send those
    // names, and the logger writes an error's text into message and group.
    startMonitor(OWN_WORDS);
    const log = createLogger('Story');
    log.info('opened Rosalind');
    log.warn('no place for Rosalind');
    log.error('lost Rosalind');
    crash(
      new TypeError('Rosalind has no target', {
        cause: new Error('Rosalind is not there'),
      })
    );
    await settle();
    expect(sentEvents()).toHaveLength(3);
    expect(bodies.join('\n')).not.toContain('Rosalind');
    const [warning, error, crashed] = sentEvents();
    expect(warning).toMatchObject({
      message: '[Story] warning',
      fingerprint: ['log', 'warning', 'Story'],
    });
    expect(error?.message).toBe('[Story] error');
    expect(crashed?.exception?.values.map((v) => v.type).sort()).toEqual([
      'Error',
      'TypeError',
    ]);
  });

  it('notes no click', async () => {
    // Why: the SDK names the clicked element by its label, and a label with a
    // quotation mark in it breaks the rule that removes quoted text.
    startMonitor(OWN_WORDS);
    Sentry.addBreadcrumb({
      category: 'ui.click',
      message: 'button["Ro"salind"]',
    });
    Sentry.addBreadcrumb({ category: 'navigation', message: 'went' });
    crash(new Error('x'));
    await settle();
    expect(sentEvents()[0]?.breadcrumbs?.map((b) => b.category)).toEqual([
      'navigation',
    ]);
  });
});

describe('the test report', () => {
  it('is sent when the address asks for it, for the Recorder too', async () => {
    startMonitor({
      app: 'recorder',
      prod: true,
      profile: sentryOptions,
      search: '?sentry-test',
    });
    await settle();
    expect(sentEvents()).toEqual([
      expect.objectContaining({ tags: { app: 'recorder' } }),
    ]);
    expect(sentEvents()[0]?.exception?.values[0]?.value).toBe(
      SENTRY_TEST_MESSAGE
    );
  });
});

describe('a worker', () => {
  const WORKER = { app: 'osm-demo', prod: true };

  /** This scope as a worker called `name`, on a page of its own. */
  function asWorker(name: string | undefined): void {
    Sentry.getCurrentScope().setClient(undefined);
    vi.stubGlobal('name', name);
  }

  it.each([undefined, '', 'reports-off'])(
    'sends nothing under the name %s',
    async (name) => {
      asWorker(name);
      expect(startWorkerMonitor(WORKER)).toBe(false);
      crash(new Error('x'));
      await settle();
      expect(bodies).toEqual([]);
    }
  );

  it('is named by its page: on only while that page reports', () => {
    expect(workerReportName()).toBe('reports-off');
    startMonitor(TOUR);
    expect(workerReportName()).toBe('reports-on');
    setReportsOn(false);
    expect(workerReportName()).toBe('reports-off');
  });

  it('reports until the page is switched off, then stops at once', async () => {
    startMonitor(TOUR);
    asWorker(workerReportName());
    expect(startWorkerMonitor(WORKER)).toBe(true);
    crash(new Error('one'));
    await vi.waitFor(() => expect(sentEvents()).toHaveLength(1));
    expect(sentEvents()[0]?.tags).toEqual({
      app: 'osm-demo',
      thread: 'worker',
    });
    setReportsOn(false);
    // The real page's own gate is not in question here: this scope's client
    // is the worker's.
    await new Promise((resolve) => setTimeout(resolve, 20));
    localStorage.clear();
    crash(new Error('two'));
    await settle();
    expect(sentEvents()).toHaveLength(1);
  });

  it('takes no step of the time while off into a later report', async () => {
    // Why: a map worker lives as long as its page, so it is there before "off"
    // and after "on". What the visitor did in between was not to be sent.
    startMonitor(TOUR);
    asWorker(workerReportName());
    startWorkerMonitor(WORKER);
    // Another tab's word, so that only the worker hears it and not the page
    // that shares this scope.
    const otherTab = openReportChannel();
    const say = async (on: boolean): Promise<void> => {
      otherTab?.postMessage({ kind: 'change', on });
      await new Promise((resolve) => setTimeout(resolve, 20));
    };
    await say(false);
    Sentry.addBreadcrumb({ category: 'fetch', message: 'step while off' });
    await say(true);
    crash(new Error('after on'));
    await vi.waitFor(() => expect(sentEvents()).toHaveLength(1));
    otherTab?.close();
    expect(bodies.join()).not.toContain('step while off');
  });

  it('does not send before its page said that reports are still on', async () => {
    startMonitor(TOUR);
    asWorker(workerReportName());
    setReportsOn(false);
    startWorkerMonitor(WORKER);
    crash(new Error('at once'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(bodies).toEqual([]);
  });
});

it('never throws into the page that starts it', () => {
  // Why: the map page waits for its worker's first word, which comes after
  // this call; an error here would cost the city, not only a report.
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('name', 'reports-on');
  expect(startWorkerMonitor({ app: 'osm-demo', prod: true })).toBe(false);
});

describe('a worker that hands its errors to the page', () => {
  // Why: an error of such a worker has to arrive once and with the worker's
  // own stack, and nothing of it may reach the app's message handler.
  const STACK =
    'TypeError: broken\n    at inner (https://gps.csutil.com/w.js:1:20)';
  const posted = (isRejection: boolean): MessageEvent =>
    new MessageEvent('message', {
      cancelable: true,
      data: {
        workerErrors: true,
        debugIds: { [STACK]: 'c0ffee00-0000-4000-8000-000000000001' },
        error: {
          name: 'TypeError',
          message: 'broken',
          stack: STACK,
          isRejection,
        },
      },
    });
  const copy = (): ErrorEvent => new ErrorEvent('error', { cancelable: true });

  it('is reported once per error, with stack, thread and as uncaught', async () => {
    startMonitor(TOUR);
    const worker = reportWorkerErrors(new EventTarget() as Worker);
    const heard = vi.fn();
    worker.addEventListener('message', heard);
    worker.dispatchEvent(posted(false));
    const seen = copy();
    worker.dispatchEvent(seen);
    // The browser gives the page only what nobody prevented.
    expect(seen.defaultPrevented).toBe(true);
    await settle();
    expect(heard).not.toHaveBeenCalled();
    expect(sentEvents()).toEqual([
      expect.objectContaining({
        tags: { app: 'tour-viewer', thread: 'worker' },
        exception: {
          values: [
            expect.objectContaining({
              type: 'TypeError',
              value: 'broken',
              mechanism: { type: 'worker.onerror', handled: false },
              stacktrace: {
                frames: [
                  expect.objectContaining({
                    filename: 'https://gps.csutil.com/w.js',
                    colno: 20,
                  }),
                ],
              },
            }),
          ],
        },
        debug_meta: {
          images: [
            expect.objectContaining({
              debug_id: 'c0ffee00-0000-4000-8000-000000000001',
            }),
          ],
        },
      }),
    ]);
  });

  it('leaves the page the error of a worker that could not hand it over', () => {
    // Why: a worker whose file is missing says nothing, and a rejection has no
    // copy: neither may hide the next error the page alone knows of.
    startMonitor(TOUR);
    const worker = reportWorkerErrors(new EventTarget() as Worker);
    worker.dispatchEvent(posted(true));
    const seen = copy();
    worker.dispatchEvent(seen);
    expect(seen.defaultPrevented).toBe(false);
  });

  it('sends nothing without running reports or while off, and stays hidden from the app', async () => {
    const heard = vi.fn();
    const worker = reportWorkerErrors(new EventTarget() as Worker);
    worker.addEventListener('message', heard);
    worker.dispatchEvent(posted(false));
    startMonitor(TOUR);
    setReportsOn(false);
    worker.dispatchEvent(posted(false));
    worker.dispatchEvent(new MessageEvent('message', { data: null }));
    await settle();
    expect(bodies).toEqual([]);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
