# Comments in design.css still name who decided - followup

- What: about 15 comments in `design.css` say who chose a value and on which
  date instead of what the value is for (the world-dimming moment, the raised
  shadows, the plateless halo, the type-size floor, the motion tone, the
  accent rule, the knob and thumb shapes, the toast's wait).
- Why it is not fixed yet: `OsmDemo`, `QrTrackingDemo` and `TourViewer` hold
  byte-identical copies (`tests/repo-config/design-css-copies.test.js`), so an
  edit here changes three apps in the same commit.
- Proposed: state the reason in each comment, then run `pnpm run vendor` in
  one change of its own, at a time when no other work is open in those apps.
  Comments only: no declaration moves.
