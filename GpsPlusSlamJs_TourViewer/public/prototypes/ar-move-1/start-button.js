// The start button's states around an async session start, kept apart from
// the page so gesture-math.test.js can check both paths without a DOM.

const IDLE_LABEL = "Start AR";
const BUSY_LABEL = "Starting AR...";

/**
 * Runs `start` with `button` disabled and labelled as busy, then restores
 * it. Resolves `{ ok: true }`, or `{ ok: false, message }` when `start`
 * throws, so the page can show why.
 */
export async function startWithFeedback(button, start) {
  button.disabled = true;
  button.textContent = BUSY_LABEL;
  try {
    await start();
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    };
  } finally {
    button.disabled = false;
    button.textContent = IDLE_LABEL;
  }
}
