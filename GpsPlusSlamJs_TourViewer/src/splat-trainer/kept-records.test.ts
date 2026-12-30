import { describe, expect, it } from "vitest";

import {
  fileOf,
  isNumber,
  isText,
  judgeRecord,
  listOf,
  oneOf,
  orNull,
  type Readers,
  shaped,
} from "./kept-records.js";

interface Kept {
  readonly version: number;
  readonly file: string;
  readonly note: string | null;
  readonly sizes: readonly number[];
  readonly end: "itself" | "stopped";
}
const isKept = shaped<Kept>({
  version: isNumber,
  file: fileOf(".ply"),
  note: orNull(isText),
  sizes: listOf(isNumber),
  end: oneOf("itself", "stopped"),
});
const OWN = 2;
const READERS: Readers<Kept> = {
  [OWN]: (raw) => (isKept(raw) ? (raw as unknown as Kept) : null),
};
const KEPT: Kept = {
  ...{ version: OWN, file: "a.ply", note: null, sizes: [3, 4], end: "itself" },
};
const judge = (value: unknown) =>
  judgeRecord(JSON.stringify(value), READERS, OWN).kind;

describe("judgeRecord", () => {
  // Why this test matters: a record the page wrote itself must come back
  // as it was, or a finished splat is trained again.
  it("reads back a whole record, and keeps fields it does not know", () => {
    const more = { ...KEPT, addedLater: 1 };
    expect(judgeRecord(JSON.stringify(more), READERS, OWN)).toEqual({
      kind: "ok",
      record: more,
    });
  });

  // Why this test matters: a damaged record may be replaced, a newer one
  // never. A newer page's record may hold none of today's fields, so the
  // version is asked before any field is.
  it("asks for JSON first, then the version, then the fields", () => {
    expect(judgeRecord("{ torn", READERS, OWN).kind).toBe("damaged");
    expect(judgeRecord("", READERS, OWN).kind).toBe("damaged");
    expect(judge({ version: OWN + 1, other: [] })).toBe("newer");
    expect(judge({ version: OWN })).toBe("damaged");
    for (const noVersion of [null, 7, [], {}, { version: "2" }]) {
      expect(judge(noVersion)).toBe("damaged");
    }
  });

  // Why this test matters: "newer" closes a run for good to every page
  // there is, and "older" keeps a record from ever being replaced. A torn
  // or edited version must do neither.
  it("calls a version that is no whole number of 0 or more damaged", () => {
    for (const version of [1.5, -1, 0.5, "2", null, undefined, true, [2]]) {
      expect(judge({ ...KEPT, version }), String(version)).toBe("damaged");
    }
    // JSON can hold a number that is read as infinity.
    for (const version of ["1e999", "-1e999"]) {
      expect(judgeRecord(`{"version":${version}}`, READERS, OWN).kind).toBe(
        "damaged",
      );
    }
  });

  // Why this test matters: a damaged record's run is lost. A later page must
  // read what an earlier one kept by the earlier rules, and a version nobody
  // left a reader for must not pass for damage.
  it("reads an older version by that version's rules, never as damaged", () => {
    const readers = {
      1: (raw: Readonly<Record<string, unknown>>) =>
        typeof raw["old"] === "string" ? { now: raw["old"] } : null,
      2: () => null,
    };
    expect(judgeRecord('{"version":1,"old":"x"}', readers, 2)).toEqual({
      kind: "ok",
      record: { now: "x" },
    });
    expect(judgeRecord('{"version":1}', readers, 2).kind).toBe("damaged");
    expect(judge({ ...KEPT, version: 0 })).toBe("older");
  });

  // Why this test matters: a field that is missing or of the wrong kind
  // must not reach the page as a number it draws or a file it opens.
  it("calls a record with any field missing or wrong damaged", () => {
    expect(judge(KEPT)).toBe("ok");
    expect(judge({ ...KEPT, note: "x", sizes: [], end: "stopped" })).toBe("ok");
    for (const field of ["file", "note", "sizes", "end"]) {
      for (const bad of [undefined, true]) {
        expect(judge({ ...KEPT, [field]: bad }), field).toBe("damaged");
      }
    }
    for (const file of ["../a.ply", "a.jpg"]) {
      expect(judge({ ...KEPT, file })).toBe("damaged");
    }
    expect(judge({ ...KEPT, sizes: [1, null] })).toBe("damaged");
  });
});
