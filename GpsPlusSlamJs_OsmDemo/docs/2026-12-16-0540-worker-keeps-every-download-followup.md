# The worker keeps every downloaded cell: follow-up

**Status:** filed, not acted on. Nobody has measured yet that it hurts.

## What happens

- The worker keeps the parsed data of every cell that was once the cell under
  the user, until the page is closed. The scores of the places passed need it.
- The city draws the seven cells around the user and at most six visited ones,
  and the ring lets go of the neighbours a walk leaves behind. Only the index
  grows without a limit.
- A dense city cell is 10 to 25 MB as a file. A long walk or many clicks on far
  places therefore add up, most of all on a phone.

## How to check

- Open the demo with `perf=1` in a dense city and walk, or click, through 20
  cells, each the neighbour of the last.
- Read the worker's heap after each one, with a garbage collection first: a
  heap snapshot of the worker in the browser's memory panel.
- It matters if the heap still grows by about the same amount per cell after
  the thirteenth, when the number of drawn cells no longer does.

## What to do then

- Let go of the data of cells far from the user, as the city already does with
  its parts, and read them again from the browser's own tile store on return.
- The scores that are kept for such a cell must go with it or stay valid
  without its data.
