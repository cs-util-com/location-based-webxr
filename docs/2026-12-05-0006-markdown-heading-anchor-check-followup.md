# Markdown heading anchors are checked in one place only

- What happens today: one anchor is guarded. `tests/repo-config/agent-rules.test.js`
  keeps `AGENTS.md#the-commit-gate` alive by asserting its explicit
  `<a id="the-commit-gate"></a>`. Every other heading link in the tracked
  Markdown has no check: 13 in-page links (`](#...)`, among them
  `CONTRIBUTING.md`'s `[Running Tests](#running-tests)`) and 4 cross-file
  links (`](other.md#...)`, among them `CLA.md#8-corporate-contributors`).
  Two of those 4 point outside this repository, into a docs folder it does
  not track. No link checker runs in the root cascade.
- Why it matters: renaming a heading leaves a dead link and CI stays green.
  An in-page link a few lines from its heading is likely to be seen by whoever
  renames it; a cross-file link is not.

## Option (not built)

- A repo-config test that reads the tracked `*.md` files (outside
  `node_modules`), collects every `](#slug)` and `](path.md#slug)` target, and
  fails when the target file has no heading whose GitHub slug is `slug` and no
  explicit `<a id="slug">`.
  - Cost: a slug function matching GitHub's (lower case, punctuation dropped,
    spaces to hyphens, `-1` suffixes for repeated headings) and a test file of
    about 60 lines.
  - Risk: a slug rule that differs from GitHub's in an edge case gives a false
    red; the test should state the rule it implements and pin it with examples.
  - First decision: the two links whose target resolves outside this
    repository would fail on the first run. The test needs a rule for them
    (skip a target outside the repository, and say so), which leaves it
    covering the 13 in-page and 2 cross-file links; the two outside links
    stay unguarded either way.
