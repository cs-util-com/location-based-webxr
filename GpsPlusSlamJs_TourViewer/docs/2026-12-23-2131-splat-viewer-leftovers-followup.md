# Splat viewer - leftovers

Small things seen in `src/splat-viewer/` that were not changed, each with what
it would take.

- **The line of a very long walk is too thin to see from above.**
  - `viewer-stage.ts` draws it as a tube of 0.24 m radius. From above a walk of
    1800 m on a phone the camera is about 2300 m away, so the tube is thinner
    than a pixel; only the dot is seen. At 150 m it is about 2 pixels wide.
  - To do: give the tube a width in pixels at the distance of the view from
    above, as the dot has. It changes how the line looks, so it needs a look by
    eye at several lengths.
- **A discarded stretch is refused with the words for a closed page.**
  - A link opened before the stretch was discarded gets no answer, so after 10 s
    the viewer says that the page that made the walk does not answer.
  - To do: an answer that says "left out" and words for it.
- **In a file without a line a stretch of no length cannot be looked at when a
  longer one starts at the same metre.**
  - The place of each stretch is its middle, and at that metre `stretchAt` picks
    the longer one.
  - To do: keep the stretch's number as the place in such a file, not a metre.
- **At the end of a walk that was turned on the spot the view turns in one
  frame.**
  - The photos there share one metre, so there is no way between them over which
    to turn.
  - To do: ease the direction of the line itself, or spread such photos over a
    few centimetres when the line is read.
