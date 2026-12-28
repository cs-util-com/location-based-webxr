# A roof with floors in it is drawn flat

- **What:** a building with `roof:levels` or `roof:height` and no `roof:shape` is kept
  as the map describes it (`keepReason` "tagged roof"), and without a shape that is a
  flat lid. But a mapper who counts floors inside the roof says that it is not flat.
- **Where it shows:** 78 of about 190 houses within 250 m of the middle of Vienna's old
  town.
- **How many:** 4 419 buildings with `roof:levels` above 0 and no shape in 22 city
  centres (map data of 2026-12-23), Vienna 1416, Munich 725, Berlin 398, London 343.
- **How sure:** of the buildings that have both tags, 4 414 are pitched and 282 flat
  (94 %). The weakest city is Hamburg with 118 flat of 418. `roof:levels=0` says
  little: 421 pitched, 583 flat.
- **Possible rule:** a building with `roof:levels` above 0 and no shape is asked like an
  untagged one, without the height limit (132 of Vienna's are above 30 m), so the
  mapped roofs nearby still decide.
- **Why it is not done here:** "tags always win" is a stated rule of
  `roofscape-rules.ts`, held by a test that names this very case. Whether a tag about
  floors describes a roof enough to win is a decision, not a fix.
