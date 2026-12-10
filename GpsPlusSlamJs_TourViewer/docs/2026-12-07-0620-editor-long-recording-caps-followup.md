# Editor: long recordings listed at the tour caps: follow-up

The splat trainer now lists a recording's zip under the framework's
`RECORDING_DIRECTORY_LIMITS` (200 000 entries, a 32 MiB directory), as
the replay path does. A recording writes about 29 000 entries an hour at
the Recorder's defaults, so the downloaded-tour default of 20 000
entries refuses one past about 42 minutes. Two editor paths still list
at the defaults.

## The editor's file classifier refuses a long recording

- **Status: open.**
- **What:** `classifyEditorFile` (`src/editor/classify-editor-file.ts`)
  lists a picked file through `withZipBlobDirectory` (`src/zip-blob.ts`)
  without `directoryLimits`, so at the defaults. It recognises a plain
  Recorder recording as a scan, but a recording past 20 000 entries
  throws `ArchiveLimitError("entry-count", 20000)`, which the classifier
  turns into `{ kind: "neither" }` with "The file holds too many files
  to open here (the limit is 20000)."
- **Why it matters:** the editor refuses, with a cap message, a
  recording the Recorder wrote and the replay picker reads: any walk
  past about 42 minutes at the default settings.
- **Why it was not fixed with the trainer:** the classifier does not
  know whether a picked file is a tour or a recording until it has
  listed it. Listing every picked file under the recording caps widens
  the directory caps for tours too; listing twice (defaults, then the
  recording caps on an entry-count refusal) reads the directory twice.
  Which one is a decision.
- **The same exposure:** `zipBlobEntryNames` (`src/zip-blob.ts`) lists
  at the defaults, and the editor lists the newest save's entries with
  it (`src/editor/editor-session.ts`). A save that kept the scan carries
  the recording's entries, so a long kept recording may be refused
  there as well.
- **Tests:** in `classify-editor-file.test.ts`, a recording of more
  than 20 000 entries (empty padding entries, as in
  `splat-trainer/recording-reader.test.ts`) classified as a scan; and a
  directory past the chosen cap still refused with that cap's words.
