/**
 * Test-only: one tour with everything the inspector edits - a free item of
 * every kind, each in a station of its own (`tourOf`), and a station whose
 * story shows a block of every kind and a choice. Read once by the
 * format's own reader, so a test never edits a tour no file could hold.
 */
import {
  parseTourManifest,
  serializeTourManifest,
  type TourManifest,
  type TourObject,
} from "gps-plus-slam-app-framework/ar/tour-manifest";

import { stationContent, storyOf } from "./station-content.js";
import { tourOf } from "./tour-of.js";

const geoAt = (n: number) => ({
  lat: 48.52 + n * 0.001,
  lon: 9.05,
  alt: 340,
  rotation: [0, 0, 0, 1] as [number, number, number, number],
});

const POSE = {
  position: [1, 0, 2] as [number, number, number],
  rotation: [0, 0, 0, 1] as [number, number, number, number],
};

/** The free item of each kind: its id is `free-<kind>`. */
const FREE = [
  { kind: "shortText", view: "pin", caption: "The gate" },
  { kind: "longText", view: "reading", title: "The wall", body: "Old." },
  {
    kind: "picture",
    view: "plane",
    image: "shot",
    imageAsset: { id: "shot", path: "content/shot.jpg", kind: "image" },
    widthM: 1,
  },
  { kind: "video", view: "screen", video: "clip", widthM: 2 },
  { kind: "audio", view: "spot", audio: "sound", radiusM: 5 },
  {
    kind: "model",
    view: "placed",
    asset: "mesh",
    sizeM: 1,
    title: "The arch",
    annotations: [{ position: [0, 1, 0], normal: [0, 1, 0], title: "Top" }],
    sections: [{ name: "Half", position: [0, 0, 0], normal: [1, 0, 0] }],
  },
  { kind: "character", view: "speak", name: "Ida", image: "cut" },
].map((block, n) => ({
  ...block,
  id: `free-${block.kind}`,
  geo: geoAt(n + 1),
})) as unknown as TourObject[];

/** The station with the story; its blocks are `story-<kind>`. */
export const STORY_STATION = "gate";

/** The tour; `parseTourManifest` read it. */
export function inspectorTour(): TourManifest {
  const story = storyOf("story", [
    {
      id: "story-shortText",
      kind: "shortText",
      view: "card",
      caption: "Hello",
      pose: POSE,
    },
    {
      id: "story-longText",
      kind: "longText",
      view: "card",
      title: "The book",
      body: "Once.",
      pose: POSE,
    },
    {
      id: "story-audio",
      kind: "audio",
      view: "card",
      audio: "sound",
      title: "The bell",
      pose: POSE,
    },
    {
      id: "story-character",
      kind: "character",
      view: "speak",
      name: "Otto",
      image: "cut",
      pose: POSE,
    },
    {
      id: "story-picture",
      kind: "picture",
      view: "card",
      image: "shot",
      caption: "The mill",
      widthM: 1,
      pose: POSE,
    },
    {
      id: "story-video",
      kind: "video",
      view: "card",
      video: "clip",
      title: "The wheel",
      pose: POSE,
    },
    {
      id: "story-model",
      kind: "model",
      view: "placed",
      asset: "mesh",
      sizeM: 1,
      title: "The bell tower",
      pose: POSE,
    },
    {
      id: "choice",
      kind: "choice",
      prompt: "Left or right?",
      options: [
        { id: "l", label: "Left" },
        { id: "r", label: "Right" },
      ],
    },
  ] as unknown as Parameters<typeof storyOf>[1]);
  const manifest = tourOf(FREE, {
    assets: [
      { id: "clip", path: "content/clip.mp4", kind: "video" },
      { id: "sound", path: "content/sound.mp3", kind: "audio" },
      { id: "voice", path: "content/voice.mp3", kind: "audio" },
      { id: "mesh", path: "content/mesh.glb", kind: "model" },
      { id: "cut", path: "content/cut.png", kind: "image" },
    ],
    stations: [
      {
        id: STORY_STATION,
        title: "The town gate",
        geo: geoAt(0),
        activateRadiusM: 50,
        foundRadiusM: 25,
        hint: "arrow",
        ...stationContent([story]),
      },
    ],
  });
  return parseTourManifest(JSON.parse(serializeTourManifest(manifest)));
}
