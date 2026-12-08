# outside-repo-paths.js

## Purpose

The line scanner behind the repo-config guard `outside-repo-paths.test.js`: it fails when any line of the tree spells out a path a reader of this repository cannot open, because it leads into another repository or onto one developer's machine. Comments, sidecars, test titles and docs here were written next to a private repository and pointed into it; without a guard, every new comment copies its neighbour.

## What it checks

Every readable text file of the tree, tracked or untracked but not ignored, so a new file is checked before it is staged. Each line is matched for six kinds, each named at most once per line:

- **outside folder** - a folder name with the package prefix (`GpsPlusSlamJs_` and a name) that is not one of this repository's root folders. The allowed names come from the tree itself (`packageFolders`), so a new package needs no edit here.
- **private repository** - the private repository's checkout as a folder: reached as a sibling with `../` or from the home folder with `~/`, under the workspace root of a developer machine, or on GitHub under the organisation's name. The same name followed by a slash is also the apps' own OPFS folder and lock prefix, so the bare name is not a hit, unless one of the checkout's recordings folders (`TestDataJs` and its siblings) follows it: that is a path into the private repository too. The C# sibling checkout (the same name with a `-cs` suffix) is a hit however it is written, bare name included: no file here has a reason to name it. The npm name (a `-js` suffix) is not a hit.
- **library folder** - the core library's own folder followed by a slash: the folder lives in the private repository. The library's name alone, its npm name and a package-scoped name are fine.
- **machine path** - the workspace root on a developer machine, in each spelling a shell uses: a drive letter then the workspace folder, the Git Bash form (a slash, the drive letter, a slash, the folder), the WSL form (the same under `/mnt`) and the home-folder form (`~/` then the folder). The Git Bash form counts only where no word, slash, dot or colon stands before it, so a URL path or a relative folder that happens to hold a one-letter segment is not a hit. The machine-wide gate slot folder under that root is a convention every gate script shares, so it is not a hit. A path elsewhere on a drive, such as a user folder in an example, is not checked.
- **climbs out of the repository** - a link target whose `../` steps outnumber the folders above the file: an inline Markdown link, a reference-style link definition (a line `[label]: ../...`, the target in angle brackets or not) and an HTML `href` attribute. Only link targets, because only there is the base certain (the file's own folder); a relative path in prose, or in another attribute, may be meant from a package root.
- **doc not in the tree** - a dated doc file name (`YYYY-MM-DD-HHMM-<topic>-<type>.md`) that no file of the tree carries, in any folder: such a name points at a doc the reader cannot open. A dated name of a doc in this repository passes wherever it moved. Only the full file name is checked: the bare dated stem (`YYYY-MM-DD-HHMM` with no topic, often followed by a section mark) still stands in many files and is deliberately out of this kind until those are swept, so a green guard does not mean no such pointer is left. A dated name without the time (`YYYY-MM-DD-<topic>.md`) is not checked either: dozens of such names still point outside the tree, and a sweep of them is its own change, so this kind starts with the full form the docs here are named in. The follow-up note in `docs/` on undated and stem doc names covers both gaps. A dated name of another file type (a recording's zip) is not a doc and stays out.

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
- `outsidePathKinds(text, file, packages, names?)` - the kinds one line carries, each at most once, in a fixed order. `names` is the set of file names in the tree; without it every dated doc name is a hit.
- `listFiles(root)` - tracked plus untracked, not-ignored files, repo-relative.
- `scanTree(files, root, read?)` - every hit as `{ file, line, kinds }`.
- `formatHits(hits)` - the failure message.

## Tests

`outside-repo-paths.test.js`: one hit per kind in the shapes the tree held, plus the Git Bash, WSL and home-folder spellings of the machine path, the home-folder and C# sibling forms of the private repository, and dated file names not in the tree; the near misses that must stay out (this repository's own packages, the library and npm names, the OPFS folder, a lock prefix, the gate slot, a path in a user folder, a URL or relative folder holding a one-letter segment, a file next to the workspace folder's name, a link inside the package, a relative path in prose or another attribute, a dated doc that is in the tree, a dated zip and a session time stamp); a climbing link, reference definition and `href` checked against the file's depth; a dated doc in a throwaway repository's tree passing while a missing one is found; each kind once per line; the exemptions; the package list; a planted line in an untracked file of a throwaway repository, found and formatted while an ignored file is not read; an untracked nested repository skipped without a crash; the setup file holding exactly one outside-folder pointer, so its exemption covers no second one; and the whole tree, which must have no hit.
