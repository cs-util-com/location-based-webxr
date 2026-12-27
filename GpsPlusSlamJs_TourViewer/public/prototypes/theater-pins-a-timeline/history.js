// What can be undone: the pins as whole values, with a label for each step
// (anything that tells the page what the step was).

export function createHistory(start) {
  const past = [];
  const future = [];
  const step = (from, to) => {
    const last = from.pop();
    if (!last) return null;
    to.push({ value: history.now, label: last.label });
    history.now = last.value;
    return last.label;
  };
  const history = {
    now: start,
    change(value, label) {
      past.push({ value: history.now, label });
      future.length = 0;
      history.now = value;
    },
    /** The step that `undo` or `redo` would act on, or null. */
    get undoable() {
      return past.at(-1)?.label ?? null;
    },
    get redoable() {
      return future.at(-1)?.label ?? null;
    },
    undo: () => step(past, future),
    redo: () => step(future, past),
  };
  return history;
}
