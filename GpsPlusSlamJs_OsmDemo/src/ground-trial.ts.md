# `ground-trial.ts`

**Purpose:** a rough trial of the ground's surface, drawn only with `?try=`
(`ground-trial-keys.ts`). Without the key `groundTrial` is undefined and
nothing of it is built.

- **Colours:** palettes per land use from a canopy reflectance model (leaves,
  dead stalks, soil under daylight), lifted to the map's brightness and calmed
  by what the picture's tone curve adds in saturation.
- **Structure:** one 256 x 256 RGBA noise texture with mipmaps, sampled at four
  sizes. A sample goes over into its mean with the distance, so nothing
  shimmers.
- **What lies where:** `GroundTint.surface` (`osm-h3`, `ground-surface.ts`)
  gives the class, the direction of the rows, the worn share and a seed.
- **Heights:** the attribute `groundHollow` says how far a post lies under the
  ground 48 m around it, and the slope and the height over the sea choose rock.
- **Dryness:** the mean red over green of the globe's picture within 6 km, or
  `?dry=0..1`.

**Known gaps:** the dryness is not reliable, since red soil and roofs look dry from
space; it is therefore capped at about a half. The noise is anchored at the scene's origin, so the pattern
depends on the link's place; the latitude is read from the link. No tests.
