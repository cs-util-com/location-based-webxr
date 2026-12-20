import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCheckHardware, type RunUi } from "./check-runs";
import type * as PlaceholderCast from "./placeholder-cast";
import { createToneCast } from "./placeholder-cast";

// No WebGL here: a scene and tones that do nothing.
vi.mock("./placeholder-cast", async (original) => ({
  ...(await original<typeof PlaceholderCast>()),
  createToneCast: vi.fn(),
  createCheckScene: () => ({
    start: () => Promise.resolve(),
    place: () => undefined,
    showCharacters: () => undefined,
    moveListener: () => undefined,
    stop: () => undefined,
  }),
}));

const ui: RunUi = {
  signal: new AbortController().signal,
  onTick: () => undefined,
  onAnalysing: () => undefined,
};

/** A phone whose microphone opens; the test decides about the rest. */
function phone(speakerStarts: boolean, clickIsFresh: boolean) {
  const track = {
    label: "",
    addEventListener: () => undefined,
    readyState: "live",
    muted: false,
    getSettings: () => ({}),
    stop: vi.fn(() => void (track.readyState = "ended")),
  };
  const closeSpeaker = vi.fn(() => Promise.resolve());
  const requestSession = vi.fn<() => Promise<unknown>>(() =>
    Promise.reject(new Error("no AR")),
  );
  vi.stubGlobal("navigator", {
    mediaDevices: {
      enumerateDevices: () => Promise.resolve([]),
      getUserMedia: () =>
        Promise.resolve({
          getAudioTracks: () => [track],
          getTracks: () => [track],
        }),
    },
    userActivation: { isActive: clickIsFresh },
    xr: { requestSession },
  });
  vi.stubGlobal(
    "AudioContext",
    class {
      resume = () =>
        speakerStarts
          ? Promise.resolve()
          : Promise.reject(new Error("no speaker"));
      close = closeSpeaker;
    },
  );
  return { track, closeSpeaker, requestSession };
}

describe("createCheckHardware", () => {
  beforeEach(() => {
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal(
      "document",
      Object.assign(new EventTarget(), { visibilityState: "visible" }),
    );
  });
  afterEach(() => void vi.unstubAllGlobals());

  // Why this test matters: a microphone left open keeps the phone's
  // recording sign on, and the next step would open a second one.
  it.each([
    ["the microphone step", "mic"],
    ["the swings", "swings"],
    ["the clicks", "clicks"],
  ])("closes the microphone when the speaker fails: %s", async (_n, step) => {
    const { track, closeSpeaker } = phone(false, true);
    const hardware = createCheckHardware({} as Element);
    const running =
      step === "mic"
        ? hardware.runMic(true, ui)
        : step === "swings"
          ? hardware.runSwings(ui)
          : hardware.runLatency(null);
    await expect(running).rejects.toThrow("no speaker");
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(closeSpeaker).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: a person who takes a call or goes home to another
  // app must not be recorded on, also when the phone is slow to end AR.
  it.each([
    ["hidden", "mic"],
    ["hidden", "swings"],
    ["left", "mic"],
    ["left", "swings"],
  ])("lets go of the microphone when the page is %s: %s", async (how, step) => {
    const { track, closeSpeaker, requestSession } = phone(true, true);
    vi.stubGlobal("MediaRecorder", { isTypeSupported: () => false });
    let phoneEnds = (): void => {};
    const end = vi.fn(() => Promise.resolve());
    requestSession.mockResolvedValueOnce({
      addEventListener: (_type: string, listener: () => void) => {
        phoneEnds = listener;
      },
      end,
    });
    const hardware = createCheckHardware({} as Element);
    const running =
      step === "mic" ? hardware.runMic(true, ui) : hardware.runSwings(ui);
    await vi.waitFor(() => expect(requestSession).toHaveBeenCalled());
    document.dispatchEvent(new Event("visibilitychange"));
    expect(track.stop).not.toHaveBeenCalled();
    if (how === "hidden") {
      Object.assign(document, { visibilityState: "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    } else {
      window.dispatchEvent(new Event("pagehide"));
    }
    expect(track.stop).toHaveBeenCalled();
    await vi.waitFor(() => expect(end).toHaveBeenCalledOnce());
    phoneEnds();
    expect(await running).toMatchObject({
      ar: { complete: false },
      mic: { endedEarly: true },
    });
    expect(closeSpeaker).toHaveBeenCalledOnce();
  });

  // Why this test matters: the browser's question for the microphone stays on
  // screen for as long as the person likes; who leaves the page meanwhile must
  // not be recorded either.
  it("lets go of a microphone that opens on a hidden page", async () => {
    const { track, requestSession } = phone(true, true);
    Object.assign(document, { visibilityState: "hidden" });
    const micWhenArStarts: string[] = [];
    requestSession.mockImplementationOnce(() => {
      micWhenArStarts.push(track.readyState);
      return Promise.reject(new Error("no AR"));
    });
    await expect(
      createCheckHardware({} as Element).runMic(true, ui),
    ).rejects.toThrow("no AR");
    expect(micWhenArStarts).toEqual(["ended"]);
  });

  // Why this test matters: a browser allows only a few open sound outputs. A
  // first step that fails and is pressed again would use them up.
  it("closes the speaker when the tones of the first step fail", async () => {
    const { closeSpeaker } = phone(true, true);
    vi.mocked(createToneCast).mockImplementationOnce(() => {
      throw new Error("no tones");
    });
    Object.assign(navigator, { xr: undefined });
    await expect(createCheckHardware({} as Element).prepare()).rejects.toThrow(
      "no tones",
    );
    expect(closeSpeaker).toHaveBeenCalledOnce();
  });

  // Why this test matters: the model is a nice extra. A browser that refuses
  // to name it must not keep all the numbers on the phone.
  it("describes the phone when the browser refuses its model", async () => {
    for (const name of ["COMMIT", "TIME"]) {
      vi.stubGlobal(`__BUILD_${name}__`, "x");
    }
    for (const name of ["APP", "LIB", "FW"]) {
      vi.stubGlobal(`__${name}_VERSION__`, "x");
    }
    vi.stubGlobal("navigator", {
      userAgent: "Browser",
      userAgentData: {
        getHighEntropyValues: () => Promise.reject(new Error("refused")),
      },
    });
    await expect(
      createCheckHardware({} as Element).device(),
    ).resolves.toMatchObject({ userAgent: "Browser" });
  });

  // Why this test matters: the browser starts AR only within a few seconds
  // of a click. After a slow microphone its own error tells nobody to press
  // again, which is all it takes.
  it("asks for another press when the click has run out", async () => {
    const { track, closeSpeaker, requestSession } = phone(true, false);
    const hardware = createCheckHardware({} as Element);
    await expect(hardware.runMic(true, ui)).rejects.toThrow(
      "Press the button again",
    );
    expect(requestSession).not.toHaveBeenCalled();
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(closeSpeaker).toHaveBeenCalledTimes(1);
  });
});
