// The strip's data without a page: takes with undo and redo, which takes a
// new one replaces, and where the play head may go. Seconds.

const endOf = (take) => take.startS + take.lengthS;

/** The takes that keeping `take` removes: the same character's where they
 *  overlap, and the one it was recorded again for (`againId`). */
export function replacedBy(takes, take, againId = null) {
  return takes.filter(
    (o) => o.id === againId || (o.character === take.character && o.startS < endOf(take) && take.startS < endOf(o)),
  );
}

/** The first moment from `t` on at which `character` has no take. */
export function freeFrom(takes, character, t) {
  const taken = takes.find((o) => o.character === character && o.startS <= t && t < endOf(o));
  return taken ? freeFrom(takes, character, endOf(taken)) : t;
}

/** `t`, or the start of the scene or an end of a take within `reachS`. */
export function snap(takes, t, reachS) {
  const marks = [0, ...takes.flatMap((take) => [take.startS, endOf(take)])];
  const nearest = marks.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a));
  return Math.abs(nearest - t) <= reachS ? nearest : Math.max(0, t);
}

/** How many seconds the strip shows when `lastS` must be on it. */
export function scaleFor(lastS) {
  return Math.max(20, Math.ceil((lastS + 4) / 10) * 10);
}

/** The takes kept so far. Every change can be undone and done again. */
export function createHistory(start = []) {
  const past = [];
  const future = [];
  const change = (next, label) => {
    past.push({ takes: history.takes, label });
    future.length = 0;
    history.takes = next;
  };
  const step = (from, to) => {
    const { takes, label } = from.pop();
    to.push({ takes: history.takes, label });
    history.takes = takes;
    return label;
  };
  const history = {
    takes: start,
    keep(take, againId, label) {
      const gone = replacedBy(history.takes, take, againId);
      change([...history.takes.filter((o) => !gone.includes(o)), take], label);
    },
    remove(id, label) {
      change(
        history.takes.filter((o) => o.id !== id),
        label,
      );
    },
    /** What `undo` or `redo` would act on, as a label, or null. */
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
