# catalog/standard.js - catalog entries

- Purpose: the physically based default swept: a red dielectric and gold, copper and steel at roughness 0-1 (24 entries). The white and gold rows are `ramp.js`; its gold (0xe6c07a)
  nearly duplicates this gold (0xe6b85c) at the same six roughnesses.
- Public API: one exported array of catalog entries, in the schema that
  `validate.js.md` describes. Pure data: the page builds each material from
  `material.type` and `params`.
- Invariants & assumptions: every entry passes `validateCatalog` (unique
  kebab-case ids, a coloured base colour, labels of at most 28 characters);
  `arSafe` stays "unmeasured" until a cost measurement has a reading.
- Tests: `catalog.test.mjs` validates the whole catalog.
