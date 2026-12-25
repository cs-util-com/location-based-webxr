// Made-up scenes, the file that "Open a file" finds, and the states the panel
// leads to. Nothing here is stored or read from anywhere.

/** The moment at which the pages are looked at, so that "today" stays today. */
export const NOW = "2026-12-25T20:30";

/** `part`: how high the figure stands on a stage; the squirrel's true 0.3 m
 *  beside a king could not be seen. */
export const CHARACTERS = {
  king: { name: "King", part: 1 },
  jester: { name: "Jester", part: 1 },
  squirrel: { name: "Squirrel", part: 0.6 },
};

/** `rows`: who, from second, for seconds, and "?" for a take nobody decided on. */
const scene = (id, at, name, ...rows) => ({
  id,
  at,
  name,
  takes: rows.map(([who, startS, lengthS, mark]) => ({ who, startS, lengthS, isOpen: mark === "?" })),
});

const NUT = scene(
  "nut",
  "2026-12-25T18:10",
  "The stolen nut",
  ["king", 0, 31],
  ["squirrel", 6, 38],
  ["jester", 29, 33],
);
const UNNAMED = scene("dusk", "2026-12-24T21:45", "", ["king", 0, 24], ["jester", 12, 36]);

export const SCENES = [
  NUT,
  UNNAMED,
  scene("crown", "2026-12-22T19:20", "Who sat on the crown?", ["jester", 0, 41], ["king", 18, 58], ["jester", 52, 30]),
  scene("winter", "2026-12-14T16:05", "", ["squirrel", 0, 19]),
  scene("cake", "2026-12-12T15:30", "The last piece of cake", ["squirrel", 0, 52], ["king", 20, 75]),
  scene("speech", "2026-12-12T14:48", "", ["king", 0, 66]),
  scene("joke", "2026-12-06T20:02", "A joke that takes too long", ["jester", 0, 128], ["king", 96, 40]),
  scene("moon", "2026-11-30T21:15", "Moon over the sofa", ["squirrel", 3, 40], ["jester", 0, 22]),
  scene("quiet", "2026-11-28T10:40", "", ["jester", 0, 15], ["squirrel", 9, 14]),
  scene("guests", "2026-11-21T18:33", "Guests at the gate", ["king", 0, 30], ["jester", 14, 25], ["squirrel", 40, 21]),
  scene("rain", "2026-11-08T17:12", "", ["squirrel", 0, 33], ["king", 12, 44]),
  scene("ladder", "2026-11-01T11:05", "The ladder", ["jester", 0, 27]),
  scene(
    "birthday",
    "2026-10-25T16:20",
    "Grandma's birthday",
    ["king", 0, 80],
    ["squirrel", 22, 46],
    ["jester", 60, 45],
  ),
  scene("first", "2026-10-18T19:58", "First try", ["king", 0, 12]),
  scene("test", "2026-10-18T19:41", "", ["king", 0, 8]),
];

/** What is in the file that somebody sent. */
const SENT = scene(
  "sent",
  "2026-12-20T17:26",
  "The wedding toast",
  ["jester", 0, 34],
  ["king", 21, 47],
  ["squirrel", 60, 18],
);

/** What a file turns out to be: a scene, or the sentence that refuses it. */
export const FILES = {
  sent: { scene: SENT },
  mine: { scene: NUT },
  other: { refusal: "This is not a saved scene." },
  voiceless: { refusal: "The voice of the King is missing in this file." },
  large: { refusal: "This file is too large." },
};

const change = (scenes, id, more) => scenes.map((one) => (one.id === id ? { ...one, ...more } : one));
const FOUR = SCENES.slice(0, 4);
const WAITING = {
  ...NUT,
  takes: [
    ...NUT.takes,
    { who: "squirrel", startS: 50, lengthS: 24, isOpen: true },
    { who: "king", startS: 40, lengthS: 21, isOpen: true },
  ],
};

/** Every state that can be reached by hand. `scenes`: newest first; the first
 *  one is open. `file`: is being opened, for `seconds`. */
export const STATES = {
  first: { group: "Scenes", label: "First visit", scenes: [] },
  one: { group: "Scenes", label: "One scene", scenes: [UNNAMED] },
  four: { group: "Scenes", label: "Four scenes", scenes: FOUR },
  fifteen: { group: "Scenes", label: "Fifteen scenes", scenes: SCENES },
  opening: { group: "A file", label: "Is being opened (12 s)", scenes: FOUR, file: "sent", seconds: 12 },
  opened: { group: "A file", label: "Opens", scenes: FOUR, file: "sent", seconds: 2 },
  again: { group: "A file", label: "Was opened before", scenes: FOUR, file: "mine", seconds: 2 },
  other: { group: "A file", label: "Is no scene", scenes: FOUR, file: "other", seconds: 1 },
  voiceless: { group: "A file", label: "Lacks a voice", scenes: FOUR, file: "voiceless", seconds: 2 },
  large: { group: "A file", label: "Is too large", scenes: FOUR, file: "large", seconds: 1 },
  tab: { group: "Moments", label: "Open in another tab", scenes: change(FOUR, "nut", { isElsewhere: true }) },
  waiting: { group: "Moments", label: "Takes to decide about", scenes: [WAITING, ...FOUR.slice(1)] },
  delete: { group: "Moments", label: "Asked to delete", scenes: FOUR, sheet: "delete" },
  clear: { group: "Moments", label: "Phone may clear scenes", scenes: FOUR, isWarned: true },
};
