import {
  PHOTO_POSITIONS_CALCULATION,
  PHOTO_POSITIONS_ENTRY,
  PHOTO_POSITIONS_LIMITS,
  readPhotoPositions,
  writePhotoPositions,
} from "gps-plus-slam-app-framework/ar/photo-positions-file";
import { describe, expect, it, vi } from "vitest";

import { buildSyntheticRecording } from "../test-support/synthetic-recording.js";
import { jobForCard } from "./gpu-trainer.js";
import { createLineUp } from "./line-up.js";
import {
  createPiecePositions,
  type PiecePositionsDeps,
} from "./piece-positions.js";
import { readRecordingPositions, readSplatInputs } from "./recording-reader.js";
import { joinPositions } from "./stored-positions.js";
import { TRAINER_DEFAULTS } from "./trainer-defaults.js";
import { windowPlanner } from "./window-plan.js";

/**
 * Why these tests matter: stored positions save minutes on a phone, but only
 * when they give the very job the calculation would have given; and whatever is
 * wrong with them may cost those minutes, never the run.
 */

const LENS = { fx: 40, fy: 41, cx: 31.5, cy: 23.5, k: 0.02, k2: -0.01 };
type Sent = {
  photos: {
    index: number;
    position: number[];
    rotation: number[];
    heldOut: boolean;
  }[];
};

/** A pose worker that moves every photo by 10 cm, or answers "not used". */
class PoseWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onmessageerror = null;
  onerror = null;
  constructor(readonly works: boolean) {}
  postMessage(message: unknown): void {
    const data = this.works
      ? {
          type: "done",
          photos: (message as Sent).photos.map((p) => ({
            ...{ index: p.index, rotation: p.rotation, heldOut: p.heldOut },
            position: [(p.position[0] ?? 0) + 0.1, p.position[1], 0.02],
            carried: p.index === 1,
          })),
          ...{ lens: LENS, report: null },
        }
      : { type: "not-used", reason: "too-few", message: "blank", report: null };
    queueMicrotask(() => this.onmessage?.({ data } as MessageEvent));
  }
  terminate(): void {}
}

interface Bed {
  /** Text of the zip's own positions; null writes none. */
  readonly inZip?: string | null;
  readonly folder?: string;
  readonly works?: boolean;
  /** The card holds this many photos. */
  readonly holds?: number;
  readonly kept?: Partial<PiecePositionsDeps["kept"]>;
  readonly lineUp?: PiecePositionsDeps["lineUp"];
}

async function bed(over: Bed = {}) {
  const folder = over.folder ?? "";
  const { file } = await buildSyntheticRecording({
    ...{ frames: 40, folder },
    extraEntries:
      typeof over.inZip === "string"
        ? [{ path: `${folder}${PHOTO_POSITIONS_ENTRY}`, data: over.inZip }]
        : [],
  });
  const read = await readSplatInputs(file);
  if (read.kind !== "read") throw new Error(read.reason);
  const { inputs } = read;
  const planned = windowPlanner()(inputs)[0];
  if (planned === undefined) throw new Error("no piece");
  const card = jobForCard(
    ...([inputs, planned, 1, TRAINER_DEFAULTS] as const),
    over.holds === undefined
      ? undefined
      : {
          maxBufferSize: over.holds * 64 * 48 * 8,
          maxStorageBufferBindingSize: over.holds * 64 * 48 * 8,
        },
  );
  if (card.kind !== "fits") throw new Error(card.detail);
  const { job } = card;
  const texts = new Map<string, string>();
  const lines: string[] = [];
  const fractions: number[] = [];
  let at = 0;
  const calculated = vi.fn(() => new PoseWorker(over.works ?? true));
  const place = createPiecePositions({
    inRecording: readRecordingPositions,
    kept: {
      recall: (key) => Promise.resolve(texts.get(key) ?? null),
      keep: (key, text) => Promise.resolve(void texts.set(key, text)),
      ...over.kept,
    },
    lineUp: () =>
      over.lineUp?.() ??
      Promise.resolve(
        createLineUp({
          spawn: calculated,
          photoSize: () => Promise.resolve({ width: 64, height: 48 }),
        }),
      ),
    library: () => "9.9.9",
    now: () => (at += 84_000),
  });
  const run = () =>
    place(
      {
        ...{ recording: file, inputs, planned, job },
        photos: job.photos.map(() => new Blob(["jpg"])),
      },
      {
        signal: new AbortController().signal,
        onFraction: (f) => fractions.push(f),
        say: (line) => lines.push(line),
      },
    );
  return { run, job, planned, inputs, texts, lines, fractions, calculated };
}

/** What a run without anything stored calculates, and the file it makes. */
async function fresh(over: Bed = {}) {
  const b = await bed(over);
  const made = await b.run();
  if (made.kind !== "corrected" || made.file === null) {
    throw new Error(b.lines.join());
  }
  return { ...b, made, file: made.file };
}

describe("the corrected positions of a piece", () => {
  it("are calculated where none are stored, and kept for the next opening", async () => {
    const first = await fresh();
    expect(first.lines).toEqual(["positions calculated in 84.0 s"]);
    expect(first.calculated).toHaveBeenCalledOnce();
    expect(first.fractions[0]).toBe(0);
    expect([...first.texts]).toEqual([
      [first.inputs.fingerprint.contentKey, first.file],
    ]);
    const read = readPhotoPositions(first.file);
    expect(read).toMatchObject({
      positions: {
        ...{ calculation: PHOTO_POSITIONS_CALCULATION, library: "9.9.9" },
        pieces: [{ lens: LENS, photoSize: { width: 64, height: 48 } }],
      },
    });
    const again = await first.run();
    expect(first.calculated).toHaveBeenCalledOnce();
    expect(first.lines[1]).toBe("positions kept from an earlier run");
    expect(again).toEqual(first.made);
  });

  // Why this test matters: this is the whole point. The job must be the same
  // to the last number, and nothing of the calculation may even start: no
  // worker, no stage on the page, and what the browser kept is not asked.
  it.each(["", "walk/"])(
    "come from the recording first, in the folder '%s'",
    async (folder) => {
      const { made, file } = await fresh();
      const recall = vi.fn(() => Promise.resolve(null));
      const b = await bed({ inZip: file, folder, kept: { recall } });
      const stored = await b.run();
      if (stored.kind !== "corrected") throw new Error(b.lines.join());
      expect(stored.bend).toEqual(made.bend);
      expect(stored.file).toBe(file);
      const plain = (job: typeof made.job) => ({
        ...job,
        photos: job.photos.map((p) => ({
          ...p,
          entry: p.entry.replace(/^walk\//, ""),
        })),
      });
      expect(plain(stored.job)).toEqual(plain(made.job));
      expect(b.lines).toEqual(["positions from the recording"]);
      expect(b.fractions).toEqual([]);
      expect(b.calculated).not.toHaveBeenCalled();
      expect(recall).not.toHaveBeenCalled();
      expect(b.texts.size).toBe(0);
    },
  );

  // Why this test matters: the recorder looks at every photo; a card with
  // little memory trains on some of them, and theirs must be those photos'.
  it("of the whole piece serve the part a small card trains on", async () => {
    const whole = await fresh();
    const b = await bed({ inZip: whole.file, holds: 32, folder: "walk/" });
    expect(b.job.photos.length).toBeLessThan(whole.job.photos.length);
    const part = await b.run();
    if (part.kind !== "corrected") throw new Error(b.lines.join());
    expect(b.calculated).not.toHaveBeenCalled();
    const byName = new Map(whole.made.job.photos.map((p) => [p.name, p]));
    expect(part.job.photos.map((p) => p.pose)).toEqual(
      part.job.photos.map((p) => byName.get(p.name)?.pose),
    );
    // Whoever gets the splat gets the place of every photo of the piece.
    expect(part.file).toBe(whole.file);
  });

  // Why this test matters: such a device would otherwise calculate at every
  // opening, since what it kept is never the whole piece.
  it("of that part are found again on the same card", async () => {
    const b = await fresh({ holds: 32 });
    await b.run();
    expect(b.calculated).toHaveBeenCalledOnce();
    expect(b.lines[1]).toBe("positions kept from an earlier run");
  });

  // Why this test matters: a copy of the recording with smaller photos keeps
  // the size its captures name; the stored lens counts in pixels of its own.
  it("bring the lens to the size of the photos", async () => {
    const { made, file } = await fresh();
    const read = readPhotoPositions(file);
    if (read.kind !== "read") throw new Error("not read");
    const twice = writePhotoPositions({
      ...read.positions,
      pieces: read.positions.pieces.map((p) => ({
        ...p,
        photoSize: { width: 128, height: 96 },
        lens: { ...LENS, fx: 80, fy: 82, cx: 63.5, cy: 47.5 },
      })),
    });
    const b = await bed({ inZip: twice });
    const stored = await b.run();
    if (stored.kind !== "corrected") throw new Error(b.lines.join());
    expect(stored.job.photos.map((p) => p.camera)).toEqual(
      made.job.photos.map((p) => p.camera),
    );
  });
});

describe("a walk of several pieces", () => {
  const readOf = (text: string) => {
    const read = readPhotoPositions(text);
    if (read.kind !== "read") throw new Error("not read");
    return read.positions;
  };

  // Why this test matters: each piece takes minutes. Kept in place of the one
  // before, all but the last would be calculated anew at every opening; and a
  // piece's own file must hold nothing of the others.
  it("keeps the positions of each, and gives each its own", async () => {
    const { file } = await fresh();
    const { pieces, ...rest } = readOf(file);
    const other = pieces.map((p) => ({
      ...p,
      photos: p.photos.map((f) => ({ ...f, file: `other/${f.file}` })),
    }));
    const b = await bed();
    const key = b.inputs.fingerprint.contentKey;
    b.texts.set(key, writePhotoPositions({ ...rest, pieces: other }));
    const made = await b.run();
    expect(made.kind === "corrected" && made.file).toBe(file);
    expect(readOf(b.texts.get(key) ?? "").pieces).toEqual([
      ...pieces,
      ...other,
    ]);
    await b.run();
    expect(b.calculated).toHaveBeenCalledOnce();
  });

  // Why this test matters: positions of another calculation beside new ones
  // would be believed under the new one's number.
  it("does not mix calculations, and holds each piece once", async () => {
    const { file } = await fresh();
    const { pieces, ...rest } = readOf(file);
    const calculation = PHOTO_POSITIONS_CALCULATION + 1;
    const old = writePhotoPositions({ ...rest, calculation, pieces });
    expect(joinPositions([file, old, "{ half", null, file])).toBe(file);
    expect(joinPositions([null, "{ half"])).toBeNull();
  });
});

describe("stored positions that cannot be used", () => {
  const otherCalculation = async () => {
    const read = readPhotoPositions((await fresh()).file);
    if (read.kind !== "read") throw new Error("not read");
    return writePhotoPositions({
      ...read.positions,
      calculation: PHOTO_POSITIONS_CALCULATION + 1,
    });
  };
  const foldedLens = async () => {
    const read = readPhotoPositions((await fresh()).file);
    if (read.kind !== "read") throw new Error("not read");
    return writePhotoPositions({
      ...read.positions,
      pieces: read.positions.pieces.map((p) => ({
        ...p,
        lens: { ...p.lens, k: -5 },
      })),
    });
  };
  it.each<[string, () => string | Promise<string>, RegExp]>([
    ["damaged", () => "{ half", /not JSON/],
    ["of another calculation", otherCalculation, /another calculation/],
    ["with a lens that folds back", foldedLens, /folds back/],
    [
      "larger than such a file may be",
      () => " ".repeat(PHOTO_POSITIONS_LIMITS.maxChars + 1),
      // The zip reader's words: the entry was not in memory as text.
      /inside the zip is too large/,
    ],
  ])("in the recording: %s", async (_what, text, why) => {
    const b = await bed({ inZip: await text() });
    expect(await b.run()).toEqual((await fresh()).made);
    expect(b.lines).toHaveLength(2);
    expect(b.lines[0]).toMatch(
      /^the positions in the recording are not used: /,
    );
    expect(b.lines[0]).toMatch(why);
    expect(b.lines[1]).toBe("positions calculated in 84.0 s");
  });

  it("give way to what the browser kept", async () => {
    const { file, made } = await fresh();
    const b = await bed({
      inZip: "{ half",
      kept: { recall: () => Promise.resolve(file) },
    });
    expect(await b.run()).toEqual(made);
    expect(b.calculated).not.toHaveBeenCalled();
    expect(b.lines[1]).toBe("positions kept from an earlier run");
  });

  it("in the browser: calculated again, and replaced", async () => {
    const b = await bed();
    b.texts.set(b.inputs.fingerprint.contentKey, "{ half");
    const made = await b.run();
    expect(b.lines).toEqual([
      "the positions kept in the browser are not used: The photo positions are not JSON.",
      "positions calculated in 84.0 s",
    ]);
    expect([...b.texts.values()]).toEqual([
      made.kind === "corrected" ? made.file : null,
    ]);
  });
});

describe("a browser storage that does not work", () => {
  it("costs the calculation, and never the run: full", async () => {
    const full = new DOMException("the disk is full", "QuotaExceededError");
    const b = await bed({ kept: { keep: () => Promise.reject(full) } });
    expect(await b.run()).toEqual((await fresh()).made);
    expect(b.lines).toEqual([
      "positions calculated in 84.0 s",
      "the positions could not be kept in the browser: the disk is full",
    ]);
  });

  it("costs the calculation, and never the run: not readable", async () => {
    const gone = () => Promise.reject(new Error("no storage"));
    const b = await bed({ kept: { recall: gone, keep: gone } });
    expect((await b.run()).kind).toBe("corrected");
    expect(b.lines[0]).toBe(
      "the positions kept in the browser are not used: no storage",
    );
  });
});

describe("a calculation that gives nothing", () => {
  it("leaves the recorded positions, says why, and keeps nothing", async () => {
    const b = await bed({ works: false });
    expect(await b.run()).toEqual({ kind: "recorded" });
    expect(b.lines).toEqual([
      expect.stringMatching(/^positions as recorded: .*blank.*84\.0 s/),
    ]);
    expect(b.texts.size).toBe(0);
  });

  // Why this test matters: the calculation's code is fetched only now, and a
  // phone that has gone offline must still get its splat.
  it("leaves the recorded positions when its code cannot be fetched", async () => {
    const lineUp = () => Promise.reject(new Error("no network"));
    const b = await bed({ lineUp });
    expect(await b.run()).toEqual({ kind: "recorded" });
    expect(b.lines).toEqual([expect.stringMatching(/recorded: no network/)]);
  });
});
