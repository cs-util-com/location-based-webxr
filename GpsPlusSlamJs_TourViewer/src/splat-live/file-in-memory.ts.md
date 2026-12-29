# file-in-memory.ts

## Purpose

Makes a chosen recording quick to read on a phone.

## Public API

- `inMemory(file, largest?) -> Promise<Blob>` - a copy in memory with the same bytes, name,
  type and time; `file` itself when it is over 200 MB or cannot be read. Never rejects.

Example: `const recording = await inMemory(input.files[0]);`

## Invariants & assumptions

- Seen on an Android phone (Chrome): a recording of 9 MB in 785 files took 86 s to read,
  and its 200 photos another 27 s, where a laptop takes a second or two. A zip's file
  takes two or more reads, so each read cost about 70 ms.
- That the wait is per read, and that one read of the whole file avoids it, is concluded
  from those times and not measured. The run's log says how long taking it in took.
- The name and the time stay, because later runs are recognised by the file.

## Tests

`file-in-memory.test.ts`; that a run reads only the copy: `live-run.test.ts`.
