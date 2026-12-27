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

import { SOUND_SETTINGS } from "../../theater/hearing";
import {
  decodeChunks,
  openMic,
  startRecording,
} from "../../theater/mic-recorder";
import {
  playSweep,
  playVoice,
  type PlayingVoice,
} from "../../theater/voice-sound";
import { TEXT, startVoiceInPlace } from "./voice-in-place";
import { createVoiceScene, type VoiceScene } from "./voice-scene";

vi.mock("../../theater/mic-recorder");
vi.mock("./voice-scene");
vi.mock("../../theater/voice-sound", async (original) => ({
  ...(await original<object>()),
  playVoice: vi.fn(),
  playSweep: vi.fn(),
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
/** How far into the recording the voice is. */
let heardS: number;
let stopRecording: () => Promise<{ startedMs: number }>;
const scene = {
  show: vi.fn<(speaker: Pose) => void>(),
  hide: vi.fn(),
  pulse: vi.fn(),
  stop: vi.fn(),
};
const move = vi.fn<PlayingVoice["move"]>();
/** The sound output runs. */
let audible: boolean;
let onFrame: Parameters<VoiceScene["start"]>[1];
const frame = (pose: Pose | null, timeMs = performance.now()): void =>
  onFrame(timeMs, pose);
const at = (x: number): Pose => ({ ...POSE, position: [x, 2, 3] });
let endSession: () => void;
const requestSession = vi.fn();
const isSessionSupported = vi.fn();

beforeEach(() => {
  document.body.innerHTML = (/<body>([\s\S]*)<script type="module">/.exec(
    PAGE,
  ) ?? ["", ""])[1]!;
  events = [];
  audible = true;
  heardS = 0;
  let startedMs = 0;
  stopRecording = () => Promise.resolve({ startedMs });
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
  vi.mocked(startRecording).mockImplementation(() => {
    startedMs = performance.now();
    return { stop: () => stopRecording() as never };
  });
  vi.mocked(decodeChunks).mockResolvedValue({
    samples: new Float32Array(1),
    rate: 1,
  });
  vi.mocked(playVoice).mockImplementation(() => {
    events.push("voice plays");
    return {
      move,
      seconds: () => heardS,
      loudness: () => 0,
      stop: () => events.push("voice stops"),
    };
  });
  vi.mocked(playSweep).mockImplementation(() => {
    events.push(audible ? "tone" : "tone unheard");
    return Promise.resolve();
  });
  vi.mocked(createVoiceScene).mockReturnValue({
    start: (_, listener) => {
      onFrame = listener;
      return Promise.resolve();
    },
    ...scene,
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const open = (search = ""): void => startVoiceInPlace(document, search);

async function inAr(search = ""): Promise<void> {
  open(search);
  byId("start").click();
  await vi.waitFor(() => expect(createVoiceScene).toHaveBeenCalled());
  await vi.waitFor(() => frame(POSE));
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
    open();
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

  it("places the voice where the recording began, not where it ended", async () => {
    await inAr();
    byId("voice").click();
    await shows(TEXT.done);
    frame(at(9), performance.now() + 1000);
    byId("voice").click();
    await shows(TEXT.again);
    const [, , , place] = vi.mocked(playVoice).mock.calls[0]!;
    expect(place.position.toArray()).toEqual(POSE.position);
    expect(scene.show).toHaveBeenLastCalledWith(POSE);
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

  it("closes a microphone that opens only after AR was left, and records nothing", async () => {
    await inAr();
    let micOpens = (): void => {};
    const close = vi.fn();
    vi.mocked(openMic).mockReturnValue(
      new Promise((resolve) => {
        micOpens = () =>
          resolve({ stream: {} as MediaStream, health: vi.fn(), close });
      }),
    );
    byId("voice").click();
    expect(label()).toBe(TEXT.opening);
    endSession();
    micOpens();
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(startRecording).not.toHaveBeenCalled();
  });

  it("plays nothing when AR is left while the recording is prepared", async () => {
    await inAr();
    await recordOnce();
    endSession();
    await new Promise((resolve) => setTimeout(resolve));
    expect(events).toEqual(["mic open", "mic closed"]);
  });
});

// The king has to move with the words: a movement that comes early or late
// makes a turn sound wrong, though each half is right by itself.
describe("the speaker's movement", () => {
  /** Records `seconds` with ten frames each, the phone at `x`, and plays. */
  async function played(
    seconds: number,
    x: (s: number) => number,
  ): Promise<void> {
    await inAr();
    byId("voice").click();
    await shows(TEXT.done);
    const { startedMs } = await stopRecording();
    for (let i = 0; i <= seconds * 10; i++) {
      frame(at(x(i / 10)), startedMs + i * 100);
    }
    byId("voice").click();
    await shows(TEXT.again);
  }
  /** Where the king and the voice are, `s` seconds into the recording. */
  const seenAt = (s: number, ears: Pose | null = at(7)): number => {
    heardS = s;
    frame(ears);
    const { position } = scene.show.mock.lastCall![0];
    const [voice] = move.mock.lastCall!;
    expect(voice.position.x).toBeCloseTo(position[0], 6);
    return position[0];
  };

  it("is shown and heard at the second at which it was made", async () => {
    await played(4, (s) => 1 + s);
    expect(seenAt(1.55)).toBeCloseTo(2.55, 6);
    expect(seenAt(3)).toBeCloseTo(4, 6);
    // The pause after the last word, then the next round.
    expect(seenAt(60)).toBeCloseTo(5, 6);
    expect(seenAt(0)).toBeCloseTo(1, 6);
  });

  it("goes on while the listener's phone has lost its place", async () => {
    await played(2, (s) => 1 + s);
    frame(at(7));
    expect(seenAt(2, null)).toBeCloseTo(3, 6);
    expect(move.mock.lastCall![1]).toEqual(at(7));
  });

  it("is recorded until the recording ends, and no longer", async () => {
    await inAr();
    byId("voice").click();
    await shows(TEXT.done);
    let end = (): void => {};
    const { startedMs } = await stopRecording();
    stopRecording = () =>
      new Promise((resolve) => (end = () => resolve({ startedMs })));
    byId("voice").click();
    frame(at(4), startedMs + 2000);
    end();
    await shows(TEXT.again);
    frame(at(8), startedMs + 3000);
    expect(seenAt(60)).toBe(4);
  });

  it("is forgotten with the recording", async () => {
    await played(1, () => 5);
    frame(at(20));
    await recordOnce();
    await shows(TEXT.again);
    expect(scene.hide).toHaveBeenCalled();
    expect(seenAt(0)).toBe(20);
  });
});

describe("what the address asks for", () => {
  it.each([
    ["", "b"],
    ["?sound=a", "a"],
    ["?sound=c", "c"],
  ] as const)("plays %o with sound setting %s", async (search, name) => {
    await inAr(search);
    await recordOnce();
    await shows(TEXT.again);
    expect(vi.mocked(playVoice).mock.calls[0]![2]).toBe(SOUND_SETTINGS[name]);
  });

  // The tone answers whether the phone plays stereo, and whether it still
  // does after a recording: so it must run at both moments, and be heard.
  it("plays a tone before the first microphone and before each voice", async () => {
    open("?check=tone");
    byId("start").click();
    await vi.waitFor(() => expect(events).toContain("session"));
    expect(events).toEqual(["tone", "mic open", "mic closed", "session"]);
    expect(byId("status").textContent).toBe("");
    await vi.waitFor(() => frame(POSE));
    for (let round = 0; round < 2; round++) {
      events.length = 0;
      await recordOnce();
      await shows(TEXT.again);
      expect(events.slice(-4)).toEqual([
        "mic open",
        "mic closed",
        "tone",
        "voice plays",
      ]);
      expect(byId("hint").textContent).toBe(TEXT.hint);
    }
  });

  // A tone that waits for the output would sound together with the voice.
  it("waits with the tone until sound comes out again", async () => {
    let soundRuns = (): void => {};
    vi.stubGlobal(
      "AudioContext",
      class {
        resume = () => new Promise<void>((resolve) => (soundRuns = resolve));
        suspend = () => Promise.resolve();
        close = () => Promise.resolve();
      },
    );
    await inAr("?check=tone");
    vi.mocked(playSweep).mockClear();
    await recordOnce();
    await vi.waitFor(() => expect(byId("hint").textContent).toBe(TEXT.tone));
    await new Promise((resolve) => setTimeout(resolve));
    expect(playSweep).not.toHaveBeenCalled();
    soundRuns();
    await shows(TEXT.again);
    expect(playSweep).toHaveBeenCalledOnce();
  });

  it("says what the tone is, and plays no voice when AR is left during it", async () => {
    await inAr("?check=tone");
    let toneOver = (): void => {};
    vi.mocked(playSweep).mockReturnValue(
      new Promise((resolve) => (toneOver = resolve)),
    );
    await recordOnce();
    await vi.waitFor(() => expect(byId("hint").textContent).toBe(TEXT.tone));
    endSession();
    toneOver();
    await new Promise((resolve) => setTimeout(resolve));
    expect(playVoice).not.toHaveBeenCalled();
  });

  it("plays no tone unasked", async () => {
    await inAr();
    await recordOnce();
    await shows(TEXT.again);
    expect(playSweep).not.toHaveBeenCalled();
  });
});

describe("what goes wrong", () => {
  /** What the page says after a start that fails; it can be tried again. */
  async function failedStart(): Promise<string> {
    open();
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
