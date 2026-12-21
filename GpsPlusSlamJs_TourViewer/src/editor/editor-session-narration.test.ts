/**
 * Why these tests matter: a narration is two files beside the block - the
 * voice (an audio asset at `content/<id>.<ext>`) and its read-along text
 * (`timing/<blockId>.json`) - and the session is what turns the Narration
 * section's changes into them. Each change must be one undo step, the
 * save must write the voice's bytes and the timing in the same zip as the
 * `tour.json` naming them (a zip naming a file it lacks does not open),
 * and every refusal must change nothing. The timing as it stands is read
 * from the opened file before any save and from the newest save after
 * one; a timing that cannot be read is said, never treated as none.
 * Real zips, read back with the viewer's opener.
 */
import { packFilesAsZip } from "gps-plus-slam-app-framework/storage";
import { readStoredEntryBytes } from "gps-plus-slam-app-framework/test-utils/zip-central-directory";
import {
  parseTourManifest,
  serializeTourManifest,
  type TourAsset,
  type TourObject,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { TOUR_TIMING_MAX_BYTES } from "gps-plus-slam-app-framework/ar/tour-timing";
import { beforeAll, describe, expect, it } from "vitest";

import { openTourFile } from "../tour-session.js";
import { editorStore } from "../test-support/editor-store.js";
import { tourOf, withWorldObjects } from "../test-support/tour-of.js";
import { importTiming } from "./narration/timing-import.js";
import { createEditorSession, NOT_IN_TOUR } from "./editor-session.js";

beforeAll(() => {
  editorStore();
});

const BODY = "The mill turned all day. The miller slept at night.";
const VTT = [
  "WEBVTT",
  "",
  "00:00.000 --> 00:02.000",
  "The mill turned all day.",
  "",
  "00:02.000 --> 00:04.000",
  "The miller slept at night.",
  "",
].join("\n");

const ESSAY: TourObject = {
  id: "t1",
  kind: "longText",
  view: "reading",
  title: "The mill",
  body: BODY,
  createdAtIso: "2026-10-31T00:00:00.000Z",
  geo: { lat: 48.52, lon: 9.05, alt: 340, rotation: [0, 0, 0, 1] },
};

const PIN: TourObject = {
  id: "p1",
  kind: "shortText",
  view: "pin",
  caption: "A pin",
  createdAtIso: "2026-10-31T00:00:00.000Z",
  geo: { lat: 48.52, lon: 9.05, alt: 340, headingDeg: 0 },
};

/** The timing of `VTT` for `BODY`, compact. */
async function timingText(): Promise<string> {
  const done = await importTiming(BODY, VTT, "en");
  if (done.timing === null) throw new Error("the fixture does not line up");
  return JSON.stringify(done.timing);
}

async function editorOf(
  objects: readonly TourObject[],
  files: readonly { path: string; data: string }[] = [],
  assets: TourAsset[] = [],
) {
  const manifest = tourOf(objects, { assets });
  const zip = await packFilesAsZip([
    { path: "tour.json", data: serializeTourManifest(manifest) },
    ...files,
  ]);
  const session = await openTourFile(
    new File([zip], "tour.zip", { type: "application/zip" }),
  );
  const editor = createEditorSession({ session, manifest, levels: new Map() });
  return { session, editor };
}

function entryText(bytes: Uint8Array, name: string): string {
  return new TextDecoder().decode(readStoredEntryBytes(bytes, name));
}

describe("a narration added in the editor", () => {
  it("writes the voice and the timing in the same save as the tour naming them", async () => {
    const { session, editor } = await editorOf([ESSAY]);
    const voice = new Blob(["RIFF-voice-bytes"], { type: "audio/wav" });
    expect(
      await editor.editNarration("t1", {
        kind: "voice",
        file: voice,
        fileName: "Mill Voice.WAV",
        durationMs: 4000,
      }),
    ).toEqual({ kind: "edited" });
    const text = await timingText();
    expect(await editor.editNarration("t1", { kind: "timing", text })).toEqual({
      kind: "edited",
    });
    // One text changed: a page counts each object once, however many of
    // its parts (here its voice and its timing) changed (`changeCount`).
    expect(editor.changeCount()).toBe(1);
    expect(await editor.narration("t1")).toEqual({
      kind: "narration",
      hasVoice: true,
      audioId: expect.any(String),
      durationMs: 4000,
      timingText: text,
      timingUnread: false,
      synthetic: false,
      voiceCredit: "",
      words: null,
      view: "reading",
    });

    const saved = await editor.save({ keepScan: false });
    const bytes = new Uint8Array(await saved.blob.arrayBuffer());
    const tour = withWorldObjects(
      parseTourManifest(JSON.parse(entryText(bytes, "tour.json"))),
    );
    const essay = tour.objects.find((o) => o.id === "t1");
    if (essay?.kind !== "longText" || essay.narration === undefined) {
      throw new Error("the essay lost its narration");
    }
    expect(essay.narration.timing).toBe("timing/t1.json");
    expect(essay.narration.durationMs).toBe(4000);
    const asset = tour.assets.find((a) => a.id === essay.narration?.audio);
    expect(asset?.kind).toBe("audio");
    expect(asset?.path).toMatch(/^content\/[\w-]+\.wav$/);
    expect(entryText(bytes, asset?.path ?? "")).toBe("RIFF-voice-bytes");
    expect(entryText(bytes, "timing/t1.json")).toBe(text);
    expect(editor.changeCount()).toBe(0);

    // After the save the timing is read from the newest bytes.
    expect((await editor.narration("t1")).kind).toBe("narration");
    await session.close();
  });

  it("undoes the timing and the voice one step each", async () => {
    const { session, editor } = await editorOf([ESSAY]);
    await editor.editNarration("t1", {
      kind: "voice",
      file: new Blob(["v"]),
      fileName: "v.mp3",
    });
    await editor.editNarration("t1", {
      kind: "timing",
      text: await timingText(),
    });
    editor.undo();
    expect(await editor.narration("t1")).toMatchObject({
      hasVoice: true,
      timingText: null,
    });
    editor.undo();
    expect(await editor.narration("t1")).toMatchObject({ hasVoice: false });
    expect(editor.changeCount()).toBe(0);
    await session.close();
  });

  it("takes the timing off and keeps the voice, and the save writes no timing entry", async () => {
    const { session, editor } = await editorOf([ESSAY]);
    await editor.editNarration("t1", {
      kind: "voice",
      file: new Blob(["v"]),
      fileName: "v.ogg",
    });
    await editor.editNarration("t1", {
      kind: "timing",
      text: await timingText(),
    });
    expect(await editor.editNarration("t1", { kind: "removeTiming" })).toEqual({
      kind: "edited",
    });
    expect(await editor.editNarration("t1", { kind: "removeTiming" })).toEqual({
      kind: "unchanged",
    });
    const saved = await editor.save({ keepScan: false });
    const bytes = new Uint8Array(await saved.blob.arrayBuffer());
    expect(readStoredEntryBytes(bytes, "timing/t1.json")).toBeUndefined();
    expect(await editor.narration("t1")).toMatchObject({
      hasVoice: true,
      timingText: null,
    });
    await session.close();
  });
});

describe("a narration the opened tour carries", () => {
  it("reads its timing from the opened file, and removing the voice takes both off as one step", async () => {
    const text = await timingText();
    const narrated: TourObject = {
      ...ESSAY,
      narration: { audio: "voice", timing: "timing/t1.json", synthetic: false },
    };
    const { session, editor } = await editorOf(
      [narrated],
      [
        { path: "content/voice.mp3", data: "voice" },
        { path: "timing/t1.json", data: text },
      ],
      [{ id: "voice", path: "content/voice.mp3", kind: "audio" }],
    );
    expect(await editor.narration("t1")).toMatchObject({
      hasVoice: true,
      audioId: "voice",
      timingText: text,
    });
    expect(await editor.editNarration("t1", { kind: "removeVoice" })).toEqual({
      kind: "edited",
    });
    expect(await editor.narration("t1")).toMatchObject({
      hasVoice: false,
      audioId: null,
      timingText: null,
    });
    editor.undo();
    expect(await editor.narration("t1")).toMatchObject({
      hasVoice: true,
      timingText: text,
    });
    await session.close();
  });
});

describe("what editNarration refuses, changing nothing", () => {
  it("refuses an unknown id, a block that is not a long text, a file that is not a sound, a timing without a voice and one over the cap", async () => {
    const { session, editor } = await editorOf([ESSAY, PIN]);
    expect(await editor.narration("ghost")).toEqual({
      kind: "refused",
      reason: NOT_IN_TOUR,
    });
    expect(await editor.narration("p1")).toMatchObject({ kind: "refused" });
    expect(
      await editor.editNarration("p1", {
        kind: "voice",
        file: new Blob(["v"]),
        fileName: "v.mp3",
      }),
    ).toMatchObject({ kind: "refused" });
    expect(
      await editor.editNarration("t1", {
        kind: "voice",
        file: new Blob(["v"]),
        fileName: "notes.txt",
      }),
    ).toMatchObject({ kind: "refused" });
    expect(
      await editor.editNarration("t1", { kind: "timing", text: "{}" }),
    ).toMatchObject({ kind: "refused" });
    await editor.editNarration("t1", {
      kind: "voice",
      file: new Blob(["v"]),
      fileName: "v.mp3",
    });
    const before = editor.changeCount();
    expect(
      await editor.editNarration("t1", {
        kind: "timing",
        text: "x".repeat(TOUR_TIMING_MAX_BYTES + 1),
      }),
    ).toMatchObject({ kind: "refused" });
    expect(editor.changeCount()).toBe(before);
    await session.close();
  });
});

describe("the bytes the next save adds", () => {
  it("counts a timing text written since the last save", async () => {
    // Why: the archive room check and the autosave cap judge the next save
    // by `addedBytes`; a new timing is an entry that save writes too.
    const { session, editor } = await editorOf([ESSAY]);
    await editor.editNarration("t1", {
      kind: "voice",
      file: new Blob(["RIFF-voice-bytes"], { type: "audio/wav" }),
      fileName: "v.wav",
    });
    const voiceOnly = editor.addedBytes();
    expect(voiceOnly).toBe(16);
    const text = await timingText();
    await editor.editNarration("t1", { kind: "timing", text });
    expect(editor.addedBytes()).toBe(
      voiceOnly + new TextEncoder().encode(text).byteLength,
    );
    await editor.save({ keepScan: false });
    expect(editor.addedBytes()).toBe(0);
    await session.close();
  });
});

describe("the bytes the next save adds, once no step names a file", () => {
  it("counts no voice the save would not write", async () => {
    // Why: the autosave's cap is judged on these bytes. A voice an undo
    // took out, whose redo a later edit dropped, is named by nothing: the
    // save leaves it out, so it must not keep the tour over the cap.
    const { session, editor } = await editorOf([ESSAY]);
    const opened = editor.nextSaveBytes();
    await editor.editNarration("t1", {
      kind: "voice",
      file: new Blob(["RIFF-voice-bytes"], { type: "audio/wav" }),
      fileName: "v.wav",
    });
    expect(editor.nextSaveBytes()).toBe(opened + 16);
    // Its redo names the file: the save still writes it.
    expect(editor.undo()).toMatchObject({ kind: "undone" });
    expect(editor.nextSaveBytes()).toBe(opened + 16);
    expect(editor.setNeedsNoGps(!editor.needsNoGps())).toMatchObject({
      kind: "changed",
    });
    expect(editor.redo()).toMatchObject({ kind: "nothing" });
    expect(editor.nextSaveBytes()).toBe(opened);
    // The archive room check stays on the safe side: every file brought in.
    expect(editor.addedBytes()).toBe(16);
    await session.close();
  });
});

describe("who speaks the voice", () => {
  const voiced = async () => {
    const opened = await editorOf([ESSAY]);
    await opened.editor.editNarration("t1", {
      kind: "voice",
      file: new Blob(["v"]),
      fileName: "v.mp3",
    });
    return opened;
  };

  // Why: the credit and the synthetic mark describe one recording. A
  // replaced voice may be another speaker, so keeping them would credit
  // the new speaker with the old one's name (or call a person synthetic);
  // one undo brings the old voice back with both.
  it("clears the credit and the synthetic mark when the voice is replaced, and one undo brings both back", async () => {
    const { session, editor } = await voiced();
    await editor.editNarration("t1", { kind: "synthetic", synthetic: true });
    await editor.editNarration("t1", {
      kind: "voiceCredit",
      text: "Read by Anna Berg",
    });
    const before = await editor.narration("t1");
    if (before.kind !== "narration") throw new Error(before.reason);
    expect(
      await editor.editNarration("t1", {
        kind: "voice",
        file: new Blob(["w"]),
        fileName: "w.mp3",
      }),
    ).toEqual({ kind: "edited" });
    const after = await editor.narration("t1");
    if (after.kind !== "narration") throw new Error(after.reason);
    expect(after).toMatchObject({
      hasVoice: true,
      synthetic: false,
      voiceCredit: "",
    });
    expect(after.audioId).not.toBe(before.audioId);

    editor.undo();
    expect(await editor.narration("t1")).toMatchObject({
      audioId: before.audioId,
      synthetic: true,
      voiceCredit: "Read by Anna Berg",
    });
    await session.close();
  });

  // Why: a voice file brought in is a recording until the creator says
  // otherwise - the editor has no speech tool of its own that would know.
  it("reads a new voice as a person's, with no credit", async () => {
    const { session, editor } = await voiced();
    expect(await editor.narration("t1")).toMatchObject({
      synthetic: false,
      voiceCredit: "",
    });
    await session.close();
  });

  // Why: the mark and the credit are what a visitor is told about the
  // voice. Each is one undo step, stored in the form the format takes
  // (trimmed, single-spaced, capped; empty means none), and written by
  // the save.
  it("sets the synthetic mark and the credit one step each, normalised, undone in turn, and saved", async () => {
    const { session, editor } = await voiced();
    const steps = editor.changeCount();
    expect(
      await editor.editNarration("t1", { kind: "synthetic", synthetic: true }),
    ).toEqual({ kind: "edited" });
    expect(
      await editor.editNarration("t1", { kind: "synthetic", synthetic: true }),
    ).toEqual({ kind: "unchanged" });
    expect(
      await editor.editNarration("t1", {
        kind: "voiceCredit",
        text: "  Read by   Anna Berg ",
      }),
    ).toEqual({ kind: "edited" });
    expect(
      await editor.editNarration("t1", {
        kind: "voiceCredit",
        text: "Read by Anna Berg",
      }),
    ).toEqual({ kind: "unchanged" });
    expect(await editor.narration("t1")).toMatchObject({
      synthetic: true,
      voiceCredit: "Read by Anna Berg",
    });
    expect(editor.changeCount()).toBe(steps);

    const saved = await editor.save({ keepScan: false });
    const bytes = new Uint8Array(await saved.blob.arrayBuffer());
    const tour = withWorldObjects(
      parseTourManifest(JSON.parse(entryText(bytes, "tour.json"))),
    );
    const essay = tour.objects.find((o) => o.id === "t1");
    expect(essay?.kind === "longText" ? essay.narration : null).toMatchObject({
      synthetic: true,
      voiceCredit: "Read by Anna Berg",
    });

    editor.undo();
    expect(await editor.narration("t1")).toMatchObject({
      synthetic: true,
      voiceCredit: "",
    });
    editor.undo();
    expect(await editor.narration("t1")).toMatchObject({
      synthetic: false,
      hasVoice: true,
    });
    await session.close();
  });

  it("takes the credit off when it is emptied, and cuts one over the cap", async () => {
    const { session, editor } = await voiced();
    await editor.editNarration("t1", { kind: "voiceCredit", text: "Anna" });
    expect(
      await editor.editNarration("t1", { kind: "voiceCredit", text: "   " }),
    ).toEqual({ kind: "edited" });
    expect(await editor.narration("t1")).toMatchObject({ voiceCredit: "" });
    expect(
      await editor.editNarration("t1", { kind: "voiceCredit", text: "" }),
    ).toEqual({ kind: "unchanged" });
    await editor.editNarration("t1", {
      kind: "voiceCredit",
      text: "y".repeat(250),
    });
    expect(await editor.narration("t1")).toMatchObject({
      voiceCredit: "y".repeat(200),
    });
    await session.close();
  });

  it("refuses both without a voice, changing nothing", async () => {
    const { session, editor } = await editorOf([ESSAY, PIN]);
    for (const change of [
      { kind: "synthetic", synthetic: true },
      { kind: "voiceCredit", text: "Anna" },
    ] as const) {
      expect(await editor.editNarration("t1", change)).toMatchObject({
        kind: "refused",
      });
      expect(await editor.editNarration("p1", change)).toMatchObject({
        kind: "refused",
      });
    }
    expect(editor.changeCount()).toBe(0);
    await session.close();
  });

  // Why: the format takes a credit as written, spaces and all, but the
  // document's guard takes only the stored form. A tour opened with such
  // a credit must still take every narration edit, its credit stored
  // normalised by the first.
  it("still edits a narration whose opened credit is not in the stored form", async () => {
    const narrated: TourObject = {
      ...ESSAY,
      narration: {
        audio: "voice",
        synthetic: true,
        voiceCredit: "  Read by  Anna ",
      },
    };
    const { session, editor } = await editorOf(
      [narrated],
      [{ path: "content/voice.mp3", data: "voice" }],
      [{ id: "voice", path: "content/voice.mp3", kind: "audio" }],
    );
    expect(
      await editor.editNarration("t1", {
        kind: "timing",
        text: await timingText(),
      }),
    ).toEqual({ kind: "edited" });
    expect(await editor.narration("t1")).toMatchObject({
      synthetic: true,
      voiceCredit: "Read by Anna",
    });
    await session.close();
  });
});

describe("where the words show while the voice plays", () => {
  const voiced = async (objects: readonly TourObject[] = [ESSAY]) => {
    const opened = await editorOf(objects);
    await opened.editor.editNarration("t1", {
      kind: "voice",
      file: new Blob(["v"]),
      fileName: "v.mp3",
    });
    return opened;
  };

  // Why: a new voice shows its words in the box, the visitor's default;
  // the facts say so, and name the text's view (the row is only for a
  // reading sign).
  it("reads a new voice's words as in the box, on a reading sign", async () => {
    const { session, editor } = await voiced();
    expect(await editor.narration("t1")).toMatchObject({
      words: null,
      view: "reading",
    });
    await session.close();
  });

  // Why: putting the words on the sign is the creator's choice, one undo
  // step, written by the save; the box is the field's absence, so taking
  // them back off leaves no `words` in the tour.
  it("puts the words on the sign and back, one step each, undone in turn, and saved", async () => {
    const { session, editor } = await voiced();
    const steps = editor.changeCount();
    expect(
      await editor.editNarration("t1", { kind: "words", value: "sign" }),
    ).toEqual({ kind: "edited" });
    expect(
      await editor.editNarration("t1", { kind: "words", value: "sign" }),
    ).toEqual({ kind: "unchanged" });
    expect(await editor.narration("t1")).toMatchObject({ words: "sign" });
    expect(editor.changeCount()).toBe(steps);

    const saved = await editor.save({ keepScan: false });
    const bytes = new Uint8Array(await saved.blob.arrayBuffer());
    const tour = withWorldObjects(
      parseTourManifest(JSON.parse(entryText(bytes, "tour.json"))),
    );
    const essay = tour.objects.find((o) => o.id === "t1");
    expect(essay?.kind === "longText" ? essay.narration?.words : null).toBe(
      "sign",
    );

    expect(
      await editor.editNarration("t1", { kind: "words", value: null }),
    ).toEqual({ kind: "edited" });
    expect(await editor.narration("t1")).toMatchObject({ words: null });
    const again = await editor.save({ keepScan: false });
    const offTour = withWorldObjects(
      parseTourManifest(
        JSON.parse(
          entryText(
            new Uint8Array(await again.blob.arrayBuffer()),
            "tour.json",
          ),
        ),
      ),
    );
    const off = offTour.objects.find((o) => o.id === "t1");
    expect(off?.kind === "longText" ? off.narration : null).not.toHaveProperty(
      "words",
    );
    editor.undo();
    expect(await editor.narration("t1")).toMatchObject({ words: "sign" });
    editor.undo();
    expect(await editor.narration("t1")).toMatchObject({
      words: null,
      hasVoice: true,
    });
    await session.close();
  });

  // Why: without a voice there is nothing to show words for, and only a
  // reading sign has a sign to put them on; both refusals change nothing.
  it("refuses without a voice and for a text that is not a reading sign, changing nothing", async () => {
    const bare = await editorOf([ESSAY, PIN]);
    for (const id of ["t1", "p1"]) {
      expect(
        await bare.editor.editNarration(id, { kind: "words", value: "sign" }),
      ).toMatchObject({ kind: "refused" });
    }
    expect(bare.editor.changeCount()).toBe(0);
    await bare.session.close();

    const stand = await voiced([{ ...ESSAY, view: "lectern" }]);
    const steps = stand.editor.changeCount();
    expect(
      await stand.editor.editNarration("t1", { kind: "words", value: "sign" }),
    ).toMatchObject({ kind: "refused" });
    expect(stand.editor.changeCount()).toBe(steps);
    await stand.session.close();
  });
});
