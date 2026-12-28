/**
 * The list behind "Add" in AR: a sheet over the lower part of the scene with
 * the desktop editor's add menu (`ADD_CHOICES`: its rows, order, icons and
 * words, so a kind added there is here too). A short text shows its views at
 * once. The store says whether it is open (`creator-add-slice.ts`).
 *
 * @see ar-add-list.ts.md
 */
import type { ArAddHost, ArAddList } from "../ar-add-host.js";
import {
  creatorAddActions,
  selectCreatorAddList,
} from "../creator-add-slice.js";
import {
  ADD_CHOICES,
  isAddable,
  SHORT_TEXT_VIEWS,
  type AddChoice,
} from "../kinds/edit-kinds.js";
import { shellIcon } from "../shell-icons.js";
import { arLongText } from "./ar-new-item.js";
import { addSheetStyles } from "./ar-sheet-style.js";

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
  head.append(
    part("h2", "ar-add-title", "Add at the ring"),
    part("span", "sp"),
    shut,
  );
  const body = part("div", "dbody ar-add-rows");
  sheet.append(head, body);
  // A tap on the overlay is a click AND an XR select, and a select picks
  // what stands behind the sheet. This cancels only the select.
  sheet.addEventListener("beforexrselect", (event) => {
    event.preventDefault();
  });
  root.append(sheet);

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

  const rowOf = (choice: AddChoice): HTMLElement => {
    if (choice.kind === "shortText") return shortText(choice);
    const row = button("ar-add-row", () => {
      close();
      host.place(arLongText(ctx.tourDocument.manifest()?.stations ?? []));
    });
    row.dataset["testid"] = `ar-add-${choice.kind}`;
    row.append(...words(choice));
    return row;
  };
  body.append(
    ...ADD_CHOICES.filter(
      (choice) => isAddable(choice) && choice.file === undefined,
    ).map(rowOf),
  );

  return {
    follow: () => {
      const open = selectCreatorAddList(ctx.store.getState()) === "open";
      if (open === !sheet.hidden) return;
      sheet.hidden = !open;
      if (open) body.scrollTop = 0;
    },
  };
}
