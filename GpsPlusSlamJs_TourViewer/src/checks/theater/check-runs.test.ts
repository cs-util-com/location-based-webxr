import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCheckHardware, type RunUi } from "./check-runs";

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
    stop: vi.fn(),
  };
  const closeSpeaker = vi.fn(() => Promise.resolve());
  const requestSession = vi.fn(() => Promise.reject(new Error("no AR")));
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
    vi.stubGlobal("window", {
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    });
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
