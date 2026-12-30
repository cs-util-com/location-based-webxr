/**
 * Trials of street things, each off without its key in `?try=a,b`.
 *
 * @see index.ts.md
 */
import type { OsmFeature } from "../../model/osm-feature.js";
import { withBridgeDecks } from "../bridge-decks.js";
import type { NearDetailBuilder } from "../near-details.js";
import { addCarParks, addParkedCars } from "./cars.js";
import { hasTry } from "./keys.js";
import { TryKit, type PropKind, type TryOptions } from "./kit.js";
import { addKerbs, addRoadPaint } from "./paint.js";
import { addSignals, addStops } from "./signals.js";
import { addAirports, addPlaygrounds, addSites, addTerraces } from "./sites.js";
import { addManholes } from "./surface.js";
import { addPowerLines, addTrackWires } from "./wires.js";

const TRIES: readonly (readonly [
  string,
  (kit: TryKit, bridged: () => TryOptions) => void,
])[] = [
  ["carpark", addCarParks],
  ["cars", addParkedCars],
  ["paint", (kit, bridged) => addRoadPaint(kit, bridged())],
  ["kerb", addKerbs],
  ["surface", addManholes],
  ["signals", addSignals],
  ["stops", addStops],
  ["wires", (kit, bridged) => addTrackWires(kit, bridged())],
  ["power", addPowerLines],
  ["airport", addAirports],
  ["cranes", addSites],
  ["terrace", addTerraces],
  ["play", addPlaygrounds],
];

export function addTries(
  out: NearDetailBuilder,
  features: readonly OsmFeature[],
  options: TryOptions,
): PropKind[] {
  const wanted = TRIES.filter(([key]) => hasTry(key));
  if (wanted.length === 0) return [];
  const t0 = performance.now();
  const kit = new TryKit(out, features, options);
  let bridged: TryOptions | undefined;
  const took = [`kit ${Math.round(performance.now() - t0)} ms`];
  for (const [key, add] of wanted) {
    const t = performance.now();
    add(kit, () => (bridged ??= withBridgeDecks(options, features)));
    took.push(`${key} ${Math.round(performance.now() - t)} ms`);
  }
  const props = kit.props();
  console.info(
    `tries: ${took.join(", ")}; ${props.map((p) => `${p.name} ${p.tints.length / 3}x${p.mesh.indices.length / 3}`).join(", ")}`,
  );
  return props;
}
