// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

import { createBackGuard } from "./back-guard.js";

const goBack = () =>
  new Promise((resolve) => {
    addEventListener("popstate", () => setTimeout(resolve, 0), { once: true });
    history.back();
  });

// Why this test matters: a recording that is in memory only is lost with the
// page, and on a phone a swipe from the edge is enough to leave it.
it("tells the page about a back gesture, and again only when asked to", async () => {
  const onBack = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
  const arm = createBackGuard(onBack);
  const before = history.length;
  arm();
  arm();
  expect(history.length).toBe(before + 1);
  await goBack();
  expect(onBack).toHaveBeenCalledTimes(1);
  expect(history.state?.guard).toBe(true);
  await goBack();
  expect(onBack).toHaveBeenCalledTimes(2);
  expect(history.state?.guard).toBeUndefined();
});
