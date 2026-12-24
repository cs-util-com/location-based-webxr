# No guard matches a bare step label - followup

Filed, not built. A comment such as "the near plane (B2a)" or "since E7"
names the step that wrote it. A reader has no list to look the label up in, so
the sentence should state the reason instead (`AGENTS.md`, "Writing").

`tests/repo-config/process-labels.test.js` finds such a tag only before the
word "review". `tests/repo-config/no-decision-codes.test.js` finds only the
long dashed codes. A bare tag passes both.

## A pattern that could work

A label is one or two capital letters, one to three digits and an optional
lower-case letter: `[A-Z]{1,2}\d{1,3}[a-z]?`. On its own that also matches
ordinary words, so a guard needs one of these contexts:

- alone in parentheses, or in a list of such tags: `(B2a)`, `(B2a, E7)`;
- at the end of a parenthesis after a comma or a semicolon: `(on, E7)`;
- before a colon at the start of a comment or a sentence: `B2a: the near
plane`;
- next to "step", "phase", "stage", "milestone", "since", "before", "until"
  or a possessive: `before E7`, `B2a's replan`.

The first three contexts held most of the labels in the Osm and Globe packages
and few other names. The last one is weaker: it needs the list below.

## What must be let through

Each of these stands in the two packages in its ordinary sense:

- `H3` (the grid library), `D65` (the white point), `R8` and `R2` (a texture
  format, a storage service), `S3`, `F2` (a key), `L2` (an integral);
- `C1` and `C2` in the mathematical sense ("C2 at its end");
- `O1`, `O2`, `O3`, `V0` and `V2`: folder names under
  `GpsPlusSlamJs_DesignSystem/labs/city-look/`;
- `A1` to `E3` in the Osm symbol files: gallery letter and variant number,
  explained in their sidecars;
- `S0`, `T0`, `B0` and similar: variables in a formula or in code.

So the guard needs a list of allowed names per folder, and should read
comments, Markdown and test titles, not code. Like its siblings it should hold
cleaned folders at zero, one folder at a time.
