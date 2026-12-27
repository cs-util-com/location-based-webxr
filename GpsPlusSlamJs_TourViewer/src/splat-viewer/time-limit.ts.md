# time-limit.ts

## Purpose

A limit for work that may never end and says nothing then.

## Public API

- `within(work, limitMs, isHidden?, signal?) -> Promise<T | "late">` - what `work`
  gives, or `"late"`. Rejects as `work` does. `isHidden` is the document's own
  visibility if absent. `signal` ends the waiting at once with `"late"`, so that
  a page that is gone counts no time.

## Invariants & assumptions

- Counted in ticks of half a second while the page is seen. A hidden page is
  slowed down and draws no frame, and a computer that slept has not waited.
- Nothing stays on `signal` once the work has settled, so one signal can serve
  every load of a page.
- The work is not stopped: nothing can stop a load of the renderer's.

## Example

```ts
const load = await within(layer.add(1, stretch), 60_000);
if (load === "late") say("The picture does not come");
```

## Tests

`time-limit.test.ts`; that a stopped page counts no time any more in
`stretch-loader.test.ts`.
