/**
 * What the page shows around a desktop replay: the recording input, the
 * switch between the mode screen and the replay panel, and the play button.
 *
 * @see replay-page.ts.md
 */

import type { ReplayPlaybackPhase } from "./replay-playback";

type Shown = Pick<HTMLElement, "hidden">;
type Text = Pick<HTMLElement, "textContent">;

/** The elements it drives (structural, so tests pass plain objects). */
export interface ReplayPageElements {
  readonly modeScreen: Shown;
  readonly replayPanel: Shown;
  readonly fileInput: Pick<HTMLInputElement, "disabled" | "value">;
  readonly capabilityMessage: Shown & Text;
  readonly playPauseButton: Pick<HTMLButtonElement, "disabled"> & Text;
  readonly replayStatus: Text;
}

export interface ReplayPage {
  /** A recording was chosen; no other one is taken until a failure. */
  showLoadingRecording(): void;
  /** The recording is loaded: the replay panel replaces the mode screen. */
  showReplay(): void;
  /** Back on the mode screen with a message, ready for another recording. */
  showLoadError(message: string): void;
  /** The play button and the status line of the replay. */
  showPhase(phase: ReplayPlaybackPhase, actionCount: number): void;
}

const BUTTON_LABEL: Record<ReplayPlaybackPhase, string> = {
  loading: "Loading…",
  playing: "Pause",
  paused: "Play",
};

export function createReplayPage(elements: ReplayPageElements): ReplayPage {
  const {
    modeScreen,
    replayPanel,
    fileInput,
    capabilityMessage,
    playPauseButton,
    replayStatus,
  } = elements;

  const showMessage = (text: string): void => {
    capabilityMessage.hidden = false;
    capabilityMessage.textContent = text;
  };

  return {
    showLoadingRecording(): void {
      fileInput.disabled = true;
      showMessage("Loading recording…");
    },
    showReplay(): void {
      modeScreen.hidden = true;
      replayPanel.hidden = false;
    },
    showLoadError(message): void {
      replayPanel.hidden = true;
      modeScreen.hidden = false;
      fileInput.disabled = false;
      // Choosing the same file again fires no `change` otherwise.
      fileInput.value = "";
      showMessage(`⚠ ${message}`);
    },
    showPhase(phase, actionCount): void {
      const loading = phase === "loading";
      playPauseButton.disabled = loading;
      playPauseButton.textContent = BUTTON_LABEL[phase];
      replayStatus.textContent = loading
        ? "Loading the physics engine…"
        : `Replaying ${actionCount} recorded actions: the mesh reconstructs as the walk plays back.`;
    },
  };
}
