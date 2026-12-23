# Process labels left in the framework package

- **Status:** open. `src/composition/`, `core/`, `geo/`, `licensing/`,
  `osm-bridge/`, `sensors/`, `state/`, `types/` and `utils/` are clean, as is
  `src/ar/`; `tests/repo-config/process-labels.test.js` holds each at zero.
- **What is left,** counted with that guard's review, pull request, finding and
  milestone shapes:
  - `src/storage/`: about 170 labels in 60 files;
  - `src/visualization/`: about 40 labels in 24 files, `atmosphere/` included;
  - `src/test-utils/`: about 25 labels in 11 files;
  - outside `src/`: one file each in `config/` and `scripts/`, and 4 docs.
- **How:** add the folder to `CLEANED`, see the guard red, then put the reason
  in place of each label, or cut the label where the sentence reads complete
  without it. Prove that only comments and test titles changed: build `dist`
  before and after and compare both with the comments stripped.
- **What the guard cannot see,** and a pass over a folder clears by hand: a
  bare code ("H1", "W2"), a numbered note or issue, and an unnamed plan ("the
  plan's default"). About 10 files of the folders cleaned above still say "the
  plan"; none of those plans is in this repository.
- **Two more labels in packages the guard already covers,** in shapes it does
  not match: "Note" with a number in the QR tracking demo's `src/`, and an item
  code of two digits in the minimal example's `status-panel.test.ts`.
- **A stale claim beside it:** `state/replay-engine.ts` (file header), its
  sidecar and its test say a depth sample's `timestamp` is `performance.now()`
  time. `ar/depth-sampler.ts` stamps epoch ms, as the doc of
  `extractActionTimestamp` says. The `null` it returns stays right, because the
  stream is replayed in recorded order; the reason given for it is wrong.
- **Why it matters:** the "Writing" rule of `AGENTS.md`; a reader can follow
  none of these labels.
