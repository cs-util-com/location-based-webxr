import { describe, expect, it, vi } from "vitest";

import { BuildingView } from "./building-view.js";
import type { WeatherLook } from "./weather-look.js";

/**
 * WHY THESE TESTS MATTER. The view draws on demand: a weather hour that
 * reached the sky without a frame would show only at the next camera move.
 * `BuildingView` builds a `WebGLRenderer` and cannot be constructed here, so
 * this runs the REAL method on a minimal view.
 */
describe("BuildingView.setWeather", () => {
  it("hands the look to the sky and draws one frame", () => {
    const setWeather = vi.fn();
    const requestFrame = vi.fn();
    const view = Object.assign(
      Object.create(BuildingView.prototype) as object,
      { atmosphere: { setWeather }, requestFrame },
    );
    const look: WeatherLook = { cloudCover: 0.8 };
    BuildingView.prototype.setWeather.call(view as never, look);
    BuildingView.prototype.setWeather.call(view as never, null);
    expect(setWeather.mock.calls).toEqual([[look], [null]]);
    expect(requestFrame).toHaveBeenCalledTimes(2);
  });
});
