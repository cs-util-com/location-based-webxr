import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

import {
  AR_COLOUR_SCHEME,
  colourSchemeOf,
  DEFAULT_COLOUR_SCHEME,
} from "./colour-schemes.js";
import {
  lightDefaultsFor,
  parseLightLink,
  serializeLightSettings,
} from "./light-settings.js";
import {
  isLookChoice,
  LOOK_CHOICES,
  lookBuildOf,
  lookLinkValue,
  parseLookWeights,
  resolveLook,
  resolveLookChoice,
  TIME_OF_DAY,
  TIME_OF_DAY_LOOKS,
  type LookChoice,
} from "./look-choice.js";
import {
  createDemoStore,
  colourSchemeChanged,
  selectColourScheme,
} from "./osm-store.js";
import { schemeQuery } from "./url-state.js";

describe("the look choice", () => {
  // WHY: the blend is one more value of the same choice; a link must be
  // able to name it and round-trip, and nothing else may reach the build.
  it("accepts the schemes and the blend from a link, nothing else", () => {
    const warn = vi.fn();
    expect(resolveLookChoice("timeofday", warn)).toBe(TIME_OF_DAY);
    expect(resolveLookChoice("golden", warn)).toBe("golden");
    expect(resolveLookChoice(null, warn)).toBe(DEFAULT_COLOUR_SCHEME);
    expect(warn).not.toHaveBeenCalled();
    expect(resolveLookChoice("sunset", warn)).toBe(DEFAULT_COLOUR_SCHEME);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(lookLinkValue(TIME_OF_DAY)).toBe("timeofday");
    expect(lookLinkValue(DEFAULT_COLOUR_SCHEME)).toBeNull();
    expect(isLookChoice("toString")).toBe(false);
  });

  // WHY: the store holds the choice, the blend included; a stray payload
  // must not replace it.
  it("is held by the store, the blend included", () => {
    const { store } = createDemoStore({
      start: { lat: 50.94, lng: 6.96 },
      category: "all",
      colourScheme: TIME_OF_DAY,
    });
    expect(selectColourScheme(store.getState())).toBe(TIME_OF_DAY);
    store.dispatch(colourSchemeChanged("nonsense" as LookChoice));
    expect(selectColourScheme(store.getState())).toBe(TIME_OF_DAY);
    store.dispatch(colourSchemeChanged("dusk"));
    expect(selectColourScheme(store.getState())).toBe("dusk");
  });

  // WHY: the worker bakes the four sun looks for the blend, look 0 being
  // the colours themselves (the library refuses anything else), and a
  // fixed scheme keeps today's build with no looks at all.
  it("builds the blend in its four looks and a scheme in its own colours", () => {
    const blend = lookBuildOf(TIME_OF_DAY);
    expect(blend.looks).toEqual(
      TIME_OF_DAY_LOOKS.map((name) => colourSchemeOf(name).city),
    );
    expect(blend.colours).toBe(blend.looks?.[0]);
    expect(lookBuildOf("dusk")).toEqual({
      colours: colourSchemeOf("dusk").city,
    });
  });
});

describe("a link and back", () => {
  const schemeIn = (search: string) =>
    new URLSearchParams(search).get("scheme");

  // WHY: the page rewrites its own address, and people share that address.
  // Each choice must open as itself; the default stays out of the link, so
  // the Today colours are stated and the painted ones are not.
  it("opens every choice as itself, stating all but the default", () => {
    const warn = vi.fn();
    for (const choice of LOOK_CHOICES) {
      const link = schemeQuery(
        "?lat=1&ground=cpu-slope",
        lookLinkValue(choice),
      );
      expect(resolveLookChoice(schemeIn(link), warn)).toBe(choice);
      expect(new URLSearchParams(link).get("ground")).toBe("cpu-slope");
    }
    expect(warn).not.toHaveBeenCalled();
    expect(schemeQuery("", lookLinkValue("today"))).toBe("?scheme=today");
    // A link that names the default opens it, and the address drops the name.
    expect(resolveLookChoice("painted", warn)).toBe("painted");
    expect(schemeQuery("?scheme=painted", lookLinkValue("painted"))).toBe("");
  });

  // WHY: a light link made before the painted colours were the default names
  // no scheme. What it states holds; the rest is the default scheme's light,
  // so it is not the picture it was made from. The page's own rewrite of the
  // link must not change it a second time.
  it("reads a light link without a scheme against the default's light, once and for all", () => {
    const old = "?light=v1:ev=-2,vis=15";
    const light = lightDefaultsFor(resolveLookChoice(schemeIn(old)));
    const opened = parseLightLink(old, light).settings;
    expect(opened).toEqual({
      ...lightDefaultsFor("painted"),
      exposureEv: -2,
      hazeVisibilityKm: 15,
    });
    const rewritten = `?light=${serializeLightSettings(opened, light)}`;
    expect(parseLightLink(rewritten, light).settings).toEqual(opened);
  });
});

describe("AR plus timeofday settles, no rebuild loop", () => {
  // WHY: AR always builds its own fixed scheme, not the page's default. The
  // request side and the echo side must resolve the choice with the same
  // rule: if the request asked for AR's scheme but the echo waited for the
  // blend, every drawn mesh would look stale and ask for another build,
  // forever.
  it("resolves to AR's scheme in AR on both sides, and to the choice outside", () => {
    for (const chosen of [
      TIME_OF_DAY,
      "golden",
      DEFAULT_COLOUR_SCHEME,
    ] as const) {
      const requested = resolveLook(chosen, { ar: true });
      expect(requested).toBe(AR_COLOUR_SCHEME);
      // The drawn mesh echoes what was requested; resolving the same choice
      // again for the check gives the same value, so the pass settles.
      expect(resolveLook(chosen, { ar: true })).toBe(requested);
      expect(resolveLook(chosen, { ar: false })).toBe(chosen);
    }
  });
});

describe("parseLookWeights (?lookWeights=)", () => {
  // WHY: the hook drives the browser spec and reviews; it must give weights
  // that sum to 1 for any valid input and ignore every invalid one rather
  // than feed NaN to the mix.
  it("normalises any four finite non-negative values with a positive sum", () => {
    expect(() =>
      fc.assert(
        fc.property(
          fc.array(
            fc.oneof(
              fc.constant(0),
              fc.double({ min: 0, max: 1e6, noNaN: true }),
            ),
            {
              minLength: 4,
              maxLength: 4,
            },
          ),
          (values) => {
            const warn = vi.fn();
            const sum = values.reduce((a, b) => a + b, 0);
            const parsed = parseLookWeights(values.join(","), warn);
            if (!(sum > 0))
              return parsed === undefined && warn.mock.calls.length === 1;
            if (parsed === undefined) return false;
            const total = parsed.reduce((a, b) => a + b, 0);
            return (
              parsed.length === 4 &&
              parsed.every((w) => Number.isFinite(w) && w >= 0) &&
              Math.abs(total - 1) < 1e-12
            );
          },
        ),
      ),
    ).not.toThrow();
  });

  it("ignores a wrong count, a bad value or a zero sum", () => {
    const warn = vi.fn();
    expect(parseLookWeights(null, warn)).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
    for (const bad of [
      "1,0,0",
      "1,0,0,0,0",
      "1,x,0,0",
      "1,-1,0,1",
      "0,0,0,0",
      "1,,0,0",
      "Infinity,0,0,0",
    ]) {
      expect(parseLookWeights(bad, warn)).toBeUndefined();
    }
    expect(warn).toHaveBeenCalledTimes(7);
    expect(parseLookWeights("0.5,0.5,0,0", warn)).toEqual([0.5, 0.5, 0, 0]);
    expect(parseLookWeights("2,2,0,0", warn)).toEqual([0.5, 0.5, 0, 0]);
  });
});
