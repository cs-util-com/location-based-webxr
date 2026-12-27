/**
 * Tests for what the page shows around a desktop replay.
 *
 * Why this test matters:
 * After a failure a recording can be loaded again only if the page lets the
 * visitor choose one. That rests on single lines of DOM state which no type
 * and no other test notices when they go missing: the file input is usable
 * again, and it is emptied, because a browser fires no `change` when the same
 * file is chosen twice.
 */

import { describe, it, expect } from "vitest";
import { createReplayPage } from "./replay-page";

function harness() {
  const elements = {
    modeScreen: { hidden: false },
    replayPanel: { hidden: true },
    fileInput: { disabled: false, value: "C:\\fakepath\\walk.zip" },
    capabilityMessage: { hidden: true, textContent: "" },
    playPauseButton: { disabled: false, textContent: "Pause" },
    replayStatus: { textContent: "" },
  };
  return { elements, page: createReplayPage(elements) };
}

describe("createReplayPage", () => {
  // Why: a second recording chosen while one loads would start a second
  // replay scene, which the framework refuses.
  it("takes no other recording while one loads and replays", () => {
    const { elements, page } = harness();
    page.showLoadingRecording();
    expect(elements.fileInput.disabled).toBe(true);
    expect(elements.capabilityMessage).toEqual({
      hidden: false,
      textContent: "Loading recording…",
    });

    page.showReplay();
    expect(elements.fileInput.disabled).toBe(true);
    expect(elements.modeScreen.hidden).toBe(true);
    expect(elements.replayPanel.hidden).toBe(false);
  });

  // Why: the engine can fail after the page has switched to the replay panel,
  // so the way back must restore everything the way there changed.
  it("takes a recording again, also the same one, after a failure", () => {
    const { elements, page } = harness();
    page.showLoadingRecording();
    page.showReplay();
    page.showPhase("loading", 12);

    page.showLoadError("offline");
    expect(elements.fileInput.disabled).toBe(false);
    expect(elements.fileInput.value).toBe("");
    expect(elements.modeScreen.hidden).toBe(false);
    expect(elements.replayPanel.hidden).toBe(true);
    expect(elements.capabilityMessage).toEqual({
      hidden: false,
      textContent: "⚠ offline",
    });
  });

  // Why: playback ignores a press while the engine loads, so a button that
  // looks usable then would seem broken.
  it("disables the play button while the engine loads, then follows the phase", () => {
    const { elements, page } = harness();
    page.showPhase("loading", 12);
    expect(elements.playPauseButton).toEqual({
      disabled: true,
      textContent: "Loading…",
    });
    expect(elements.replayStatus.textContent).toBe(
      "Loading the physics engine…",
    );

    page.showPhase("playing", 12);
    expect(elements.playPauseButton).toEqual({
      disabled: false,
      textContent: "Pause",
    });
    expect(elements.replayStatus.textContent).toContain(
      "Replaying 12 recorded actions",
    );

    page.showPhase("paused", 12);
    expect(elements.playPauseButton).toEqual({
      disabled: false,
      textContent: "Play",
    });
  });
});
