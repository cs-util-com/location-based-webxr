# outside-repo-paths.js

## Purpose

The line scanner behind the repo-config guard `outside-repo-paths.test.js`: it fails when any line of the tree spells out a path a reader of this repository cannot open, because it leads into another repository or onto one developer's machine. Comments, sidecars, test titles and docs here were written next to a private repository and pointed into it; without a guard, every new comment copies its neighbour.

## What it checks

Every readable text file of the tree, tracked or untracked but not ignored, so a new file is checked before it is staged. Each line is matched for five kinds, each named at most once per line:

- **outside folder** - a folder name with the package prefix (`GpsPlusSlamJs_` and a name) that is not one of this repository's root folders. The allowed names come from the tree itself (`packageFolders`), so a new package needs no edit here.
- **private repository** - the private repository's checkout as a folder: reached as a sibling with `../`, under the workspace root of a developer machine, or on GitHub under the organisation's name. The same name followed by a slash is also the apps' own OPFS folder and lock prefix, so the bare name is not a hit, unless one of the checkout's recordings folders (`TestDataJs` and its siblings) follows it: that is a path into the private repository too.
- **library folder** - the core library's own folder followed by a slash: the folder lives in the private repository. The library's name alone, its npm name and a package-scoped name are fine.
- **machine path** - the workspace root on a developer machine (a drive letter, then the workspace folder). The machine-wide gate slot folder under that root is a convention every gate script shares, so it is not a hit. A path elsewhere on a drive, such as a user folder in an example, is not checked.
- **climbs out of the repository** - a Markdown link target whose `../` steps outnumber the folders above the file. Only link targets, because only there is the base certain (the file's own folder); a relative path in prose may be meant from a package root.

## Exemptions

Each entry of `EXEMPT` carries its reason, and a new entry needs the same kind of reason:

- **Recorded tool output** (`__test-fixtures__/`, `perf-baselines/`), all kinds: captured reporter and benchmark output, kept as the tool wrote it. Its paths are data, not places a reader is sent to.
- **The sibling-checkout tooling** (`.pnpmfile.cjs`, `.githooks/pre-commit`), private repository, plus outside folder for `.pnpmfile.cjs`: the opt-in link to a sibling checkout of the core library is what these two files are for, so they name the checkout the library's folder sits in. `.pnpmfile.cjs` keeps one pointer at an outside document on top of that, because the lockfile records the file's checksum and an edit to it changes the lockfile too.
- **The peer-folder test** (`tests/repo-config/ci-affected.test.js`), outside folder only: made-up package names as input to the matcher under test.
- **Named fixture tests**, each for its own kind only: the dev-server, page-diagnostics, machine-slot and wait-gate tests (machine path: served URLs and working folders as input to the code under test), the opt-in tests that read recordings from the sibling checkout's recordings folders, each named (private repository: the folder the test resolves) and `internal-references.test.js` (private repository: a pull-request link as input to its pattern). The exemption is per file, so a test's prose is checked like any other comment; a new fixture file is named here, never a whole file type.

Also skipped: binary files by extension, the lockfile, files over 2 MiB, files holding a NUL byte, and anything that is not a file: git lists an untracked nested repository (an agent worktree, a scratch clone) as its folder, and that folder is not read.

Untracked files that are not ignored are read too, so a personal note left in the checkout with such a path turns the guard red for anyone who gates in that checkout, not only for its author: delete it, or keep it under an ignored name.

## How to fix a hit

Keep the fact the line states, in plain words. A line that only pointed at an outside document goes; do not name the document. Never copy outside content in, except a single fact the line needs. A path inside this repository is written from the file's own folder, or from the repository root in a command.

## The search, re-runnable

The guard is the search: `pnpm run test:repo-config tests/repo-config/outside-repo-paths.test.js` lists every hit as `<file>:<line>  <kinds>`, one per line.

## Public API

- `isExempt(file, kind)` - true when the file is not read for that kind.
- `packageFolders(files)` - the root folders with the package prefix, from a repo-relative file list.
- `outsideFolderNames(text, packages)` - the prefixed folder names in a text that are not packages here, one per occurrence: the outside-folder matcher, shared with the setup-file pointer count.
- `outsidePathKinds(text, file, packages)` - the kinds one line carries, each at most once, in a fixed order.
- `listFiles(root)` - tracked plus untracked, not-ignored files, repo-relative.
- `scanTree(files, root, read?)` - every hit as `{ file, line, kinds }`.
- `formatHits(hits)` - the failure message.

## Tests

`outside-repo-paths.test.js`: one hit per kind in the shapes the tree held; the near misses that must stay out (this repository's own packages, the library and npm names, the OPFS folder, a lock prefix, the gate slot, a path in a user folder, a link inside the package, a relative path in prose); a climbing link checked against the file's depth; each kind once per line; the exemptions; the package list; a planted line in an untracked file of a throwaway repository, found and formatted while an ignored file is not read; an untracked nested repository skipped without a crash; the setup file holding exactly one outside-folder pointer, so its exemption covers no second one; and the whole tree, which must have no hit.
