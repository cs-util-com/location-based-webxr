/**
 * The page's reload after a Restore that broke off: what it waits for, and
 * whether the browser may still ask before the page goes.
 *
 * @see broken-restore-reload.ts.md
 */
import type { EditorDraft } from "./editor-draft.js";

export function createBrokenRestoreReload(deps: {
  /** Whether a save runs now. */
  saving(): boolean;
  /** Ends once no save runs. */
  savesSettled(): Promise<void>;
  draft: Pick<EditorDraft, "idle" | "close" | "letGo">;
  /** Loads the page again. `unasked` false: the browser may ask first, and
   *  the creator may stay. */
  leave(unasked: boolean): void;
  /** The longest wait. */
  waitMs: number;
}): () => Promise<void> {
  const { draft } = deps;
  return async () => {
    let over = false;
    // The close comes after the saves, never beside one: a save that lands
    // moves the draft to the file it wrote, which a closed draft no longer
    // does. And not once the wait is over: the creator may have stayed.
    const ready = async (): Promise<void> => {
      await deps.savesSettled();
      await draft.idle();
      if (over || deps.saving()) return;
      draft.close();
      await draft.letGo();
    };
    await Promise.race([
      ready().catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, deps.waitMs)),
    ]);
    over = true;
    deps.leave(!deps.saving());
  };
}
