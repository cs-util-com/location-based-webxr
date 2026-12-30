/**
 * A walk handed from the splat trainer page to the viewer in another tab:
 * the viewer asks on a channel only this site's pages hear, and the trainer
 * page answers with the manifest and the stretches as Blobs. A Blob sent to
 * another tab is the same bytes, not a copy, so nothing is packed and
 * nothing is in memory twice.
 *
 * @see hand-over.ts.md
 */

import type { SplatParts } from "../splat-view/read-splat-package.js";

const CHANNEL = "splat-viewer.hand-over";
/** How long the viewer waits for an answer, and how often it asks, ms. */
const WAIT_MS = 10_000;
const ASK_EVERY_MS = 2000;

/** Which of a stretch's two versions to show. */
export type AskedVersion = "first" | "sharper";

/** What the viewer asks for: the walk of this page, and the stretch it is
 *  opened at, null for all of the walk as it would be saved. */
export interface HandOverAsk {
  readonly from: string;
  readonly stretch: number | null;
  /** The version of that stretch; absent, the one that would be saved. */
  readonly version?: AskedVersion;
}

interface Question extends HandOverAsk {
  readonly kind: "ask";
  readonly nonce: string;
}
interface Answer {
  readonly kind: "answer";
  readonly nonce: string;
  readonly parts: SplatParts;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null;

export const isAskedVersion = (v: unknown): v is AskedVersion =>
  v === "first" || v === "sharper";

const isQuestion = (v: unknown): v is Question =>
  isObject(v) &&
  v.kind === "ask" &&
  typeof v.nonce === "string" &&
  typeof v.from === "string" &&
  (v.stretch === null || Number.isInteger(v.stretch)) &&
  (v.version === undefined || isAskedVersion(v.version));

/** The manifest is checked where it is opened. */
const isAnswer = (v: unknown): v is Answer =>
  isObject(v) &&
  v.kind === "answer" &&
  typeof v.nonce === "string" &&
  isObject(v.parts) &&
  v.parts.splats instanceof Map &&
  [...v.parts.splats].every(
    ([number, ply]) => Number.isInteger(number) && ply instanceof Blob,
  );

/** Whether two tabs can hand over a walk here: a few browsers lack the
 *  channel, and the other functions then do nothing. */
export const canHandOver = (): boolean =>
  typeof BroadcastChannel !== "undefined";

/** A name for one opened page, for the link to its walk. */
export const pageName = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

/** The address of the viewer for a walk of the page `from`, as seen from the
 *  older trainer page (`/splat/old/`). */
export const viewerLink = ({ from, stretch, version }: HandOverAsk): string =>
  `../view/?from=${from}${stretch === null ? "" : `&stretch=${String(stretch)}`}${version === undefined ? "" : `&version=${version}`}`;

/** The links the page `from` offers to its walk, by stretch; none where two tabs
 *  cannot hand it over. */
export const viewerLinks = (
  from: string,
): ((stretch: number | null, version?: AskedVersion) => string) | undefined =>
  canHandOver()
    ? (stretch, version) =>
        viewerLink({
          from,
          stretch,
          ...(version === undefined ? {} : { version }),
        })
    : undefined;

/** Answers viewers that ask for the walk of the page `from`, until the
 *  result is called. `parts` gives null when there is nothing to show. */
export function offerWalk(
  from: string,
  parts: (
    stretch: number | null,
    version: AskedVersion | undefined,
  ) => SplatParts | null,
): () => void {
  if (!canHandOver()) return () => {};
  const channel = new BroadcastChannel(CHANNEL);
  channel.addEventListener("message", ({ data }: MessageEvent<unknown>) => {
    if (!isQuestion(data) || data.from !== from) return;
    const found = parts(data.stretch, data.version);
    if (found === null) return;
    const answer: Answer = {
      kind: "answer",
      nonce: data.nonce,
      parts: { manifest: found.manifest, splats: new Map(found.splats) },
    };
    channel.postMessage(answer);
  });
  return () => channel.close();
}

/** The walk another page has, or null when none answers in time. */
export function askForWalk(
  ask: HandOverAsk,
  waitMs = WAIT_MS,
): Promise<SplatParts | null> {
  if (!canHandOver()) return Promise.resolve(null);
  return new Promise((resolve) => {
    const channel = new BroadcastChannel(CHANNEL);
    const question: Question = { ...ask, kind: "ask", nonce: pageName() };
    const post = (): void => channel.postMessage(question);
    const end = (parts: SplatParts | null): void => {
      clearInterval(again);
      clearTimeout(late);
      channel.close();
      resolve(parts);
    };
    // Again, because a page that sleeps in the background hears nothing.
    const again = setInterval(post, ASK_EVERY_MS);
    const late = setTimeout(() => end(null), waitMs);
    channel.addEventListener("message", ({ data }: MessageEvent<unknown>) => {
      if (isAnswer(data) && data.nonce === question.nonce) end(data.parts);
    });
    post();
  });
}
