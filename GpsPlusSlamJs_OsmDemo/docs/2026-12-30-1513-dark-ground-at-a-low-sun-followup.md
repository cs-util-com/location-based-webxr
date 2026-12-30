# The ground at a low morning sun is darker than in the approved look

- **What:** at the 3.6° September morning (06:23 apparent solar time, the e2e
  fixture, `ao=off`) the ground that passes the warm filter (red at least blue,
  chroma below 60) has a mean luma of 11.6. In the approved look, ACES at -2 EV,
  it has 33.3.
- **The city is not part of it:** its buildings and roads read 38.5 there against
  44.0 in the approved look, inside their floor of 33.0.
- **Nothing holds the ground now:** the brightness floors in
  [`scene-3d.spec.js`](../playwright-tests/scene-3d.spec.js) measure buildings
  and roads only.
- **Cause:** not traced. The canvas was 639 x 462 when the approved look was set
  and is 639 x 720 now, so the frame holds more ground and part of the gap may be
  other ground, not darker ground.
- **Next step:** compare the same patch of ground in both looks, at 3.6° in the
  morning and in the evening. A brighter ground lowers the heat grid's margin
  (18.9 at this point, bound 5), so measure that with it.
