# sharper-version.ts

## Purpose

What the page's state holds of a stretch's sharper version, and the rules that
read it together with the first version. The first version's fields are not
part of it, so nothing that happens to a sharper version can change them.

## Public API

- `SharperVersion` - `status` (`queued | training | ready | failed`),
  `progress`, `secondsLeft`, `stage`, `metrics`, `judgement`, `trainingS`,
  `why` (a sentence, for `failed`), `lessMemory` (its second try), `choice`
  (`first | sharper | null`, the same for every piece of the walk).
- `VersionResult`, `TwoVersions` - what the rules read of a stretch.
- `askedVersion()` - one that was asked for and has not begun.
- `isFinished(w)` - trained to its end. A run that failed or was cut off by its
  time limit is over too, and left no splat.
- `canSharpen(w)` - finished, none asked for yet, and more steps to be had (`stepGain` over 1). A failed one is offered again only when
  `retryHelps`; one that was stopped is gone and is offered again.
- `canCompare(w)` - both versions are there.
- `sharperSeconds(w)` - `stepsS * stepGain + otherS`; null when the first
  version was not measured. Never a fixed number.
- `keptVersion(w)`, `resultOf(w, version)`, `keptResult(w)` - the first
  version counts until a finished sharper one is kept.
- `sharperRetryHelps(outcome, judgement)` - true after a lost card, too little
  memory or an error that did not say no; false when time ran out or it came
  out poor, because the same would come of it again.
- `whyNoVersion(outcome, judgement)` - null for a finished run that is not
  poor. A run cut off by its time limit gives no version: it had fewer steps
  than it was offered for.

## Tests

`sharper-version.test.ts` (through the slice, the first version compared before
and after each ending) and `trainer-page-slice.property.test.ts`.
