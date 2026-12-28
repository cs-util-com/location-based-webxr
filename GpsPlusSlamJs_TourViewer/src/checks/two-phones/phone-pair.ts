/**
 * Leads one phone through the check: makes the link from codes the person
 * carries across, measures over it and writes every outcome to the store.
 * The page only shows the store and calls these actions.
 *
 * Sidecar: `phone-pair.ts.md`.
 */

import {
  guardRun,
  type RunGuardEnv,
} from "gps-plus-slam-app-framework/utils/run-guard";
import { errorText, failureOf } from "../step-page";
import {
  describeLock,
  hasOpened,
  type CameraUse,
  type Round,
} from "./check-results";
import { COUNT_TIMES } from "./check-steps";
import { createLinkTalk, type LinkTalk } from "./link-talk";
import { probeLocalNetwork } from "./local-network-probe";
import { isPrivateIpv4 } from "./pairing-code";
import { createPhoneLink, type LinkRecord, type PhoneLink } from "./phone-link";
import {
  failureAdded,
  liveRound,
  pairingChanged,
  prepared,
  roundBegun,
  roundReplaced,
  statusChanged,
  stepShown,
  type PageStatus,
  type Pairing,
  type TwoPhonesStore,
} from "./two-phones-store";

export interface PhonePairDeps {
  readonly store: TwoPhonesStore;
  readonly camera: {
    /** `false` when the phone or the person refused it. */
    start(): Promise<boolean>;
    stop(): void;
  };
  /** Looks for codes in the camera picture until one is taken. */
  readonly scan: (
    onText: (text: string) => Promise<boolean>,
    signal: AbortSignal,
  ) => Promise<void>;
  /** Keeps the page for offline use; throws words when it cannot. */
  readonly keepOffline: () => Promise<void>;
  readonly guard: Pick<RunGuardEnv, "doc" | "wakeLock">;
  readonly createLink?: typeof createPhoneLink;
  readonly probe?: typeof probeLocalNetwork;
  readonly now?: () => Date;
}

/** None of them throws: what went wrong is in the status and the file. */
export interface PhonePair {
  /** Asks for the camera and keeps the page. */
  prepare(): Promise<void>;
  /** A new try to connect; an older link ends. */
  begin(): Promise<void>;
  /** The other phone has read this phone's code. */
  scanAnswer(): void;
  /** Takes a code that came as text; `true` when it was the right one. */
  use(text: string): Promise<boolean>;
  count(ms: number): Promise<void>;
  lock(ms: number): Promise<void>;
  probe(): Promise<void>;
  /** Ends what is being measured now. */
  stop(): void;
}

/** One link and what belongs to it. */
interface Live {
  readonly id: string;
  readonly link: PhoneLink;
  readonly talk: LinkTalk;
  readonly guard: { end(): void };
  scanning: AbortController | null;
  /** Codes are read one at a time. */
  using: boolean;
  opened: boolean;
}

/** An open link answers at once, or something is in its way. */
const FIRST_BACK_MS = 5000;
/** A link that was interrupted may need this long to come back. */
const BACK_MS = 40_000;
const PRESS_POWER_MS = 60_000;
const COUNT_DONE = { text: "Done.", state: "done", countDone: true } as const;
const LINK_LOST = { text: "The link was lost.", state: "error" } as const;
const STOPPED = "Stopped. Nothing was kept.";

/** The other phone, or else the hotspot itself, which is mostly `.1`. */
export function probeAddress({ link }: Round): string | null {
  const theirs = link.theirs.find(isPrivateIpv4);
  if (theirs !== undefined) return theirs;
  const own = link.own.map((c) => c.address).find(isPrivateIpv4);
  return own === undefined ? null : own.replace(/\d+$/, "1");
}

/** The other phone says how long to count; not longer than a page offers. */
const LONGEST_COUNT_MS = Math.max(...COUNT_TIMES.map(({ ms }) => ms));

export function createPhonePair(deps: PhonePairDeps): PhonePair {
  const { store, camera } = deps;
  const createLink = deps.createLink ?? createPhoneLink;
  const probeNetwork = deps.probe ?? probeLocalNetwork;
  const now = deps.now ?? (() => new Date());
  // Handles of what runs; everything worth knowing is in the store.
  let live: Live | null = null;
  let measuring: AbortController | null = null;

  const isBusy = (): boolean => store.getState().status.state === "busy";
  const say = (text: string, state: "idle" | "busy" | "done" | "error"): void =>
    void store.dispatch(statusChanged({ text, state }));
  const show = (phase: Pairing["phase"], code: string | null = null): void =>
    void store.dispatch(pairingChanged({ phase, code }));
  const failed = (error: unknown): void => {
    store.dispatch(
      failureAdded(failureOf(store.getState().step, now(), error)),
    );
    say(`It did not work: ${errorText(error)}`, "error");
  };
  const change = (id: string, to: (round: Round) => Partial<Round>): void => {
    const round = store.getState().rounds.find((r) => r.id === id);
    if (round === undefined) return;
    store.dispatch(roundReplaced({ ...round, ...to(round) }));
  };

  /** Does one thing at a time and says what came of it. */
  async function perform(
    text: string,
    work: (signal: AbortSignal) => Promise<string | PageStatus>,
  ): Promise<void> {
    if (isBusy()) return;
    say(text, "busy");
    const mine = new AbortController();
    measuring = mine;
    try {
      const result = await work(mine.signal);
      if (typeof result === "string") say(result, "done");
      else store.dispatch(statusChanged(result));
    } catch (error) {
      failed(error);
    } finally {
      if (measuring === mine) measuring = null;
    }
  }

  function endScan(of: Live): void {
    of.scanning?.abort();
    of.scanning = null;
  }
  function end(): void {
    const old = live;
    live = null;
    if (old === null) return;
    endScan(old);
    camera.stop();
    old.link.close();
    old.guard.end();
  }

  async function opened(mine: Live): Promise<void> {
    mine.opened = true;
    endScan(mine);
    camera.stop();
    show("over");
    say("The link is open.", "done");
    const firstBackMs = await mine.talk.signOfLife(FIRST_BACK_MS);
    change(mine.id, () => ({ firstBackMs }));
    if (
      firstBackMs === null &&
      mine === live &&
      mine.link.record().state === "open" &&
      !isBusy()
    ) {
      say("The link is open, but no message came back.", "error");
    }
  }

  function onLink(mine: Live, link: LinkRecord): void {
    change(mine.id, () => ({ link }));
    if (mine !== live) return;
    if (link.state === "open" && !mine.opened) void opened(mine);
    if (link.state !== "failed") return;
    measuring?.abort();
    endScan(mine);
    camera.stop();
    mine.guard.end();
    if (mine.opened) {
      const { status } = store.getState();
      if (status.state !== "busy" && status.countDone !== true) {
        store.dispatch(statusChanged(LINK_LOST));
      }
    } else {
      show("over");
    }
  }

  function newRound(): Live {
    const { setup } = store.getState();
    const id = crypto.randomUUID();
    // The link may speak before `mine` exists only through its own calls,
    // which all come later.
    const link = createLink({
      onChange: (record) => onLink(mine, record),
      onMessage: (text) => mine.talk.hear(text),
      // The clock on the wall goes on while the phone sleeps.
      now: () => Date.now(),
    });
    const mine: Live = {
      id,
      link,
      talk: createLinkTalk({
        send: (text) => void link.send(text),
        onAsked: (run, ms) => {
          if (mine !== live || isBusy()) return false;
          store.dispatch(stepShown("count"));
          void measure(Math.min(ms, LONGEST_COUNT_MS), run);
          return true;
        },
        now: () => performance.now(),
      }),
      guard: guardRun({ ...deps.guard, log: () => undefined }),
      scanning: null,
      using: false,
      opened: false,
    };
    store.dispatch(
      roundBegun({
        id,
        at: now().toISOString(),
        setup,
        camera: "not asked",
        link: link.record(),
        firstBackMs: null,
        counts: [],
        locks: [],
        probe: null,
        connectAnswer: null,
        probeAnswer: null,
      }),
    );
    return mine;
  }

  async function askCamera(): Promise<CameraUse> {
    if (store.getState().setup.change === "no-camera") return "not asked";
    return (await camera.start()) ? "allowed" : "refused";
  }

  async function take(text: string): Promise<boolean> {
    const mine = live;
    if (mine === null || mine.using) return false;
    if (store.getState().pairing.phase !== "scan") return false;
    mine.using = true;
    try {
      if (liveRound(store.getState())?.setup.role === "offer") {
        await mine.link.accept(text);
        // The link may have opened meanwhile.
        if (store.getState().pairing.phase === "scan") show("waiting");
      } else {
        const code = await mine.link.answer(text);
        if (mine !== live) return true;
        show("show", code);
        // The other phone scans now. This one has its addresses already.
        camera.stop();
      }
      endScan(mine);
      if (!mine.opened) say("", "idle");
      return true;
    } catch (error) {
      if (mine === live) say(errorText(error), "error");
      return false;
    } finally {
      mine.using = false;
    }
  }

  function startScan(mine: Live): void {
    show("scan");
    say("", "idle");
    if (liveRound(store.getState())?.camera !== "allowed") return;
    const scanning = new AbortController();
    mine.scanning = scanning;
    let refused: string | null = null;
    const onText = async (text: string): Promise<boolean> => {
      // The same wrong code stays in the picture for a while.
      if (text === refused) return false;
      const taken = await take(text);
      if (!taken) refused = text;
      return taken;
    };
    deps.scan(onText, scanning.signal).catch(failed);
  }

  async function measure(ms: number, run?: string): Promise<void> {
    const mine = live;
    if (mine === null) return;
    const until = Date.now() + ms;
    await perform("Counting ...", async (signal) => {
      const at = now().toISOString();
      const guard = guardRun({ ...deps.guard, log: () => undefined });
      try {
        const numbers = await mine.talk.count({
          ms,
          ...(run === undefined ? {} : { run }),
          signal,
          onProgress: ({ answered, lost }) => {
            const left = Math.max(0, Math.round((until - Date.now()) / 1000));
            say(
              `Counting: ${left} s left. ${answered} came back, ${lost} not (yet).`,
              "busy",
            );
          },
        });
        change(mine.id, ({ counts }) => ({
          counts: [
            ...counts,
            {
              at,
              plannedMs: ms,
              startedHere: run === undefined,
              hidden: guard.wasHidden(),
              endedEarly: signal.aborted,
              numbers,
            },
          ],
        }));
        if (mine.link.record().state === "failed") return LINK_LOST;
        return signal.aborted ? "Ended early." : COUNT_DONE;
      } finally {
        guard.end();
      }
    });
  }

  /** Resolves with `false` when it did not come to that in time. */
  function screen(
    state: "hidden" | "visible",
    signal: AbortSignal | null,
    withinMs: number | null,
  ): Promise<boolean> {
    const { doc } = deps.guard;
    return new Promise((resolve) => {
      const done = (is: boolean): void => {
        clearTimeout(timer);
        doc.removeEventListener("visibilitychange", look);
        signal?.removeEventListener("abort", aborted);
        resolve(is);
      };
      const look = (): void => {
        if (doc.visibilityState === state) done(true);
      };
      const aborted = (): void => done(false);
      const timer =
        withinMs === null ? undefined : setTimeout(() => done(false), withinMs);
      doc.addEventListener("visibilitychange", look);
      signal?.addEventListener("abort", aborted);
      look();
    });
  }

  return {
    async prepare() {
      await perform("Asking for the camera ...", async () => {
        const allowed = await camera.start();
        camera.stop();
        say("Keeping the page on this phone ...", "busy");
        const notKept = await deps.keepOffline().then(
          () => null,
          (error: unknown) => errorText(error),
        );
        store.dispatch(
          prepared({
            at: now().toISOString(),
            camera: allowed ? "allowed" : "refused",
            notKept,
          }),
        );
        if (notKept !== null) {
          throw new Error(`The page could not be kept. ${notKept}`);
        }
        return allowed
          ? "Ready. This page now opens without internet."
          : "This page now opens without internet, but the camera is not allowed.";
      });
    },

    async begin() {
      if (isBusy()) return;
      end();
      say("", "idle");
      // The choice of now: step 2 may be changed while the camera is asked for.
      const { role } = store.getState().setup;
      let mine: Live | null = null;
      try {
        mine = newRound();
        live = mine;
        // The browser tells a page all its addresses only once it may use
        // the camera, so this comes before the link.
        const use = await askCamera();
        if (mine !== live) return;
        change(mine.id, () => ({ camera: use }));
        if (role === "answer") {
          startScan(mine);
          return;
        }
        const code = await mine.link.invite();
        if (mine === live) show("show", code);
      } catch (error) {
        if (mine !== live) return;
        end();
        show("idle");
        failed(error);
      }
    },

    scanAnswer() {
      if (live !== null && store.getState().pairing.phase === "show") {
        startScan(live);
      }
    },

    use: take,
    count: (ms) => measure(ms),

    async lock(ms) {
      const mine = live;
      if (mine === null) return;
      await perform(
        `Now lock this phone. Unlock it after about ${ms / 1000} seconds.`,
        async (signal) => {
          const at = now().toISOString();
          const isLost = (): boolean => mine.link.record().state === "failed";
          if (!(await screen("hidden", signal, PRESS_POWER_MS))) {
            if (isLost()) throw new Error(LINK_LOST.text);
            if (signal.aborted) return STOPPED;
            throw new Error("The screen was not locked.");
          }
          const hiddenAt = Date.now();
          await screen("visible", null, null);
          const hiddenMs = Date.now() - hiddenAt;
          say("Looking whether the link still works ...", "busy");
          const backAfterMs = isLost()
            ? null
            : await mine.talk.signOfLife(BACK_MS, signal);
          // Stop is no answer of the link, a lost link is one.
          if (backAfterMs === null && signal.aborted && !isLost()) {
            return STOPPED;
          }
          const run = {
            at,
            plannedMs: ms,
            hiddenMs,
            backAfterMs,
            stateAfter: mine.link.record().state,
          };
          change(mine.id, ({ locks }) => ({ locks: [...locks, run] }));
          return describeLock(run);
        },
      );
    },

    async probe() {
      const round = liveRound(store.getState());
      const address = round === undefined ? null : probeAddress(round);
      if (round === undefined || address === null) return;
      await perform("Asking the local network ...", async () => {
        const probe = await probeNetwork(address);
        change(round.id, () => ({ probe, probeAnswer: null }));
        return "Done. Please answer the question below.";
      });
    },

    stop: () => measuring?.abort(),
  };
}

/** The link works now, so that something can be measured over it. */
export const isLinked = (round: Round | undefined): boolean =>
  round !== undefined && hasOpened(round) && round.link.state === "open";
