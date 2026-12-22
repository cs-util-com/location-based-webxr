/**
 * How a failed refresh, city build or other load is written to the log: with
 * what it was built from and where in the code, never with the user's place.
 *
 * @see failure-log.ts.md
 */

import { createLogger } from "gps-plus-slam-app-framework/utils/logger";

import {
  failedBuildOf,
  MeshBuildError,
  type CityBuildFailure,
  type MeshBuildChoices,
} from "./worker/protocol.js";

const log = createLogger("OsmRefresh");

/**
 * Logs a failed refresh with its stack, and hands a failed city build's
 * choices to `onBuildFailed`. The log is tagged with the build's choices and
 * nothing else: never a cell or a position, which would put where the user
 * is into the log buffer. For the same reason every failure is logged
 * WITHOUT its message (a data error can name its cell; a failed build's is
 * on screen already): its name and stack frames.
 */
export function reportFailedBuild(
  error: unknown,
  onBuildFailed?: (failed: MeshBuildChoices) => void,
): void {
  const failedBuild = failedBuildOf(error);
  if (failedBuild === undefined) {
    log.error("The refresh failed", withoutMessage(error));
    return;
  }
  log.error("The city build failed", { failedBuild }, withoutMessage(error));
  onBuildFailed?.(failedBuild);
}

/**
 * Reports a load that failed with nothing else to say why: `notify` gets the
 * line for the page, message included, and the log gets the error without it.
 */
export function reportFailure(
  what: string,
  error: unknown,
  notify: (message: string) => void,
): void {
  log.error(`${what} failed`, withoutMessage(error));
  const reason = error instanceof Error ? error.message : String(error);
  notify(`${what} failed: ${reason}`);
}

/**
 * An error's name and stack frames, its message left out. V8 opens a stack
 * with the message (which can run over several lines) and prefixes every
 * frame with "    at ", so there only those lines are kept; Firefox and
 * Safari list bare `fn@url:line:col` frames without the message, so there
 * every line is, except any that is the message after all: a V8 stack with
 * no frames still opens with "Name: message". That name need not be this
 * error's own (a failed build carries the worker's stack, whose error may be
 * a `TypeError`, or a custom name with spaces or brackets), so any line
 * with a ": " (or a closing ":") before its first `@` is dropped; a frame
 * never has one, as its name is followed by `@` and the colons come after.
 */
function withoutMessage(error: unknown): string {
  if (!(error instanceof Error)) return typeof error;
  const lines = (error.stack ?? "")
    .split("\n")
    .filter((line) => line.trim() !== "");
  const v8 = lines.filter((line) => /^\s+at /.test(line));
  if (v8.length > 0) return [error.name, ...v8].join("\n");
  const message = new Set(error.message.split("\n").map((line) => line.trim()));
  const frames = lines.filter(
    (line) => !/^[^@]*:(\s|$)/.test(line) && !message.has(line.trim()),
  );
  return [error.name, ...frames].join("\n");
}

/** The error of a failed build as the page throws one, its stack the worker's. */
export function failedBuildError(failed: CityBuildFailure): MeshBuildError {
  const error = new MeshBuildError(failed.message, failed.failedBuild);
  if (failed.stack !== undefined) error.stack = failed.stack;
  return error;
}
