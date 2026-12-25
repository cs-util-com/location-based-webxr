/**
 * Why these tests matter: three.js makes a mark white and only warns when it
 * is given a colour that is empty, so a host that misspells one would look for
 * a long time.
 */
import { expect, it } from "vitest";
import { PLAIN, stageColoursOf } from "./stage-colours";

const styled = (set: Readonly<Record<string, string>>) => ({
  getPropertyValue: (name: string) => set[name] ?? "",
});

it("takes each colour that the page sets", () => {
  const colours = stageColoursOf(
    styled({ "--theater-pin": " #123456", "--theater-stage": "rgb(1 2 3)" }),
  );
  expect(colours.pin).toBe("#123456");
  expect(colours.stage).toBe("rgb(1 2 3)");
});

it("is white where the page sets none", () => {
  expect(stageColoursOf(styled({}))).toEqual(PLAIN);
  expect(new Set(Object.values(PLAIN))).toEqual(new Set(["white"]));
});
