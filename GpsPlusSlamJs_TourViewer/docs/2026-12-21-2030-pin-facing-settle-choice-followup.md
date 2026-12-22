# A pin's facing follows the alignment guessed at placement

Status: open. Filed 2026-12-21.

- A turning view (a pin, a sign, a picture) settles with its odometry
  rotation through the alignment the settle picks for it
  (`settledObject`, `src/visit-settle.ts`).
- A new pin and a moved object get that odometry rotation from
  `facingThroughSettle`, which asks `settleAlignment` at the moment of
  the placement or move, with the settle inputs then in hand and no
  picks.
- The visit's own settle picks per object at the end of the visit. Two
  cases where the two picks differ, so the pin's position follows the
  settle but its facing is turned by the code correction's yaw:
  - the pin is placed or moved before the visit sees the stored code,
    and the code is seen later (the settle goes through the corrected
    alignment, the placement went through the plain one);
  - the pin stands past the code's reach from the sighting
    (`CODE_EVENT_REACH_M`): the placement, without picks, takes the
    sighting; the settle keeps the object's own alignment.
- This is the rigid rule the photos already follow (an object keeps its
  pose relative to the walk, and a correction turns it with the walk),
  and the one the settle's property test pins ("turns by exactly the yaw
  between two alignments"). It is not yet the rule a creator would expect
  for a pin, which has no facing of its own until the creator turns it.
- What closes it: the single AR pose-write path (the follow-up that
  brings "Move to the ring" to every kind) keeps the intended geo facing
  with the placement, or the alignment the facing was taken through, and
  `settledObject` turns the object from that rather than from its
  odometry rotation; or the rigid turn is kept and said in the creator's
  notes. A test in `authoring-settle.test.ts` places a pin, then sees the
  code, then settles, and checks the facing the rule chose; and the
  facing helper takes the picks the settle has.
