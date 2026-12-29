/**
 * Why these tests matter: a person tells two who play apart by their names
 * alone, in every button and sentence of the page.
 */
import { describe, expect, it } from "vitest";
import { cleanActorName, cleanName } from "../theater-document";
import { freeName, namedLike } from "./actor-names";

describe("the names of those who play", () => {
  it.each([
    ["Ada", "ada", true],
    ["Zo\u00eb", "ZOE\u0308", true],
    ["Ada", "\uff21da", true],
    ["Ada", "A\u200bda", true],
    ["Ada", "Ada 2", false],
  ])("%s and %s", (a, b, isOne) => {
    expect(namedLike(a, b)).toBe(isOne);
  });

  it("get the first number that is free", () => {
    expect(freeName("Ada", ["Bob"])).toBe("Ada");
    expect(freeName("Ada", ["ada", "ADA 2", "Ada 4"])).toBe("Ada 3");
  });

  it("stay as short as a name can be", () => {
    const long = "a".repeat(40);
    const free = freeName(long, [long]);
    expect(free).toBe(`${"a".repeat(36)} 2`);
    expect(cleanName(free)).toBe(free);
  });

  // Why this test matters: half of a letter is shown as a box, and is lost when
  // the play is stored, so that the name would be another one afterwards.
  it("are never cut in the middle of a letter", () => {
    const long = `${"a".repeat(35)}\u{1f600}`;
    const free = freeName(`${long}bcd`, [`${long}bcd`]);
    expect(free).toBe(`${long} 2`);
    expect(cleanName(free)).toBe(free);
  });

  // Why this test matters: in the text of a play the colon ends a name, so the
  // words of "K: K" would be said by "K".
  it("have no colon", () => {
    expect(cleanActorName("K: K")).toBe("K K");
    expect(cleanActorName("K\uff1a \ufe55K\ufe13")).toBe("K K");
    expect(cleanActorName(" : ")).toBeNull();
  });

  it("have one space before the number", () => {
    const long = `${"a".repeat(35)} bcd`;
    const free = freeName(long, [long]);
    expect(free).toBe(`${"a".repeat(35)} 2`);
    expect(cleanName(free)).toBe(free);
  });
});
