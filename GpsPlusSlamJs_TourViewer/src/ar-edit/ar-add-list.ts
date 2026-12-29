/**
 * The list behind "Add" in AR: a sheet over the lower part of the scene with
 * the desktop editor's add menu (`ADD_CHOICES`: its rows, order, icons and
 * words, so a kind added there is here too). A short text shows its views at
 * once; a kind made from a file goes on to the files the tour holds of it, and
 * to the phone's own. The store says what is shown (`creator-add-slice.ts`).
 *
 * @see ar-add-list.ts.md
 */
import type { ArAddHost, ArAddList } from "../ar-add-host.js";
import { creatorAddActions } from "../creator-add-slice.js";
import { createFilePicker } from "../editor/file-picker.js";
import {
  ADD_CHOICES,
  isAddable,
  isFileAddKind,
  KIND_EDIT,
  SHORT_TEXT_VIEWS,
  type AddChoice,
  type FileAddKind,
} from "../kinds/edit-kinds.js";
import { shellIcon } from "../shell-icons.js";
import { createArBringFile } from "./ar-bring-file.js";
import { latePictures, type LatePictures } from "./ar-late-pictures.js";
import { arFileItem, arLongText } from "./ar-new-item.js";
import { tourFilesOf, type TourFileChoice } from "./ar-tour-files.js";
import { addSheetStyles } from "./ar-sheet-style.js";

const TITLE = "Add at the ring";

/** The list over `host.root`, closed until the store opens it. */
export function createArAddList(host: ArAddHost): ArAddList {
  const { ctx, root } = host;
  const doc = root.ownerDocument;
  addSheetStyles(doc);

  const part = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className: string,
    text = "",
  ): HTMLElementTagNameMap[K] => {
    const element = doc.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
  };
  const button = (className: string, press: () => void): HTMLButtonElement => {
    const made = part("button", className);
    made.type = "button";
    made.addEventListener("click", press);
    return made;
  };
  const close = () => {
    ctx.store.dispatch(creatorAddActions.listClosed());
  };

  const sheet = part("section", "ar-sheet ar-add");
  sheet.hidden = true;
  sheet.dataset["testid"] = "ar-add";
  sheet.setAttribute("aria-label", "Add an item");
  const head = part("div", "dhead");
  const shut = button("ib", close);
  shut.setAttribute("aria-label", "Close the list");
  shut.dataset["testid"] = "ar-add-close";
  shut.append(shellIcon("close"));
  const back = part("button", "ib");
  back.type = "button";
  back.setAttribute("aria-label", "Back to the kinds");
  back.dataset["testid"] = "ar-add-back";
  back.append(shellIcon("left"));
  const title = part("h2", "ar-add-title", TITLE);
  head.append(back, title, part("span", "sp"), shut);
  const body = part("div", "dbody ar-add-rows");
  // Under the rows, which may be many: always in sight.
  const foot = part("div", "ar-add-foot");
  const choose = part("button", "ar-add-choose", "Choose a file");
  choose.type = "button";
  choose.dataset["testid"] = "ar-add-choose";
  foot.append(choose);
  sheet.append(head, body, foot);
  // A tap on the overlay is a click AND an XR select, and a select picks
  // what stands behind the sheet. This cancels only the select.
  sheet.addEventListener("beforexrselect", (event) => {
    event.preventDefault();
  });
  root.append(sheet);

  /** The list changed since the last tap that was not part of a double tap. */
  let changed = false;
  // The second tap of a double tap meets what the first one put under the
  // finger: a file's row, the panel's own buttons. It was meant for neither.
  root.addEventListener(
    "click",
    (event) => {
      // 0 is no tap: the keyboard, or the page's own click on its file input.
      if (event.detail === 1) changed = false;
      else if (event.detail > 1 && changed) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    { capture: true },
  );

  /** A row's icon and words. */
  const words = ({ look, label, hint }: AddChoice): Node[] => {
    const text = part("span", "ar-add-words");
    text.append(
      part("span", "ar-add-label", label),
      part("span", "ar-add-hint", hint),
    );
    return [shellIcon(look), text];
  };

  /** The short text's row: a button for each way it can stand. */
  const shortText = (choice: AddChoice): HTMLElement => {
    const row = part("div", "ar-add-row ar-add-views");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", choice.label);
    const views = part("div", "ar-add-chips");
    for (const { value, label } of SHORT_TEXT_VIEWS) {
      const view = button("chip", () => {
        close();
        host.startText(value);
      });
      view.textContent = label;
      view.dataset["testid"] = `ar-add-${value}`;
      views.append(view);
    }
    row.append(...words(choice), views);
    return row;
  };

  const picker = createFilePicker(root);
  const files = createArBringFile(host, {
    pick: (kind) => picker.pick(kind),
  });

  const rowOf = (choice: AddChoice): HTMLElement => {
    const { kind } = choice;
    if (kind === "shortText") return shortText(choice);
    const row = button("ar-add-row", () => {
      if (isAddable(choice) && isFileAddKind(choice.kind)) {
        ctx.store.dispatch(creatorAddActions.filesShown({ kind: choice.kind }));
        return;
      }
      close();
      host.place(arLongText(ctx.tourDocument.manifest()?.stations ?? []));
    });
    row.dataset["testid"] = `ar-add-${kind}`;
    row.append(...words(choice));
    return row;
  };
  const kinds = ADD_CHOICES.filter(isAddable).map(rowOf);

  /** Takes back what the shown files hold: their pictures. */
  let letGo: (() => void) | null = null;

  /** A file of the tour: its picture (its kind's icon where it has none, or
   *  until it is read) and its name. */
  const fileRow = (
    kind: FileAddKind,
    file: TourFileChoice,
    pictures: LatePictures,
  ): HTMLElement => {
    const row = button("ar-add-row ar-add-file", () => {
      close();
      const { asset, fileName, poster } = file;
      const { item, liftM } = arFileItem(
        ctx.tourDocument.manifest()?.stations ?? [],
        {
          kind,
          asset,
          fileName,
          ...(poster === undefined ? {} : { poster }),
        },
      );
      host.place(item, liftM);
    });
    const thumb = part("span", "ar-add-thumb");
    thumb.append(shellIcon(KIND_EDIT[kind].look));
    const picture = kind === "picture" ? file.asset : file.poster;
    if (picture !== undefined) pictures.show(thumb, picture.path);
    row.append(thumb, part("span", "ar-add-label", file.name));
    return row;
  };

  function drawFiles(kind: FileAddKind): void {
    const pictures = latePictures(body, host.readFile);
    letGo = () => {
      pictures.letGo();
    };
    const held = tourFilesOf(kind, ctx.tourDocument.state(), (id) =>
      ctx.tourDocument.broughtFile(id),
    );
    body.replaceChildren(
      ...(held.length === 0
        ? [part("p", "note", "This tour has no file of this kind yet.")]
        : held.map((file) => fileRow(kind, file, pictures))),
    );
    title.textContent = KIND_EDIT[kind].add.label;
  }

  back.addEventListener("click", () => {
    ctx.store.dispatch(creatorAddActions.filesShown({ kind: null }));
  });
  choose.addEventListener("click", () => {
    const { filesOf } = ctx.store.getState().creatorAdd;
    if (filesOf === null) return;
    close();
    void files.choose(filesOf);
  });

  /** What was drawn last: null while closed. */
  let drawn: FileAddKind | "kinds" | null = null;
  return {
    follow: () => {
      const { list, filesOf } = ctx.store.getState().creatorAdd;
      const now = list === "open" ? (filesOf ?? "kinds") : null;
      if (now === drawn) return;
      drawn = now;
      changed = true;
      letGo?.();
      letGo = null;
      sheet.hidden = now === null;
      if (now === null) return;
      const showsFiles = now !== "kinds";
      back.hidden = !showsFiles;
      foot.hidden = !showsFiles;
      if (showsFiles) drawFiles(now);
      else {
        title.textContent = TITLE;
        body.replaceChildren(...kinds);
      }
      body.scrollTop = 0;
    },
  };
}
