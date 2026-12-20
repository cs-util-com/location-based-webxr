// @vitest-environment jsdom
/**
 * Why these tests matter: the person has one button and their ears. A voice
 * played while the microphone is open may come out as a phone call, thin and
 * mono, and a button that stays dead or a failure that is not named ends the
 * try without an answer.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { decodeChunks, openMic } from "../theater/mic-recorder";
import { TEXT, startVoiceInPlace } from "./voice-in-place";
import { createVoiceScene } from "./voice-scene";
import { playVoice } from "./voice-sound";

vi.mock("../theater/mic-recorder");
vi.mock("./voice-scene");
vi.mock("./voice-sound", async (original) => ({
  ...(await original<object>()),
  playVoice: vi.fn(),
  moveListener: vi.fn(),
}));

const PAGE = readFileSync(
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    "../../..",
    "voice-in-place.html",
  ),
  "utf8",
);
const POSE: Pose = { position: [1, 2, 3], rotation: [0, 0, 0, 1] };

const byId = (id: string) => document.getElementById(id) as HTMLButtonElement;
const label = (): string => byId("voice").textContent;
const shows = (text: string): Promise<void> =>
  vi.waitFor(() => expect(label()).toBe(text));

/** What happened, in order. */
let events: string[];
/** The sound output runs. */
let audible: boolean;
let onFrame: (pose: Pose | null) => void;
let endSession: () => void;
const requestSession = vi.fn();
const isSessionSupported = vi.fn();

beforeEach(async () => {
  document.body.innerHTML = (/<body>([\s\S]*)<script type="module">/.exec(
    PAGE,
  ) ?? ["", ""])[1]!;
  events = [];
  audible = true;
  isSessionSupported.mockResolvedValue(true);
  requestSession.mockImplementation(() => {
    events.push("session");
    return Promise.resolve({
      addEventListener: (_: "end", listener: () => void) =>
        (endSession = listener),
      end: () => Promise.resolve(endSession()),
    });
  });
  vi.stubGlobal("navigator", {
    xr: { isSessionSupported, requestSession },
    mediaDevices: {},
  });
  vi.stubGlobal(
    "AudioContext",
    class {
      resume = () => Promise.resolve((audible = true));
      suspend = () => Promise.resolve((audible = false));
      close = () => Promise.resolve();
    },
  );
  vi.mocked(openMic).mockImplementation(() => {
    events.push("mic open");
    return Promise.resolve({
      stream: {} as MediaStream,
      health: vi.fn(),
      close: () => events.push("mic closed"),
    });
  });
  const recorder = await import("../theater/mic-recorder");
  vi.mocked(recorder.startRecording).mockReturnValue({
    stop: () => Promise.resolve({} as never),
  });
  vi.mocked(decodeChunks).mockResolvedValue({
    samples: new Float32Array(1),
    rate: 1,
  });
  vi.mocked(playVoice).mockImplementation(() => {
    events.push("voice plays");
    return { loudness: () => 0, stop: () => events.push("voice stops") };
  });
  vi.mocked(createVoiceScene).mockReturnValue({
    start: (_, listener) => {
      onFrame = listener;
      return Promise.resolve();
    },
    show: vi.fn(),
    hide: vi.fn(),
    pulse: vi.fn(),
    stop: vi.fn(),
  });
  startVoiceInPlace(document);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

async function inAr(): Promise<void> {
  byId("start").click();
  await vi.waitFor(() => expect(createVoiceScene).toHaveBeenCalled());
  await vi.waitFor(() => onFrame(POSE));
  await shows(TEXT.record);
  events.length = 0;
}

async function recordOnce(): Promise<void> {
  byId("voice").click();
  await shows(TEXT.done);
  byId("voice").click();
  expect(label()).toBe(TEXT.preparing);
  expect(byId("voice").disabled).toBe(true);
}

describe("the voice in its place", () => {
  it("asks for the microphone before AR begins, and closes it again", async () => {
    byId("start").click();
    await vi.waitFor(() => expect(events).toContain("session"));
    expect(events).toEqual(["mic open", "mic closed", "session"]);
  });

  it("closes the microphone before the voice plays", async () => {
    await inAr();
    byId("voice").click();
    await shows(TEXT.done);
    expect(audible).toBe(false);
    byId("voice").click();
    await shows(TEXT.again);
    expect(events).toEqual(["mic open", "mic closed", "voice plays"]);
    expect(audible).toBe(true);
    expect(byId("hint").textContent).toBe(TEXT.hint);
  });

  it("places the voice where the button was pressed, not where it was released", async () => {
    await inAr();
    byId("voice").click();
    onFrame({ ...POSE, position: [9, 9, 9] });
    await shows(TEXT.done);
    byId("voice").click();
    await shows(TEXT.again);
    const [, , place] = vi.mocked(playVoice).mock.calls[0]!;
    expect(place.position.toArray()).toEqual(POSE.position);
  });

  it("stops the old voice before it records again", async () => {
    await inAr();
    await recordOnce();
    await shows(TEXT.again);
    events.length = 0;
    await recordOnce();
    await shows(TEXT.again);
    expect(events).toEqual([
      "voice stops",
      "mic open",
      "mic closed",
      "voice plays",
    ]);
  });

  it("ends the voice and can start anew after AR was left", async () => {
    await inAr();
    await recordOnce();
    await shows(TEXT.again);
    endSession();
    expect(events.at(-1)).toBe("voice stops");
    await vi.waitFor(() => expect(byId("start").disabled).toBe(false));
    expect(byId("ar-overlay").hidden).toBe(true);
  });

  it("closes the microphone when AR is left while recording", async () => {
    await inAr();
    byId("voice").click();
    await shows(TEXT.done);
    endSession();
    expect(events).toEqual(["mic open", "mic closed"]);
  });

  it("plays nothing when AR is left while the recording is prepared", async () => {
    await inAr();
    await recordOnce();
    endSession();
    await new Promise((resolve) => setTimeout(resolve));
    expect(events).toEqual(["mic open", "mic closed"]);
  });
});

describe("what goes wrong", () => {
  /** What the page says after a start that fails; it can be tried again. */
  async function failedStart(): Promise<string> {
    byId("start").click();
    expect(byId("start").disabled).toBe(true);
    await vi.waitFor(() => expect(byId("start").disabled).toBe(false));
    expect(byId("ar-overlay").hidden).toBe(true);
    return byId("status").textContent;
  }

  it("says that this device has no AR", async () => {
    isSessionSupported.mockResolvedValue(false);
    expect(await failedStart()).toBe(TEXT.noAr);
    expect(openMic).not.toHaveBeenCalled();
  });

  it("says so in a browser that does not know AR at all", async () => {
    vi.stubGlobal("navigator", { mediaDevices: {} });
    expect(await failedStart()).toBe(TEXT.noAr);
  });

  it("says that the microphone was refused", async () => {
    vi.mocked(openMic).mockRejectedValue(new Error("NotAllowedError"));
    expect(await failedStart()).toBe(TEXT.noMic);
    expect(requestSession).not.toHaveBeenCalled();
  });

  // The browser starts AR only within seconds of a press; a long look at the
  // microphone question uses them up, and a second press then works.
  it("asks for a second press when AR did not start", async () => {
    requestSession.mockRejectedValue(new Error("SecurityError"));
    expect(await failedStart()).toBe(TEXT.arFailed);
  });

  it("says that the microphone was refused inside AR", async () => {
    await inAr();
    vi.mocked(openMic).mockRejectedValue(new Error("NotAllowedError"));
    byId("voice").click();
    await vi.waitFor(() => expect(byId("hint").textContent).toBe(TEXT.noMic));
    expect(label()).toBe(TEXT.record);
    expect(byId("voice").disabled).toBe(false);
  });

  it.each([
    ["cannot be read", () => vi.mocked(decodeChunks).mockResolvedValue(null)],
    ["holds no voice", () => vi.mocked(playVoice).mockReturnValue(null)],
  ])("says that the recording was empty when it %s", async (_, arrange) => {
    await inAr();
    arrange();
    await recordOnce();
    await shows(TEXT.record);
    expect(byId("hint").textContent).toBe(TEXT.empty);
    expect(byId("voice").disabled).toBe(false);
  });
});
