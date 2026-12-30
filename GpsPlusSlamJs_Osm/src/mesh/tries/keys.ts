/** Which trials the page asked for (`?try=`). See index.ts.md. */
let keys: ReadonlySet<string> = new Set();
/** The page's trials, once per worker, before anything is built. */
export function setTries(raw: string): void {
  keys = new Set(raw.split(",").filter((k) => k !== ""));
}
export const hasTry = (key: string): boolean =>
  keys.has(key) || keys.has("all");
