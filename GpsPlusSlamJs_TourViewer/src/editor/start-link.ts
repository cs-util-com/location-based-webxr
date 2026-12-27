/**
 * The desktop editor's link that opens the example by itself
 * (`/tour/edit?start=example`): what the address asks for. Pure.
 *
 * @see start-link.ts.md
 */

/** The parameter's name. */
const START_PARAM = "start";

/** What a link can open by itself. */
export type StartLink = "example";

/** The words while the example is fetched; `edit.html` holds them too, for
 *  the first paint. */
export const EXAMPLE_FETCHING = "Fetching the example tour…";

/**
 * What the address's `search` asks the editor to open by itself, or null:
 * no such parameter, or a value it does not know. Of a repeated parameter
 * the first counts, as for the globe's knobs (`globe-switch.ts`).
 */
export function readStartLink(search: string): StartLink | null {
  return new URLSearchParams(search).get(START_PARAM) === "example"
    ? "example"
    : null;
}
