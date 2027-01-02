# `noon-look.ts`

## Purpose

The calmer light of a high sun in the 3D view: the wiring of `osm-h3`'s
`noon-light.ts` to this view's sun, ground, city and woods, and the rules by which
it leaves. On by default; `noon=bright` and the light dialog's box give the bright
look.

## Public API

- `noonLookAtBoot(search) -> boolean`: false for `noon=bright`, else true.
- `createNoonLook({ ground, paint, on }) -> NoonLook`: patches the ground's lit
  material for good. Call it after the ground paint is installed and before the
  first land-use tint, whose removal restores the hook it found. The patches
  throw at compile when three.js renames a chunk.
  - `setSun(elevationRad, mapLight)`: before a sun step; `mapLight` is the weight of
    the scheme's own light (`LightSetting.mapLook`), 0 where it has none.
    `RangeError` for a height that is not finite.
  - `tint(sun, shade)`, `direction(sun)`, `gain(gain)`: the step's own values,
    changed. All three are the identity when the look is not shown.
  - `setFar(share)`: how far the land's satellite picture has taken over
    (`world-ground.ts` `landMix`, 2 to 8 km).
  - `grade(colour)`: the ground's plain colour as shown, for the globe beside it.
  - `patch(root)`: calms the greens of each new lit material under `root`, once. Not
    of unlit ones, and not of the scored areas (`LEAVES_BY_STRENGTH`), whose hue is
    their value.
  - `setGround(geometry, field | undefined)`: the ground's shape has changed.
  - `setOn(on)`: the caller runs the sun step again.

## Invariants and assumptions

- **How much of it is shown:** the sun's share (0 at 35 degrees, 1 at 55) times the map
  light's weight; for what changes the ground's colour also times what the
  distance leaves. So the other schemes, AR, mornings, evenings and nights are
  drawn as without it.
- **The slope light is the ground paint's own sun term** at a weight of 0.45; the
  link's `paintsun` stays when it asks for more. It is drawn in the painted ground
  mode alone, like that paint.
- **The hollows are worked out at the first light that shows them**, on the main
  thread: 30 ms on a desktop for the whole ground of 284,089 posts, one
  byte each. Not measured on a phone.
- It costs no texture, no light, no draw call and no triangle.

## Tests

`noon-look.test.ts`: the link and the switch; nothing at a low sun or without the
map's light; leaving with the distance; the link's `paintsun`; the hollows once
and only when shown; the city's materials once, without the scores and the unlit.
`ground-base.test.ts` has the colour on both sides of the city's edge,
`atmosphere-rig.test.ts` the tint after each change of the sky.
