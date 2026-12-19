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
  loadResults,
  resultsFileName,
  resultsText,
  saveResults,
  type Results,
} from "./check-results";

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
    [["192.168.43.1"], ["10.0.0.7"], "different networks"],
    [["192.168.43.1"], ["192.168.43.7"], "Nearby devices"],
  ])("for own %j and theirs %j begins with %j", (own, theirs, words) => {
    const [first] = connectAdvice(roundOf({ state: "failed", own, theirs }));
    expect(first).toContain(words);
  });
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
    const numbers = {
      sent: 10,
      answered: 0,
      lost: 10,
      lostPercent: 100,
      roundTripMs: null,
      longestSilenceMs: 2000,
      received: 0,
      missed: 0,
    };
    expect(describeCount(numbers)).toContain("Nothing came back.");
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
      contents: expect.stringContaining("network addresses"),
      device: { model: "Phone" },
      rounds: [{ setup: { role: "offer" } }],
    });
    expect(resultsFileName(NOW)).toMatch(
      /^\d{4}-\d{2}-\d{2}-\d{4}-two-phones-check\.json$/,
    );
  });
});
