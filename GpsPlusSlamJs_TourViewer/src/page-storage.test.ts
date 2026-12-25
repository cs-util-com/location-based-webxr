// @vitest-environment jsdom
/**
 * Why this test matters: a browser that forbids storage throws where it is
 * merely read. Unguarded, that leaves the whole page empty for want of a log.
 */
import { afterEach, expect, it, vi } from "vitest";

import { pageStorage } from "./page-storage.js";

afterEach(() => {
  vi.restoreAllMocks();
});

it("gives the browser's storage, or null where reading it throws", () => {
  expect(pageStorage()).toBe(window.localStorage);
  vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
    throw new DOMException("denied", "SecurityError");
  });
  expect(pageStorage()).toBeNull();
});
