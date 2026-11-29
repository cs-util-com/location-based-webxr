/**
 * Test-only: the small tour the edit-command tests read (station a with
 * note n and story t, station b with note e), opened in a document.
 */
import {
  parseTourManifest,
  serializeTourManifest,
} from "gps-plus-slam-app-framework/ar/tour-manifest";

import {
  initialTourDocumentState,
  tourDocumentActions as act,
  tourDocumentReducer as reduce,
  type TourDocumentState,
} from "../tour-document.js";
import { playableStory, stationContent } from "./station-content.js";
import { tourOf } from "./tour-of.js";

function pin(id: string) {
  return {
    id,
    kind: "shortText",
    view: "pin",
    caption: id,
    createdAtIso: "2026-11-02T00:00:00.000Z",
    pose: { position: [1, 0, 1], rotation: [0, 0, 0, 1] },
  } as const;
}

/** Station a ("Station a"): note n and story t; station b: note e. */
export function editCommandsDoc(): TourDocumentState {
  const wire = tourOf([], {
    stations: ["a", "b"].map((id, i) => ({
      id,
      title: `Station ${id}`,
      geo: {
        lat: 48.52,
        lon: 9.05 + i * 0.002,
        alt: 400,
        rotation: [0, 0, 0, 1],
      },
      activateRadiusM: 40,
      foundRadiusM: 20,
      hint: "arrow",
      ...stationContent(
        id === "a" ? [pin("n"), playableStory("t")] : [pin("e")],
      ),
    })),
  });
  return reduce(
    initialTourDocumentState,
    act.opened({
      manifest: parseTourManifest(JSON.parse(serializeTourManifest(wire))),
    }),
  );
}
