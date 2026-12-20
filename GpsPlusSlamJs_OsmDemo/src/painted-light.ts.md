# `src/painted-light.ts`

## Purpose

The light of the schemes drawn under a map look (`painted`, `oldtown`, `warmworld`): today's light, handed over to the app
framework's map look (`map-look.ts`) by a weight that falls with the sun. The painted
ground is drawn for a bright light; under today's exposure it is close to
black by day, and under the painted one an evening would glare.

## Public API

- `paintedLight(current, defaults, touched, weight, mapLook?): BlendedLight` - the
  dialog settings as drawn and the rig's light, for the dialog's `current`
  settings read against its `defaults`, with the `touched` fields kept.
  `weight` is the painted light's share in [0, 1] at the sun's height
  (`painted-evening.ts`). `RangeError` for any other weight. `mapLook` is the
  scheme's look (`mapLookOf`, `light-settings.ts`), `MAP_LOOK` when left out;
  it is handed on to the rig in `light.mapLook.look`.

## Invariants & assumptions

- **Weight 0 is today's light exactly** (`rigLightOf` of the shipped look),
  without a `mapLook`: the evening and the night are unchanged.
- **Weight 1 is the light the dialog shows** under the scheme
  (`lightDefaultsFor` of `painted`, `oldtown` or `warmworld`), plus the fill and a physical haze density
  of 0.
- **One exposure path.** The exposure is today's compensation plus
  `mapLookParameters(weight).exposureOffsetEv`. The offset already carries
  the weight, so the settings are not mixed per field on top of it, and
  `toneMappingExposure` is never touched (it would scale lamps and lit
  windows too).
- **The density scale keeps its knee** (gone from half the weight on). A
  linear mix leaves physical haze over the near ground until weight 1, which
  measured as a dip in its colour half way.
- The veil fades in at its own colour (`blendVeils` with a veilless today);
  the haze start moves linearly.
- **A value the viewer set holds at every weight.** A field that is the same
  under today's and the painted light after `rebaseLightSettings` is the
  viewer's own. A veil lightness set by hand keeps its full strength, and 0
  keeps the veil off.
- With the painted look at half weight or more, the dialog's visibility
  still shapes the sky but no longer hazes the city: the physical part is
  off there, and the distance fades by the veil and the haze start alone.
- The fill and the density are drawn by `AtmosphereRig.setLight`
  (`mapLook`); this module stays free of three.js objects.

## Examples

```ts
const { settings, light } = paintedLight(
  dialog.settings,
  dialog.defaults,
  dialog.touched,
  selectPaintedWeight(state),
);
view.setSunAndLight(angles, settings, light);
```

## Tests

`painted-light.test.ts`: both ends exact, the exposure as the sum at the
middle weights, the density's knee, the veil's fade, the viewer's values
kept, the same light whatever scheme's defaults the dialog holds, the
refused weights, and the old town's own fill, haze and veil.
`painted-light.property.test.ts`: at every weight the
sliders' ranges hold and the exposure rises with it.
