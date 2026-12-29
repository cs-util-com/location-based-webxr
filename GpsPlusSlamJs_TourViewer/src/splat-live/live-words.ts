/**
 * What the live splat page says, from its state alone. Pure.
 *
 * @see live-words.ts.md
 */

import { canTrain, type LiveState } from "./live-slice.js";

/** What the card says: a head and one line under it. */
export interface Words {
  readonly head: string;
  readonly line: string;
}

const words = (head: string, line: string): Words => ({ head, line });

const STAGE: Readonly<Record<LiveState["stage"], string>> = {
  "lining-up": "Lining up your photos",
  photos: "Getting your photos ready",
  start: "Making a first splat",
  card: "Preparing the graphics card",
};
const STAY = "You can put the phone down. Keep this page open and in front.";
const LONG =
  "This is a long recording: only its first part becomes a splat here.";

const RISK =
  "The newest splat could not be stored in this browser, so a crash would lose it.";
const HERE = "Your splat is still here";

const REPLACES = "Another recording takes its place.";

const EARLIER: Readonly<Record<LiveState["earlier"], string>> = {
  none: "",
  looking: "",
  opening: "Getting back the splat of your earlier visit",
  "not-shown": `There is a splat of an earlier visit here, but it could not be shown just now. Reload the page to try again. ${REPLACES}`,
  left: `The splat of your earlier visit is still here. Reload the page to see it. ${REPLACES}`,
  newer:
    "A newer version of this page left a splat here. Reload the page to see it.",
  unreadable:
    "There may be a splat of an earlier visit here, but it could not be read just now. Reload the page to try again.",
  damaged: "The splat of an earlier visit is damaged and cannot be shown.",
};
/** On the start page: what became of a splat of an earlier visit. */
export const earlierLine = (s: LiveState): string => EARLIER[s.earlier];

/** While the recording is read, before there is a picture. */
export const readingLine = (s: LiveState): string =>
  s.phase === "reading"
    ? `Reading the recording, ${String(Math.floor(s.read * 100))} %`
    : STAGE[s.stage];

/** The card over the picture. */
export function wordsOf(s: LiveState): Words {
  switch (s.phase) {
    case "start":
    case "reading":
      return words("", "");
    case "returned":
      return words(HERE, afterReturn(s));
    case "preparing":
      return words(STAGE[s.stage], s.pieces > 1 ? `${STAY} ${LONG}` : STAY);
    case "training":
      if (s.ar.status === "starting") return words("Starting AR", "");
      if (s.ar.status === "error")
        return words(
          "AR could not start",
          "Try again, or copy the log for details.",
        );
      if (s.turning)
        return words("Resting while you look", "It goes on when you let go.");
      if (s.ar.status === "done")
        return words(
          s.ar.early ? "AR test ended early" : "AR test complete",
          "",
        );
      return words(
        "Getting sharper by itself",
        s.unkept ? `${STAY} ${RISK}` : STAY,
      );
    case "paused":
      return words(
        "Paused",
        "Nothing is lost. Look\u00a0round as long as you like.",
      );
    case "finishing":
      return s.turning
        ? words("Finishing", "It rests while you look, and goes on after.")
        : words("Finishing", "A few last steps. Keep this page open.");
    case "ended":
      return (
        ofExport(s) ??
        afterSave(s) ??
        (s.back === "over"
          ? words(HERE, `It was never saved. Save it to keep it. ${REPLACES}`)
          : null) ??
        words(
          "Your splat is ready",
          s.enough
            ? "Save it to keep it."
            : "This is as sharp as it gets. Save it to keep it.",
        )
      );
    case "failed": {
      const why = s.failure ?? "Training stopped.";
      return (
        ofExport(s) ??
        afterSave(s) ??
        words(
          "It had to stop early",
          s.kept === null
            ? `${why} Reload the page to try again.`
            : s.unkept
              ? `${why} Your splat is fine and can still be saved.`
              : `${why} Your splat is fine: save it, or reload the page to go on from here.`,
        )
      );
    }
  }
}

/** What a run that came back can do, and that going on may not help. */
function afterReturn(s: LiveState): string {
  if (!canTrain(s))
    return `This browser cannot go on with it right now, but you can keep it like this. ${REPLACES}`;
  if (s.stopped < 2)
    return `Go on where it stopped, or keep it like this. ${REPLACES}`;
  const often = s.stopped === 2 ? "twice" : `${String(s.stopped)} times`;
  return `It stopped ${often} at this point. Keep it like this, or try once more. ${REPLACES}`;
}

/** What the export asks for or came to, once it was opened. */
function ofExport(s: LiveState): Words | null {
  switch (s.export.status) {
    case "closed":
      return null;
    case "preparing":
      return words("Getting the files ready", "One moment.");
    case "choosing":
      return words(
        "Export splat",
        s.export.sizes.spz === null
          ? "The small file could not be made, so there is only the full one. Tap the picture to go back."
          : "One file, to open in a splat editor. Tap the picture to go back.",
      );
    case "writing":
      return words("Exporting", "One moment.");
    case "done":
      return words(
        "Exported",
        s.save === "saved"
          ? "The file is in your downloads, or on its way."
          : "The file is in your downloads, or on its way. Save keeps the whole walk for the viewer.",
      );
    case "failed":
      return words("Exporting did not work", "Try again.");
  }
}

/** What became of a save, once there was one. */
function afterSave(s: LiveState): Words | null {
  switch (s.save) {
    case "idle":
      return null;
    case "saving":
      return words("Saving", "One moment.");
    case "saved":
      return words("Saved", "The file is in your downloads, or on its way.");
    case "failed":
      return words("Saving did not work", "Try again.");
  }
}
