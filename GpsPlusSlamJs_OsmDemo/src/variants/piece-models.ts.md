# `piece-models.ts`

**Purpose:** the models behind `pieces.ts`, from boxes and prisms.

**Public API:** `pieceModel(name)` gives the mesh, the colour of its unpainted
faces and whether it shines by itself; `symbol:<kind>` gives a marker's symbol
alone. Undefined for an unknown name or a kind without a symbol.
`PIECE_MODELS` lists the names.

**Invariants:** the base is at 0, the front looks north, each stays under 300
triangles. The six figures exist in stone and bronze and, as `<name>-plain`,
without colours, for a look in one colour. `panel` and `light` are unit boxes
whose back is at the origin, so they can be hung on a wall.

**Tests:** `statues.test.ts` (the size of every model).
