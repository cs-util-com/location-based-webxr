/**
 * Why these tests matter: with a longer run beside the first splat the card has
 * more states than before. Each is named here with its words, its one main
 * action, its quiet one, and whether "Make it sharper" and the switch are
 * there, so that none gets two main actions or a word about the wrong splat.
 */
import { configureStore } from "@reduxjs/toolkit";
import { describe, expect, it } from "vitest";

import { controlOf } from "./live-control.js";
import {
  canLetGo,
  canReplace,
  canSharpen,
  canStartNext,
  canSwitch,
  liveActions as A,
  liveReducer,
  progressOf,
  showsAtReturn,
} from "./live-slice.js";
import type { RunResult } from "./live-trainer.js";
import { earlierLine, wordsOf } from "./live-words.js";

const result = (step: number, heldOutDb: number | null = 21): RunResult => ({
  ...{ step, splats: 9, heldOutDb, atCameraDb: 25, photosUsed: 5 },
  speed: { steps: step, s: 60, restedS: 0 },
});
type Action = Parameters<typeof liveReducer>[1];

const over = [
  ...[A.opening(), A.opened({ pieces: 1 }), A.keptChanged(true)],
  ...[A.ended(result(8000)), A.sharpenOffered(9)],
];
/** The same where the browser stores nothing. */
const unkept = [...over, A.keptChanged(false)];
const LONG = 16_000;
const step = (n: number) => A.stepped({ step: n, from: 0, until: LONG });
const going = [...over, A.sharpened({ until: LONG })];
const on = [...going, step(9000), A.splatShown(9000)];
const both = [...on, A.ended(result(LONG, 22))];
const notBetter = [...on, A.ended(result(LONG, 21))];
const back = (
  stopped: number,
  how: "enough" | "itself" | null,
  isSaved: { first?: boolean; sharper?: boolean } = {},
) => {
  const first = {
    ...({ step: 8000, over: "itself" } as const),
    ...{ result: result(8000), saved: isSaved.first === true },
  };
  const sharper = {
    ...{ step: 9000, over: how, saved: isSaved.sharper === true },
    result: how === "itself" ? result(9000, 22) : null,
  };
  const shows = showsAtReturn(first, sharper);
  return [
    A.earlierRun("opening"),
    A.cameBack({
      ...{ ...first, until: 8000, stopped },
      sharper: { ...sharper, until: LONG, shows },
    }),
  ];
};
/** A finished run of an earlier visit without a longer one. */
const backOver = [
  A.earlierRun("opening"),
  A.cameBack({
    ...{ step: 8000, until: 8000, over: "itself", stopped: 0 },
    result: result(8000),
  }),
];
/** The same, with a longer one that could not be read. */
const backUnread = [
  A.earlierRun("opening"),
  A.cameBack({
    ...{ step: 8000, until: 8000, over: "itself", stopped: 0 },
    ...{ result: result(8000), unread: true },
  }),
];
/** The longer run as far as step 9000. */
const LATER = [
  ...[A.sharpened({ until: LONG }), step(9000), A.splatShown(9000)],
];
const saveIt = [A.saveChanged("saving"), A.saveChanged("saved")];
const exported = [
  ...[A.exportOpened(), A.exportOffered({ spz: 1, ply: 2 })],
  ...[A.exportChosen("spz"), A.exportEnded("done")],
];

const after = (actions: readonly Action[]) => {
  const store = configureStore({ reducer: liveReducer });
  for (const a of actions) store.dispatch(a);
  return store.getState();
};
/** "main | second | sharpen, switch". */
function offers(actions: readonly Action[]): string {
  const s = after(actions);
  const c = controlOf(s);
  const [m, second] = [c?.main ?? null, c?.second ?? null];
  return [
    m === null ? "-" : m.note === "" ? m.does : `${m.does}, ${m.note}`,
    second === null ? "-" : second.text,
    [canSharpen(s) ? "sharpen" : "", canSwitch(s) ? "switch" : ""]
      .filter((x) => x !== "")
      .join(", ") || "-",
  ].join(" | ");
}

describe("each state of a splat that is made sharper", () => {
  const { sharpenOffered, switched, sharperFailed, failed } = A;
  const STAYS = /Your first splat stays as it is\.$/;
  it.each<[string, readonly Action[], string, string, RegExp]>([
    [
      ...(["over", over, "save | Export splat | sharpen"] as const),
      ...(["Your splat is ready", /^Save it to keep it\.$/] as const),
    ],
    [
      ...(["over, in no storage", unkept, "save | Export splat | -"] as const),
      "Your splat is ready",
      /^Save it to keep it\. It can be made sharper once it is saved\.$/,
    ],
    [
      "saved, in no storage",
      [...unkept, ...saveIt],
      "save | Export splat | sharpen",
      ...(["Saved", /on its way\.$/] as const),
    ],
    [
      "back, in no storage later",
      [...back(0, "itself"), sharpenOffered(3), A.keptChanged(false)],
      "save, sharper | Export splat | switch",
      ...(["This is your sharper splat", /takes its place\.$/] as const),
    ],
    [
      "both, in no storage",
      [...both, sharpenOffered(3), A.keptChanged(false)],
      "save, sharper | Export splat | switch",
      "This is your sharper splat",
      /Save keeps the sharper one\. This splat is not stored in this browser\. Save it before you close this page\. It can be made sharper once your first splat is saved\.$/,
    ],
    [
      "both, in no storage, turned to the first one",
      [...both, A.keptChanged(false), switched()],
      "save, first | Export splat | switch",
      "This is your first splat",
      /Your sharper splat is not stored in this browser\. Save it before you close this page\.$/,
    ],
    [
      "both, in no storage, the first one saved",
      [
        ...[...both, sharpenOffered(3), A.keptChanged(false)],
        ...[switched(), ...saveIt],
      ],
      "save, first | Export splat | sharpen, switch",
      "Saved the first splat",
      /on its way\. Your sharper splat is not stored in this browser\. Save it before you close this page\.$/,
    ],
    [
      "both, only the first one stored, the sharper one saved",
      [...both, A.keptChanged(false), ...saveIt],
      "save, sharper | Export splat | switch",
      "Saved the sharper splat",
      /on its way\. Your first splat is still here and not saved\.$/,
    ],
    [
      "both, neither one stored",
      [
        ...[A.opening(), A.opened({ pieces: 1 }), A.ended(result(8000))],
        ...[sharpenOffered(9), ...saveIt, A.keptChanged(false), ...LATER],
        ...[A.ended(result(LONG, 22)), switched()],
        ...[A.saveChanged("saving"), A.saveChanged("idle")],
      ],
      "save, first | Export splat | switch",
      "This is your first splat",
      /Neither splat is stored in this browser\. Save both before you close this page\.$/,
    ],
    // Both were saved, so the storage let go of them: nothing is "still here".
    [
      "both saved, the second save of the sharper one closed",
      [
        ...[...both, ...saveIt, switched(), ...saveIt, switched()],
        ...[A.saveChanged("saving"), A.saveChanged("idle"), switched()],
      ],
      "save, first | Export splat | switch",
      "Saved the first splat",
      /on its way\. Your sharper splat is not stored in this browser\. Save it before you close this page\.$/,
    ],
    [
      "picture lost, both over, in no storage",
      [...both, A.keptChanged(false), failed("Lost.")],
      "save, sharper | Export splat | switch",
      "It had to stop early",
      /^Lost\. .* This splat is not stored in this browser\. Save it before you close this page\.$/,
    ],
    [
      "failed, in no storage",
      [...going, sharperFailed("why"), sharpenOffered(9), A.keptChanged(false)],
      "save | Export splat | -",
      "Making it sharper did not work",
      /as it was\. It can be made sharper once it is saved\.$/,
    ],
    [
      ...(["over, no photos", [...over, sharpenOffered(null)]] as const),
      "save | Export splat | -",
      ...(["Your splat is ready", /^Save it to keep it\.$/] as const),
    ],
    [
      ...(["over, no card", [...over, A.probed("no-adapter")]] as const),
      "save | Export splat | -",
      ...(["Your splat is ready", /Save it to keep it\.$/] as const),
    ],
    [
      ...(["saving", [...over, A.saveChanged("saving")]] as const),
      ...(["save | - | -", "Saving", /./] as const),
    ],
    [
      ...(["saved", [...over, ...saveIt]] as const),
      "save | Export splat | sharpen",
      ...(["Saved", /downloads/] as const),
    ],
    [
      ...(["getting ready", going, "- | - | -"] as const),
      ...(["Getting your photos ready", STAYS] as const),
    ],
    [
      ...(["going on", on, "pause | - | -"] as const),
      ...(["Getting sharper by itself", STAYS] as const),
    ],
    [
      ...(["held", [...on, A.paused()]] as const),
      "continue | Good enough | -",
      ...(["Paused", /Nothing is lost/] as const),
    ],
    [
      ...(["finishing", [...on, A.paused(), A.goodEnough()]] as const),
      ...(["- | - | -", "Finishing", /last steps/] as const),
    ],
    [
      ...(["both, the sharper one", both] as const),
      "save, sharper | Export splat | switch",
      ...(["This is your sharper splat", /keeps the sharper one/] as const),
    ],
    [
      ...(["both, the first one", [...both, switched()]] as const),
      "save, first | Export splat | switch",
      ...(["This is your first splat", /keeps the first one/] as const),
    ],
    [
      ...(["the longer one not better", notBetter] as const),
      ...(["save, first | Export splat | switch"] as const),
      "This is your first splat",
      /^The longer run did not score better, so your first splat is shown\. Compare the two\. Save keeps the first one\.$/,
    ],
    [
      "the longer one not better, the first one saved before",
      // The save let go of the storage; the longer run stores both anew.
      [
        ...[...over, ...saveIt, ...LATER, A.keptChanged(true)],
        A.ended(result(LONG, 20)),
      ],
      "save, first | Export splat | switch",
      "Saved the first splat",
      /The longer run did not score better, so your first splat is shown\. Your sharper splat is still here and not saved\.$/,
    ],
    [
      "the longer one not better, turned to",
      [...notBetter, switched()],
      "save, sharper | Export splat | switch",
      "This is your sharper splat",
      /^It did not score better than the first one\. Compare the two\. Save keeps the sharper one\.$/,
    ],
    [
      "both, ended early",
      [...both, sharpenOffered(3)],
      "save, sharper | Export splat | sharpen, switch",
      ...(["This is your sharper splat", /Compare/] as const),
    ],
    [
      ...(["the sharper one saved", [...both, ...saveIt]] as const),
      "save, sharper | Export splat | switch",
      ...(["Saved the sharper splat"] as const),
      /downloads.*Your first splat is still here and not saved\.$/,
    ],
    [
      "the other one, once one is saved",
      [...both, ...saveIt, switched()],
      "save, first | Export splat | switch",
      "This is your first splat",
      /Your sharper splat is saved, this one is not\.$/,
    ],
    [
      "both saved",
      [...both, ...saveIt, switched(), ...saveIt],
      "save, first | Export splat | switch",
      ...(["Saved the first splat", /on its way\.$/] as const),
    ],
    [
      "the first one exported",
      [...both, switched(), ...exported],
      "save, first | Export splat | switch",
      ...(["Exported the first splat", /downloads/] as const),
    ],
    [
      "failed at once",
      [...going, sharperFailed("why"), sharpenOffered(9)],
      "save | Export splat | sharpen",
      "Making it sharper did not work",
      /^Here is your first splat again, as it was\.$/,
    ],
    [
      "failed later",
      [...on, sharperFailed("why"), sharpenOffered(8)],
      "save, first | Export splat | sharpen, switch",
      "Making it sharper did not work",
      /^Here is your first splat again, as it was\.$/,
    ],
    [
      "failed, of a splat that came back",
      [...backOver, sharpenOffered(9), ...LATER, sharperFailed("why")],
      "save, first | Export splat | switch",
      "Making it sharper did not work",
      /^Here is your first splat again, as it was\. Another recording takes/,
    ],
    [
      ...(["picture lost, both over", [...both, failed("Lost.")]] as const),
      "save, sharper | Export splat | switch",
      "It had to stop early",
      /^Lost\. Both splats are fine.*Save keeps the sharper one\.$/,
    ],
    [
      "picture lost, turned to the first one",
      [...both, failed("Lost."), switched()],
      "save, first | Export splat | switch",
      "It had to stop early",
      /^Lost\. Both splats are fine.*Save keeps the first one\.$/,
    ],
    [
      "picture lost, one of them saved",
      [...both, failed("Lost."), ...saveIt, switched()],
      "save, first | Export splat | switch",
      "It had to stop early",
      /^Lost\. .* Your sharper splat is saved, this one is not\.$/,
    ],
    [
      ...(["back in the middle", back(1, null)] as const),
      "go-on | First splat | -",
      "Your splat is still here",
      /Go on making it sharper, or take your first splat\./,
    ],
    [
      ...(["stopped twice there", back(2, null)] as const),
      "enough | Go on | -",
      ...(["Your splat is still here", /Take your first splat, or/] as const),
    ],
    [
      "back without a card",
      [A.probed("no-adapter"), ...back(1, null)],
      "enough | - | -",
      ...([
        "Your splat is still here",
        /your first splat is here too/,
      ] as const),
    ],
    [
      "back, the first one taken",
      [...back(1, null), A.goodEnough(), sharpenOffered(8)],
      "save, first | Export splat | sharpen, switch",
      ...(["This is your first splat", /Save keeps the first one\.$/] as const),
    ],
    [
      ...(["back with both over", back(0, "itself")] as const),
      "save, sharper | Export splat | switch",
      ...(["This is your sharper splat", /Never saved so far/] as const),
    ],
    [
      "back with the first one saved",
      back(0, "itself", { first: true }),
      "save, sharper | Export splat | switch",
      "This is your sharper splat",
      /Your first splat is saved, this one is not\. Another recording/,
    ],
    [
      "back with the sharper one saved",
      back(0, "itself", { sharper: true }),
      "save, first | Export splat | switch",
      "This is your first splat",
      /Your sharper splat is saved, this one is not\. Another recording/,
    ],
    [
      "back, the sharper one not read",
      [...backUnread, sharpenOffered(9)],
      "save | Export splat | sharpen",
      "Your splat is still here",
      /^It was never saved\. Save it to keep it\. A sharper splat is here too, but it could not be read just now\. Reload the page to try again\. Making it sharper again takes its place\. Another recording/,
    ],
    [
      "back, the sharper one not read, the first one saved",
      [...backUnread, ...saveIt],
      "save | Export splat | -",
      "Saved",
      /downloads.* A sharper splat is here too.*try again\. Another recording takes its place\.$/,
    ],
    [
      "both, the sharper one cannot be shown",
      [...both, switched(), A.splatSeen({ which: "sharper", seen: false })],
      "save, first | Export splat | switch",
      "This is your first splat",
      /^The sharper one could not be shown just now\. It can still be saved\. Save keeps the first one\.$/,
    ],
    [
      "both, turned to the sharper one that cannot be shown",
      [...both, A.splatSeen({ which: "sharper", seen: false })],
      "save, sharper | Export splat | switch",
      "This is your sharper splat",
      /^It could not be shown just now, so the picture stays as it was\. Save keeps the sharper one\.$/,
    ],
    [
      "back in the middle, the first one saved",
      back(1, null, { first: true }),
      "go-on | First splat | -",
      "Your splat is still here",
      /first splat\. Your first splat is saved already\. Another recording/,
    ],
    [
      "back in the middle, both saved",
      back(1, null, { first: true, sharper: true }),
      "go-on | First splat | -",
      "Your splat is still here",
      /first splat\. Both splats are saved already\. Another recording/,
    ],
    [
      "back, the first one taken that is saved",
      [...back(1, null, { first: true }), A.goodEnough()],
      "save, first | Export splat | switch",
      "Saved the first splat",
      /Your sharper splat is still here and not saved\.$/,
    ],
  ])("%s", (_, actions, all, head, line) => {
    expect(offers(actions)).toBe(all);
    const words = wordsOf(after(actions));
    expect(words.head).toBe(head);
    expect(words.line).toMatch(line);
  });

  // Why this test matters: this is what the person sees first after a reload,
  // and what Save takes.
  it("shows the unsaved one at a return, else the one that scored higher", () => {
    const [low, high] = [result(8000, 20), result(9000, 22)];
    const over = "itself";
    const shows = showsAtReturn;
    expect(shows({ result: high }, { over: null, result: null })).toBe(
      "sharper",
    );
    expect(shows({ result: low }, { over, result: high })).toBe("sharper");
    expect(shows({ result: high }, { over, result: low })).toBe("first");
    expect(shows({ result: high }, { over, result: high })).toBe("first");
    expect(shows({ result: null }, { over, result: high })).toBe("first");
    expect(shows({ result: high }, { over: "enough", result: null })).toBe(
      "first",
    );
    const saved = true;
    expect(shows({ result: high, saved }, { over, result: low })).toBe(
      "sharper",
    );
    expect(shows({ result: low }, { over, result: high, saved })).toBe("first");
  });

  // Why this test matters: another recording or scan takes the place of all that
  // is here. A file of one splat must never let the other one go unasked.
  it("gives way only once both are saved, else only when asked", () => {
    const { switched, saveChanged } = A;
    const unproven = [saveChanged("saving"), saveChanged("unproven")];
    const ways = (actions: readonly Action[]) => {
      const s = after(actions);
      return [canStartNext(s), canLetGo(s), canReplace(s)];
    };
    expect(ways(both)).toEqual([false, false, false]);
    expect(ways([...both, ...saveIt])).toEqual([false, true, false]);
    expect(ways([...both, ...saveIt, switched()])).toEqual([
      ...[false, true, false],
    ]);
    expect(ways([...both, ...unproven, switched()])).toEqual([
      ...[false, true, false],
    ]);
    expect(ways([...both, ...saveIt, switched(), ...unproven])).toEqual([
      ...[false, true, false],
    ]);
    expect(ways([...both, ...saveIt, switched(), ...saveIt])).toEqual([
      ...[true, false, false],
    ]);
    // One that could not be read is in no file either.
    expect(ways(backUnread)).toEqual([false, true, true]);
    expect(ways([...backUnread, ...saveIt])).toEqual([false, true, true]);
    // One that came back with all of it saved is still stored, and a way out
    // must be there for whoever does not save it again.
    const all = back(0, "itself", { first: true, sharper: true });
    expect(ways(all)).toEqual([true, false, true]);
    expect(wordsOf(after(all)).line).toMatch(/Another recording takes its/);
    expect(ways([...all, A.saveChanged("saving")])[2]).toBe(false);
    expect(ways([...all, ...saveIt])).toEqual([true, false, false]);
    // One of an earlier visit: the words over the button say what goes.
    const it = back(0, "itself");
    expect(ways([...it, ...saveIt])).toEqual([false, true, true]);
    expect(ways([...it, ...saveIt, switched(), ...saveIt])).toEqual([
      ...[true, false, false],
    ]);
  });

  // Why this test matters: a start page that speaks of a splat which is not
  // there sends the person looking for it, and one that is silent hides one.
  it("says that a splat is left only where one is stored", () => {
    const next = (actions: readonly Action[]) =>
      earlierLine(after([...actions, A.opening({ scan: "new" })]));
    const { switched, saveChanged, keptChanged } = A;
    const STILL = /splat of your earlier visit is still here/;
    expect(next([...both, ...saveIt])).toMatch(STILL);
    expect(next([...both, ...saveIt, switched(), ...saveIt])).toBe("");
    const nowhere = [
      ...[A.opening(), A.opened({ pieces: 1 }), A.ended(result(8000))],
      ...[saveChanged("saving"), saveChanged("unproven")],
    ];
    expect(next(nowhere)).toBe("");
    expect(next([...nowhere, keptChanged(true)])).toMatch(STILL);
    // All was saved and went, and the storage takes nothing since.
    expect(
      next([
        ...[...over, ...saveIt, keptChanged(true), ...LATER],
        ...[keptChanged(false), A.ended(result(LONG, 22))],
        ...[saveChanged("saving"), saveChanged("unproven")],
      ]),
    ).toBe("");
  });

  // Why this test matters: the ring that was full begins again, and it must
  // show the longer run alone, behind the fifth for getting ready, also after a reload in its middle.
  it("has a ring of its own", () => {
    expect(progressOf(after(going))).toBe(0);
    expect(progressOf(after([...going, step(12_000)]))).toBeCloseTo(0.6);
    expect(progressOf(after(back(1, null)))).toBeCloseTo(0.3);
    expect(progressOf(after(both))).toBe(1);
  });

  // Why this test matters: a tap that comes too late, or twice, must not begin
  // a second run or drop a splat.
  it("does nothing at a word that does not fit", () => {
    const words = [
      ...[A.sharpened({ until: LONG }), A.switched()],
      A.sharperFailed("why"),
    ];
    const start = after([A.opening(), A.opened({ pieces: 1 })]);
    for (const a of words) expect(liveReducer(start, a)).toEqual(start);
    const goes = after(on);
    for (const a of words.slice(0, 2))
      expect(liveReducer(goes, a)).toEqual(goes);
    const isOver = after(both);
    expect(liveReducer(isOver, A.sharperFailed("late"))).toEqual(isOver);
    // The last picture of a run comes after its end.
    expect(liveReducer(isOver, A.splatShown(LONG + 1)).kept).toEqual(
      isOver.kept,
    );
  });
});

// Why this test matters: a run that broke off can still have a picture on its
// way. It must not take the place of the first splat while that one is shown.
it("keeps the first splat when a picture of the broken longer run comes late", () => {
  const store = configureStore({ reducer: liveReducer });
  for (const a of [...back(1, null), A.failed("why"), A.switched()])
    store.dispatch(a);
  const first = store.getState().kept;
  store.dispatch(A.splatShown(9001));
  expect(store.getState().sharper?.shows).toBe("first");
  expect(store.getState().kept).toEqual(first);
});
