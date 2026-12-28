/**
 * Why this test matters: the run's actions arrive in any order a person
 * and a trainer can produce - stop while a stretch finishes, a failure while
 * the question is open, late events from a stopped attempt. Whatever the
 * order, a finished first version is only gone after an answered question, the
 * queue must never hold a stretch twice, and at most one stretch trains at a
 * time, a sharper version included. And nothing that happens to a sharper
 * version may change the first one or, but for the person's choice, what the
 * file would hold.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  failCurrent,
  finishCurrent,
  finishSharper,
  judged,
  storeAt,
} from "../test-support/splat-trainer-fixtures.js";
import { isFinished, keptVersion } from "./sharper-version.js";
import {
  currentWindow,
  runFraction,
  secondsLeftInRun,
  secondsLeftInSharpening,
  trainerPageActions as A,
  type TrainerPageState,
  type WindowState,
  windowsInFile,
} from "./trainer-page-slice.js";

const VERDICTS = ["good", "weak", "poor"] as const;

const command = fc.oneof(
  fc.record({ k: fc.constant("finish"), v: fc.constantFrom(...VERDICTS) }),
  fc.record({ k: fc.constant("lateFinish"), w: fc.nat(7), attempt: fc.nat(3) }),
  fc.record({ k: fc.constant("progress"), f: fc.double({ noNaN: false }) }),
  fc.record({ k: fc.constant("stopAsk") }),
  fc.record({ k: fc.constant("stopKeep") }),
  fc.record({ k: fc.constant("stopYes"), w: fc.nat(7) }),
  fc.record({ k: fc.constant("continue") }),
  fc.record({
    k: fc.constant("fail"),
    o: fc.constantFrom("deadline", "gpu-lost", "failed"),
    helps: fc.boolean(),
  }),
  fc.record({ k: fc.constant("againAsk") }),
  fc.record({ k: fc.constant("againNo") }),
  fc.record({ k: fc.constant("againYes") }),
  fc.record({ k: fc.constant("missing") }),
  fc.record({ k: fc.constant("keepPoor") }),
  fc.record({ k: fc.constant("start") }),
  fc.record({ k: fc.constant("otherRecording") }),
  fc.record({ k: fc.constant("save") }),
  fc.record({ k: fc.constant("sharpen") }),
  fc.record({
    k: fc.constant("sharperEnd"),
    o: fc.constantFrom("finished", "deadline", "gpu-lost", "failed"),
    v: fc.constantFrom(...VERDICTS),
    late: fc.boolean(),
  }),
  fc.record({ k: fc.constant("sharperProgress"), f: fc.double() }),
  fc.record({ k: fc.constant("sharperStop") }),
  fc.record({
    k: fc.constant("choose"),
    version: fc.constantFrom("first", "sharper"),
  }),
);

type Command = typeof command extends fc.Arbitrary<infer C> ? C : never;
type Store = ReturnType<typeof storeAt>;

function run(store: Store, c: Command): void {
  const s = store.getState();
  const cur = currentWindow(s);
  switch (c.k) {
    case "finish":
      // With numbers, so that a poor walk may have a piece that is not.
      if (cur !== undefined) finishCurrent(store, c.v);
      return;
    case "fail":
      if (cur === undefined) return;
      failCurrent(store, {
        outcome: c.o,
        judgement: c.helps
          ? judged("poor")
          : { ...judged("poor"), retryHelps: false },
      });
      return;
    case "lateFinish":
      store.dispatch(
        A.windowFinished({
          id: `w${c.w}`,
          attempt: c.attempt,
          outcome: "finished",
          metrics: null,
          judgement: judged("good"),
          trainingS: 10,
        }),
      );
      return;
    case "progress":
      if (cur === undefined) return;
      store.dispatch(
        A.progressed({
          id: cur.id,
          attempt: cur.attempt,
          fraction: c.f,
          secondsLeft: c.f,
          previewEveryS: null,
          stage: "training",
        }),
      );
      return;
    case "stopAsk":
      store.dispatch(A.stopAsked());
      return;
    case "stopKeep":
      store.dispatch(A.stopDismissed());
      return;
    case "stopYes":
      store.dispatch(A.stopConfirmed({ id: `w${c.w}` }));
      return;
    case "continue":
      store.dispatch(A.continued());
      return;
    case "againAsk":
      store.dispatch(A.trainAgainAsked());
      return;
    case "againNo":
      store.dispatch(A.trainAgainDismissed());
      return;
    case "againYes":
      store.dispatch(A.trainAgainConfirmed());
      return;
    case "missing":
      store.dispatch(A.missingAsked());
      return;
    case "keepPoor":
      store.dispatch(A.poorKept());
      return;
    case "start":
      store.dispatch(A.trainingStarted());
      return;
    case "otherRecording":
      store.dispatch(A.anotherRecordingChosen());
      return;
    case "save":
      store.dispatch(A.saveStarted());
      store.dispatch(A.saveSucceeded({}));
      return;
    case "sharpen":
      store.dispatch(A.sharperAsked());
      return;
    case "sharperEnd":
      finishSharper(store, {
        outcome: c.o,
        judgement: judged(c.v),
        ...(c.late ? { run: s.sharpen.run - 1 } : {}),
      });
      return;
    case "sharperProgress":
      store.dispatch(
        A.sharperProgressed({
          id: s.sharpen.current ?? "w0",
          run: s.sharpen.run,
          fraction: c.f,
          secondsLeft: c.f,
          stage: "training",
        }),
      );
      return;
    case "sharperStop":
      store.dispatch(A.sharperStopped());
      return;
    case "choose":
      store.dispatch(A.versionChosen({ version: c.version }));
      return;
  }
}

function checkInvariants(s: TrainerPageState): void {
  // The bar shows this as minutes: never NaN or Infinity.
  const left = secondsLeftInRun(s);
  expect(left === null || Number.isFinite(left)).toBe(true);
  const far = runFraction(s);
  expect(far >= 0 && far <= 1).toBe(true);
  expect(new Set(s.queue).size).toBe(s.queue.length);
  if (s.current !== null) expect(s.queue).not.toContain(s.current);
  const training = s.windows.filter((w) => w.status === "training");
  expect(training.length).toBeLessThanOrEqual(1);
  expect(training[0]?.id ?? null).toBe(s.current);
  for (const id of s.queue) {
    expect(s.windows.find((w) => w.id === id)?.status).not.toBe("done");
  }
  if (s.phase === "done") {
    expect(s.current).toBeNull();
    expect(s.queue).toEqual([]);
  }
  for (const w of s.windows) {
    expect(w.progress).toBeGreaterThanOrEqual(0);
    expect(w.progress).toBeLessThanOrEqual(1);
    if (w.decision !== null) expect(w.judgement?.verdict).toBe("poor");
    expect(w.timeScale).toBeGreaterThanOrEqual(1);
  }
  checkSharper(s);
  // Every stretch is accounted for exactly once: finished, training,
  // queued, or (only before the run reaches it) waiting in the queue.
  // One choice stands for the whole walk.
  const choices = s.windows.flatMap((w) =>
    w.sharper?.status === "ready" ? [w.sharper.choice] : [],
  );
  expect(new Set(choices).size).toBeLessThanOrEqual(1);
  if (s.phase === "training" || s.phase === "stopped") {
    for (const w of s.windows) {
      const placed =
        w.status === "done" || w.id === s.current || s.queue.includes(w.id);
      expect(placed || s.held).toBe(true);
    }
  }
}

function checkSharper(s: TrainerPageState): void {
  const left = secondsLeftInSharpening(s);
  expect(left === null || Number.isFinite(left)).toBe(true);
  const { current, queue } = s.sharpen;
  if (current !== null) expect(s.current).toBeNull();
  else expect(queue).toEqual([]);
  expect(new Set(queue).size).toBe(queue.length);
  for (const w of s.windows) {
    const at = w.sharper?.status;
    expect(at === "training").toBe(w.id === current);
    expect(at === "queued").toBe(queue.includes(w.id));
    if (w.sharper === null) continue;
    expect(isFinished(w)).toBe(true);
    if (at !== "ready") expect(w.sharper.choice).toBeNull();
  }
}

/** All a state holds of the first versions. */
const firsts = (s: TrainerPageState) =>
  s.windows.map((w) => ({ ...w, sharper: null }));

/** What the file would hold: which stretch in which version. */
const inFile = (s: TrainerPageState) =>
  windowsInFile(s).map((w) => [w.id, keptVersion(w)]);

const OF_SHARPER: readonly Command["k"][] = [
  "sharpen",
  "sharperEnd",
  "sharperProgress",
  "sharperStop",
  "choose",
];

describe("the run's invariants under any order of actions (property)", () => {
  it("holds them, and lets go of a finished first version only after an answered question", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 8 }),
        fc.array(command, { maxLength: 80, size: "max" }),
        (n, commands) => {
          const store = storeAt(n);
          store.dispatch(A.trainingStarted());
          checkInvariants(store.getState());
          for (const c of commands) {
            const before = store.getState();
            run(store, c);
            const after = store.getState();
            // An action that changed nothing left the state that was checked.
            if (after === before) continue;
            // Gone, trained again or of another recording: only by a yes to
            // the question that was open.
            const kept = (w: WindowState) => ({
              metrics: w.metrics,
              judgement: w.judgement,
              done: isFinished(w),
            });
            const answered = before.askAgain && c.k === "againYes";
            for (const w of before.windows.filter(isFinished)) {
              const now = after.windows.find((x) => x.id === w.id);
              if (answered && w.judgement?.verdict === "poor") continue;
              expect(now && kept(now)).toEqual(kept(w));
            }
            if (after.phase === "start") return;
            const ofSharper = OF_SHARPER.includes(c.k);
            const same = ofSharper ? before : after;
            expect(firsts(after)).toEqual(firsts(same));
            const sameFile = ofSharper && c.k !== "choose" ? before : after;
            expect(inFile(after)).toEqual(inFile(sameFile));
            checkInvariants(after);
          }
        },
      ),
    );
  });
});
