import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decodeChunks,
  micKind,
  openMic,
  recordableFormats,
  startRecording,
  type Recorded,
} from "./mic-recorder";

afterEach(() => vi.unstubAllGlobals());

describe("micKind", () => {
  // Why this test matters: an earphone's label can hold a person's name.
  // Only the kind may reach the results file.
  it.each([
    ["Speakerphone", "phone"],
    ["Headset earpiece", "phone"],
    ["Bluetooth headset", "bluetooth"],
    ["Wired headset", "wired"],
    ["Anna's thing", "other"],
    ["", "other"],
  ])("%s is %s", (label, kind) => {
    expect(micKind(label)).toBe(kind);
  });
});

function fakeMic(labels: string[]) {
  const track = Object.assign(new EventTarget(), {
    label: labels[0] ?? "",
    readyState: "live",
    muted: false,
    getSettings: () => ({ echoCancellation: true }),
    stop: vi.fn(),
  });
  const getUserMedia = vi.fn(() =>
    Promise.resolve({
      getAudioTracks: () => [track],
      getTracks: () => [track],
    } as unknown as MediaStream),
  );
  const devices = {
    getUserMedia,
    enumerateDevices: () =>
      Promise.resolve(
        labels.map((label, i) => ({
          kind: "audioinput",
          label,
          deviceId: `id-${i}`,
        })) as MediaDeviceInfo[],
      ),
  };
  return { track, devices, getUserMedia };
}

describe("openMic", () => {
  // Why this test matters: with earphones connected the browser's default
  // can be their microphone; the clicks would then be timed through the
  // wrong one.
  it("asks for the phone's own microphone where it is named", async () => {
    const { devices, getUserMedia } = fakeMic([
      "Bluetooth headset",
      "Speakerphone",
    ]);
    await openMic(devices, false);
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        deviceId: { exact: "id-1" },
      },
    });
  });

  // Why this test matters: labels are empty before the first permission;
  // asking for a device by name would then fail on every phone.
  it("takes the default where nothing is named", async () => {
    const { devices, getUserMedia } = fakeMic([""]);
    await openMic(devices, true);
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  });

  // Why this test matters: a phone that mutes or takes away the microphone
  // when AR starts is one of the answers the page is for.
  it("reports what the browser set and what happened to the track", async () => {
    const { devices, track } = fakeMic(["Speakerphone"]);
    const mic = await openMic(devices, true);
    const from = performance.now();
    track.dispatchEvent(new Event("mute"));
    Object.assign(track, { muted: true, readyState: "ended" });
    expect(mic.health(from)).toEqual({
      timesMuted: 1,
      mutedAtEnd: true,
      processing: {
        echoCancellation: true,
        noiseSuppression: null,
        autoGainControl: null,
      },
    });
    mic.close();
    expect(track.stop).toHaveBeenCalledOnce();
  });

  // Why this test matters: a microphone may report itself muted for a moment
  // while it starts. If that asked for a repeat, no step could ever be done;
  // all of it is written down, so the limit can be judged from the file.
  it("counts only a mute that reaches into what is measured", async () => {
    vi.useFakeTimers();
    try {
      const { devices, track } = fakeMic(["Speakerphone"]);
      track.muted = true;
      const mic = await openMic(devices, true);
      const become = (type: "mute" | "unmute"): void => {
        track.muted = type === "mute";
        track.dispatchEvent(new Event(type));
      };
      const after = (ms: number): void => void vi.advanceTimersByTime(ms);
      after(400); // Muted from the start.
      become("unmute");
      after(600);
      const from = performance.now();
      after(1000);
      become("mute");
      after(200); // Too short to spoil anything.
      become("unmute");
      expect(mic.health(from).timesMuted).toBe(0);
      after(800);
      become("mute");
      after(300);
      become("unmute");
      expect(mic.health(from)).toMatchObject({
        timesMuted: 1,
        mutedAtEnd: false,
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

class FakeRecorder extends EventTarget {
  static last: FakeRecorder;
  static isTypeSupported = (f: string): boolean => f.startsWith("audio/mp4");
  state = "inactive";
  mimeType: string;
  constructor(_stream: unknown, options: { mimeType?: string }) {
    super();
    this.mimeType = options.mimeType ?? "";
    FakeRecorder.last = this;
  }
  start(): void {
    this.state = "recording";
  }
  stop(): void {
    this.chunk(1);
    this.state = "inactive";
    this.dispatchEvent(new Event("stop"));
  }
  chunk(size: number): void {
    this.dispatchEvent(
      Object.assign(new Event("dataavailable"), {
        data: new Blob(["x".repeat(size)]),
      }),
    );
  }
}

function fakeStream(): { stream: MediaStream; track: EventTarget } {
  const track = new EventTarget();
  const stream = { getAudioTracks: () => [track] } as unknown as MediaStream;
  return { stream, track };
}

describe("startRecording", () => {
  // Why this test matters: the last chunk arrives only after stop(), and an
  // empty one carries no sound but would count as a piece that came in time.
  it("keeps every chunk with sound, the last one included", async () => {
    vi.stubGlobal("MediaRecorder", FakeRecorder);
    expect(recordableFormats()).toEqual(["audio/mp4;codecs=opus"]);
    const recording = startRecording(fakeStream().stream, 250);
    FakeRecorder.last.chunk(5);
    FakeRecorder.last.chunk(0);
    const recorded = await recording.stop();
    expect(recorded.chunks.map((c) => c.data.size)).toEqual([5, 1]);
    expect(recorded.format).toBe("audio/mp4;codecs=opus");
    expect(recorded.error).toBeNull();
  });

  // Why this test matters: a page that is killed in the middle of a take has
  // only what was handed on before; the slices must not wait for the end.
  it("hands each slice on as it comes, the last one after the stop", async () => {
    vi.stubGlobal("MediaRecorder", FakeRecorder);
    const sizes: number[] = [];
    const onLost = vi.fn();
    const recording = startRecording(fakeStream().stream, 250, {
      onSlice: (voice) => sizes.push(voice.size),
      onLost,
    });
    FakeRecorder.last.chunk(5);
    FakeRecorder.last.chunk(0);
    expect(sizes).toEqual([5]);
    await recording.stop();
    expect(sizes).toEqual([5, 1]);
    // It ended because it was asked to.
    expect(onLost).not.toHaveBeenCalled();
  });

  // Why this test matters: a call, another app or a broken recorder takes the
  // microphone away. A person who is not told goes on acting for nobody.
  it.each<[string, string, (track: EventTarget) => void]>([
    [
      "the microphone is taken away",
      "microphone ended",
      (track) => void track.dispatchEvent(new Event("ended")),
    ],
    [
      "the recorder breaks",
      "UnknownError",
      () =>
        void FakeRecorder.last.dispatchEvent(
          Object.assign(new Event("error"), {
            error: new DOMException("", "UnknownError"),
          }),
        ),
    ],
    [
      "the recorder stops by itself",
      "recorder stopped",
      () => FakeRecorder.last.stop(),
    ],
  ])("says once that %s", async (_, reason, happen) => {
    vi.stubGlobal("MediaRecorder", FakeRecorder);
    const { stream, track } = fakeStream();
    const onLost = vi.fn();
    const recording = startRecording(stream, 250, { onLost });
    happen(track);
    expect(onLost.mock.calls).toEqual([[reason]]);
    // What a browser fires after it: the last slice and the stop.
    if (FakeRecorder.last.state !== "inactive") FakeRecorder.last.stop();
    await recording.stop();
    track.dispatchEvent(new Event("ended"));
    expect(onLost).toHaveBeenCalledOnce();
  });

  // Why this test matters: a track that ends stops the recorder by itself;
  // stopping it again throws, and waiting for "stop" again never returns.
  it("returns when the recorder had stopped by itself", async () => {
    vi.stubGlobal("MediaRecorder", FakeRecorder);
    const recording = startRecording(fakeStream().stream, 250);
    FakeRecorder.last.dispatchEvent(
      Object.assign(new Event("error"), {
        error: new DOMException("", "UnknownError"),
      }),
    );
    FakeRecorder.last.stop();
    const recorded = await recording.stop();
    expect(recorded.chunks).toHaveLength(1);
    expect(recorded.error).toBe("UnknownError");
  });
});

/** Decodes 100 samples per byte at 1000 Hz; refuses more than `limit`. */
function stubDecoder(limit = Infinity): void {
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      decodeAudioData(bytes: ArrayBuffer): Promise<unknown> {
        if (bytes.byteLength > limit) return Promise.reject(new Error("bad"));
        const samples = new Float32Array(bytes.byteLength * 100);
        return Promise.resolve({
          sampleRate: 1000,
          getChannelData: () => samples,
        });
      }
    },
  );
}

const recordedChunks = (count: number): Recorded => ({
  timesliceMs: 100,
  format: "audio/webm",
  startedMs: 1000,
  error: null,
  chunks: Array.from({ length: count }, (_, i) => ({
    t: 1000 + (i + 1) * 110,
    data: new Blob(["x"]),
  })),
});

describe("decodeChunks", () => {
  // Why this test matters: the first chunk alone holds the header of the
  // file. A voice is read only from all of them, in their order.
  it("reads all chunks of a recording as one sound", async () => {
    stubDecoder();
    const sound = await decodeChunks(recordedChunks(8));
    expect(sound).toMatchObject({ rate: 1000 });
    expect(sound?.samples).toHaveLength(800);
  });

  // Why this test matters: an unreadable recording has to be told, not thrown
  // at a page that waits for it.
  it("gives nothing for what cannot be decoded", async () => {
    stubDecoder(4);
    expect(await decodeChunks(recordedChunks(8))).toBeNull();
    expect(await decodeChunks(recordedChunks(0))).toBeNull();
  });
});
