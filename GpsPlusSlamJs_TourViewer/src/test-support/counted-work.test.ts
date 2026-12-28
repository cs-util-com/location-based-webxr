/**
 * Why these tests matter: a counter that sees nothing makes each test that
 * asks for little work green, also when the page stands still.
 */
import { describe, expect, it } from "vitest";
import { charactersRead, lookUps } from "./counted-work";

const TEXT = "a b c d e ";

describe("the counted work", () => {
  it("sees each way in which a text is gone through", () => {
    const ways: readonly (() => unknown)[] = [
      () => TEXT.replace(/x/g, ""),
      () => TEXT.match(/x/g),
      () => /x/.test(TEXT),
      () => TEXT.indexOf("x"),
      () => TEXT.lastIndexOf("x"),
      () => TEXT.includes("x"),
      () => TEXT.slice(0),
      () => TEXT.substring(0),
      () => TEXT.normalize("NFD"),
      () => TEXT.toLowerCase(),
      () => TEXT.trim(),
    ];
    for (const way of ways) {
      expect(charactersRead(way)).toBeGreaterThanOrEqual(TEXT.length);
    }
  });

  it("counts a search only as far as it goes", () => {
    expect(charactersRead(() => TEXT.indexOf("b"))).toBe(3);
    expect(charactersRead(() => TEXT.indexOf("x", 8))).toBe(3);
    expect(charactersRead(() => /x/y.exec(TEXT))).toBe(1);
    // As far as what it found, and from where it began.
    expect(charactersRead(() => /d/.exec(TEXT))).toBe(8);
    const every = /[a-e]/g;
    every.lastIndex = 5;
    expect(charactersRead(() => every.exec(TEXT))).toBe(3);
    expect(charactersRead(() => every.exec(TEXT))).toBe(3);
    expect(charactersRead(() => every.exec(TEXT))).toBe(2);
    expect(charactersRead(() => TEXT.match(/[a-e]/g))).toBe(10 + 6);
  });

  it("counts what is looked up in a map", () => {
    const map = new Map([["a", 1]]);
    expect(lookUps(() => [map.get("a"), map.get("b")])).toBe(2);
  });

  it("leaves everything as it was, also when the code throws", () => {
    const { exec } = RegExp.prototype;
    const fails = (): never => {
      throw new Error("no");
    };
    expect(() => charactersRead(fails)).toThrow("no");
    expect(() => lookUps(fails)).toThrow("no");
    expect(RegExp.prototype.exec).toBe(exec);
    expect(charactersRead(() => {})).toBe(0);
  });
});
