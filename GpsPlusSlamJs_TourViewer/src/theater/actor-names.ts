/**
 * When two who play have the same name, and which one is free.
 *
 * Sidecar: `actor-names.ts.md`.
 */

const keyOf = (name: string): string =>
  name.normalize("NFKC").toLocaleLowerCase("en");

/** Whether two names are one to whoever reads them. */
export const namedLike = (a: string, b: string): boolean =>
  keyOf(a) === keyOf(b);

/** `name`, with a number when one of `taken` is like it. */
export function freeName(name: string, taken: readonly string[]): string {
  let free = name;
  for (let n = 2; taken.some((one) => namedLike(one, free)); n++) {
    free = `${name.slice(0, 36)} ${n}`;
  }
  return free;
}
