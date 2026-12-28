# `statues.ts`

**Purpose:** four ways to show monuments and works of art (`statues=1` to `4`):
one figure for all; a form by kind in stone and bronze; the forms in one stone
colour; the forms with the mapped height and material.

**Public API**

- `statueForm(tags)`: the form, from `statue`, `artwork_type`, `memorial` and
  `memorial:type`, the finer word first; undefined for any other marker. No
  known word gives a sculpture (artwork), a statue (monument) or a stele
  (memorial).
- `statuePieces(look, marker, wall)`: the pieces, or undefined for no monument.
  `wall` is the nearest wall within reach.

**Invariants**

- Flat things are flat in every look: plaques and pictures hang on the wall
  within 6 m, stumbling stones lie in the pavement (30 cm, three times their
  true size). Of the stored memorials about half are stumbling stones.
- A mapped height counts between 0.3 and 80 m; about 3 % have one.
- Only nodes: a monument mapped as an area is drawn as before.

**Tests:** `statues.test.ts`.
