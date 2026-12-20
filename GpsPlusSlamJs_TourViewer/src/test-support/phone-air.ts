/**
 * Phone links that reach each other in one process, for the tests of the
 * two phones check. A real link is in `two-phones-check.spec.js`.
 *
 * Sidecar: `phone-air.ts.md`.
 */

import type {
  createPhoneLink,
  LinkRecord,
  LinkState,
  PhoneLinkDeps,
} from "../checks/two-phones/phone-link";
import { roundOf } from "./two-phones-results";

/** A fake of `createPhoneLink`: the codes are `OFFER` and `ANSWER`. */
export function phoneAir() {
  const ends: { deps: PhoneLinkDeps; record: LinkRecord }[] = [];
  const become = (end: (typeof ends)[number], state: LinkState): void => {
    const what = state === "open" ? "channel open" : state;
    const { events } = end.record;
    end.record = {
      ...end.record,
      state,
      events: [...events, { atMs: 0, what }],
    };
    end.deps.onChange(end.record);
  };
  const all = (state: LinkState): void =>
    ends
      .filter((end) => end.record.state !== "closed")
      .forEach((end) => become(end, state));

  const createLink: typeof createPhoneLink = (deps) => {
    const end = {
      deps,
      record: { ...roundOf({}).link, state: "new" as const },
    };
    const mine: (typeof ends)[number] = end;
    ends.push(mine);
    return {
      invite: () => Promise.resolve("OFFER"),
      answer: (code) =>
        code === "OFFER"
          ? Promise.resolve("ANSWER")
          : Promise.reject(new Error("This is not a code of this page.")),
      accept(code) {
        if (code !== "ANSWER") {
          return Promise.reject(new Error("This is not a code of this page."));
        }
        // As for real: it opens a moment after the code was taken.
        setTimeout(() => all("open"), 0);
        return Promise.resolve();
      },
      send(text) {
        if (mine.record.state !== "open") return false;
        const other = ends.find((e) => e !== mine && e.record.state === "open");
        setTimeout(() => other?.deps.onMessage(text), 5);
        return true;
      },
      record: () => mine.record,
      close: () => become(mine, "closed"),
    };
  };
  return { createLink, all };
}
