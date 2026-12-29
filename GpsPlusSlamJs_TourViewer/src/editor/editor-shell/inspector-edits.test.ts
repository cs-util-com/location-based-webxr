/**
 * Why these tests matter: a value typed in the inspector becomes one edit
 * of the tour, and the wrong edit is worse than none - a typed east that
 * moved the station somewhere else, a heading typed as an absolute that
 * turned it by that much again, a radius typed with a comma that read as
 * nothing. These pin what each field writes: the station's own fields as
 * a station edit, a pin's text as its text, a place as a pose whose
 * metres read back as the ones typed, a heading as the turn from the one
 * it has now, and a value that is no number as a refusal in words.
 */
import type { TourBlock } from "gps-plus-slam-app-framework/ar/tour-blocks";
import { describe, expect, it } from "vitest";

import type { TourStation } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { localPoseOf } from "gps-plus-slam-app-framework/ar/tour-station-pose";

// Activates the licence the station frame's geodesy needs.
import "../../test-support/tour-of.js";
import { eastNorthOf } from "../tour-origin.js";
import { groundEdit, inspectorEdit } from "./inspector-edits.js";
import {
  stationContent,
  storyOf,
  withFreeBlocks,
} from "../../test-support/station-content.js";

const AT = "2026-10-25T10:00:00Z";
const ORIGIN = { lat: 48.137, lng: 11.575 };

const STATIONS = [
  {
    id: "a",
    title: "Gate",
    geo: { lat: 48.1371, lon: 11.5751, alt: 520, headingDeg: 30 },
    activateRadiusM: 50,
    foundRadiusM: 25,
    hint: "arrow",
    ...stationContent([
      {
        id: "pin-1",
        kind: "shortText",
        view: "pin",
        caption: "Fountain",
        createdAtIso: AT,
        pose: { position: [4, 1.5, -2], rotation: [0, 0, 0, 1] },
      },
      {
        id: "model-1",
        kind: "model",
        view: "placed",
        asset: "horse",
        sizeM: 2.4,
        createdAtIso: AT,
        pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
      },
    ]),
  },
] as unknown as TourStation[];

// Why: what is typed in a story's or an entry's inspector must reach that
// story or entry: a selection of a story's child has no world pose, and a
// field read as a world item's would write nothing, or the wrong thing.
describe("a story's fields", () => {
  const POSE = { position: [0, 0, 0], rotation: [0, 0, 0, 1] } as const;
  const stations = [
    {
      ...STATIONS[0],
      id: "s",
      ...stationContent([
        storyOf("legend", [
          {
            id: "kay",
            kind: "character",
            view: "speak",
            name: "Sir Kay",
            image: "cut",
            caption: "Halt",
            pose: POSE,
          },
          {
            id: "intro",
            kind: "longText",
            view: "card",
            title: "The siege",
            body: "In 1632",
            pose: POSE,
            advance: { mode: "auto", afterS: 8 },
          },
        ]),
        {
          id: "clip",
          kind: "video",
          view: "card",
          video: "v",
          transcript: "",
          title: "A clip",
          pose: POSE,
        },
      ]),
    },
  ] as unknown as TourStation[];
  const typed = (selected: string, field: string, value: string) =>
    inspectorEdit({ selected, stations, origin: ORIGIN, field, value });

  it("types a story's title as the story's", () => {
    expect(typed("story:legend", "story-title", "The legend")).toEqual({
      kind: "story-title",
      id: "legend",
      title: "The legend",
    });
    expect(typed("story:gone", "story-title", "x")).toEqual({
      kind: "nowhere",
    });
    expect(typed("story:legend", "radius", "3")).toEqual({ kind: "nowhere" });
  });

  it("types an entry's texts as that block's, its facing as its station's", () => {
    expect(typed("intro", "block:intro:title", "A title")).toEqual({
      kind: "block",
      id: "intro",
      field: "title",
      value: "A title",
    });
    expect(typed("kay", "character-facing:kay", "45")).toEqual({
      kind: "station",
      stationId: "s",
      edit: { character: { block: "kay", facingDeg: 45 } },
    });
    expect(typed("intro", "east", "3")).toEqual({ kind: "nowhere" });
  });

  it("types an entry's seconds as how it moves on, and refuses a word", () => {
    expect(typed("intro", "entry-after:intro", "12")).toEqual({
      kind: "story-advance",
      id: "intro",
      advance: { mode: "auto", afterS: 12 },
    });
    expect(typed("intro", "entry-after:intro", "8")).toEqual({ kind: "none" });
    expect(typed("intro", "entry-after:intro", "soon").kind).toBe("invalid");
  });

  it("types a free block's texts though it stands nowhere in the world", () => {
    expect(typed("clip", "title", "Better")).toEqual({
      kind: "block",
      id: "clip",
      field: "title",
      value: "Better",
    });
    expect(typed("clip", "east", "3")).toEqual({ kind: "nowhere" });
  });
});

function edit(selected: string, field: string, value: string) {
  return inspectorEdit({
    selected,
    stations: STATIONS,
    origin: ORIGIN,
    field,
    value,
  });
}

describe("inspectorEdit", () => {
  // Why: the editor's text input is
  // where text becomes NFC; a decomposed title would be stored as typed.
  it("writes typed text in NFC", () => {
    const typed = `Caf${"e"}${String.fromCodePoint(0x301)}`;
    expect(edit("station:a", "title", typed)).toMatchObject({
      edit: { title: "Caf\u00e9" },
    });
    expect(edit("station:a", "description", typed)).toMatchObject({
      edit: { description: "Caf\u00e9" },
    });
  });

  it("writes a station's title, description and radius as a station edit", () => {
    expect(edit("station:a", "title", "  The gate ")).toEqual({
      kind: "station",
      stationId: "a",
      edit: { title: "  The gate " },
    });
    expect(edit("station:a", "description", "")).toEqual({
      kind: "station",
      stationId: "a",
      edit: { description: "" },
    });
    // A comma is a decimal point, as a European keyboard types it.
    expect(edit("station:a", "radius", " 12,5 ")).toEqual({
      kind: "station",
      stationId: "a",
      edit: { foundRadiusM: 12.5 },
    });
  });

  // Why (B2c): the head's title of a short text is its caption (its
  // text); every other text field of a block is a block field edit,
  // checked against the format's caps by the session; a field the kind
  // does not have has nowhere to go.
  it("writes a pin's text as its text, and a block's other fields as block fields", () => {
    expect(edit("pin-1", "title", "Old fountain")).toEqual({
      kind: "text",
      id: "pin-1",
      text: "Old fountain",
    });
    expect(edit("pin-1", "description", "Under the arch")).toEqual({
      kind: "block",
      id: "pin-1",
      field: "description",
      value: "Under the arch",
    });
    expect(edit("model-1", "title", "Horse")).toEqual({
      kind: "block",
      id: "model-1",
      field: "title",
      value: "Horse",
    });
    expect(edit("model-1", "caption", "x")).toEqual({ kind: "nowhere" });
  });

  // Why: every kind of block in the 3D view has a title field (a short
  // text's is its text, a picture's and a model's a block field), so a
  // typed title is never dropped as a field the kind lacks.
  it("writes a typed title for every kind of block", () => {
    const [first] = STATIONS;
    if (first === undefined) throw new Error("no station");
    const withPicture = [
      {
        ...first,
        ...withFreeBlocks(first, [
          {
            id: "photo-1",
            kind: "picture",
            view: "placed",
            asset: "photo",
            createdAtIso: AT,
            pose: { position: [1, 1, 1], rotation: [0, 0, 0, 1] },
          } as unknown as TourBlock,
        ]),
      },
    ] as unknown as TourStation[];
    const titled = (selected: string) =>
      inspectorEdit({
        selected,
        stations: withPicture,
        origin: ORIGIN,
        field: "title",
        value: "Named",
      }).kind;
    expect(titled("pin-1")).toBe("text");
    expect(titled("model-1")).toBe("block");
    expect(titled("photo-1")).toBe("block");
  });

  // Why: the typed metres must be where the 3D view then draws the
  // station, measured from the same origin; its height and turn stay.
  it("moves a station to the east and north typed, its height and heading kept", () => {
    const moved = edit("station:a", "east", "-10");
    if (
      moved.kind !== "scene" ||
      moved.edit.kind !== "pose" ||
      moved.edit.ref.kind !== "station"
    ) {
      throw new Error(`not a pose: ${JSON.stringify(moved)}`);
    }
    const before = eastNorthOf(STATIONS[0]!.geo, ORIGIN);
    const after = eastNorthOf(moved.edit.geo, ORIGIN);
    expect(after?.eastM).toBeCloseTo(-10, 3);
    expect(after?.northM).toBeCloseTo(before?.northM ?? NaN, 3);
    expect(moved.edit.geo).toMatchObject({ alt: 520, headingDeg: 30 });
    const north = edit("station:a", "north", "7.25");
    if (north.kind !== "scene") throw new Error("not a pose");
    expect(
      eastNorthOf((north.edit as { geo: TourStation["geo"] }).geo, ORIGIN)
        ?.northM,
    ).toBeCloseTo(7.25, 3);
  });

  // Why: the field shows the heading the station has; typing 90 means
  // "face 90", so the edit is the turn from 30 to 90, not a turn of 90.
  it("turns a station and an item by the difference to the heading typed", () => {
    expect(edit("station:a", "heading", "90")).toEqual({
      kind: "turn",
      selection: "station:a",
      deg: 60,
    });
    expect(edit("model-1", "heading", "-90")).toEqual({
      kind: "turn",
      selection: "model-1",
      deg: -90,
    });
    // A pin keeps its turn, as a sign does: the typed heading turns it.
    expect(edit("pin-1", "heading", "-90")).toEqual({
      kind: "turn",
      selection: "pin-1",
      deg: -90,
    });
    // The short way round: 350 from 30 is a turn of -40.
    expect(edit("station:a", "heading", "350")).toMatchObject({ deg: -40 });
  });

  // Why: an item's offset is in its station's frame, as the inspector
  // shows it; the pose written must read back in that frame as the
  // numbers typed, the other two kept.
  it("puts an item at the offset and height typed in its station's frame", () => {
    for (const [field, value, want] of [
      ["east", "3", [4, 1.5, 3]],
      ["north", "-6", [-6, 1.5, -2]],
    ] as const) {
      const moved = edit("pin-1", field, value);
      if (
        moved.kind !== "scene" ||
        moved.edit.kind !== "pose" ||
        moved.edit.ref.kind !== "block"
      ) {
        throw new Error(`not a pose: ${JSON.stringify(moved)}`);
      }
      const local = localPoseOf(moved.edit.geo, STATIONS[0]!.geo);
      for (const [i, w] of want.entries()) {
        expect(local.position[i]).toBeCloseTo(w, 3);
      }
    }
  });

  // Why: a height written as a whole new pose went through the station
  // frame and back, whose float32 maths moved the item sideways by up to
  // a micrometre; for an item outside a lowered circle that was a move
  // outward, and the station rule gave it a station of its own. A typed
  // height changes the item's altitude, and nothing else.
  it("writes a typed height as the item's altitude alone", () => {
    const lifted = edit("pin-1", "height", "0");
    expect(lifted).toEqual({
      kind: "height",
      id: "pin-1",
      alt: STATIONS[0]!.geo.alt + 0,
    });
    expect(edit("pin-1", "height", "3,25")).toEqual({
      kind: "height",
      id: "pin-1",
      alt: STATIONS[0]!.geo.alt + 3.25,
    });
  });

  it("writes a model's size, and refuses a size for anything else", () => {
    expect(edit("model-1", "size", "3")).toEqual({
      kind: "scene",
      edit: { kind: "extent", ref: { kind: "block", id: "model-1" }, value: 3 },
    });
    expect(edit("pin-1", "size", "3")).toEqual({ kind: "nowhere" });
    // The tour's size again is no edit.
    expect(edit("model-1", "size", "2.4")).toEqual({ kind: "none" });
  });

  it("says a value that is no number in words, and does nothing for an unchanged one", () => {
    // Only plain decimals, with a point or one comma: no hex, binary or
    // octal, no exponent, no thousands separators.
    for (const bad of [
      "",
      "  ",
      "ten",
      "1e999",
      "1e3",
      "0x10",
      "0b11",
      "0o7",
      "Infinity",
      "NaN",
      "1,2,3",
      "1,000,5",
      "1.000,5",
      "1 000",
      "--1",
      ".",
      ",",
    ]) {
      expect(edit("station:a", "radius", bad)).toEqual({
        kind: "invalid",
        reason: "Type a number, like 12.5",
      });
    }
    for (const [typed, radius] of [
      ["12,5", 12.5],
      [" 12.5 ", 12.5],
      ["+3", 3],
      [",5", 0.5],
      ["7.", 7],
      // One comma is always the decimal point, by design: a lone
      // thousands separator cannot be told from it.
      ["1,000", 1],
    ] as const) {
      expect(edit("station:a", "radius", typed)).toMatchObject({
        edit: { foundRadiusM: radius },
      });
    }
    expect(edit("station:a", "heading", "-0,5")).toMatchObject({
      kind: "turn",
    });
    expect(edit("station:a", "radius", "25")).toEqual({ kind: "none" });
    expect(edit("station:a", "heading", "30")).toEqual({ kind: "none" });
    expect(edit("pin-1", "height", "1.5")).toEqual({ kind: "none" });
  });

  // Why: "nothing to write" is a value the tour has already, so its text can
  // go; a value with nowhere to go is still the creator's, and must not be
  // answered the same way.
  it("has nowhere to write for a selection the tour lacks, a code, or a field it does not know", () => {
    expect(edit("station:gone", "title", "x")).toEqual({ kind: "nowhere" });
    expect(edit("level-1", "title", "x")).toEqual({ kind: "nowhere" });
    expect(edit("station:a", "colour", "red")).toEqual({ kind: "nowhere" });
    expect(
      inspectorEdit({
        selected: "station:a",
        stations: STATIONS,
        origin: null,
        field: "east",
        value: "1",
      }),
    ).toEqual({ kind: "nowhere" });
  });

  it("says a place too far away in words", () => {
    // Why this test matters: metres past the end of the world name no
    // place. Answered like the value the tour has, the number typed went
    // without a word.
    expect(edit("station:a", "north", "99999999")).toEqual({
      kind: "invalid",
      reason: "That is too far away, type a smaller number",
    });
  });
});

describe("groundEdit", () => {
  const flat = (alt: number) => () => alt;
  const ground = (
    selected: string,
    which: "ground" | "ground-items",
    groundAt: (place: { lat: number; lon: number }) => number | null,
  ) => groundEdit({ selected, stations: STATIONS, which, groundAt });

  // Why: an item is put on the ground at the ground's height under its
  // own place, not under its station's anchor, and only once that ground
  // has loaded (null: wait).
  it("puts an item at the ground's height under it, once that has loaded", () => {
    expect(ground("pin-1", "ground", flat(500))).toEqual({
      kind: "ground-items",
      items: [{ id: "pin-1", alt: 500 }],
    });
    expect(ground("pin-1", "ground", () => null)).toBeNull();
  });

  it("puts a station's items that stand off the ground on it, as one edit", () => {
    // The anchor is at 520: the pin stands 1.5 m up, the model on it.
    expect(ground("station:a", "ground-items", flat(520))).toEqual({
      kind: "ground-items",
      items: [{ id: "pin-1", alt: 520 }],
    });
    expect(ground("station:a", "ground-items", flat(521.5))).toEqual({
      kind: "ground-items",
      items: [{ id: "model-1", alt: 521.5 }],
    });
    // The ground under one of them not loaded: wait for all.
    let calls = 0;
    expect(
      ground("station:a", "ground-items", () => {
        calls += 1;
        return calls === 1 ? 520 : null;
      }),
    ).toBeNull();
  });

  // Why: pushed in until its pose stood at the ground's height, an item is
  // not on the ground: left out here, it stays cut for every visitor.
  it("puts an item that is in the ground on it, wherever its pose is", () => {
    const stations = structuredClone(STATIONS) as unknown as {
      children: object[];
    }[];
    Object.assign(stations[0]!.children[1]!, { groundM: 0.2 });
    for (const [selected, which] of [
      ["model-1", "ground"],
      ["station:a", "ground-items"],
    ] as const) {
      expect(
        groundEdit({
          ...{ selected, which, groundAt: flat(520) },
          stations: stations as unknown as TourStation[],
        }),
      ).toMatchObject({
        items: expect.arrayContaining([{ id: "model-1", alt: 520 }]) as unknown,
      });
    }
  });

  it("puts a station's anchor on the ground, its turn kept", () => {
    expect(ground("station:a", "ground", flat(518))).toEqual({
      kind: "scene",
      edit: {
        kind: "pose",
        ref: { kind: "station", id: "a" },
        geo: { lat: 48.1371, lon: 11.5751, alt: 518, headingDeg: 30 },
      },
    });
  });

  it("writes nothing for what stands on the ground already, or a selection the tour lacks", () => {
    expect(ground("station:a", "ground", flat(520.03))).toEqual({
      kind: "none",
    });
    expect(ground("pin-1", "ground", flat(521.5))).toEqual({ kind: "none" });
    expect(ground("gone", "ground", flat(1))).toEqual({ kind: "none" });
    expect(ground("pin-1", "ground-items", flat(1))).toEqual({ kind: "none" });
  });
});

// Why these tests matter: a story character's facing is typed in his
// station's inspector as a heading; it must be written as an edit of his
// station for that character (the session writes the rotation), a value
// that is no number must be said, and the facing he has writes nothing.
describe("inspectorEdit: a story character's facing", () => {
  const story = [
    {
      ...STATIONS[0],
      ...stationContent([
        storyOf("story-1", [
          {
            id: "intro",
            kind: "longText",
            view: "card",
            title: "The siege",
            body: "In 1632",
            pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
            advance: { mode: "tap" },
          },
          {
            id: "w1",
            kind: "character",
            view: "speak",
            name: "Wendel",
            image: "cut",
            caption: "Good day",
            // No turn: he faces east (90).
            pose: { position: [2, 0, 0], rotation: [0, 0, 0, 1] },
            advance: { mode: "tap" },
          },
        ]),
      ]),
    },
  ] as unknown as TourStation[];
  const typed = (field: string, value: string) =>
    inspectorEdit({
      selected: "station:a",
      stations: story,
      origin: ORIGIN,
      field,
      value,
    });

  it("writes a heading typed as his station's edit of that character", () => {
    expect(typed("character-facing:w1", "182,5")).toEqual({
      kind: "station",
      stationId: "a",
      edit: { character: { block: "w1", facingDeg: 182.5 } },
    });
  });

  // Why: a story block's text is typed as `block:<id>:<field>`; it must
  // reach that block's edit (the session writes it as the station's), and
  // a block the story does not show, or a field it has not, has
  // nowhere to go.
  it("writes a story block's text as that block's edit, and nowhere for a field it has not", () => {
    expect(typed("block:intro:body", "In 1633")).toEqual({
      kind: "block",
      id: "intro",
      field: "body",
      value: "In 1633",
    });
    expect(typed("block:w1:caption", "Good evening")).toEqual({
      kind: "block",
      id: "w1",
      field: "caption",
      value: "Good evening",
    });
    expect(typed("block:intro:alt", "x")).toEqual({ kind: "nowhere" });
    expect(typed("block:nobody:title", "x")).toEqual({ kind: "nowhere" });
    expect(typed("block:intro", "x")).toEqual({ kind: "nowhere" });
  });

  it("says a value that is no number, writes nothing for the facing he has, and has nowhere for a block that is no character", () => {
    expect(typed("character-facing:w1", "south")).toEqual({
      kind: "invalid",
      reason: "Type a number, like 12.5",
    });
    expect(typed("character-facing:w1", "90")).toEqual({ kind: "none" });
    expect(typed("character-facing:w1", "450")).toEqual({ kind: "none" });
    expect(typed("character-facing:intro", "10")).toEqual({ kind: "nowhere" });
    expect(typed("character-facing:nobody", "10")).toEqual({ kind: "nowhere" });
  });
});

// Why: an item in a folder is shown by its pose in that folder, so what is
// typed there is in the folder's frame and must land where the folder puts
// it in the world; read in the station's frame, the item would jump by the
// folder's offset and turn. Its ground is judged where it stands too.
describe("inspectorEdit: an item in a turned folder", () => {
  const s = Math.SQRT1_2;
  // A folder 10 m north and 2 m up, turned a quarter about up (its north
  // to the station's west), holding a picture 5 m north and 1 m up in it:
  // 10 m north, 5 m west and 3 m up of the anchor in the station's frame.
  const station = {
    ...STATIONS[0]!,
    children: [
      {
        id: "f",
        kind: "folder",
        pose: { position: [10, 2, 0], rotation: [0, s, 0, s] },
        children: [
          {
            id: "deep",
            kind: "picture",
            view: "plane",
            image: "deep-photo",
            widthM: 1,
            createdAtIso: AT,
            pose: { position: [5, 1, 0], rotation: [0, 0, 0, 1] },
          },
        ],
      },
    ],
  } as unknown as TourStation;
  const typed = (field: string, value: string) =>
    inspectorEdit({
      selected: "deep",
      stations: [station],
      origin: ORIGIN,
      field,
      value,
    });

  // Why: the inspector shows an item in a folder where it stands from the
  // anchor, so a typed offset is read in that same frame and written
  // where it names in the world; reading it in the folder's frame would
  // move the item by the folder's pose.
  it("reads a typed offset in the station's frame, its folder composed in", () => {
    // East 3: from 5 m west to 3 m east, north and height kept.
    const moved = typed("east", "3");
    if (moved.kind !== "scene" || moved.edit.kind !== "pose") {
      throw new Error(`not a pose: ${JSON.stringify(moved)}`);
    }
    expect(moved.edit.ref).toEqual({ kind: "block", id: "deep" });
    const local = localPoseOf(moved.edit.geo, station.geo);
    for (const [i, w] of [10, 3, 3].entries()) {
      expect(local.position[i]).toBeCloseTo(w, 3);
    }
    // Its north as it stands, 10: nothing to write.
    expect(typed("north", "10")).toEqual({ kind: "none" });
    // A height of 4: 4 m over the anchor.
    const lifted = typed("height", "4");
    if (lifted.kind !== "height") throw new Error("not a height");
    expect(lifted.alt).toBeCloseTo(station.geo.alt + 4, 6);
    // A heading typed against its heading in the station (the folder's
    // quarter turn): typing that heading again writes nothing.
    expect(typed("heading", "-90")).toEqual({ kind: "none" });
    expect(typed("heading", "0")).toEqual({
      kind: "turn",
      selection: "deep",
      deg: 90,
    });
  });

  it("judges its ground where it stands, through the folder", () => {
    // It stands 3 m over the anchor: on ground 3 m up it is on it already.
    const flat = (alt: number) => () => alt;
    const at = (which: "ground" | "ground-items", alt: number) =>
      groundEdit({
        selected: which === "ground" ? "deep" : "station:a",
        stations: [station],
        which,
        groundAt: flat(alt),
      });
    expect(at("ground", station.geo.alt + 3)).toEqual({ kind: "none" });
    expect(at("ground-items", station.geo.alt + 3)).toEqual({ kind: "none" });
    expect(at("ground", station.geo.alt)).toEqual({
      kind: "ground-items",
      items: [{ id: "deep", alt: station.geo.alt }],
    });
  });
});

// Why: a folder's inspector shows its origin and heading in its station's
// frame and the factor its items are drawn at, so what is typed there must
// move, turn or scale the folder itself, its items following; written as
// an item's edit, it would move one item out of its group.
describe("inspectorEdit: a turned folder", () => {
  const s = Math.SQRT1_2;
  // A folder 10 m north and 2 m up, turned a quarter about up.
  const station = {
    ...STATIONS[0]!,
    children: [
      {
        id: "f",
        kind: "folder",
        pose: { position: [10, 2, 0], rotation: [0, s, 0, s] },
        children: [
          {
            id: "deep",
            kind: "shortText",
            view: "pin",
            caption: "Deep",
            createdAtIso: AT,
            pose: { position: [5, 1, 0], rotation: [0, 0, 0, 1] },
          },
        ],
      },
    ],
  } as unknown as TourStation;
  const typed = (field: string, value: string, selected = "folder:f") =>
    inspectorEdit({
      selected,
      stations: [station],
      origin: ORIGIN,
      field,
      value,
    });
  const poseOf = (field: string, value: string) => {
    const out = typed(field, value);
    if (out.kind !== "scene" || out.edit.kind !== "pose") {
      throw new Error(`not a pose: ${JSON.stringify(out)}`);
    }
    expect(out.edit.ref).toEqual({ kind: "folder", id: "f" });
    return localPoseOf(out.edit.geo, station.geo);
  };

  it("writes a typed scale as the folder's, and nothing for the one it has", () => {
    expect(typed("scale", "2")).toEqual({
      kind: "scene",
      edit: { kind: "extent", ref: { kind: "folder", id: "f" }, value: 2 },
    });
    expect(typed("scale", "1")).toEqual({ kind: "none" });
    expect(typed("scale", "big")).toEqual({
      kind: "invalid",
      reason: "Type a number, like 12.5",
    });
  });

  it("moves the folder to a typed offset or height in its station's frame, and turns it to a typed heading", () => {
    for (const [field, value, want] of [
      ["east", "3", [10, 2, 3]],
      ["north", "-4", [-4, 2, 0]],
      ["height", "4", [10, 4, 0]],
    ] as const) {
      const local = poseOf(field, value);
      for (const [i, w] of want.entries()) {
        expect(local.position[i]).toBeCloseTo(w, 3);
      }
    }
    expect(typed("north", "10")).toEqual({ kind: "none" });
    expect(typed("heading", "-90")).toEqual({ kind: "none" });
    expect(typed("heading", "0")).toEqual({
      kind: "turn",
      selection: "folder:f",
      deg: 90,
    });
  });

  it("has nowhere to write for a field a folder has not, or a folder the tour lacks", () => {
    expect(typed("title", "Benches")).toEqual({ kind: "nowhere" });
    expect(typed("size", "2")).toEqual({ kind: "nowhere" });
    expect(typed("scale", "2", "folder:nope")).toEqual({ kind: "nowhere" });
  });
});

describe("inspectorEdit: a picture's viewpoint", () => {
  const VIEWPOINT = {
    position: [6, 1.6, 0],
    rotation: [0, 0, 0, 1],
    hfovDeg: 56,
    distanceM: 6,
  } as const;
  const stations = [
    {
      ...STATIONS[0],
      ...stationContent([
        {
          id: "pic",
          kind: "picture",
          view: "thenNow",
          image: "img",
          widthM: 1,
          viewpoint: VIEWPOINT,
          createdAtIso: AT,
          pose: { position: [0, 1.5, 0], rotation: [0, 0, 0, 1] },
        },
        {
          id: "vid",
          kind: "video",
          view: "standHere",
          video: "clip",
          transcript: "Hello",
          widthM: 2,
          viewpoint: VIEWPOINT,
          createdAtIso: AT,
          pose: { position: [0, 1.5, 0], rotation: [0, 0, 0, 1] },
        },
        {
          id: "bare",
          kind: "picture",
          view: "plane",
          image: "img",
          widthM: 1,
          createdAtIso: AT,
          pose: { position: [0, 1.5, 0], rotation: [0, 0, 0, 1] },
        },
      ]),
    },
  ] as unknown as TourStation[];
  const typed = (selected: string, field: string, value: string) =>
    inspectorEdit({ selected, stations, origin: ORIGIN, field, value });

  // Why: a typed viewpoint value must reach the viewpoint, not the
  // picture's own pose: "North 2" moves where the visitor stands, and the
  // lens typed past its bound is kept inside it.
  it("writes one typed value into the picture's viewpoint", () => {
    expect(typed("pic", "vp-north", "2")).toEqual({
      kind: "viewpoint",
      id: "pic",
      viewpoint: { ...VIEWPOINT, position: [2, 1.6, 0] },
    });
    expect(typed("pic", "vp-lens", "500")).toMatchObject({
      kind: "viewpoint",
      viewpoint: { hfovDeg: 120 },
    });
  });

  // Why: a stand-here video's viewpoint is typed with the same fields as
  // a picture's, and must reach the video's viewpoint the same way.
  it("writes one typed value into a video's viewpoint", () => {
    expect(typed("vid", "vp-east", "3")).toEqual({
      kind: "viewpoint",
      id: "vid",
      viewpoint: { ...VIEWPOINT, position: [6, 1.6, 3] },
    });
  });

  it("writes nothing for the value it holds, has nowhere for a picture without one or a field it does not know, and says a word in words", () => {
    expect(typed("pic", "vp-lens", "56")).toEqual({ kind: "none" });
    expect(typed("bare", "vp-north", "2")).toEqual({ kind: "nowhere" });
    expect(typed("pic", "vp-roll", "2")).toEqual({ kind: "nowhere" });
    expect(typed("pic", "vp-north", "far")).toMatchObject({ kind: "invalid" });
  });
});
