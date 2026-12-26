// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

/**
 * Why this test matters (PR #365 review): `animate: false` on the two
 * programmatic pans IS the settle-flake bug fix — Leaflet's ~250 ms
 * animated pan overwrites the ResizeObserver's `invalidateSize`
 * compensation when a resize lands inside the window, parking the pan
 * target half the resize delta off centre permanently. The only other
 * thing that catches a revert is the e2e settle poll, i.e. the flaky
 * assertion the fix un-flakes: the defect reproduced in 11 of 30 soak
 * runs, so a revert would pass CI most of the time. This pins the option
 * deterministically.
 *
 * Leaflet is replaced by a recording proxy: every property is another
 * proxy, every call is recorded with its path — enough to construct the
 * real MapView (whose constructor chains maps, layers, controls and
 * markers) without a browser, while `getZoom` returns a real number so
 * the recorded `setView` arguments are assertable values.
 */

const calls: { path: string; args: unknown[] }[] = [];

function leafletStub(path: string): unknown {
  return new Proxy(function () {}, {
    get(_target, prop) {
      if (typeof prop === "symbol" || prop === "then") return undefined;
      if (prop === "getZoom") return () => 18;
      return leafletStub(`${path}.${String(prop)}`);
    },
    apply(_target, _thisArg, args: unknown[]) {
      calls.push({ path, args });
      return leafletStub(path);
    },
    construct() {
      return leafletStub(`${path}.new`) as object;
    },
  });
}

vi.mock("leaflet", () => ({ default: leafletStub("L") }));

import { MapView } from "./map-view";

function buildView(): MapView {
  return new MapView({
    container: document.createElement("div"),
    centre: { lat: 0, lng: 0 },
  });
}

function setViewCalls(): { path: string; args: unknown[] }[] {
  return calls.filter((c) => c.path.endsWith("setView"));
}

describe("MapView programmatic pans", () => {
  it("panTo pans WITHOUT animation — the animation window is what lost the resize correction", () => {
    const view = buildView();
    calls.length = 0;

    view.panTo({ lat: 1, lng: 2 });

    expect(setViewCalls()).toContainEqual(
      expect.objectContaining({ args: [[1, 2], 18, { animate: false }] }),
    );
  });

  it("centreOn pans WITHOUT animation, for the same reason", () => {
    const view = buildView();
    calls.length = 0;

    view.centreOn({ lat: 3, lng: 4 });

    expect(setViewCalls()).toContainEqual(
      expect.objectContaining({ args: [[3, 4], 18, { animate: false }] }),
    );
  });
});

describe("MapView attribution control", () => {
  /** Runs the attribution control's `onAdd`, which the stub never calls. */
  function addAttributionControl(): HTMLElement {
    calls.length = 0;
    buildView();
    const extend = calls.find((c) => c.path === "L.Control.extend");
    const spec = extend?.args[0] as { onAdd?: () => HTMLElement } | undefined;
    expect(spec?.onAdd).toBeTypeOf("function");
    calls.length = 0;
    return (spec?.onAdd as () => HTMLElement)();
  }

  // Why this test matters: the open Credits view is a scroll container
  // inside the map. Leaflet zooms on `wheel`, which the click guard does
  // not stop, so without the scroll guard a mouse wheel over the open list
  // scrolled it AND zoomed the map underneath.
  it("keeps a wheel over the control from zooming the map", () => {
    const element = addAttributionControl();
    expect(calls).toContainEqual({
      path: "L.DomEvent.disableScrollPropagation",
      args: [element],
    });
  });

  // Why this test matters: the weather's credit is owed only while the live
  // weather is on, and the elevation credits come and go on their own; one
  // list must never drop the other's entries.
  it("keeps the weather's credit and the elevation credits apart", () => {
    calls.length = 0;
    const view = buildView();
    const extend = calls.find((c) => c.path === "L.Control.extend");
    const spec = extend?.args[0] as { onAdd: () => HTMLElement };
    const element = spec.onAdd();
    const terrain = { short: "DEM", full: "Elevation by a test source" };
    const weather = { short: "Weather", full: "Weather data by a test source" };
    view.setWeatherAttribution([weather]);
    view.setTerrainAttribution([terrain]);
    expect(element.textContent).toContain(weather.full);
    expect(element.textContent).toContain(terrain.full);
    view.setTerrainAttribution([]);
    expect(element.textContent).toContain(weather.full);
    expect(element.textContent).not.toContain(terrain.full);
    view.setWeatherAttribution([]);
    expect(element.textContent).not.toContain(weather.full);
    expect(element.textContent).toContain("OpenStreetMap");
  });

  // Why this test matters: the city list's licence asks for its credit as long
  // as the page shows the city, whatever the other sources do.
  it("keeps the page's own credits when the others change", () => {
    calls.length = 0;
    const own = { short: "Cities", full: "Cities by a test source" };
    const view = new MapView({
      container: document.createElement("div"),
      centre: { lat: 1, lng: 2 },
      credits: [own],
    });
    const extend = calls.find((c) => c.path === "L.Control.extend");
    const spec = extend?.args[0] as { onAdd: () => HTMLElement };
    const element = spec.onAdd();
    expect(element.textContent).toContain(own.full);
    view.setTerrainAttribution([]);
    expect(element.textContent).toContain(own.full);
  });

  // Why this test matters: a tap on "Credits" must not also read as a tap
  // on the map, which moves the user.
  it("keeps a click on the control from reaching the map", () => {
    const element = addAttributionControl();
    expect(calls).toContainEqual({
      path: "L.DomEvent.disableClickPropagation",
      args: [element],
    });
  });
});
