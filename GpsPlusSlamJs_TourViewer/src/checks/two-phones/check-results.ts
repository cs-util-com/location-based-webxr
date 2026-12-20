/**
 * The results file of `two-phones-check.html`: what it holds, how it
 * survives a reload, and what each part says in plain words.
 *
 * Sidecar: `check-results.ts.md`.
 */

import { datedFileName } from "gps-plus-slam-app-framework/utils/dated-file-name";

import type { DeviceFacts } from "../device-facts";
import {
  isObject,
  loadKept,
  roundNumbers,
  saveKept,
  type Failure,
  type PageStorage,
} from "../step-page";
import { COUNT_TIMES, LOCK_TIMES } from "./check-steps";
import type { ProbeResult } from "./local-network-probe";
import type { CountNumbers } from "./message-count";
import { isPrivateIpv4, type PairingRole } from "./pairing-code";
import type { LinkRecord, LinkState } from "./phone-link";

/** What the person says is true for this phone; `null`: not chosen. */
export interface Setup {
  readonly role: PairingRole | null;
  readonly network: string | null;
  readonly change: string;
}

export type CameraUse = "allowed" | "refused" | "not asked";

/** One press of the first step's button. */
export interface Preparation {
  readonly at: string;
  readonly camera: CameraUse;
  /** Why the page could not be kept for offline use, or `null`. */
  readonly notKept: string | null;
}

export interface CountRun {
  readonly at: string;
  readonly plannedMs: number;
  /** `false` when the other phone began and this one joined. */
  readonly startedHere: boolean;
  /** The page was in the background for a moment, which slows it down. */
  readonly hidden: boolean;
  readonly endedEarly: boolean;
  readonly numbers: CountNumbers;
}

export interface LockRun {
  readonly at: string;
  readonly plannedMs: number;
  readonly hiddenMs: number;
  /** From the unlock to the first message back; `null`: none came. */
  readonly backAfterMs: number | null;
  readonly stateAfter: LinkState;
}

/** One try to connect and all that was measured over that link. */
export interface Round {
  readonly id: string;
  readonly at: string;
  readonly setup: Setup;
  readonly camera: CameraUse;
  readonly link: LinkRecord;
  /** Open link: time to the first message back; `null`: none came. */
  readonly firstBackMs: number | null;
  readonly counts: readonly CountRun[];
  readonly locks: readonly LockRun[];
  readonly probe: ProbeResult | null;
  readonly connectAnswer: string | null;
  readonly probeAnswer: string | null;
}

export interface Results {
  readonly preparations: readonly Preparation[];
  readonly rounds: readonly Round[];
  readonly failures: readonly Failure[];
}

/** It was open at least once. */
export const hasOpened = ({ link }: Round): boolean =>
  link.events.some(({ what }) => what === "channel open");

/** Nobody unlocks a phone to the second, and a late join may miss the start. */
const CLOSE_ENOUGH = 0.8;
const SHORTEST_COUNT_MS = Math.min(...COUNT_TIMES.map(({ ms }) => ms));

/** It ran its whole time, lasted long enough and something came back. */
export const isCounted = ({
  endedEarly,
  plannedMs,
  numbers,
}: CountRun): boolean =>
  !endedEarly &&
  plannedMs >= SHORTEST_COUNT_MS * CLOSE_ENOUGH &&
  numbers.answered > 0;

export const isLongEnough = ({ hiddenMs, plannedMs }: LockRun): boolean =>
  hiddenMs >= plannedMs * CLOSE_ENOUGH;

const seconds = (ms: number): string =>
  `${(ms / 1000).toFixed(ms < 9950 ? 1 : 0)} s`;

export function describeCount(n: CountNumbers): string {
  const { roundTripMs: trip } = n;
  return [
    `${n.sent} sent, ${n.lost} lost (${n.lostPercent.toFixed(1)} %).`,
    trip === null
      ? "Nothing came back."
      : `There and back: ${Math.round(trip.median)} ms, the slowest ${Math.round(trip.max)} ms.`,
    `Longest silence: ${seconds(n.longestSilenceMs)}.`,
  ].join(" ");
}

export const describeLock = (run: LockRun): string =>
  `Hidden for ${seconds(run.hiddenMs)}: ${
    run.backAfterMs === null
      ? "the link did not come back."
      : `the link worked again after ${seconds(run.backAfterMs)}.`
  }`;

const network = (address: string): string =>
  address.split(".").slice(0, 3).join(".");

/** The likeliest cause first, one thing to do per line. */
export function connectAdvice({ link, setup }: Round): string[] {
  const own = link.own.map((c) => c.address);
  const ownLocal = own.filter(isPrivateIpv4);
  const theirLocal = link.theirs.filter(isPrivateIpv4);
  const { theirs } = link;
  const areHidden = (all: readonly string[]): boolean =>
    all.length > 0 && all.every((a) => a.endsWith(".local"));
  const lines: string[] = [];
  if (own.length === 0) {
    lines.push("This phone found no network at all. Is it on the hotspot?");
  }
  if (areHidden(own)) {
    lines.push(
      "Chrome hides this phone's address. Allow the camera for this page and start over.",
    );
  }
  if (areHidden(theirs)) {
    lines.push(
      "Chrome hides the other phone's address. Allow the camera for this page there and start over.",
    );
  }
  // Only a guess: a network may be larger than the first three numbers.
  if (
    ownLocal.length > 0 &&
    theirLocal.length > 0 &&
    !ownLocal.some((a) => theirLocal.some((b) => network(a) === network(b)))
  ) {
    lines.push(
      "The phones are probably on different networks. Join the hotspot again on the other phone.",
    );
  }
  return [
    ...lines,
    "Check that Nearby devices is allowed for Chrome on both phones, then stop Chrome with Force stop on both and start over.",
    setup.role === "offer"
      ? "Still not? Let the other phone show first: change it in step 2 on both phones."
      : "Still not? Let this phone show first: change it in step 2 on both phones.",
  ];
}

const LINK_TEXT: Readonly<Record<LinkState, string>> = {
  new: "Not connected yet.",
  connecting: "Not connected yet.",
  open: "The link is open.",
  broken: "The link is interrupted. It may come back by itself.",
  failed: "The link did not open.",
  closed: "This try was ended.",
};

/** What became of a try to connect, one short sentence per line. */
export function describeRound(round: Round): string[] {
  const { link, firstBackMs, probe } = round;
  const opened = hasOpened(round);
  const { state } = link;
  return [
    state === "failed" && opened
      ? "The link was open and is gone now. Start over on both phones."
      : LINK_TEXT[state],
    ...(opened && firstBackMs !== null
      ? [`The first message was back after ${Math.round(firstBackMs)} ms.`]
      : []),
    ...(link.own.length === 0
      ? []
      : [
          `This phone's addresses: ${[...new Set(link.own.map((c) => c.address))].join(", ")}.`,
        ]),
    ...(link.route === null
      ? []
      : [
          `The messages go from ${link.route.local} to ${link.route.remote} (${link.route.network}).`,
        ]),
    ...(state === "failed" && !opened ? connectAdvice(round) : []),
    ...(probe === null
      ? []
      : [
          `Asked ${probe.address}: ${probe.outcome}, after ${seconds(probe.ms)}.`,
        ]),
  ];
}

/** What the file holds and what is still to do, one line each. */
export function describeFile({ rounds }: Results): string[] {
  const triedAs = (role: PairingRole, words: string): string => {
    const tries = rounds.filter((r) => r.setup.role === role);
    const opened = tries.filter(hasOpened).length;
    return tries.length === 0
      ? `Not tried yet: ${words}. Choose it in step 2 on both phones.`
      : `Tried with ${words}: the link opened ${opened} of ${tries.length} times.`;
  };
  const counts = rounds.flatMap((r) => r.counts).filter(isCounted);
  const locks = rounds.flatMap((r) => r.locks);
  const lockMissing = LOCK_TIMES.filter(
    ({ ms }) => !locks.some((l) => l.plannedMs === ms && isLongEnough(l)),
  ).map(({ label }) => label);
  return [
    triedAs("offer", "this phone showing first"),
    triedAs("answer", "this phone scanning first"),
    counts.length === 0
      ? "Not done yet: counting messages (step 4)."
      : `Message counts done: ${counts.length}.`,
    lockMissing.length === 0
      ? "Screen lock: all three times done."
      : `Screen lock not done yet: ${lockMissing.join(", ")} (step 5).`,
  ];
}

const isPreparation = (v: unknown): v is Preparation =>
  isObject(v) && typeof v["at"] === "string" && typeof v["camera"] === "string";

/** Written by this page, but it may be damaged: then its words throw. */
function isRound(v: unknown): v is Round {
  if (!isObject(v) || typeof v["id"] !== "string") return false;
  const round = v as unknown as Round;
  try {
    const words = [
      ...describeRound(round),
      ...connectAdvice(round),
      ...round.counts.map((c) => describeCount(c.numbers)),
      ...round.locks.map(describeLock),
    ];
    return isObject(round.setup) && words.every((w) => typeof w === "string");
  } catch {
    return false;
  }
}

/** Raise it whenever a result's shape changes: old ones are then dropped. */
const VERSION = 1;
const STORAGE_KEY = `two-phones-check-v${VERSION}`;

/** What the browser kept; nothing when it is unreadable or blocked. */
export function loadResults(storage: PageStorage): Results {
  const kept = loadKept(storage, STORAGE_KEY, "rounds", isRound);
  const { entries } = loadKept(
    storage,
    STORAGE_KEY,
    "preparations",
    isPreparation,
  );
  return {
    preparations: entries,
    rounds: kept.entries,
    failures: kept.failures,
  };
}

/** `false` when the browser refused to keep them beyond this visit. */
export const saveResults = (
  storage: PageStorage,
  { preparations, rounds, failures }: Results,
): boolean =>
  saveKept(storage, STORAGE_KEY, { preparations, rounds, failures });

export function resultsText(
  device: DeviceFacts,
  { preparations, rounds, failures }: Results,
  now: Date,
): string {
  return JSON.stringify(
    {
      format: "two-phones-check",
      version: VERSION,
      writtenAt: now.toISOString(),
      contents:
        "Times, counts, the network addresses of both phones, and this phone's model and browser. No camera picture, no position.",
      device,
      preparations,
      rounds,
      failures,
    },
    roundNumbers,
    2,
  );
}

export const resultsFileName = (now: Date): string =>
  datedFileName("two-phones-check.json", now, "prefix");
