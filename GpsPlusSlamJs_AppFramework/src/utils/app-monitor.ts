/**
 * The one start of error reports for every app of the site and its workers:
 * who sends, when, and how much. What a report may hold is
 * `sentry-options.ts`.
 *
 * A page calls {@link startMonitor} in a small module of its own that its
 * entry imports FIRST, so that an error in any later module is caught too.
 *
 * @see app-monitor.ts.md
 */

import * as Sentry from '@sentry/browser';
import type { BrowserOptions, ErrorEvent, EventHint } from '@sentry/browser';

import {
  errorReportEnvironment,
  isReportingHost,
} from './error-report-environment';
import { withFixedMessages } from './fixed-report-messages';
import { createLogger } from './logger';
import { createReportLimit } from './report-limit';
import { onReportsChange, reportsAreOn } from './report-setting';
import { answerWorkers, followReportSetting } from './report-setting-workers';
import {
  SENTRY_TEST_MESSAGE,
  strictSentryOptions,
  wantsTestReport,
} from './sentry-options';
import type { ForwardedError, WorkerErrorMessage } from './worker-errors';

const log = createLogger('ErrorReports');

/** What an app says about itself, on its page and in its workers alike. */
export interface MonitoredApp {
  /** The `app` tag, e.g. `osm-demo`. */
  readonly app: string;
  /** Whether this is a production build; dev servers send nothing. */
  readonly prod: boolean;
  /**
   * The full commit the app was built from; the uploaded source maps carry
   * the same. Defaults to what `scripts/sentry-vite-plugins.mjs` built in.
   */
  readonly release?: string;
  /** The app's own live hosts, besides those of this site. */
  readonly hosts?: readonly string[];
  /** Send no text the app wrote (`fixed-report-messages.ts`). */
  readonly fixedMessages?: boolean;
  /** Note no click and no key. */
  readonly noClicks?: boolean;
}

/** {@link MonitoredApp}, and what only a page can say. */
export interface MonitorStart extends MonitoredApp {
  /**
   * What a report may hold; default {@link strictSentryOptions}. Handed in,
   * so that only the Recorder's page downloads the code for timings.
   */
  readonly profile?: () => BrowserOptions;
  /** The page's query, read for the test flag; default `location.search`. */
  readonly search?: string;
}

/** The two names a page gives a worker that reports by itself. */
export type WorkerReportName = 'reports-on' | 'reports-off';

/** Whether reports may leave, asked for every one of them. */
interface Gate {
  readonly isOn: () => boolean;
  /** Nothing leaves before this resolves. */
  readonly settled?: Promise<void>;
}

/** The commit the build wrote in, if it did. */
function builtRelease(): string | undefined {
  const release = (globalThis as { __REPORT_RELEASE__?: unknown })
    .__REPORT_RELEASE__;
  return typeof release === 'string' ? release : undefined;
}

/**
 * The network behind the gate. It stands HERE and not in the SDK's hooks:
 * buffered numbers and counts of dropped events pass no hook on their way
 * out.
 */
function gatedTransport(gate: Gate): typeof Sentry.makeFetchTransport {
  return (options) => {
    const network = Sentry.makeFetchTransport(options);
    return {
      flush: (timeout) => network.flush(timeout),
      send: async (envelope) => {
        if (gate.settled !== undefined) await gate.settled;
        return gate.isOn() ? network.send(envelope) : {};
      },
    };
  };
}

/** `profile` with the gate, the limit, the version and the app's wishes. */
function monitorOptions(
  app: MonitoredApp,
  profile: BrowserOptions,
  gate: Gate
): BrowserOptions {
  const mayGo = createReportLimit();
  const beforeSend = (event: ErrorEvent, hint: EventHint) => {
    // An error of the time while off must not use up a place of the limit.
    if (!gate.isOn() || !mayGo(event)) return null;
    const own = app.fixedMessages === true ? withFixedMessages(event) : event;
    return profile.beforeSend ? profile.beforeSend(own, hint) : own;
  };
  return {
    ...profile,
    release: app.release ?? builtRelease(),
    environment: errorReportEnvironment(
      globalThis.location?.hostname,
      app.hosts
    ),
    transport: gatedTransport(gate),
    // Counts of dropped events, sent when the page is hidden.
    sendClientReports: false,
    beforeSend,
    beforeBreadcrumb: (breadcrumb, hint) => {
      // Nothing is noted while off, in a page or in a worker.
      if (!gate.isOn()) return null;
      const { category } = breadcrumb;
      if (app.fixedMessages === true && category === 'log') return null;
      if (app.noClicks === true && category?.startsWith('ui.')) return null;
      return profile.beforeBreadcrumb
        ? profile.beforeBreadcrumb(breadcrumb, hint)
        : breadcrumb;
    },
  };
}

/** Whether this page may report at all, whatever the switch says. */
function mayReport({ prod, hosts }: MonitoredApp): boolean {
  return (
    prod &&
    // A browser that a program drives: our own checks, crawlers.
    globalThis.navigator?.webdriver !== true &&
    isReportingHost(globalThis.location?.hostname, hosts)
  );
}

/** Runs `start`; a failure costs the reports and never the page. */
function isStarted(start: () => boolean): boolean {
  try {
    return start();
  } catch (error) {
    log.warn('Error reports did not start:', error);
    return false;
  }
}

/**
 * Starts the error reports of a page, if it may send any: a production
 * build, on one of our hosts, in a browser no program drives, with the switch
 * on. Switched on later, it starts then. Sends one harmless test report when
 * the address carries `?sentry-test`. Never throws.
 *
 * @returns whether reports are running now
 */
export function startMonitor(start: MonitorStart): boolean {
  if (!mayReport(start)) return false;
  const begin = (): boolean => {
    const profile = start.profile?.() ?? strictSentryOptions(start.app);
    Sentry.init(monitorOptions(start, profile, { isOn: reportsAreOn }));
    if (wantsTestReport(start.search ?? globalThis.location?.search)) {
      Sentry.captureException(new Error(SENTRY_TEST_MESSAGE));
    }
    return true;
  };
  onReportsChange((on) => {
    if (on && !isRunning()) isStarted(begin);
  });
  return reportsAreOn() && isStarted(begin);
}

const isRunning = (): boolean => Sentry.getClient() !== undefined;

/**
 * The name for a worker that calls {@link startWorkerMonitor}: a worker can
 * read neither the switch nor whether a program drives the browser.
 *
 * ```ts
 * new Worker(url, { type: 'module', name: workerReportName() });
 * ```
 */
export function workerReportName(): WorkerReportName {
  if (!isRunning() || !reportsAreOn()) return 'reports-off';
  answerWorkers();
  return 'reports-on';
}

/**
 * Starts the error reports inside a worker, with the tag `thread: worker`.
 * Only a worker its page named `reports-on` sends, and nothing before the page
 * confirmed that the switch is still on. It neither waits nor throws.
 *
 * @returns whether it was started
 */
export function startWorkerMonitor(app: MonitoredApp): boolean {
  const { name } = globalThis as { name?: unknown };
  if (!app.prod || name !== ('reports-on' satisfies WorkerReportName)) {
    return false;
  }
  return isStarted(() => {
    const setting = followReportSetting();
    if (setting === undefined) return false;
    const profile = strictSentryOptions(app.app);
    Sentry.init({
      ...monitorOptions(app, profile, setting),
      initialScope: { tags: { app: app.app, thread: 'worker' } },
    });
    return true;
  });
}

/** One error of a worker, as if the page had caught it there. */
function captureForwarded(forwarded: ForwardedError): void {
  const { name, message, stack, isRejection } = forwarded;
  const error = new Error(message);
  error.name = name;
  // Never this function's own stack.
  error.stack = stack ?? `${name}: ${message}`;
  Sentry.captureException(error, {
    captureContext: { tags: { thread: 'worker' } },
    mechanism: {
      handled: false,
      type: isRejection ? 'worker.onunhandledrejection' : 'worker.onerror',
    },
  });
}

/** Tells the SDK the worker's debug ids; the page's own win. */
function addDebugIds(debugIds: Readonly<Record<string, string>>): void {
  const page = globalThis as { _sentryDebugIds?: Record<string, string> };
  page._sentryDebugIds = { ...debugIds, ...page._sentryDebugIds };
}

/**
 * Reports what a worker hands over with `forwardWorkerErrors`
 * (`worker-errors.ts`), once and with its stack, under this page's name.
 * Call it around `new Worker(...)`, before the app adds a handler: the app
 * then sees none of these messages, and its own `error` handler works as
 * before. Without running reports it only keeps the messages from the app.
 *
 * @returns the same worker
 */
export function reportWorkerErrors<W extends Pick<Worker, 'addEventListener'>>(
  worker: W
): W {
  /** Errors reported here whose copy the page has not seen yet. */
  let reported = 0;
  worker.addEventListener('message', (event) => {
    const data = (event as MessageEvent).data as WorkerErrorMessage | null;
    if (data?.workerErrors !== true) return;
    event.stopImmediatePropagation();
    if (!isRunning()) return;
    if (data.debugIds) addDebugIds(data.debugIds);
    captureForwarded(data.error);
    if (!data.error.isRejection) reported += 1;
  });
  worker.addEventListener('error', (event) => {
    // Only a copy of what was reported above is kept from the page. A worker
    // that did not load, or failed before it could forward, still is.
    if (reported === 0) return;
    reported -= 1;
    event.preventDefault();
  });
  return worker;
}
