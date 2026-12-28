# `src/mesh/tunnel-mouths.ts`

## Purpose

The mouths of road and rail tunnels. A tunnel is not drawn, so the street into it
stopped with a round end on bare ground. Every shape here is invented; the map
says only where a tunnel begins.

## Public API

Inside `mesh/` only.

- `buildTunnelMouths(features, { frame, groundHeightM }): TunnelMouth[]` - per
  mouth the key of the tunnel's way, the mesh of its `frame` and the mesh of its
  `dark` part.
- `tunnelEnds(features, frame): TunnelEnd[]` - every end of a road's or track's
  tunnel: where, the direction into it, and half the width of its frame. For what must
  not stand in a mouth ([`barrier-volumes.ts`](barrier-volumes.ts.md)); some of them
  have no mouth.
- `GATE_DEPTH_M` - how far a gate reaches into the hill, 4 m.
- `TUNNEL_DARK_RGB` - the colour of the dark part, the same in every scheme.

No error modes. Without heights there are no mouths, as there are no bridges:
nothing says then which of the two shapes it is.

## Invariants & assumptions

- **A mouth is an end of a `tunnel=yes` way that a road or track on the ground
  shares**, a road with a road and a track with a track. Tunnel to tunnel is no
  mouth; a passage through a building, a culvert, a path and stairs have none.
- **A gate** where the ground rises by more than 2.5 m within 20 m into the
  tunnel, or a house stands 4 m inside: two posts and a beam, 5 m high inside, as
  wide as the way and half a metre more on each side.
- **A ramp** everywhere else: a dark patch of 10 m that lies on the ground, with
  low walls round it. The terrain cannot have a hole, so nothing goes down. Of 11
  cities the share in a slope is from none (Rome, Hong Kong) over a tenth (Paris,
  Bern) to 38 and 44 % (Cologne, Stockholm). At 1.5 and 4 m in place of 2.5 it is
  56 and 29 % in Stockholm.
- A tunnel shorter than 10 m gets none: its two ramps would lie on each other.
- **A mapped wall across a mouth stays,** but for a retaining wall that grows. Of 432
  mouths in eight cities about a dozen have one, mostly in Porto.
- Ways side by side each get their own; their frames run into each other.
- A mouth goes with its tunnel. Where a map cell that draws the tunnel does not
  have the street, the mouth is missing.
- Cost: 16 triangles a gate, 32 a ramp, so under 3,000 in every counted city, in
  the meshes of the roads.

## Examples

```ts
const mouths = buildTunnelMouths(features, { frame, groundHeightM });
```

## Tests

`tunnel-mouths.test.ts`: the gate's size, place and direction at both ends, every
face wound as its normal says, the ramp on flat and rising ground, a passage
under a house, and what gets none. `city.test.ts`: drawn once, and not with a
skipped tunnel.
