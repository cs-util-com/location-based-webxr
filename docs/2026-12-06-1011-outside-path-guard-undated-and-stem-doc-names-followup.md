# The outside-path guard misses two spellings of a doc pointer

- What happens today: the guard's "doc not in the tree" kind
  (`tests/repo-config/outside-repo-paths.js`) matches only a full dated
  file name, `YYYY-MM-DD-HHMM-<topic>-<type>.md`. Two other spellings name
  docs a reader of this repository cannot open, and the guard passes them:
  - **Undated names**, `YYYY-MM-DD-<topic>.md` (no time). A count over the
    tracked tree found 36 such names that no file in the tree carries, in 72
    files.
  - **Bare dated stems**, `YYYY-MM-DD-HHMM` with no topic, often followed by
    a section mark (`YYYY-MM-DD-HHMM` beside a section number). A count found 66 distinct
    stems that start no file name in the tree, in 964 files. That count is an
    upper bound: the same shape is also a session or recording time stamp,
    which is data, not a pointer.
- Why it matters: a green guard reads as "no private doc pointer left", and a
  new pointer passes by dropping its topic or its time.

## Option (not built)

- Undated names: widen the file-name pattern to
  `\d{4}-\d{2}-\d{2}(?:-\d{4})?-[A-Za-z][A-Za-z0-9-]*\.md`, with the same
  word and hyphen guards on both sides and the same in-tree check against the
  file names of the tree. The topic must start with a letter, so a time stamp
  followed by `.md` stays out.
  - Sweep: the 72 files, each pointer stated in words or dropped, as for the
    dated names.
- Bare stems: a stem pattern cannot tell a doc pointer from a time stamp on
  its own. Candidates:
  - Match a stem only next to a doc word or a section mark (`plan`, `doc`,
    `followup`, `§`), and count a stem as in the tree when a tree file name
    starts with it.
  - Or sweep the stems first by reading the hits, then guard only the context
    forms the sweep found.
  - Sweep: read the 964 files' hits, split them into pointers and time
    stamps, and fix the pointers by package.
- First decision: whether the stem kind is worth a context rule that can
  miss a pointer, or whether the undated-name pattern alone (cheap, exact) is
  enough for now.
