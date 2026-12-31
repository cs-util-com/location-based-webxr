/**
 * What the page that makes characters and the page that shows it in a frame
 * agree on: how it is asked for, and how it ends its work before it goes.
 *
 * @see maker-frame.ts.md
 */

/** What the address of the page asks for. */
export interface MakerAsked {
  /** It stands in a dialog of the Tour Editor. */
  readonly isInEditor: boolean;
  /** Begin with a new character, not with one that is there. */
  readonly isNew: boolean;
}

export function makerAsked(search: string): MakerAsked {
  const asked = new URLSearchParams(search);
  return {
    isInEditor: asked.get("in") === "editor",
    isNew: asked.get("start") === "new",
  };
}

/** The same as an address, for the Tour Editor. */
export const makerInEditor = (url: string, isNew: boolean): string =>
  `${url}?in=editor${isNew ? "&start=new" : ""}`;

/** Ends what is still at work. `false`: something went wrong meanwhile, which
 *  the page shows. */
type EndWork = () => Promise<boolean>;
interface MakerWindow {
  __endCharacterWork?: EndWork;
}

export function offerEndOfWork(page: Window, end: EndWork): void {
  (page as MakerWindow).__endCharacterWork = end;
}

/** `null` when no such page is in the frame, or it is not loaded yet. */
export function endOfWorkIn(frame: HTMLIFrameElement): EndWork | null {
  try {
    const page = frame.contentWindow as MakerWindow | null;
    return page?.__endCharacterWork ?? null;
  } catch {
    // The frame shows a page of another site.
    return null;
  }
}
