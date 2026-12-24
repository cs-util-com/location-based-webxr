/**
 * The desktop editor's draft question (`draft-offer.ts`): its three answers
 * on the store's real edit gate.
 *
 * Why this suite matters: the question is answered before anything is
 * edited, so these rows pin, without a DOM: an edit changes nothing and
 * brings the question back until it is answered; Restore opens the gate
 * before the work comes back, or a part of it would be refused; "Delete
 * it" shows its progress and keeps the question when it fails; and "Just
 * look" leaves the tour as it is in its file.
 */
import { describe, expect, it, vi } from "vitest";
import type { TourPin } from "gps-plus-slam-app-framework/ar/tour-manifest";

import { tourOf } from "../test-support/tour-of.js";
import {
  documentObjects,
  selectTourDocument,
  tourDocumentActions,
} from "../tour-document.js";
import { selectTourDraft, tourDraftActions } from "../tour-draft-slice.js";
import {
  createTourViewerStore,
  type TourViewerStore,
} from "../tour-viewer-session.js";
import { createDraftOffer, type DraftOfferView } from "./draft-offer.js";

function pin(id: string, caption = `pin ${id}`): TourPin {
  return {
    id,
    kind: "shortText",
    view: "pin",
    caption,
    createdAtIso: "2026-11-21T00:00:00.000Z",
    geo: { lat: 48.52, lon: 9.05, alt: 340, headingDeg: 0 },
  };
}

function setup(
  discard: () => Promise<boolean> = () => Promise.resolve(true),
  /** Runs between the question's start and the offer (the read's await). */
  whileReading: (store: TourViewerStore) => void = () => undefined,
  /** Runs in Restore after its first edit: throws where one fails. */
  midRestore: () => void = () => undefined,
) {
  const store = createTourViewerStore();
  store.dispatch(tourDocumentActions.opened({ manifest: tourOf([pin("a")]) }));
  // The page starts the question when it reads the draft (`edit-main.ts`).
  store.dispatch(tourDraftActions.readStarted());
  const question = selectTourDraft(store.getState()).generation;
  whileReading(store);
  const views: (DraftOfferView | null)[] = [];
  const said: string[] = [];
  const changes: number[] = [];
  const reloads = { count: 0 };
  let current = true;
  const offer = createDraftOffer({
    store,
    question,
    text: "1 earlier change is on this device.",
    render: (view) => views.push(view),
    say: (text) => said.push(text),
    current: () => current,
    restore: () => {
      store.dispatch(
        tourDocumentActions.restored({
          objects: [pin("a", "From the draft")],
          deleted: [],
          what: "the restored draft",
        }),
      );
      midRestore();
      return { count: 1, line: "1 earlier change is back - not saved yet." };
    },
    discard,
    discardFailed: "Could not delete it.",
    restoreFailed: "Could not restore it.",
    reload: () => {
      reloads.count += 1;
      return Promise.resolve();
    },
    changed: (count) => changes.push(count),
  });
  const caption = () => {
    const o = documentObjects(selectTourDocument(store.getState())).find(
      (e) => e.object.id === "a",
    )?.object;
    return o?.kind === "shortText" ? o.caption : null;
  };
  const edit = (text: string) =>
    store.dispatch(
      tourDocumentActions.edited({ object: pin("a", text), what: "the pin" }),
    );
  return {
    store,
    question,
    offer,
    views,
    said,
    changes,
    reloads,
    caption,
    edit,
    leave: () => {
      current = false;
    },
  };
}

const TEXT = "1 earlier change is on this device.";
const SHOWN: DraftOfferView = {
  text: TEXT,
  deleting: false,
  failed: null,
  reloadOnly: false,
};

/** A removal the test ends itself. */
function pending() {
  let finish: (ok: boolean) => void = () => undefined;
  const discard = () =>
    new Promise<boolean>((resolve) => {
      finish = resolve;
    });
  return { discard, finish: (ok: boolean) => finish(ok) };
}

describe("the desktop draft question", () => {
  // Why: an edit made before the answer must be in no tour and wait
  // nowhere; after "Just look" it has to bring the question back.
  it("until it is answered an edit changes nothing, and asks again after Just look", () => {
    const { views, edit, caption, offer, store } = setup();
    expect(views).toEqual([SHOWN]);
    edit("The gate");
    expect(caption()).toBe("pin a");
    offer.justLook();
    expect(views.at(-1)).toBeNull();
    expect(store.draftGate.holding()).toBe(true);
    edit("The well");
    expect(views.at(-1)).toEqual(SHOWN);
    expect(caption()).toBe("pin a");
    expect(store.draftGate.waiting()).toBe(false);
    offer.justLook();
    expect(store.draftGate.mayEdit()).toBe(false);
    expect(views.at(-1)).toEqual(SHOWN);
  });

  // Why: after Restore the tour is the draft's, whole, and open to edits;
  // no earlier try to edit may come in on top of it.
  it("Restore puts the draft back, says so, and opens the tour to edits", () => {
    const { offer, views, said, changes, edit, caption } = setup();
    edit("The gate");
    offer.restore();
    expect(caption()).toBe("From the draft");
    expect(views.at(-1)).toBeNull();
    expect(said).toEqual(["1 earlier change is back - not saved yet."]);
    expect(changes).toEqual([1]);
    edit("The gate");
    expect(caption()).toBe("The gate");
  });

  // Why: a smaller file is put back with an edit of its own kind, which the
  // gate refuses like any other. With the gate still closed the file would
  // stay the large one while the page says it is back.
  it("Restore opens the gate first: a smaller file comes back too", () => {
    const store = createTourViewerStore();
    const large = { id: "v", path: "content/v.wav", kind: "audio" } as const;
    const small = { ...large, path: "content/v.opus" };
    store.dispatch(
      tourDocumentActions.opened({
        manifest: { ...tourOf([pin("a")]), assets: [large] },
      }),
    );
    store.dispatch(tourDraftActions.readStarted());
    let mayEdit = false;
    const offer = createDraftOffer({
      store,
      question: selectTourDraft(store.getState()).generation,
      text: TEXT,
      render: () => undefined,
      say: () => undefined,
      current: () => true,
      restore: () => {
        mayEdit = store.draftGate.mayEdit();
        store.dispatch(
          tourDocumentActions.assetOptimized({
            id: small.id,
            path: small.path,
          }),
        );
        return { count: 1, line: "back" };
      },
      discard: () => Promise.resolve(true),
      discardFailed: "",
      restoreFailed: "",
      reload: () => Promise.resolve(),
      changed: () => undefined,
    });
    offer.restore();
    expect(mayEdit).toBe(true);
    expect(selectTourDocument(store.getState()).addedAssets).toEqual([small]);
  });

  // Why (async UI): "Delete it" shows its progress, every answer off,
  // until the removal says how it went; a landed one ends the question and
  // the tour of the file can be edited.
  it("Delete it shows its progress, then the tour can be edited", async () => {
    const removal = pending();
    const { offer, views, changes, edit, caption } = setup(removal.discard);
    const running = offer.deleteIt();
    expect(views.at(-1)).toEqual({ ...SHOWN, deleting: true });
    // Another answer or an edit meanwhile does nothing.
    offer.restore();
    offer.justLook();
    edit("The gate");
    expect(views.at(-1)).toEqual({ ...SHOWN, deleting: true });
    removal.finish(true);
    await running;
    expect(views.at(-1)).toBeNull();
    expect(caption()).toBe("pin a");
    expect(changes).toEqual([]);
    edit("The gate");
    expect(caption()).toBe("The gate");
  });

  // Why (async UI): a removal that did not land leaves the draft where it
  // was: said in the question, every answer offered again, no edit taken.
  it("a Delete it that fails says so in the question and offers all answers again", async () => {
    let ok = false;
    const { offer, views, edit, caption } = setup(() => Promise.resolve(ok));
    await offer.deleteIt();
    expect(views.at(-1)).toEqual({ ...SHOWN, failed: "Could not delete it." });
    edit("The gate");
    expect(caption()).toBe("pin a");
    offer.justLook();
    edit("The gate");
    expect(views.at(-1)).toEqual(SHOWN);
    ok = true;
    await offer.deleteIt();
    expect(views.at(-1)).toBeNull();
  });

  // Why: a Restore that breaks off leaves a part of the earlier work in the
  // tour. Whatever went on from there could write that part into the file or
  // lose the draft, so every answer and every edit is off, and only the
  // reload runs, which leads back to the whole choice.
  it("after a Restore that throws nothing goes on but the reload", async () => {
    const discarded = vi.fn(() => Promise.resolve(true));
    const { offer, views, said, changes, edit, caption, store, reloads } =
      setup(discarded, undefined, () => {
        throw new Error("no room");
      });
    await offer.reload();
    expect(reloads.count).toBe(0);
    const logged = vi.spyOn(console, "error").mockReturnValue(undefined);
    offer.restore();
    const broken = {
      ...SHOWN,
      failed: "Could not restore it.",
      reloadOnly: true,
    };
    expect(views.at(-1)).toEqual(broken);
    edit("The gate");
    offer.restore();
    offer.justLook();
    await offer.deleteIt();
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
    expect(discarded).not.toHaveBeenCalled();
    expect(caption()).toBe("From the draft");
    expect(store.draftGate.mayEdit()).toBe(false);
    expect(views.at(-1)).toEqual(broken);
    expect(selectTourDraft(store.getState()).status).toBe("broken");
    expect([said, changes]).toEqual([[], []]);
    await offer.reload();
    expect(reloads.count).toBe(1);
  });

  // Why: what made Restore throw may be a listener of the store that throws
  // at every change. It then also stops the news that Restore broke off
  // from reaching the dialog, which stood there with three dead answers and
  // no reload.
  it("offers the reload also when a listener of the store keeps throwing", async () => {
    let throwing = false;
    const { offer, views, reloads } = setup(undefined, (s) => {
      s.subscribe(() => {
        if (throwing) throw new Error("a broken listener");
      });
    });
    const logged = vi.spyOn(console, "error").mockReturnValue(undefined);
    throwing = true;
    expect(() => offer.restore()).not.toThrow();
    expect(logged).toHaveBeenCalledTimes(2);
    logged.mockRestore();
    expect(views).toEqual([
      SHOWN,
      { ...SHOWN, failed: "Could not restore it.", reloadOnly: true },
    ]);
    await offer.reload();
    expect(reloads.count).toBe(1);
  });

  // Why: the question IS the store's (`tourDraft`): its status moves with
  // each answer, and the view is drawn from it.
  it("is the store's draft question: each answer moves its status, and the view follows it", () => {
    const { store, question, offer, views } = setup();
    const draft = () => selectTourDraft(store.getState());
    expect(draft()).toMatchObject({ status: "offered", text: TEXT });
    offer.justLook();
    expect(draft().status).toBe("declined");
    store.dispatch(tourDraftActions.reshown({ generation: question }));
    expect(views.at(-1)).toEqual(SHOWN);
    offer.restore();
    expect(draft().status).toBe("restored");
  });

  // Why: a read of the next tour starts a new question; the old offer goes
  // from the screen, and its answers change nothing any more.
  it("goes when the next tour's draft is read, and its answers do nothing then", async () => {
    const { store, offer, views, changes } = setup();
    store.dispatch(tourDraftActions.readStarted());
    expect(views.at(-1)).toBeNull();
    offer.restore();
    offer.justLook();
    await offer.deleteIt();
    expect(views.at(-1)).toBeNull();
    expect(changes).toEqual([]);
    expect(selectTourDraft(store.getState()).status).toBe("reading");
  });

  // Why: a removal still running when another tour opens must not open that
  // tour's gate: its own question is not answered.
  it("a Delete it that ends after the next tour's question began leaves that one closed", async () => {
    const removal = pending();
    const { store, offer } = setup(removal.discard);
    const running = offer.deleteIt();
    store.dispatch(tourDraftActions.readStarted());
    removal.finish(true);
    await running;
    expect(store.draftGate.holding()).toBe(true);
  });

  // Why: the store refuses the offer when its question moved on while the
  // draft was read. The gate must not hold then: no answer of this offer
  // can open it, so the tour could never be edited.
  it("an offer the store refuses holds nothing, shows nothing, and its answers do nothing", async () => {
    const { store, offer, views, changes, caption, edit } = setup(
      undefined,
      (s: TourViewerStore) => {
        s.dispatch(tourDraftActions.questionEnded());
      },
    );
    expect(views).toEqual([]);
    edit("The gate");
    expect(caption()).toBe("The gate");
    offer.restore();
    offer.justLook();
    await offer.deleteIt();
    expect(views).toEqual([]);
    expect(changes).toEqual([]);
    expect(selectTourDraft(store.getState()).status).toBe("none");
  });

  // Why: an answer for a tour the page has left does nothing to the one
  // open now.
  it("an answer after the tour was left only hides the offer", async () => {
    const { offer, views, changes, leave } = setup();
    leave();
    offer.restore();
    await offer.deleteIt();
    expect(views.at(-1)).toBeNull();
    expect(changes).toEqual([]);
  });
});
