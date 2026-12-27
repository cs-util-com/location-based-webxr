/**
 * Why these tests matter: the picker must never offer to write a view the
 * tour format cannot store (Screen only and Captions are the visitor's own
 * choices today), must say why when a creator picks one, and must offer a
 * narration exactly when Captions lack one.
 */
import { describe, expect, it } from "vitest";

import {
  segmentRefusal,
  stepSegment,
  viewLabel,
  viewPickerModel,
} from "./view-picker.js";

describe("viewPickerModel", () => {
  it("presses Reading sign for a reading text and describes it", () => {
    const m = viewPickerModel({ view: "reading", hasNarration: false });
    expect(m.segments.map((s) => [s.id, s.pressed, s.dimmed])).toEqual([
      ["reading", true, false],
      ["silent", false, true],
      ["captions", false, true],
    ]);
    expect(m.description).toMatch(/^A sign stands at the station/);
    expect(m.description).not.toMatch(/listen/);
    expect(m.offerNarration).toBe(false);
  });

  it("mentions listening once the text has a narration", () => {
    const m = viewPickerModel({ view: "reading", hasNarration: true });
    expect(m.description).toMatch(/listen while the words light up/);
  });

  it("explains a dimmed choice, offering a narration only for Captions without one", () => {
    const noVoice = viewPickerModel({
      view: "reading",
      hasNarration: false,
      asked: "captions",
    });
    expect(noVoice.description).toMatch(/need a narration/);
    // Captions now show in the box at the bottom, not in a strip.
    expect(noVoice.description).toMatch(/in the box at the bottom/);
    expect(noVoice.offerNarration).toBe(true);
    const voice = viewPickerModel({
      view: "reading",
      hasNarration: true,
      asked: "captions",
    });
    expect(voice.offerNarration).toBe(false);
    expect(voice.description).toMatch(/own choice/);
    // With a voice the line points to the Narration section's words row,
    // the one choice about the words a tour can store.
    expect(voice.description).toMatch(/Narration section/);
    expect(voice.description).toMatch(/on the sign/);
    const silent = viewPickerModel({
      view: "reading",
      hasNarration: false,
      asked: "silent",
    });
    expect(silent.offerNarration).toBe(false);
    expect(silent.description).toMatch(/Screen only/);
  });

  it("names no Narration section, and offers none, on a page without it", () => {
    // Why: "the Narration section below has that choice" sent a creator
    // looking for a section that page does not draw.
    for (const hasNarration of [true, false]) {
      const m = viewPickerModel({
        view: "reading",
        hasNarration,
        asked: "captions",
        narrationHere: false,
      });
      expect(m.offerNarration).toBe(false);
      expect(m.description).toMatch(/in the box at the bottom/);
      expect(m.description).not.toMatch(/Narration section|below/);
    }
  });

  it("presses nothing for a stored lectern or card, and says so", () => {
    for (const view of ["lectern", "card"]) {
      const m = viewPickerModel({ view, hasNarration: false });
      expect(m.segments.some((s) => s.pressed)).toBe(false);
      expect(m.description).toMatch(/Choose Reading sign/);
    }
  });

  it("lets only Reading sign be chosen", () => {
    expect(segmentRefusal("reading", false)).toBeNull();
    expect(segmentRefusal("silent", true)).not.toBeNull();
    expect(segmentRefusal("captions", true)).not.toBeNull();
  });
});

describe("viewLabel", () => {
  // Why: the preview's head names the text's view; it read "Reading sign"
  // for a text on a reading stand or in the station's card too.
  it("names each stored view, and a view it does not know as a long text", () => {
    expect(viewLabel("reading")).toBe("Reading sign");
    expect(viewLabel("lectern")).toBe("Reading stand");
    expect(viewLabel("card")).toBe("Station card");
    expect(viewLabel("something-new")).toBe("Long text");
  });
});

describe("stepSegment", () => {
  it("moves along the segments and wraps round", () => {
    expect(stepSegment("reading", 1)).toBe("silent");
    expect(stepSegment("captions", 1)).toBe("reading");
    expect(stepSegment("reading", -1)).toBe("captions");
  });
});
