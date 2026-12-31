/**
 * The prompt the author copies into an image AI: a fixed layout around
 * their own description. The page sends it nowhere.
 */

import { escapeHtml as esc } from "gps-plus-slam-app-framework/utils/escape-html";

const PROMPT_HEAD =
  "Paint one character in sixteen poses, all in one picture.\n\nCharacter: ";

export const PROMPT_EMPTY =
  "[DESCRIBE YOUR CHARACTER HERE - who they are, rough age, clothing, colours and drawing style.]";

const PROMPT_BODY = `

Layout - follow it exactly:
- One square image at the highest resolution you can make, with fine detail in every cell.
- Sixteen full-body drawings of the SAME character in four rows of four. Each drawing is centred from left to right in its own equal cell, with clear empty space all round it, also between the rows. Nothing touches or overlaps a neighbour, nothing is cut off.
- The same person with the same head, proportions, clothes, colours, held items and size in all sixteen. In each row the feet, or the body where it lies or sits, rest on one invisible line, a little above the lower edge of the cells.
- In drawings 1 to 12 the held item is always in the same hand, the character's own RIGHT hand. Seen from the front (1 to 4, 7 to 11) it is therefore near the LEFT edge of the cell, seen from behind (5) near the RIGHT edge. It never changes hands. In 13 to 16 it lies on the ground right beside the body, inside the cell.
- Drawings 1, 2, 3, 9, 10 and 11 are the same picture six times. The outline, the feet, the legs, the body, the arms, the hands, the held item and the clothes are identical and in the same place in the cell. Only the face differs, and in 9 a few small lines at the held item. The movement of the arms is added later by software, so do NOT draw a lunge, a blow or a raised arm in 9, 10 and 11.
- One scale in all sixteen: a body that lies stretched out is as LONG as drawing 1 is tall. The standing figure therefore fills about 75 % of the height of its cell. A drawing that kneels, sits or lies is NOT made larger or smaller to fit its cell.
- Row 1, seen from the front, from left to right:
  1. IDLE - standing relaxed, facing the viewer, legs slightly apart, both arms held well out to the sides (about 40 degrees away from the body), mouth closed, calm face.
  2. TALKING A - exactly like drawing 1, only the mouth half open.
  3. TALKING B - exactly like drawing 1, only the mouth wide open, as if saying "ah".
  4. POINTING - same stance as drawing 1, one arm stretched out towards the viewer's RIGHT with an open hand; mouth closed.
- Row 2, from left to right:
  5. BACK - drawing 1 seen from directly behind: the back of the head, no face, the clothes from behind. The outline is that of drawing 1 mirrored: what is near the LEFT edge of the cell in drawing 1 is near the RIGHT edge here, held items too.
  6. STEP - in the middle of a walking step, three-quarter view, face and chest towards the RIGHT edge.
  7. RAISED - seen from the front, the held item (or one arm, if nothing is held) raised above the head, the elbow bent, the item slanted so that it stays inside its cell.
  8. HURT - seen from the front, leaning back as if hit, a pained face, both feet on the ground.
- Row 3, from left to right:
  9. STRIKE - exactly like drawing 1, same stance, same arms, only the face is different: a grim battle cry, brows drawn down, teeth showing, mouth wide open. Three or four small, thin, pale motion lines lie right along the outer edge of the held item (or beside the fist, if nothing is held). They touch the item and are no longer than it.
  10. CAST - exactly like drawing 1, same stance, same arms, only the face is different: deep concentration, eyes wide open and fixed on a target, mouth open as if calling out a magic word. No light, no effect, no lines.
  11. GUARD - exactly like drawing 1, same stance, same arms, only the face is different: a wary look straight at the viewer, brows drawn down, lips pressed together. The free hand stays open and the head is not turned. No lines.
  12. KNEELING - a pose of its own: down on one knee, exhausted, head lowered, one hand on the ground.
- Row 4, from left to right:
  13. SITTING - sitting on the ground, relaxed, as beside a camp fire, calm face.
  14. DEFEATED A - lying flat on the back, eyes closed, arms fallen to the sides, the head at the LEFT.
  15. DEFEATED B - lying curled up on one side, face towards the viewer, eyes closed, the head at the LEFT.
  16. DEFEATED C - lying face down, one arm stretched out, the head at the LEFT.
- In 14 to 16 the body lies on level ground and is seen from the side at ground height, not from above. No ground and no shadow is painted. No blood, no wounds: beaten, not gruesome. The three look clearly different from one another.
- Arms and legs farther from the viewer are painted as solid and as strong in colour as the others, never faded.
- No effects, and no motion lines except the few small ones at the held item in drawing 9.

Free arms, in drawings 1 to 5 and 9 to 11 - each arm is moved by itself later, so nothing may be stuck to it:
- A clear gap of empty, transparent background separates each arm from the body, all the way from the armpit to the fingertips. The gap is at least as wide as a hand.
- No hand, sleeve or held item touches or covers the body, the belt, a bag, a pouch, a sheath, a cloak or a leg, not even slightly. Bags and cloaks stay close to the body. Where one is in the way, lift the arm higher instead.
- A held item stands free beside the body, on the outer side of the hand. A long one, such as a staff or a spear, touches neither the clothes nor a foot. In drawings 1 to 5 and 9 to 11 its long side points steeply upwards, not out to the side, so that the figure with it stays narrow.
- Hands are not folded, not on the hips and not in pockets, and no item is held with both hands.
- Empty background shows between the legs, from the feet up to the thighs. A robe or coat ends above the ankles and does not lie on the ground.
- A shield is held out to the side and covers neither the body nor the head.
- Long hair, a beard, horns and shoulder armour touch no arm and no held item.

Background and edges:
- Isolated on a transparent background, a PNG with an alpha channel. Everything outside the character is fully transparent.
- Keep fine hair, fur and loose threads with natural partial transparency, so that they blend with whatever is put behind them.
- No outline around the figure, no rim, no halo, no glow. No shadow on the ground, no scenery, no text, no labels, no frames.

Style:
- Unless the description names another style: a traditional oil painting, like the cover of a classic fantasy novel. Realistic proportions, weathered materials, visible brushwork, muted earthy colours, light from the upper left.
- The same style and the same light in all sixteen drawings.
- An original character, suitable for all ages - not a copy of an existing character, brand or real person.`;

export const IDEAS = [
  "a friendly fox park ranger with a green hat, flat cartoon style",
  "an old lighthouse keeper in a yellow raincoat, storybook style",
  "a small cheerful dragon who loves old books, flat cartoon style",
  "a market woman with a basket of apples, warm painted style",
] as const;

/** The whole prompt for a description (the placeholder when it is empty). */
export function promptText(desc: string): string {
  return PROMPT_HEAD + (desc.trim() || PROMPT_EMPTY) + PROMPT_BODY;
}

/** The same as HTML, with the author's words marked. */
export function promptHtml(desc: string): string {
  const own = desc.trim();
  const words = own
    ? `<mark>${esc(own)}</mark>`
    : `<mark class="empty">${esc(PROMPT_EMPTY)}</mark>`;
  return esc(PROMPT_HEAD) + words + esc(PROMPT_BODY);
}

export const PROMPT_COPIED = "Copied. Now paste it into your image AI.";
/** Said when the browser did not copy, after `selectAllOf`. */
export const PROMPT_SELECTED =
  "Your browser did not let this page copy. The text is selected: press Ctrl+C, or on a phone tap Copy.";

/** Selects the words in `element`, for a person to copy. */
export function selectAllOf(element: HTMLElement): void {
  const range = document.createRange();
  range.selectNodeContents(element);
  const selection = getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}
