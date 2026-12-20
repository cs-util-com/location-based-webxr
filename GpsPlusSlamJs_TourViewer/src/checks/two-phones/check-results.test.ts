/**
 * Why these tests matter: the person stands outdoors with two phones and no
 * internet, so the advice after a failed try has to name the likeliest
 * cause; and a damaged store must not stop the page from opening.
 */
import { describe, expect, it } from "vitest";

import { pageMemory, roundOf } from "../../test-support/two-phones-results";
import {
  connectAdvice,
  describeCount,
  describeFile,
  describeRound,
  isCounted,
  isLongEnough,
  loadResults,
  resultsFileName,
  resultsText,
  saveResults,
  type CountRun,
  type LockRun,
  type Results,
} from "./check-results";
import type { CountNumbers } from "./message-count";

const NOW = new Date("2026-12-19T12:00:00Z");
const of = (rounds: Results["rounds"]): Results => ({
  preparations: [],
  rounds,
  failures: [],
});

describe("connectAdvice", () => {
  it.each([
    [[], [], "no network at all"],
    [["0f1e2d3c.local"], ["192.168.43.7"], "Allow the camera"],
    [["192.168.43.1"], ["10.0.0.7"], "probably on different networks"],
    [["192.168.43.1"], ["0f1e2d3c.local"], "the other phone's address"],
    [["192.168.43.1"], ["192.168.43.7"], "Nearby devices"],
  ])("for own %j and theirs %j begins with %j", (own, theirs, words) => {
    const [first] = connectAdvice(roundOf({ state: "failed", own, theirs }));
    expect(first).toContain(words);
  });
});

const numbers: CountNumbers = {
  sent: 10,
  answered: 9,
  lost: 1,
  lostPercent: 10,
  roundTripMs: { min: 1, median: 2, p95: 3, max: 4 },
  longestSilenceMs: 300,
  received: 9,
  missed: 1,
};
const countOf = (part: Partial<CountRun> = {}): CountRun => ({
  at: NOW.toISOString(),
  plannedMs: 30_000,
  startedHere: true,
  hidden: false,
  endedEarly: false,
  numbers,
  ...part,
});
const lockOf = (plannedMs: number, hiddenMs: number): LockRun => ({
  at: NOW.toISOString(),
  plannedMs,
  hiddenMs,
  backAfterMs: 100,
  stateAfter: "open",
});

describe("describeRound", () => {
  it("tells a link that never opened from one that was lost", () => {
    expect(describeRound(roundOf({ state: "failed" }))[0]).toBe(
      "The link did not open.",
    );
    const lost = describeRound(roundOf({ state: "failed", opened: true }));
    expect(lost[0]).toContain("was open and is gone");
    expect(lost.join()).not.toContain("Nearby devices");
  });
});

describe("describeCount", () => {
  it("says that nothing came back instead of a time", () => {
    const none = { ...numbers, answered: 0, roundTripMs: null };
    expect(describeCount(none)).toContain("Nothing came back.");
  });
});

describe("describeFile", () => {
  it("lists what was done and what is missing", () => {
    const lines = describeFile(
      of([roundOf({ state: "failed" }), roundOf({ opened: true })]),
    );
    expect(lines[0]).toContain("opened 1 of 2 times");
    expect(lines[1]).toContain("Not tried yet: this phone scanning first");
    expect(lines[3]).toContain("10 seconds, 30 seconds, 60 seconds");
  });
});

// Why these tests matter: a step that is marked done is not repeated, and
// the numbers it was for are then missing from the file.
describe("what counts as done", () => {
  it.each([
    ["whole", countOf(), true],
    // Stop was pressed, or the link was lost halfway.
    ["ended early", countOf({ endedEarly: true }), false],
    [
      "without an answer",
      countOf({ numbers: { ...numbers, answered: 0, roundTripMs: null } }),
      false,
    ],
    // A late join right before the other phone finishes sends only a few
    // messages and must not tick the step off; 80 % of 30 s is enough.
    [
      "joined only at the end",
      countOf({ startedHere: false, plannedMs: 400 }),
      false,
    ],
    [
      "joined for most of the shortest time",
      countOf({ startedHere: false, plannedMs: 24_000 }),
      true,
    ],
  ])("a count that is %s", (_name, count, done) => {
    expect(isCounted(count)).toBe(done);
    const lines = describeFile(of([{ ...roundOf({}), counts: [count] }]));
    expect(lines[2]).toBe(
      done
        ? "Message counts done: 1."
        : "Not done yet: counting messages (step 4).",
    );
  });

  // Why this test matters: nobody unlocks to the second, but a short look
  // says nothing about the planned time.
  it("a lock that lasted about as long as planned", () => {
    expect(isLongEnough(lockOf(10_000, 8000))).toBe(true);
    expect(isLongEnough(lockOf(10_000, 1000))).toBe(false);
  });

  // A long lock says nothing about a short one, where the phone may not
  // have begun to save power.
  it("asks for each lock time on its own", () => {
    const locks = [lockOf(60_000, 61_000), lockOf(30_000, 9000)];
    expect(describeFile(of([{ ...roundOf({}), locks }]))[3]).toContain(
      "not done yet: 10 seconds, 30 seconds (step 5)",
    );
  });
});

describe("the kept results", () => {
  it("come back as they were, without a damaged round", () => {
    const storage = pageMemory();
    const good = roundOf({ opened: true });
    const damaged = { ...good, link: null } as unknown as typeof good;
    const preparations = [
      { at: NOW.toISOString(), camera: "allowed" as const, notKept: null },
    ];
    expect(saveResults(storage, { ...of([good, damaged]), preparations })).toBe(
      true,
    );
    expect(loadResults(storage)).toEqual({ ...of([good]), preparations });
  });

  it("go into a dated file that says what it holds", () => {
    const text = resultsText({ model: "Phone" }, of([roundOf({})]), NOW);
    expect(JSON.parse(text)).toMatchObject({
      format: "two-phones-check",
      contents: expect.stringMatching(/network addresses.*model and browser/),
      device: { model: "Phone" },
      rounds: [{ setup: { role: "offer" } }],
    });
    expect(resultsFileName(NOW)).toMatch(
      /^\d{4}-\d{2}-\d{2}-\d{4}-two-phones-check\.json$/,
    );
  });
});
