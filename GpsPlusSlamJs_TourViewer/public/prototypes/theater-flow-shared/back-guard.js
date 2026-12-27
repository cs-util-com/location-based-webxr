// The phone's back gesture, on a page that holds something in memory only: the
// first one is told to the page instead of leaving it.

/**
 * @param {() => boolean} onBack called at a back gesture that did not leave;
 *   true asks for the next one too
 * @returns {() => void} arms the guard. To be called from a tap: a browser
 *   passes over a step in its history that was made without one.
 */
export function createBackGuard(onBack) {
  const arm = () => {
    if (!history.state?.guard) history.pushState({ guard: true }, "");
  };
  addEventListener("popstate", () => {
    if (history.state?.guard) return;
    if (onBack()) arm();
  });
  return arm;
}
