// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mic = vi.hoisted(() => ({ record: null }));
vi.mock("../theater-voices/mic.js", () => ({ LONGEST_S: 20, record: (...given) => mic.record(...given) }));
const { createOwnVoice } = await import("./own-voice.js");

const RATE = 8000;
/** A second of quiet, `s` seconds of a loud tone, a second of quiet. */
const said = (s) => ({ rate: RATE, samples: Float32Array.from({ length: (2 + s) * RATE }, (_, n) => (n > RATE && n < (1 + s) * RATE ? 0.4 * Math.sin(n / 3) : 1e-4 * Math.sin(n))) });
const context = { currentTime: 0, outputLatency: 0 };
const player = { open: () => context, play: vi.fn(() => 0), stop: vi.fn() };
const $ = (id) => document.getElementById(id);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const recordingOf = (sound, seconds = 1) => ({ seconds, level: () => 0.5, stop: async () => sound });
let onTakes;

beforeEach(() => {
  const html = readFileSync(join(import.meta.dirname, "index.html"), "utf8");
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
  const dialog = $("recorder");
  dialog.showModal = () => (dialog.open = true);
  dialog.close = () => {
    dialog.open = false;
    dialog.dispatchEvent(new Event("close"));
  };
  onTakes = vi.fn();
  createOwnVoice(player, onTakes).open();
});

describe("trying it with one's own voice", () => {
  // Between the tap and the microphone the button must not look dead.
  it("says that it waits for the microphone, then that it records, and hands both takes on", async () => {
    let answer;
    mic.record = () => new Promise((resolve) => (answer = resolve));
    $("recorder-go").click();
    expect($("recorder-go").disabled).toBe(true);
    expect($("recorder-go").textContent).toBe("One moment…");
    answer(recordingOf(said(1)));
    await settle();
    expect($("recorder-go").disabled).toBe(false);
    expect($("recorder-go").textContent).toMatch(/^Stop/);
    $("recorder-go").click();
    await settle();
    expect($("recorder-go").textContent).toBe("Record the Jester");

    mic.record = async () => recordingOf(said(2));
    $("recorder-go").click();
    await settle();
    // The first one is heard while the second is made.
    expect(player.play).toHaveBeenCalledOnce();
    $("recorder-go").click();
    await settle();
    expect(onTakes).toHaveBeenCalledOnce();
    expect(onTakes.mock.calls[0][0]).toHaveLength(2);
    expect($("recorder").open).toBe(false);
  });

  // A refused microphone is said, and the button works again.
  it("says why nothing was recorded, and lets one try again", async () => {
    mic.record = async () => {
      throw Object.assign(new Error("no"), { name: "NotAllowedError" });
    };
    $("recorder-go").click();
    await settle();
    expect($("recorder-trouble").hidden).toBe(false);
    expect($("recorder-trouble").textContent).toContain("may not use the microphone");
    expect($("recorder-go").disabled).toBe(false);
    expect($("recorder-go").textContent).toBe("Record the King");
  });

  // A lane without a block would be an empty timeline without a word why.
  it("does not take a recording without a voice", async () => {
    mic.record = async () => recordingOf({ rate: RATE, samples: new Float32Array(RATE) });
    $("recorder-go").click();
    await settle();
    $("recorder-go").click();
    await settle();
    expect($("recorder-trouble").textContent).toContain("No voice was heard");
    expect($("recorder-go").textContent).toBe("Record the King");
  });

  // The phone must not go on listening behind a closed sheet.
  it("ends the recording when the sheet is closed", async () => {
    const stop = vi.fn(async () => said(1));
    mic.record = async () => ({ ...recordingOf(said(1)), stop });
    $("recorder-go").click();
    await settle();
    $("recorder-close").click();
    expect(stop).toHaveBeenCalledOnce();
    await settle();
    expect(onTakes).not.toHaveBeenCalled();
  });
});
