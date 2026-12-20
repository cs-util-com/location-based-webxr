/**
 * What the two phones say over an open link: numbered messages that the
 * other side sends back. Any text channel will do; it knows nothing about
 * how the link was made.
 *
 * Sidecar: `link-talk.ts.md`.
 */

import { sleep } from "../../sleep";
import {
  createMessageCount,
  type CountNumbers,
  type MessageCount,
} from "./message-count";

/** About what a shared game would send per player. */
const MESSAGE_BYTES = 200;
const INTERVAL_MS = 200;
const PER_PROGRESS = 5;
/** After the last message: time for late echoes. */
const LATE_MS = 3000;

/** `hi` asks only for its echo; `ping` also asks the other side to count. */
interface Message {
  readonly k: "hi" | "ping" | "echo";
  readonly run: string;
  readonly n: number;
  /** How long the sender counts. */
  readonly ms: number;
}

function messageOf(text: string): Message | null {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof v !== "object" || v === null) return null;
  const { k, run, n, ms } = v as Record<string, unknown>;
  return (k === "hi" || k === "ping" || k === "echo") &&
    typeof run === "string" &&
    typeof n === "number" &&
    typeof ms === "number"
    ? { k, run, n, ms }
    : null;
}

export interface LinkTalkDeps {
  readonly send: (text: string) => void;
  /**
   * The other phone counts under a name that is new here, for `ms` more.
   * `false`: this phone is busy; it is asked again with the next message.
   */
  readonly onAsked: (run: string, ms: number) => boolean;
  readonly now: () => number;
}

export interface LinkTalk {
  /** Takes every message that arrives. */
  hear(text: string): void;
  count(options: {
    readonly ms: number;
    /** The other phone's run to join; without it a new one begins. */
    readonly run?: string;
    readonly onProgress?: (numbers: CountNumbers) => void;
    /** Ends it early; the numbers so far count. */
    readonly signal?: AbortSignal;
  }): Promise<CountNumbers>;
  /** Time until any echo came back, ms; `null` when none came in time. */
  signOfLife(withinMs: number, signal?: AbortSignal): Promise<number | null>;
}

export function createLinkTalk({ send, onAsked, now }: LinkTalkDeps): LinkTalk {
  const knownRuns = new Set<string>();
  /** How many messages of a run went by while this phone was busy. */
  const skipped = new Map<string, number>();
  let counting: { run: string; count: MessageCount } | null = null;
  /** When the first echo came back, per sign of life waited for. */
  const signs = new Map<string, number | null>();

  const say = ({ k, run, n, ms }: Message): void => {
    const bare = JSON.stringify({ k, run, n, ms, pad: "" }).length;
    const pad = "x".repeat(Math.max(0, MESSAGE_BYTES - bare));
    send(JSON.stringify({ k, run, n, ms, pad }));
  };
  const newRun = (): string => {
    const run = crypto.randomUUID().slice(0, 8);
    knownRuns.add(run);
    return run;
  };

  return {
    hear(text) {
      const message = messageOf(text);
      if (message === null) return;
      const { k, run, n, ms } = message;
      if (k === "echo") {
        if (signs.get(run) === null) signs.set(run, now());
        if (counting?.run === run) counting.count.echoed(n, now());
        return;
      }
      say({ ...message, k: "echo" });
      if (k === "hi") return;
      if (!knownRuns.has(run)) {
        if (!onAsked(run, ms - n * INTERVAL_MS)) {
          skipped.set(run, n + 1);
          return;
        }
        knownRuns.add(run);
      }
      if (counting?.run !== run) return;
      const before = skipped.get(run) ?? 0;
      if (n < before) return;
      const planned = Math.floor(ms / INTERVAL_MS) - before;
      counting.count.received(run, n - before, planned, now());
    },

    async count({ ms, run = newRun(), onProgress, signal }) {
      const start = now();
      const count = createMessageCount(INTERVAL_MS, start);
      counting = { run, count };
      const total = Math.floor(ms / INTERVAL_MS);
      for (let i = 0; i < total && signal?.aborted !== true; i += 1) {
        say({ k: "ping", run, n: count.sending(now()), ms });
        if ((i + 1) % PER_PROGRESS === 0) onProgress?.(count.result(now()));
        // Against the clock: a late timer does not make the next one later.
        await sleep(Math.max(0, start + (i + 1) * INTERVAL_MS - now()));
      }
      const end = now();
      // The wait for late echoes is no silence of the link.
      const { longestSilenceMs } = count.result(end);
      await sleep(LATE_MS);
      counting = null;
      return { ...count.result(end), longestSilenceMs };
    },

    async signOfLife(withinMs, signal) {
      const start = now();
      const run = newRun();
      const isOver = (): boolean =>
        signal?.aborted === true || now() - start >= withinMs;
      signs.set(run, null);
      let at: number | null = null;
      for (let n = 0; at === null && !isOver(); n += 1) {
        say({ k: "hi", run, n, ms: 0 });
        await sleep(INTERVAL_MS);
        at = signs.get(run) ?? null;
      }
      signs.delete(run);
      return at === null || at - start > withinMs ? null : at - start;
    },
  };
}
