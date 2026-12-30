/**
 * The prompt the author copies into an image AI: a fixed layout around
 * their own description. The page sends it nowhere.
 */

export const PROMPT_HEAD =
  "Paint one character in sixteen poses, all in one picture.\n\nCharacter: ";

export const PROMPT_EMPTY =
  "[DESCRIBE YOUR CHARACTER HERE - who they are, rough age, clothing, colours and drawing style.]";

export const PROMPT_BODY = `

Layout - follow it exactly:
- One square image at the highest resolution you can make, with fine detail in every cell.
- Sixteen full-body drawings of the SAME character in four rows of four. Each drawing is centred from left to right in its own equal cell, with clear empty space all round it, also between the rows. Nothing touches or overlaps a neighbour, nothing is cut off.
- Same face, proportions, clothes, colours, held items and size in all sixteen. In each row the feet, or the body where it lies or sits, rest on one invisible line, a little above the lower edge of the cells.
- In drawings 1 to 13 the held item is always in the same hand, the character's own RIGHT hand. Seen from the front (1 to 4, 7, 8) it is therefore near the LEFT edge of the cell, seen from behind (5) near the RIGHT edge. It never changes hands.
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
- Row 3, seen from the front or three-quarter from the front, from left to right:
  9. STRIKE - a lunge towards the RIGHT edge, the blow just landed, the held item (or the fist) stretched out in front.
  10. CAST - both arms pushed forward and up with open hands, as if sending out magic; a held item may stay in one hand. No light, no effect.
  11. GUARD - knees bent, body low, the shield, held item or both forearms raised in front for protection.
  12. KNEELING - down on one knee, exhausted, head lowered, one hand on the ground.
- Row 4, from left to right:
  13. SITTING - sitting on the ground, relaxed, as beside a camp fire, calm face.
  14. DEFEATED A - lying flat on the back, eyes closed, arms fallen to the sides, the head at the LEFT.
  15. DEFEATED B - lying curled up on one side, face towards the viewer, eyes closed, the head at the LEFT.
  16. DEFEATED C - lying face down, one arm stretched out, the head at the LEFT.
- In 14 to 16 the body lies on level ground and is seen from the side at ground height, not from above. The held item lies right beside the body, inside the cell. No ground and no shadow is painted. No blood, no wounds: beaten, not gruesome. The three look clearly different from one another.
- No motion lines and no effects.

Free arms, in drawings 1 to 5 - each arm is moved by itself later, so nothing may be stuck to it:
- A clear gap of empty, transparent background separates each arm from the body, all the way from the armpit to the fingertips. The gap is at least as wide as a hand.
- No hand, sleeve or held item touches or covers the body, the belt, a bag, a pouch, a sheath, a cloak or a leg, not even slightly. Bags and cloaks stay close to the body. Where one is in the way, lift the arm higher instead.
- A held item stands free beside the body, on the outer side of the hand. A long one, such as a staff or a spear, touches neither the clothes nor a foot. In drawings 1 to 5 its long side points steeply upwards, not out to the side, so that the figure with it stays narrow.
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
