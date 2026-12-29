/**
 * TRIAL looks for buildings: `?try=<name>,<name>` or `?try=all`. Nothing of
 * it is on without the key.
 */
export const TRIES = [
  "palette",
  "trim",
  "balconies",
  "shutters",
  "doors",
  "shops",
  "rooflife",
  "worship",
  "sites",
  "depth",
  "roofs",
  "walls",
  "glass",
] as const;
export type Try = (typeof TRIES)[number];

export function triesAtBoot(search: string): readonly Try[] {
  const asked = (new URLSearchParams(search).get("try") ?? "").split(",");
  return TRIES.filter((name) => asked.includes(name) || asked.includes("all"));
}
