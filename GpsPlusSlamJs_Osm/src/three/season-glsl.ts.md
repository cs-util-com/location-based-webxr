# `three/season-glsl.ts`

## Purpose

The shader text of the year, put into materials by
[`season-look.ts`](./season-look.ts.md): a leaf's colour, where snow lies, pale
meadows and stones above the trees, and frost.

## Public API

Internal to the package.

- `SEASON_SURFACE`, `SeasonSurface`: what a surface is to the year (`house`,
  `road`, `crown`, `ground`, `tile`, `other`), a `#define` in the shader.
- `seasonFragmentHead(surface)`, `SEASON_SURFACE_GLSL`, `SEASON_FROST_GLSL`: for
  three's lit materials: declarations, the surface before the light, the frost
  after it.
- `SEASON_TREE_VERTEX_HEAD`, `SEASON_SINGLE_TREE`, `SEASON_WOODS_TREE`: a tree's
  colour in the vertex stage.
- `SEASON_FAR_TREE`, `SEASON_FAR_TREE_HEAD`, `SEASON_FAR_TREE_SNOW`: the same for
  the far woods' own shader.
- `SEASON_LEAF_ATTRIBUTE`: the vertex attribute that marks leaf trees.
- `SEASON_PERIOD_M`: the noise repeats after 4,096 m.

## Invariants and assumptions

- **No texture,** only noise from arithmetic: the ground and the walls have few
  texture units left.
- **Every tree has one number, the same at every visit:** a single tree's from its
  seeded turn, a tree of the woods from its packed seed. It decides the week it
  turns in, its colour and whether it flowers.
- **No bare twigs:** in winter leaf trees keep full crowns in a quiet olive, and
  under snow they are round white caps.
- The leaf colour is worked out per vertex, so it costs nothing per pixel.
- Snow is mixed in at `emissivemap_fragment`: after the colour, its textures and
  the land-use tint, and after the normal, which tells a roof from a wall.
- Grass is told by its colour (green), water by blue: the ground is one surface.
- Frost is the one thing after the light: it reads back how much sun fell on the
  surface, so it stays in the shadows without a second look at the shadow map.
- With all uniforms 0 every block adds nothing.

## Example

See `season-look.ts`.

## Tests

`season-look.test.ts` puts every text into three's shaders and the woods'.
