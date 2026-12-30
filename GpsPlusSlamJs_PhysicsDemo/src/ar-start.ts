/**
 * The Start AR button's feedback: in progress, then a failure with a way to
 * try again. A started session hides the button's screen itself.
 *
 * @see ar-start.ts.md
 */

import { createLogger } from "gps-plus-slam-app-framework/utils/logger";

const log = createLogger("PhysicsDemo");

/** The elements it drives (structural, so tests pass plain objects). */
export interface ArStartElements {
  readonly startArButton: Pick<HTMLButtonElement, "disabled">;
  readonly capabilityMessage: Pick<HTMLElement, "hidden" | "textContent">;
}

/**
 * Run `start` for a tap on the button. A failure is shown and the button
 * works again, whether `start` rejects or reports it through `showError`.
 * Never rejects.
 */
export async function startArWithFeedback(
  { startArButton, capabilityMessage }: ArStartElements,
  start: (showError: (message: string) => void) => Promise<unknown>,
): Promise<void> {
  const showError = (message: string): void => {
    startArButton.disabled = false;
    capabilityMessage.hidden = false;
    capabilityMessage.textContent = `⚠ ${message}`;
  };
  startArButton.disabled = true;
  capabilityMessage.hidden = false;
  capabilityMessage.textContent = "Starting AR…";
  try {
    await start(showError);
  } catch (err) {
    log.error("AR could not start", err);
    const reason = err instanceof Error ? err.message : String(err);
    showError(`AR could not start: ${reason}`);
  }
}
