/**
 * Hands the errors of a Web Worker to its page, which reports them. The page
 * alone sees an uncaught error of a worker without its stack, and a rejection
 * not at all.
 *
 * For a worker that does not report by itself. It carries no error service;
 * the page's side is `reportWorkerErrors` in `app-monitor.ts`.
 *
 * @see worker-errors.ts.md
 */

/** An error as plain text: not every value a worker throws can be posted. */
export interface ForwardedError {
  readonly name: string;
  readonly message: string;
  readonly stack?: string;
  /** Whether nobody handled a promise; else an uncaught error. */
  readonly isRejection: boolean;
}

/** What the worker posts among the app's own messages. */
export interface WorkerErrorMessage {
  /** The mark by which the page tells it from the app's messages. */
  readonly workerErrors: true;
  /** By which the error service finds the source maps: stack to id. */
  readonly debugIds?: Readonly<Record<string, string>>;
  readonly error: ForwardedError;
}

function plainError(value: unknown, isRejection: boolean): ForwardedError {
  if (value instanceof Error) {
    const { name, message, stack } = value;
    return { name, message, isRejection, ...(stack ? { stack } : {}) };
  }
  // The content of an object is data nobody chose to report.
  const isPlain =
    value === undefined ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean';
  return {
    name: isRejection ? 'UnhandledRejection' : 'Error',
    message: isPlain ? String(value) : 'a value that is no error',
    isRejection,
  };
}

/**
 * Call it once, first in the worker's file after the imports. From then on
 * its uncaught errors and unhandled rejections reach the page with their
 * stack. The page has to wrap the worker in `reportWorkerErrors`, else the
 * app's own message handler gets these messages. It never throws.
 */
export function forwardWorkerErrors(): void {
  const scope = globalThis as unknown as {
    readonly document?: unknown;
    readonly _sentryDebugIds?: Record<string, string>;
    postMessage?: (message: WorkerErrorMessage) => void;
  };
  // Only a worker has somebody to tell; a test may import the file.
  if (scope.document !== undefined || scope.postMessage === undefined) return;
  const tell = (error: ForwardedError): void => {
    scope.postMessage?.({
      workerErrors: true,
      ...(scope._sentryDebugIds ? { debugIds: scope._sentryDebugIds } : {}),
      error,
    });
  };
  globalThis.addEventListener('error', ({ error, message }) => {
    tell(plainError(error ?? message, false));
  });
  globalThis.addEventListener('unhandledrejection', ({ reason }) => {
    tell(plainError(reason, true));
  });
}
