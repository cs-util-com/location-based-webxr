// The play as plain data: three figures, three parts. "(pause)" in a line is
// a written pause. A line that `cutsIn` begins before the one ahead of it has
// ended. A line of "player" is a question from somebody who watches: a cue to
// read, spoken by nobody.

export const FIGURES = Object.freeze({
  king: { name: "King", colour: "#8ab7f4", about: "Has lost his crown and his patience." },
  jester: { name: "Jester", colour: "#e5d49b", about: "Has an answer to everything." },
  squirrel: { name: "Squirrel", colour: "#d99a8c", about: "Knows more than it says." },
});

/** For each figure that a person acts: the one that is already recorded. The
 *  third one is not recorded yet. The one that cuts in, or is cut off, is
 *  always the recorded one. */
export const RECORDED = Object.freeze({ king: "squirrel", jester: "king", squirrel: "king" });

export const PARTS = Object.freeze([
  { title: "The empty cushion", about: "Morning. The crown is gone." },
  { title: "A guest is asked", about: "Somebody who watches asks a question." },
  { title: "The nest", about: "The truth is out." },
]);

export const TITLE = "The Missing Crown";

const part = (index, lines) => lines.map(([who, text, more]) => ({ part: index, who, text, ...more }));

export const LINES = Object.freeze(
  [
    ...part(0, [
      ["king", "Who has taken my crown? It was on this cushion last night."],
      ["jester", "Perhaps it went for a walk, my King. It never gets out."],
      ["squirrel", "Crowns have no legs. I checked."],
      ["king", "I looked under the throne. (pause) There was only a nut."],
      ["squirrel", "That nut is mine. Please put it back."],
    ]),
    ...part(1, [
      ["jester", "Let us ask our guest. Guests see everything."],
      ["player", "Did you look up in the tree?"],
      ["king", "In the tree? Why would a crown sit in a tree?"],
      ["jester", "For the view. I would sit there too, if I were gold."],
      ["king", "This is the work of a thief, a wicked and most terrible thief"],
      ["squirrel", "It was me! I thought it was a nest.", { cutsIn: true }],
    ]),
    ...part(2, [
      ["king", "You put my crown in the tree, and you sleep in it?"],
      ["squirrel", "It is very round, and it keeps the wind out."],
      ["jester", "A king without a crown, and a squirrel with a throne!"],
      ["king", "Keep it until spring. Then we shall see who rules."],
      ["squirrel", "Thank you. Now, about that cushion."],
      ["jester", "Hold on to your slippers, my King."],
    ]),
  ].map((line, index) => Object.freeze({ index, ...line })),
);
