/**
 * The AR sheet's styles, put into the page when the sheet is made: the
 * desktop inspector's own rules, held inside the sheet so that they style
 * nothing else of the page, and what a phone in AR has differently.
 *
 * @see ar-sheet-style.ts.md
 */
import inspectorCss from "../editor/editor-shell/inspector.css?inline";
import writerCss from "../editor/long-text/long-text-editor.css?inline";
import addCss from "./ar-add-list.css?inline";
import sheetCss from "./ar-sheet.css?inline";

/** `shared` rules scoped to the sheet (what they set for the whole page is
 *  the sheet's), then the sheet's `own`. */
export function sheetStyles(shared: string, own: string): string {
  return `@scope (.ar-sheet) {\n${shared.replace(/:root\b/g, ":scope")}\n}\n${own}`;
}

/** The styles in `doc`, once. */
export function addSheetStyles(doc: Document): void {
  if (doc.head.querySelector("style[data-ar-sheet]") !== null) return;
  const style = doc.createElement("style");
  style.dataset["arSheet"] = "";
  style.textContent = sheetStyles(
    `${inspectorCss}\n${writerCss}`,
    `${sheetCss}\n${addCss}`,
  );
  doc.head.append(style);
}
