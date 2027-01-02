/**
 * Which grass a link asks for near the camera. Apart from what draws it, so
 * that the worker can read the choice without three.js.
 *
 * @see grass-look.ts.md
 */

/** How the grass near the camera is drawn; `a`: as single blades. */
export type GrassLook = "a";

/**
 * The look a link asks for: `grass=a`, undefined for none. Read-only, as
 * every look key. An unknown value is ignored with one warning.
 */
export function grassLookAtBoot(
  search: string,
  warn: (message: string) => void = console.warn,
): GrassLook | undefined {
  const raw = new URLSearchParams(search).get("grass");
  if (raw === null || raw === "a") return raw ?? undefined;
  warn(`grass "${raw}" ignored: it is a`);
  return undefined;
}
