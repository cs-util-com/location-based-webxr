# Railway platforms as a low step

- **What:** a platform is drawn only when it also has a `highway` tag, then as a flat
  surface on the ground. A real one is a step of about 0.4 to 0.8 m.
- **How many:** in 22 city centres, above the ground, 459 areas and 213 lines are not
  drawn at all; 201 areas and 309 lines are drawn flat.
- **Why it is more than a mesh:** benches, signs, walkers and the user's own height
  come from the ground under them. On a raised platform all of them would sink into
  it, so the height has to go into the ground the city stands on, as a bridge's deck
  does (`withBridgeDecks`), and not only into a new surface.
- **Lines** need a width first; the drawn flat ones have to change with the rest, or
  one station has both kinds.
- **A first step without that:** the 459 areas as flat surfaces, through
  `buildPedestrianAreas` and its `isArea` option.
