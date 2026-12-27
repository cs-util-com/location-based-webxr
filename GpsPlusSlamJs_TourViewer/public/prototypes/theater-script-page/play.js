// The play of this page as plain data: longer than the one of the page before,
// with the same recorded voices of the King. What stands in brackets is a note:
// it is shown and not spoken. "(pause)" is the one note that takes time.
import { linesOf } from "../theater-record-with-text/play.js";

export const TITLE = "The Missing Crown";

const PLAY = [
  ["jester", "Good morning, my King. Your head looks cold today."],
  ["king", "Who has taken my crown? It was on this cushion last night.", 0],
  ["jester", "Perhaps it went for a walk, my King. It never gets out."],
  ["squirrel", "Crowns have no legs. I checked."],
  ["king", "I looked under the throne. (pause) There was only a nut.", 3],
  ["squirrel", "That nut is mine. Please put it back."],
  ["jester", "Then let us look up in the tree."],
  ["king", "In the tree? Why would a crown sit in a tree?", 7],
  ["jester", "For the view. I would sit there too, if I were gold. Nobody asks a crown what it wants."],
  ["squirrel", "Oh dear."],
  ["king", "This is the work of a thief, a wicked and most terrible thief!", 9],
  ["jester", "Or a squirrel."],
  ["king", "You put my crown in the tree, and you sleep in it?", 11],
  ["squirrel", "It is very round, and it keeps the wind out."],
  ["jester", "(bows to both) A king without a crown, and a squirrel with a throne!"],
  ["king", "Keep it until spring. Then we shall see who rules.", 14],
  ["jester", "Long live the Squirrel!"],
  ["squirrel", "Thank you. Now, about that cushion."],
  ["jester", "Hold on to your slippers, my King."],
];

const spokenOf = (script) => script.replaceAll(/\((?!pause)[^)]*\)\s*/g, "");

/** `script` is what the page shows, `text` what is said and takes time. */
export const LINES = Object.freeze(
  linesOf(PLAY.map(([who, script, voice]) => [who, spokenOf(script), voice])).map((line, i) =>
    Object.freeze({ ...line, script: PLAY[i][1] }),
  ),
);
