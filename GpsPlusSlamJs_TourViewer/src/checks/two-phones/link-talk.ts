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
  /** The other phone began to count under a name that is new here. */
  readonly onAsked: (run: string, ms: number) => void;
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
  let counting: { run: string; count: MessageCount } | null = null;
  let lastLife: { run: string; at: number } | null = null;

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
        lastLife = { run, at: now() };
        if (counting?.run === run) counting.count.echoed(n, now());
        return;
      }
      say({ ...message, k: "echo" });
      if (k === "hi") return;
      if (!knownRuns.has(run)) {
        knownRuns.add(run);
        onAsked(run, ms);
      }
      if (counting?.run === run) {
        counting.count.received(run, n, Math.floor(ms / INTERVAL_MS), now());
      }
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
      await sleep(LATE_MS);
      counting = null;
      return count.result(end);
    },

    async signOfLife(withinMs, signal) {
      const start = now();
      const run = newRun();
      const isOver = (): boolean =>
        signal?.aborted === true || now() - start >= withinMs;
      for (let n = 0; !isOver(); n += 1) {
        say({ k: "hi", run, n, ms: 0 });
        await sleep(INTERVAL_MS);
        if (lastLife?.run === run) return lastLife.at - start;
      }
      return null;
    },
  };
}
