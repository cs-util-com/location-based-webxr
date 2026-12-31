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
  canSharpen,
  canSwitch,
  liveActions as A,
  liveReducer,
  progressOf,
} from "./live-slice.js";
import type { RunResult } from "./live-trainer.js";
import { wordsOf } from "./live-words.js";

const result = (step: number): RunResult => ({
  ...{ step, splats: 9, heldOutDb: 21, atCameraDb: 25, photosUsed: 5 },
  speed: { steps: step, s: 60, restedS: 0 },
});
type Action = Parameters<typeof liveReducer>[1];

const over = [
  ...[A.opening(), A.opened({ pieces: 1 }), A.ended(result(8000))],
  A.sharpenOffered(9),
];
const LONG = 16_000;
const step = (n: number) => A.stepped({ step: n, from: 0, until: LONG });
const going = [...over, A.sharpened({ until: LONG })];
const on = [...going, step(9000), A.splatShown(9000)];
const both = [...on, A.ended(result(LONG))];
const back = (stopped: number, how: "enough" | "itself" | null) => [
  A.earlierRun("opening"),
  A.cameBack({
    ...{ step: 8000, until: 8000, over: "itself", result: result(8000) },
    stopped,
    sharper: { step: 9000, until: LONG, over: how, result: null },
  }),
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
  const { sharpenOffered, switched, sharperFailed } = A;
  const STAYS = /Your first splat stays as it is\.$/;
  it.each<[string, readonly Action[], string, string, RegExp]>([
    [
      ...(["over", over, "save | Export splat | sharpen"] as const),
      ...(["Your splat is ready", /^Save it to keep it\.$/] as const),
    ],
    [
      ...(["over, no photos", [...over, sharpenOffered(null)]] as const),
      "save | Export splat | -",
      ...(["Your splat is ready", /as sharp as it gets/] as const),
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
      "save, the sharper one | Export splat | switch",
      ...(["This is your sharper splat", /keeps the sharper one/] as const),
    ],
    [
      ...(["both, the first one", [...both, switched()]] as const),
      "save, the first one | Export splat | switch",
      ...(["This is your first splat", /keeps the first one/] as const),
    ],
    [
      "both, ended early",
      [...both, sharpenOffered(3)],
      "save, the sharper one | Export splat | sharpen, switch",
      ...(["This is your sharper splat", /Compare/] as const),
    ],
    [
      ...(["the sharper one saved", [...both, ...saveIt]] as const),
      "save, the sharper one | Export splat | switch",
      ...(["Saved the sharper splat", /downloads/] as const),
    ],
    [
      "the first one exported",
      [...both, switched(), ...exported],
      "save, the first one | Export splat | switch",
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
      "save, the first one | Export splat | sharpen, switch",
      "Making it sharper did not work",
      /^Here is your first splat again, as it was\.$/,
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
      "save, the first one | Export splat | sharpen, switch",
      ...(["This is your first splat", /Save keeps the first one\.$/] as const),
    ],
    [
      ...(["back with both over", back(0, "itself")] as const),
      "save, the sharper one | Export splat | switch",
      ...(["This is your sharper splat", /Never saved so far/] as const),
    ],
  ])("%s", (_, actions, all, head, line) => {
    expect(offers(actions)).toBe(all);
    const words = wordsOf(after(actions));
    expect(words.head).toBe(head);
    expect(words.line).toMatch(line);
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
