import { describe, expect, it } from "vitest";
import {
  buildCity,
  enuFrameAt,
  GROUND_CLASS_NAMES,
  type OsmFeature,
} from "osm-h3";

import { NO_CITY_DETAIL } from "../city-detail.js";
import { LOOK_CHOICES } from "../look-choice.js";
import { demoCityOptions } from "./city-options.js";

const centre = { lat: 47.0, lng: 8.0 };
const M_LAT = 1 / 111_320;
const M_LNG = 1 / (111_320 * Math.cos((47 * Math.PI) / 180));
const window = {
  south: centre.lat - 100 * M_LAT,
  west: centre.lng - 100 * M_LNG,
  north: centre.lat + 100 * M_LAT,
  east: centre.lng + 100 * M_LNG,
};

/** A closed way over the box [x0, y0, x1, y1], metres from the centre. */
function wayBox(
  id: number,
  tags: Record<string, string>,
  [x0, y0, x1, y1]: [number, number, number, number],
): OsmFeature {
  const p = (x: number, y: number) => ({
    lat: centre.lat + y * M_LAT,
    lng: centre.lng + x * M_LNG,
  });
  const ring = [p(x0, y0), p(x1, y0), p(x1, y1), p(x0, y1), p(x0, y0)];
  return { type: "way", id, tags, geometry: ring };
}

const choices = {
  window,
  scheme: LOOK_CHOICES[0]!,
  groundTint: true,
  inventedRoofs: true,
  markings: true,
};

describe("demoCityOptions", () => {
  // Why this test matters: the demo keeps its plain land-use tint, the
  // default look's above all. The library cuts farmland into parcels by
  // default, so the demo has to ask for none wherever the look is not made
  // of them, or a merge alone would change what every visitor sees.
  it("asks for field parcels in the two old town looks alone", () => {
    const asking = LOOK_CHOICES.filter(
      (scheme) => demoCityOptions({ ...choices, scheme }).parcels,
    );
    expect(asking).toEqual(["oldtown", "warmworld"]);
  });

  // Why this test matters: fields in soft patches of several colours are part
  // of the old town look; with a flag the city ignored, one large field would
  // stay one flat colour.
  it("builds fields of several tones in the old town look", () => {
    const field = wayBox(1, { landuse: "farmland" }, [-95, -95, 95, 95]);
    const tint = buildCity(
      [field],
      { frame: enuFrameAt(centre) },
      demoCityOptions({ ...choices, scheme: "oldtown" }),
    ).groundTint;
    const plainBytes = GROUND_CLASS_NAMES.length + 1;
    const tones = new Set(
      [...(tint?.classes ?? [])].filter((v) => v >= plainBytes),
    );
    expect(tones.size).toBeGreaterThan(2);
  });

  // Why this test matters: the flag only counts if the city honours it. A
  // field and a meadow built with the demo's options must paint only plain
  // class bytes: no parcel tone, meadow tone or field boundary.
  it("builds a tint of plain classes over fields and meadows", () => {
    const fields = [
      wayBox(1, { landuse: "farmland" }, [-95, -95, 95, 5]),
      wayBox(2, { landuse: "meadow" }, [-60, 30, 60, 90]),
    ];
    const tint = buildCity(
      fields,
      { frame: enuFrameAt(centre) },
      demoCityOptions(choices),
    ).groundTint;
    const plainBytes = GROUND_CLASS_NAMES.length + 1;
    const values = new Set(tint?.classes ?? []);
    expect(values.has(GROUND_CLASS_NAMES.indexOf("farmland") + 1)).toBe(true);
    expect([...values].every((v) => v < plainBytes)).toBe(true);
  });

  // Why this test matters: the neutral of these schemes is a meadow
  // green, so they alone ask for town ground between unmapped city blocks; in
  // any other scheme the rule would change a ground that ships today.
  it("asks for town ground in the green-based schemes alone", () => {
    const asking = LOOK_CHOICES.filter(
      (scheme) => demoCityOptions({ ...choices, scheme }).builtUpGround,
    );
    expect(asking).toEqual(["painted", "oldtown", "warmworld"]);
  });

  // Why this test matters: natural ground needs the fields, the town ground
  // and the detail beside the classes in every scheme; any other ground must
  // be painted as it was, without the four million bytes of detail.
  it("asks for the detail of natural ground only where it is drawn", () => {
    for (const scheme of LOOK_CHOICES) {
      const plain = demoCityOptions({ ...choices, scheme });
      expect(plain.groundDetail, scheme).toBeUndefined();
      const natural = demoCityOptions({
        ...choices,
        scheme,
        detail: { ...NO_CITY_DETAIL, naturalGround: true },
      });
      expect(natural, scheme).toMatchObject({
        groundDetail: true,
        parcels: true,
        builtUpGround: true,
      });
    }
  });

  // Why this test matters: the four looks are compared by link; each must ask
  // for its own part of the ground, and a page that names none (AR) for none,
  // or a pavement would lie over the real one in the camera's picture.
  it("asks for the ground of towns that the link names", () => {
    const asked = (cityGround?: "off" | "town" | "pavement" | "both") => {
      const { denseTown, roads } = demoCityOptions({
        ...choices,
        ...(cityGround === undefined
          ? {}
          : { detail: { ...NO_CITY_DETAIL, cityGround } }),
      });
      return [denseTown, roads];
    };
    const plain = { markings: true };
    const paved = { markings: true, pavements: true };
    expect(asked()).toEqual([undefined, plain]);
    expect(asked("off")).toEqual([undefined, plain]);
    expect(asked("town")).toEqual([true, plain]);
    expect(asked("pavement")).toEqual([undefined, paved]);
    expect(asked("both")).toEqual([true, paved]);
  });

  // Why this test matters: the link's strength exists to compare "softened"
  // with "as mapped" in one look; in a scheme that draws tags raw or not at
  // all it would change colours that ship today.
  it("takes the link's tag strength only where the look softens tags", () => {
    const built = (scheme: (typeof LOOK_CHOICES)[number], soft?: number) =>
      demoCityOptions({ ...choices, scheme, tagSoftening: soft });
    const warm = built("warmworld");
    expect(warm.colours?.tagSoftening).toBeGreaterThan(0);
    expect(built("warmworld", 0).colours).toEqual({
      ...warm.colours,
      tagSoftening: 0,
    });
    for (const scheme of LOOK_CHOICES.filter((s) => s !== "warmworld")) {
      expect(built(scheme, 0).colours, scheme).toBe(built(scheme).colours);
      expect(built(scheme, 0).looks ?? [], scheme).toEqual(
        built(scheme).looks ?? [],
      );
    }
  });

  // Why this test matters: the move out of the worker must keep the build
  // choices it carried: the window, the tint and roof switches, the
  // markings, lamps and bollards only, and the look's colours.
  it("carries the pass's build choices", () => {
    const options = demoCityOptions({
      ...choices,
      groundTint: false,
      inventedRoofs: false,
      markings: false,
    });
    expect(options.window).toBe(window);
    expect(options.groundTint).toBe(false);
    expect(options.inventedRoofs).toBe(false);
    expect(options.roads).toEqual({ markings: false });
    expect(options.furniture).toEqual(["lamp", "bollard"]);
    expect(options.colours).toBeDefined();
    expect(options.extras).toEqual([]);
    const detail = { ...NO_CITY_DETAIL, extras: ["graves"] as const };
    expect(demoCityOptions({ ...choices, detail }).extras).toEqual(["graves"]);
  });
});
