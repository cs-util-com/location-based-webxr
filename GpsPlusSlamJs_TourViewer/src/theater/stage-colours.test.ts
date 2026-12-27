/**
 * Why these tests matter: three.js makes a mark white and only warns when it
 * is given a colour that is empty, so a host that misspells one would look for
 * a long time. It does the same with a colour that only the browser
 * understands: the page would have it and the stage would be white.
 */
import { Color } from "three";
import { expect, it } from "vitest";
import { PLAIN, stageColoursOf } from "./stage-colours";

const styled = (set: Readonly<Record<string, string>>) => ({
  getPropertyValue: (name: string) => set[name] ?? "",
});

it("takes each colour that the page sets", () => {
  const colours = stageColoursOf(
    styled({ "--theater-pin": " #123456", "--theater-stage": "rgb(1 2 3)" }),
    () => null,
  );
  expect(colours.pin).toBe("#123456");
  expect(colours.stage).toBe("rgb(1 2 3)");
});

it("gives three.js the colour that the browser makes of it", () => {
  const known: Readonly<Record<string, readonly number[]>> = {
    "rgb(242 151 31)": [242, 151, 31],
    "oklch(70% 0.1 200)": [61, 173, 181],
    "color-mix(in srgb, black, white)": [128, 128, 128],
  };
  for (const [written, [r, g, b]] of Object.entries(known)) {
    const colours = stageColoursOf(
      styled({ "--theater-pin": written }),
      (colour) => known[colour]!,
    );
    const seen = new Color(colours.pin);
    expect(seen.getStyle()).toBe(`rgb(${r},${g},${b})`);
  }
});

it("hands a colour on as it is where nothing can be drawn", () => {
  const colours = stageColoursOf(
    styled({ "--theater-pin": "red" }),
    () => null,
  );
  expect(new Color(colours.pin).getHexString()).toBe("ff0000");
});

it("is white where the page sets none", () => {
  expect(stageColoursOf(styled({}))).toEqual(PLAIN);
  expect(new Set(Object.values(PLAIN))).toEqual(new Set(["white"]));
});
