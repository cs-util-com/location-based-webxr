/**
 * @vitest-environment node
 *
 * The desktop's entrances to a change while an older unsaved draft is
 * undecided, listed: which commands of the page still run, which parts of
 * the page take keys and files, and where the document's edits are
 * dispatched at all. A new one turns red here before it can write past the
 * question.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { DRAFT_GATE_PASSES } from "../draft-edit-gate.js";
import { tourDocumentActions } from "../tour-document.js";
import {
  HELD_CLIPBOARD,
  HELD_EDITS,
  HELD_FOLDERS,
  HELD_SCENE_EDITS,
  HELD_STATIONS,
} from "./edit-entrances.js";
import { askFirst, PASSES } from "./edit-lock.js";

const TABLES: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  HELD_STATIONS,
  HELD_CLIPBOARD,
  HELD_EDITS,
  HELD_FOLDERS,
  HELD_SCENE_EDITS,
};

const read = (path: string): string =>
  readFileSync(new URL(path, import.meta.url), "utf8");

/** The desktop's production files by name, comments cut: every module of
 *  this package its page loads, at once or later, the shared ones too. */
function desktopSources(): Map<string, string> {
  const sources = new Map<string, string>();
  const paths = new Set<string>();
  const visit = (url: URL): void => {
    if (paths.has(url.href)) return;
    paths.add(url.href);
    const source = readFileSync(url, "utf8").replace(
      /\/\*[\s\S]*?\*\/|\/\/.*$/gm,
      "",
    );
    const name = url.href.replace(/^.*\/src\//, "");
    sources.set(name, source);
    for (const [, path] of source.matchAll(
      /(?:from|import)\s*\(?\s*"(\.[^"]+)\.js"/g,
    )) {
      visit(new URL(`${path ?? ""}.ts`, url));
    }
  };
  visit(new URL("edit-main.ts", import.meta.url));
  return sources;
}

describe("the commands of the desktop's page while the question is open", () => {
  // Why: a command that runs although nothing may change is the exception,
  // and each one has to be a decision: these read, select, copy or ask by
  // themselves.
  it("only these run", () => {
    const runs = Object.entries(TABLES).flatMap(([table, held]) =>
      Object.entries(held)
        .filter(([, answer]) => answer === PASSES)
        .map(([name]) => `${table}.${name}`),
    );
    expect(runs.sort()).toEqual([
      "HELD_CLIPBOARD.copy",
      "HELD_EDITS.narration",
      "HELD_EDITS.voiceMaxBytes",
      "HELD_SCENE_EDITS.groundMenu",
      "HELD_SCENE_EDITS.keysFree",
      "HELD_SCENE_EDITS.mayEdit",
      "HELD_SCENE_EDITS.objectMenu",
      "HELD_SCENE_EDITS.say",
      "HELD_SCENE_EDITS.select",
    ]);
  });

  // Why: what the callers do next hangs on the answer. One that reads as
  // done ("written", true, a new folder's id) would close a field or select
  // a thing that does not exist.
  it("each of the others asks once, does not run, and answers as not done", async () => {
    for (const [table, held] of Object.entries(TABLES)) {
      const mayEdit = vi.fn(() => false);
      const run = vi.fn(() => "ran");
      const commands = Object.fromEntries(
        Object.keys(held).map((name) => [name, run]),
      );
      const guarded = askFirst(mayEdit, commands, held as never);
      for (const [name, answer] of Object.entries(held)) {
        if (answer === PASSES) continue;
        mayEdit.mockClear();
        const said = await (guarded[name] as () => unknown)();
        expect(
          [undefined, null, false, "refused"],
          `${table}.${name}`,
        ).toContain(said);
        expect(mayEdit, `${table}.${name}`).toHaveBeenCalledTimes(1);
      }
      expect(run, table).not.toHaveBeenCalled();
    }
  });

  // Why: a table nobody puts in front of its commands holds nothing back,
  // and no test can import the page's own module.
  it("the page puts each table in front of its commands", () => {
    const page = read("edit-main.ts");
    for (const table of Object.keys(TABLES)) {
      expect(page, table).toMatch(new RegExp(`^\\s+${table},\\n\\s+\\)`, "m"));
    }
    expect(page).toContain("guardPageControls(document, store.draftGate)");
  });
});

describe("where the desktop writes to the tour", () => {
  /** Every gated action, by the module that dispatches it on the desktop:
   *  the session and the folders' commands, both with a table of what they
   *  answer while the question is open. */
  const gated = Object.entries(tourDocumentActions)
    .filter(([, action]) => !DRAFT_GATE_PASSES.has(action.type))
    .map(([name]) => name);

  // Why: an edit dispatched elsewhere is refused by the store too, but only
  // after its work: a file read, a job run, a field closed.
  it("every gated action is dispatched by the session or the folder commands", () => {
    const by: Record<string, string[]> = {};
    const sources = desktopSources();
    // The shared modules and the 3D view, loaded later, are among them.
    expect(sources.has("tour-document-save.ts")).toBe(true);
    expect([...sources.keys()].some((f) => f.startsWith("editor3d/"))).toBe(
      true,
    );
    // The document itself names its actions in its own rules.
    sources.delete("tour-document.ts");
    // The phone page's modules: the desktop shares rules of theirs, and
    // their commands are only made on that page.
    for (const file of [...sources.keys()]) {
      if (file.startsWith("creator-")) sources.delete(file);
    }
    for (const [file, source] of sources) {
      for (const [, name] of source.matchAll(
        /tourDocumentActions\s*\.(\w+)/g,
      )) {
        if (name === undefined || !gated.includes(name)) continue;
        by[name] = [...new Set([...(by[name] ?? []), file])];
      }
    }
    // The delete question counts what would go with a dry run of the
    // reducer; it dispatches nothing.
    expect(by["storyDeleted"]?.sort()).toEqual([
      "editor/delete-questions.ts",
      "editor/editor-session.ts",
    ]);
    by["storyDeleted"] = ["editor/editor-session.ts"];
    const folderCommands = Object.keys(by)
      .filter((name) => by[name]?.includes("editor/folder-commands.ts"))
      .sort();
    expect(folderCommands).toEqual([
      "folderGrouped",
      "folderPivotCentred",
      "folderRenamed",
      "folderReordered",
      "folderUngrouped",
      "objectsFoldered",
    ]);
    for (const [name, files] of Object.entries(by)) {
      expect(files, name).toEqual([
        folderCommands.includes(name)
          ? "editor/folder-commands.ts"
          : "editor/editor-session.ts",
      ]);
    }
    // The desktop makes neither: a station's copy is a paste there, and the
    // settle is the phone's.
    expect(gated.filter((name) => by[name] === undefined).sort()).toEqual([
      "settleApplied",
      "stationDuplicated",
    ]);
  });
});

describe("the parts of the page that never ask", () => {
  // Why: a field or a drop under this mark is not held back at all. Every
  // mark is one of these: the search, the debug data (a recording beside
  // the tour), the start card, and the card after Finish (a file's place).
  it("only these carry the mark", () => {
    const page = read("../../edit.html");
    const ids = [...page.matchAll(/<\w+[^>]*\bdata-look-only\b[^>]*>/g)].map(
      ([tag]) => /\bid="([^"]+)"/.exec(tag)?.[1],
    );
    expect(ids).toEqual([
      "tree-search",
      "debug-panel",
      "open-modal",
      "done-modal",
    ]);
    const marked = [...desktopSources()]
      .filter(([, source]) => source.includes("setAttribute(LOOK_ONLY_ATTR"))
      .map(([file]) => file);
    expect(marked).toEqual(["editor/kind-panels/video-preview.ts"]);
  });
});
