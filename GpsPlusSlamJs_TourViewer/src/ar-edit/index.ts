/**
 * The late part of the creator's AR page: everything that edits an item in
 * the scene, and the list that adds one. Loaded only through `../ar-edit-loader.ts`, because it brings
 * the desktop editor's inspector along.
 *
 * @see index.ts.md
 */
export { createArAddList } from "./ar-add-list.js";
export { createArGestureLayer } from "./ar-gesture-layer.js";
export { createArSheet } from "./ar-sheet.js";
