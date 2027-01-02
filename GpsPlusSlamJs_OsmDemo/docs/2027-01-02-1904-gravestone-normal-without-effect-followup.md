# Follow-up: the normal set for the gravestones has no effect any more

`near-view.ts` writes `objectNormal = vec3(0.0, 1.0, 0.0)` into the stones' vertex shader
(`UP_NORMAL`), so that their shadow look-up has a normal to move along. The stones' geometry
has no `normal` attribute. For such a geometry three.js 0.185.1 does not define `HAS_NORMAL`,
and `shadowmap_vertex` then moves the look-up by nothing and never reads the normal. The
material shades flat, so the light does not read it either.

- **To do:** remove `UP_NORMAL`, `withUpNormal`, the assertion for it in `near-view.test.ts`
  and the stones' part of the comment, after a look at stones in the shadow of a house in a
  browser. This was read in the source of three.js, not seen in a picture.
