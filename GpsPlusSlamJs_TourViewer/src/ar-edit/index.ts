/**
 * The late part of the creator's AR page: everything that edits an item in
 * the scene. Loaded only through `../ar-edit-loader.ts`, because it brings
 * the desktop editor's inspector along.
 *
 * @see index.ts.md
 */
export { createArGestureLayer } from "./ar-gesture-layer.js";
export { createArSheet } from "./ar-sheet.js";
