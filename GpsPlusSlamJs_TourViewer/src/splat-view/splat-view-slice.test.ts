import { describe, expect, it } from "vitest";

import {
  splatViewActions as A,
  splatViewReducer,
  type SplatViewState,
} from "./splat-view-slice.js";

type Action = Parameters<typeof splatViewReducer>[1];

const after = (...actions: Action[]): SplatViewState =>
  actions.reduce<SplatViewState>(splatViewReducer, {
    file: null,
    stretches: [],
  });

const OPEN = [
  A.fileOpening({ file: "a" }),
  A.fileOpened({ file: "a", stretches: [1, 2] }),
];

describe("the splat view's state", () => {
  it("follows each stretch from waiting to loaded or refused", () => {
    const s = after(
      ...OPEN,
      A.stretchLoading({ file: "a", number: 1 }),
      A.stretchLoaded({ file: "a", number: 1 }),
      A.stretchLoading({ file: "a", number: 2 }),
      A.stretchRefused({ file: "a", number: 2, sentence: "No." }),
    );
    expect(s).toEqual({
      file: { id: "a", status: "open", refusal: null },
      stretches: [
        { number: 1, status: "loaded", shown: true, refusal: null },
        { number: 2, status: "refused", shown: true, refusal: "No." },
      ],
    });
  });

  it("keeps why a file was refused, until the next one opens", () => {
    const refused = after(
      A.fileOpening({ file: "a" }),
      A.fileRefused({ file: "a", sentence: "Not a splat file." }),
    );
    expect(refused.file).toEqual({
      id: "a",
      status: "refused",
      refusal: "Not a splat file.",
    });
    expect(
      splatViewReducer(refused, A.fileOpening({ file: "b" })).file,
    ).toEqual({ id: "b", status: "reading", refusal: null });
  });

  // Why: a phone holds few stretches at once, so one that is far behind is
  // given back and loaded again when the walk returns to it.
  it("lets a loaded stretch go, and only a loaded one", () => {
    const loaded = after(
      ...OPEN,
      A.stretchLoading({ file: "a", number: 1 }),
      A.stretchLoaded({ file: "a", number: 1 }),
      A.stretchLoading({ file: "a", number: 2 }),
    );
    const letGo = [1, 2].reduce(
      (s, number) => splatViewReducer(s, A.stretchLetGo({ file: "a", number })),
      loaded,
    );
    expect(letGo.stretches.map((s) => s.status)).toEqual([
      "waiting",
      "loading",
    ]);
  });

  // Why: loading takes seconds, and a person may open a second file
  // meanwhile. A late step of the first must not mark the second's stretch
  // of the same number.
  it("ignores every step of a file that was replaced", () => {
    const second = after(
      ...OPEN,
      A.fileOpening({ file: "b" }),
      A.fileOpened({ file: "b", stretches: [1] }),
      A.stretchLoading({ file: "b", number: 1 }),
    );
    for (const late of [
      A.fileRefused({ file: "a", sentence: "No." }),
      A.fileOpened({ file: "a", stretches: [7] }),
      A.stretchLoading({ file: "a", number: 1 }),
      A.stretchLoaded({ file: "a", number: 1 }),
      A.stretchLetGo({ file: "a", number: 1 }),
      A.stretchRefused({ file: "a", number: 1, sentence: "No." }),
      A.stretchShown({ file: "a", number: 1, shown: false }),
    ]) {
      expect(splatViewReducer(second, late)).toEqual(second);
    }
  });

  // Why: hiding is allowed at any time, also before a stretch is loaded,
  // and must survive the load.
  it("keeps a stretch hidden through its loading", () => {
    const s = after(
      ...OPEN,
      A.stretchShown({ file: "a", number: 1, shown: false }),
      A.stretchLoading({ file: "a", number: 1 }),
      A.stretchLoaded({ file: "a", number: 1 }),
    );
    expect(s.stretches[0]).toMatchObject({ status: "loaded", shown: false });
  });
});
