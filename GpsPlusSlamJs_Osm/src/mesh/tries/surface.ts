/** Trial `surface`: what lies in a carriageway. Its colour: surface-colour.ts. */
import { P, type TryKit } from "./kit.js";

/** Manhole covers: the map's, and one about every 45 m of a town's street. */
export function addManholes(kit: TryKit): void {
  const disc = (n: number, r: number) =>
    Array.from({ length: n }, (_, k) =>
      P(
        Math.cos((k * 2 * Math.PI) / n) * r,
        Math.sin((k * 2 * Math.PI) / n) * r,
        0,
      ),
    );
  const cover = (b: Parameters<Parameters<TryKit["put"]>[2]>[0]) => {
    b.face(disc(12, 0.4), 0x55565a);
    b.face(
      disc(12, 0.33).map((p) => ({ ...p, h: 0.004 })),
      0x48494c,
    );
  };
  for (const { tags, position } of kit.nodes) {
    if (tags["man_made"] !== "manhole" && tags["manhole"] === undefined)
      continue;
    const p = kit.enu(position);
    if (kit.claim("manhole", p, 3))
      kit.put("manhole", 60, cover, p, { x: 0, y: 1 }, { up: 0.03 });
  }
}
