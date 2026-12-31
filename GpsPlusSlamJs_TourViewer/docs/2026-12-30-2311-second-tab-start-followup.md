# A second tab can start the same scan: what is left open

The live splat page starts by itself with a scan that the recorder handed over
(`src/splat-live/live-scan.ts.md`). Only one tab may store a run: the run keeper takes a lock for
it (`src/splat-live/run-keeper.ts.md`).

- **What can happen:** the lock is taken only when the run is first stored (`putStart`), after the
  page has read the photos and chosen its settings. A second tab opened on the same scan in that time
  finds no run and no lock, so it starts by itself too.
- **What it costs:** two trainers read the same photos and share one graphics card, until one of
  them finds the lock taken. A phone may run out of memory. Found by reading the code, not seen.
- **A way:** take the lock before the photos are read, and give it back when the start fails or is
  refused. The second tab then sees at once that the splat is made in another one.
- **To be checked with it:** a tab that dies while reading must leave no lock behind, and a person
  who opens a file by hand must not be held up by a tab that only looks.
