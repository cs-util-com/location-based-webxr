/**
 * The one round control of the live splat page: what it offers in each state,
 * with at most one main action. Pure.
 *
 * @see live-control.ts.md
 */

import { formatFileSize } from "gps-plus-slam-app-framework/utils/format-file-size";

import type { SplatFileKind } from "../splat-view/splat-package-format.js";
import {
  canSave,
  canTrain,
  isOver,
  nextPiece,
  type LiveExport,
  type LiveState,
} from "./live-slice.js";

/** `spz` and `ply` hand over that file of the splat. */
export type ControlAction =
  | "all"
  | "first"
  | "pause"
  | "continue"
  | "go-on"
  | "enough"
  | "save"
  | "ar"
  | "export"
  | "new-scan"
  | SplatFileKind;
export type ControlIcon =
  "pause" | "play" | "save" | "check" | "camera" | "file";

export interface Control {
  /** The main button, or null where the ring only waits. */
  readonly main: {
    readonly does: ControlAction;
    readonly icon: ControlIcon;
    /** Under the icon; "" for the icon alone. */
    readonly text: string;
    /** Smaller, under the text. */
    readonly note: string;
    /** For a screen reader. */
    readonly label: string;
    /** Filled: what the page waits for. */
    readonly strong: boolean;
    readonly busy: boolean;
  } | null;
  /** The quieter one beside it, for which the control opens. */
  readonly second: {
    readonly does: ControlAction;
    readonly icon: ControlIcon;
    readonly text: string;
    readonly note: string;
  } | null;
  /** In place of the main button; "" for the ring alone. */
  readonly wait: string;
}

const minutes = (n: number): string => `${String(n)} min`;
const main = (
  does: ControlAction,
  icon: ControlIcon,
  text: string,
  over: Partial<NonNullable<Control["main"]>> = {},
): Control["main"] => ({
  ...{ does, icon, text, note: "", label: text, strong: true, busy: false },
  ...over,
});
const only = (m: Control["main"]): Control => ({
  ...{ main: m, second: null, wait: "" },
});
const waits = (wait: string): Control => ({ ...only(null), wait });

/** Of the two splats, the one that is saved and exported. */
const chosen = (s: LiveState): string =>
  s.sharper === null ? "" : `the ${s.sharper.shows} one`;

/** Ends the piece in progress; the note says what comes then. */
function enough(s: LiveState): Control["second"] {
  if (s.between) return null;
  const next = nextPiece({ ...s, finished: [...s.finished, s.piece] });
  return {
    ...{ does: "enough", icon: "check", text: "Good enough" },
    note:
      next === null || !canTrain(s)
        ? "ends it here"
        : `then comes splat ${String(next)}`,
  };
}
const saving = (): Control =>
  only(main("save", "save", "Saving", { busy: true }));

/** Null where the page has nothing to offer and nothing to wait for.
 *  `nextScan`: a scan waits that may follow the run now; `opens`: one is on its
 *  way, also in place of a splat that is in no file. */
export function controlOf(
  s: LiveState,
  nextScan = false,
  opens = false,
): Control | null {
  // The run may be about to give way to the file that is looked into.
  if (s.sorting) return null;
  // Whatever is begun now would keep the run, and the scan would be dropped.
  if (opens && (s.phase === "returned" || isOver(s)))
    return only(main("new-scan", "play", "One moment", { busy: true }));
  switch (s.phase) {
    case "start":
    case "reading":
      return null;
    case "asking":
      return {
        ...only(main("all", "play", "Make all")),
        second: {
          ...{ does: "first", icon: "check", text: "Only the first" },
          note: `about ${minutes(s.ask?.first ?? 0)}`,
        },
      };
    case "returned":
      return s.save === "saving" ? saving() : returned(s);
    case "preparing":
      if (s.goal > 1)
        return waits(s.minutes === null ? "" : `${minutes(s.minutes)}\nin all`);
      if (s.shows === "splat") return waits("");
      return waits(
        s.minutes === null ? "first look" : `first look\n${minutes(s.minutes)}`,
      );
    case "training":
      return training(s);
    case "paused":
      if (s.save === "saving") return saving();
      return {
        ...only(main("continue", "play", "Continue")),
        second: enough(s),
      };
    case "finishing":
      return waits("Finishing");
    case "ended":
    case "failed":
      if (!canSave(s)) return null;
      return whenOver(s, nextScan);
  }
}

/** A run that came back: going on is the main way, until it has stopped twice
 *  at the same splat. */
function returned(s: LiveState): Control {
  // A piece that is over has no more to end: then what is there can be saved.
  const keep = only(
    s.between
      ? main("save", "save", "Save now")
      : main("enough", "check", s.sharper ? "First splat" : "Good enough"),
  );
  if (!canTrain(s)) return keep;
  if (s.stopped > 1)
    return {
      ...keep,
      second: {
        ...{ does: "go-on", icon: "play" },
        ...{ text: "Go on", note: "tries again" },
      },
    };
  return {
    ...only(main("go-on", "play", "Go on")),
    second:
      s.sharper === null
        ? enough(s)
        : {
            ...{ does: "enough", icon: "check" },
            ...{ text: "First splat", note: "take that one" },
          },
  };
}

/** The run is over, with something to save. */
function whenOver(s: LiveState, nextScan: boolean): Control {
  const { export: file } = s;
  if (s.save === "saving") return saving();
  if (file.status === "preparing")
    return only(main("export", "file", "One moment", { busy: true }));
  if (file.status === "writing")
    return only(main(file.kind, "file", "Exporting", { busy: true }));
  if (file.status === "choosing") return choice(file);
  const which = chosen(s);
  // One word: more of it does not fit into the round button.
  const note = s.sharper?.shows ?? "";
  const save = (icon: ControlIcon, text: string, strong = true) =>
    main("save", icon, text, {
      ...{ note, strong, label: which === "" ? text : `${text}, ${which}` },
    });
  return {
    // The browser does not say whether the file really arrived.
    ...only(
      nextScan
        ? main("new-scan", "play", "Start the new scan")
        : s.save === "saved"
          ? save("check", "Save again", false)
          : save("save", s.save === "unproven" ? "Save again" : "Save"),
    ),
    second: {
      ...{ does: "export", icon: "file" },
      text: "Export splat",
      note: which === "" ? "for an editor" : which,
    },
  };
}

/** The kinds of file. Without the small one the full one is the main one. */
function choice({
  sizes,
}: Extract<LiveExport, { status: "choosing" }>): Control {
  const ply = formatFileSize(sizes.ply);
  const file = (kind: SplatFileKind, note: string, size: string) =>
    main(kind, "file", kind.toUpperCase(), {
      ...{ note: `${note}\n${size}` },
      label: `${kind.toUpperCase()}, ${note}, ${size}`,
    });
  if (sizes.spz === null) return only(file("ply", "full", ply));
  return {
    ...only(file("spz", "small", formatFileSize(sizes.spz))),
    second: {
      ...{ does: "ply", icon: "file", text: `PLY, ${ply}` },
      note: "full, for editing",
    },
  };
}

function training(s: LiveState): Control {
  if (s.ar.status === "starting")
    return only(main("ar", "camera", "Starting", { busy: true }));
  if (s.ar.status === "ready" || s.ar.status === "error")
    return {
      ...only(main("ar", "camera", "Start AR")),
      second: {
        ...{ does: "pause", icon: "pause" },
        ...{ text: "Pause", note: "without AR" },
      },
    };
  const left = s.minutes === null ? "" : minutes(s.minutes);
  return only(
    main("pause", "pause", left, {
      label: left === "" ? "Pause" : `Pause, about ${left} left`,
      strong: false,
    }),
  );
}
