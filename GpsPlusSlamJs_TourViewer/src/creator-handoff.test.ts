/**
 * The hand-off's save in isolation (the 2026-10-08 field test, F4): what
 * the status line keeps across saves. The composed behaviour - the Finish
 * saving by itself, the leave guard, the replace steps - is in
 * `creator-finish.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { createEmptyTourManifest } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { DRIVE_COPY_LABELS, wireCreatorHandoff } from "./creator-handoff.js";
import { FINISH_LABELS } from "./qr-author-mode.js";
import { hostReplaceText } from "./tour-host.js";
import { createTourViewerSession } from "./tour-viewer-session.js";
import type { NewestBytes, TourSaves } from "./tour-document-save.js";
import { settle } from "./test-support/settle.js";

function el() {
  const handlers = new Map<string, () => void>();
  return {
    hidden: false,
    disabled: false,
    textContent: "",
    addEventListener: (type: string, handler: () => void) =>
      handlers.set(type, handler),
    click: () => handlers.get("click")?.(),
  };
}

/** A Finish made `blob`: the open's save handle holds it as its newest
 *  bytes, under the name every save of the open writes, as
 *  `tour-document-save.ts` keeps them. */
function madeFile(
  ctx: ReturnType<typeof createTourViewerSession>,
  blob: Blob,
): void {
  let newest: NewestBytes = { blob, written: createEmptyTourManifest() };
  const saves: Pick<
    TourSaves,
    "generation" | "fileName" | "newest" | "markDelivered"
  > = {
    generation: ctx.tourDocument.state().generation,
    fileName: "tour.zip",
    newest: () => newest,
    markDelivered: (delivered) => {
      if (newest.blob === delivered) newest = { ...newest, delivered: true };
    },
  };
  ctx.saves = saves as TourSaves;
}

/** The page the last `wired` built: what `flush` watches. */
let shown: Record<string, ReturnType<typeof el>> = {};

/** Until the hand-off's awaited save has stopped changing the page. */
function flush(): Promise<void> {
  return settle(() =>
    Object.values(shown).flatMap((e) => [e.textContent, e.hidden, e.disabled]),
  );
}

function wired(
  outcome: { delivered: boolean },
  onDelivered?: (rebuilt: { blob: Blob; filename: string }) => void,
) {
  const ctx = createTourViewerSession();
  ctx.session = {
    archive: { url: "https://example.test/tour.zip", size: 1 },
    hostedFileName: () => null,
  } as never;
  madeFile(ctx, new Blob(["zip"]));
  const dom = {
    downloadButton: el(),
    finishStatus: el(),
    replaceHelp: el(),
    replaceHelpGeneric: el(),
    replaceHelpDrive: el(),
    replaceDriveCopy: el(),
  };
  shown = dom;
  const handoff = wireCreatorHandoff({
    ctx,
    seams: { downloadZip: () => Promise.resolve(outcome.delivered) },
    dom: dom as never,
    render: () => undefined,
    ...(onDelivered === undefined ? {} : { onDelivered }),
  });
  return { ctx, dom, handoff };
}

describe("a save that delivered tells the page which file it was (debug-captures plan, Q-I)", () => {
  // Why: the file a Finish saved of a tour opened from a file opens under
  // the tour's own id from then on, and the page moves the draft there -
  // but only for a file the creator actually has. A save that did not
  // deliver (a dismissed picker) or that ended after the tour closed
  // must not move anything.
  it("hands over each delivered file, and none that was not", async () => {
    const outcome = { delivered: false };
    const heard: string[] = [];
    const { ctx, handoff } = wired(outcome, (rebuilt) => {
      heard.push(rebuilt.filename);
    });
    handoff.save();
    await flush();
    expect(heard).toEqual([]);
    outcome.delivered = true;
    handoff.save();
    await flush();
    expect(heard).toEqual(["tour.zip"]);
    handoff.save();
    ctx.openGeneration += 1;
    await flush();
    expect(heard).toEqual(["tour.zip"]);
  });
});

describe("a delivered save in the tour document's save status", () => {
  // Why: the phone's Finish saves through the document's save handle, as
  // the desktop's Save does, so a file that arrived is named where the
  // desktop's is (`save.delivered`), and the leave guard reads it on the
  // handle's newest bytes. A Finish that failed after making its file
  // keeps its failure said: the delivery is recorded for the guard, but
  // the status does not clear the failure the panel shows.
  it("names the file that arrived, and marks the bytes delivered", async () => {
    const outcome = { delivered: false };
    const { ctx, handoff } = wired(outcome);
    handoff.save();
    await flush();
    expect(ctx.tourDocument.state().save.delivered).toBeNull();
    expect(ctx.saves!.newest()!.delivered).toBeUndefined();
    outcome.delivered = true;
    handoff.save();
    await flush();
    expect(ctx.tourDocument.state().save.delivered).toEqual({
      inPlace: false,
      name: "tour.zip",
    });
    expect(ctx.saves!.newest()!.delivered).toBe(true);
  });

  it("keeps a failed Finish's failure said when its file arrives", async () => {
    const { ctx, handoff } = wired({ delivered: true });
    ctx.tourDocument.finishClaimed();
    ctx.tourDocument.finishReleased("the code could not be written");
    handoff.save();
    await flush();
    expect(ctx.tourDocument.state().save.error).toBe(
      "the code could not be written",
    );
    expect(ctx.tourDocument.state().save.delivered).toBeNull();
    expect(ctx.saves!.newest()!.delivered).toBe(true);
  });
});

describe("the hand-off's status line", () => {
  // Why (F4 milestone review #4b): the Finish's result sentences - the
  // code's position (with a large-turn warning), a walk left out - stay
  // under the status of EVERY save, the button's later ones too; the old
  // tapped save replaced them with its own line.
  it("keeps the Finish's notes under every save's status", async () => {
    const outcome = { delivered: false };
    const { dom, handoff } = wired(outcome);
    handoff.save("The code's saved position was kept.");
    await flush();
    expect(dom.finishStatus.textContent).toBe(
      `${FINISH_LABELS.notSaved} The code's saved position was kept.`,
    );
    outcome.delivered = true;
    dom.downloadButton.click();
    await flush();
    expect(dom.finishStatus.textContent).toBe(
      `${FINISH_LABELS.saved("tour.zip")} The code's saved position was kept.`,
    );
  });

  // Why: a closed tour's notes must not reach the next tour's line.
  it("forgets the notes when the tour closes", async () => {
    const outcome = { delivered: true };
    const { dom, handoff } = wired(outcome);
    handoff.save("A note of the closed tour.");
    await flush();
    handoff.reset();
    handoff.save();
    await flush();
    expect(dom.finishStatus.textContent).toBe(FINISH_LABELS.saved("tour.zip"));
  });

  // Why (setup flow round 2): a tour opened from a file has no hosted zip
  // to replace; its line must lead to making the code instead.
  it("leads a tour opened from a file to making its code", async () => {
    const { ctx, dom, handoff } = wired({ delivered: true });
    ctx.session = { ...ctx.session, fromFile: true } as never;
    handoff.save();
    await flush();
    expect(dom.finishStatus.textContent).toBe(
      FINISH_LABELS.savedHere("tour.zip"),
    );
  });
});

describe("the replace steps follow the chosen host (polish round M2, step 6)", () => {
  // Why: the completion step names the creator's own host instead of a
  // paragraph about all of them; with no host chosen (a tour opened from a
  // link before step 1 existed) the paragraph stays as it was.
  function wiredWithHost(host: string | null) {
    const ctx = createTourViewerSession();
    ctx.session = {
      archive: { url: "https://example.test/tour.zip", size: 1 },
      hostedFileName: () => null,
    } as never;
    madeFile(ctx, new Blob(["zip"]));
    const dom = {
      downloadButton: el(),
      finishStatus: el(),
      replaceHelp: el(),
      replaceHelpGeneric: el(),
      replaceHelpDrive: el(),
      replaceDriveCopy: el(),
    };
    dom.replaceHelpGeneric.textContent = "The paragraph about every host.";
    const handoff = wireCreatorHandoff({
      ctx,
      seams: { downloadZip: () => Promise.resolve(true) },
      dom: dom as never,
      render: () => undefined,
      host: () => host as never,
    });
    return { dom, handoff };
  }

  it("shows the chosen host's own steps after a save", async () => {
    const { dom, handoff } = wiredWithHost("dropbox");
    handoff.save();
    await flush();
    expect(dom.replaceHelp.hidden).toBe(false);
    expect(dom.replaceHelpGeneric.textContent).toBe(hostReplaceText("dropbox"));
  });

  it("keeps the paragraph with no host chosen, and restores it when the tour closes", async () => {
    const none = wiredWithHost(null);
    none.handoff.save();
    await flush();
    expect(none.dom.replaceHelpGeneric.textContent).toBe(
      "The paragraph about every host.",
    );
    const { dom, handoff } = wiredWithHost("github");
    handoff.save();
    await flush();
    handoff.reset();
    expect(dom.replaceHelpGeneric.textContent).toBe(
      "The paragraph about every host.",
    );
  });
});

describe("the Drive address button (polish round M2, step 6)", () => {
  // Why (the owner's polish-round transcript): a Drive tour is replaced on
  // the Drive website, and the creator needs the file's address there; a
  // share into the Drive app would add a second file the link does not
  // point to. The copy is async, so it shows its progress and its outcome
  // (async-UI rule), and a failed copy shows the address to copy by hand.
  function wiredOnDrive(writeText: (text: string) => Promise<void>) {
    const ctx = createTourViewerSession();
    ctx.session = {
      archive: {
        url: "https://gps.csutil.com/api/drive-proxy?id=File_1",
        size: 1,
      },
      hostedFileName: () => "tour.zip",
    } as never;
    madeFile(ctx, new Blob(["zip"]));
    const dom = {
      downloadButton: el(),
      finishStatus: el(),
      replaceHelp: el(),
      replaceHelpGeneric: el(),
      replaceHelpDrive: el(),
      replaceDriveCopy: el(),
    };
    dom.replaceDriveCopy.hidden = true;
    const handoff = wireCreatorHandoff({
      ctx,
      seams: { downloadZip: () => Promise.resolve(true), copyText: writeText },
      dom: dom as never,
      render: () => undefined,
    });
    return { dom, handoff };
  }

  it("shows with the Drive steps and copies the file's Drive address", async () => {
    const copied: string[] = [];
    const { dom, handoff } = wiredOnDrive((text) => {
      copied.push(text);
      return Promise.resolve();
    });
    handoff.save();
    await flush();
    expect(dom.replaceDriveCopy.hidden).toBe(false);
    expect(dom.replaceDriveCopy.textContent).toBe(DRIVE_COPY_LABELS.idle);
    dom.replaceDriveCopy.click();
    expect(dom.replaceDriveCopy.disabled).toBe(true);
    expect(dom.replaceDriveCopy.textContent).toBe(DRIVE_COPY_LABELS.busy);
    await flush();
    expect(copied).toEqual(["https://drive.google.com/file/d/File_1/view"]);
    expect(dom.replaceDriveCopy.disabled).toBe(false);
    expect(dom.replaceDriveCopy.textContent).toBe(DRIVE_COPY_LABELS.done);
  });

  it("says when the copy failed and shows the address to copy by hand", async () => {
    const { dom, handoff } = wiredOnDrive(() =>
      Promise.reject(new Error("denied")),
    );
    handoff.save();
    await flush();
    dom.replaceDriveCopy.click();
    await flush();
    expect(dom.replaceDriveCopy.disabled).toBe(false);
    expect(dom.replaceDriveCopy.textContent).toBe(
      DRIVE_COPY_LABELS.failed("https://drive.google.com/file/d/File_1/view"),
    );
  });

  it("stays hidden for a tour that is not on Drive, and after a close", async () => {
    const { dom, handoff } = wired({ delivered: true });
    dom.replaceDriveCopy.hidden = true;
    handoff.save();
    await flush();
    expect(dom.replaceDriveCopy.hidden).toBe(true);
    const drive = wiredOnDrive(() => Promise.resolve());
    drive.handoff.save();
    await flush();
    drive.handoff.reset();
    expect(drive.dom.replaceDriveCopy.hidden).toBe(true);
  });
});
