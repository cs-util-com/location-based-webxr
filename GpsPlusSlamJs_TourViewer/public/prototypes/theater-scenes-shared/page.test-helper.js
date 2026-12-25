// Opens a variant's real page in a test and looks at what is in sight.
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { vi } from "vitest";

import { STATES } from "./data.js";

/** @param {URL} html the page's `index.html`
 *  @param {() => Promise<unknown>} load imports the page's script */
export async function openPage(html, load) {
  vi.resetModules();
  vi.useFakeTimers();
  const { window } = new JSDOM(readFileSync(html, "utf8"), { url: "https://example.org/" });
  // jsdom has no layer above the page and no scrolling.
  Object.assign(window.HTMLDialogElement.prototype, {
    showModal() {
      this.open = true;
    },
    close() {
      this.open = false;
    },
  });
  for (const name of ["window", "document", "location", "history"]) vi.stubGlobal(name, window[name]);
  vi.stubGlobal("addEventListener", window.addEventListener.bind(window));
  vi.stubGlobal("scrollTo", () => {});
  await load();

  const { document } = window;
  const sheet = document.querySelector("dialog");
  /** What the finger can reach: a sheet covers the page. */
  const front = () => (sheet.open ? sheet : document.querySelector("main"));
  const page = {
    text: () => front().textContent,
    all: (selector) => [...front().querySelectorAll(selector)],
    state(name) {
      const select = document.querySelector(".panel select");
      select.value = name;
      select.dispatchEvent(new window.Event("change"));
    },
    tap(label) {
      const wanted = (b) => `${b.getAttribute("aria-label") ?? ""} ${b.textContent}`.includes(label);
      const button = page.all("button").find(wanted);
      if (!button) throw new Error(`No button "${label}"`);
      button.click();
    },
    write(text) {
      const [input] = page.all("input");
      input.value = text;
      input.dispatchEvent(new window.Event("input"));
    },
  };
  return page;
}

/** For `afterEach`. */
export function closePage() {
  vi.useRealTimers();
  vi.unstubAllGlobals();
}

/** What is wrong in any state, before and after its file has arrived: more
 *  than one filled button, or a word a person need not know. */
export function faultsOf(page) {
  const faults = [];
  const look = (when) => {
    const filled = page.all(".btn--accent").length;
    if (filled > 1) faults.push(`${when}: ${filled} filled buttons`);
    const word = page.text().match(/\b(zip|import|storage|undefined|null|NaN)\b/i);
    if (word) faults.push(`${when}: "${word[0]}"`);
  };
  for (const name of Object.keys(STATES)) {
    page.state(name);
    look(name);
    vi.runAllTimers();
    look(`${name}, later`);
  }
  return faults;
}
