// The little play: who says what, how the text wants it, and when it was said
// in the recording, whose timing is wrong on purpose. Seconds.

export const CAST = Object.freeze({
  king: Object.freeze({ name: "King", hears: [] }),
  jester: Object.freeze({ name: "Jester", hears: ["king"] }),
  squirrel: Object.freeze({ name: "Squirrel", hears: ["king", "jester"] }),
});
export const WHOS = Object.freeze(Object.keys(CAST));

/**
 * `at` is when it was said. `parts` are spoken without a break; `[seconds]`
 * between them is a short breath inside the speech. What the text plans:
 * - `pauseS` a silence before it other than the usual one
 * - `fallsIn` it is meant to cut into the one before
 * - `aside` it goes on beside the others, who do not wait for its end
 */
export const LINES = Object.freeze([
  { who: "king", at: 0.9, parts: ["Who ate my crown?", 0.42, "It was made of cheese."] },
  { who: "jester", at: 7.9, parts: ["Not me, my king! I only eat pie."] },
  { who: "squirrel", at: 9.6, parts: ["I saw a mouse. A very big mouse."] },
  { who: "king", at: 15.6, parts: ["A mouse in my castle? Lock every door, and call the guards at once!"] },
  { who: "jester", at: 19.2, parts: ["And the cat!", 0.36, "Call the cat!"], fallsIn: true },
  { who: "squirrel", at: 21.4, parts: ["One crumb and two crumbs and three crumbs and four crumbs and five little crumbs of cheese for me"], aside: true },
  { who: "king", at: 24.6, parts: ["Who is counting down there?"], pauseS: 1.6 },
  { who: "squirrel", at: 29.9, parts: ["Nobody."], pauseS: 1.2 },
  { who: "jester", at: 31.1, parts: ["Majesty, this mouse has a very bushy tail."] },
  { who: "king", at: 36.6, parts: ["Squirrel! Give me back my crown!"] },
  { who: "squirrel", at: 39.3, parts: ["Too late. It was delicious."] },
]);
