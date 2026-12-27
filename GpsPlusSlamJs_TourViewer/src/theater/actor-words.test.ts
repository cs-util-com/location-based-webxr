/**
 * Why these tests matter: a person who plays Ada and reads "You are the Ada"
 * takes the page for broken, and "King will stand here" is as wrong.
 */
import { describe, expect, it } from "vitest";
import { called, calledFirst } from "./actor-words";

describe("how somebody is called in a sentence", () => {
  it.each([
    ["King", "the King", "The King"],
    ["Squirrel", "the Squirrel", "The Squirrel"],
    ["Ada", "Ada", "Ada"],
    ["King 2", "King 2", "King 2"],
    ["ada", "ada", "ada"],
    ["theo", "theo", "theo"],
    ["the artist", "the artist", "the artist"],
    ["", "the character", "The character"],
  ])("%s", (name, within, first) => {
    expect(called(name)).toBe(within);
    expect(calledFirst(name)).toBe(first);
  });
});
