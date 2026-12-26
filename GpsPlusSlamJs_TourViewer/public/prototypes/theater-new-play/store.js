// The state of the page: the play, and where a person is in it. One reducer
// holds every rule; the page only draws what is in here.
import * as P from "./play.js";

export const STARTS = Object.freeze({
  nothing: { name: "From nothing", make: P.emptyPlay },
  handed: { name: "Handed over", make: P.handedOver },
  spoken: { name: "Spoken once", make: P.spokenOnce },
});

const HOME = Object.freeze([{ view: "home" }]);

/** `stack` is the way here: the last one is on top, and "back" takes it away.
 *  `writing` is the text as a field instead of as lines; null leaves it to
 *  whether there is any. `typing` is the line that is just being written: it
 *  is not called wrong before it is done. `says` is what just happened, with the play from
 *  before it when that can be undone. */
export const firstState = (dir = "cast", start = "nothing") => ({
  dir,
  start,
  play: STARTS[start].make(),
  stack: HOME,
  selected: null,
  writing: null,
  typing: null,
  about: "",
  says: null,
});

export const topOf = (state) => state.stack.at(-1);
export const isWriting = (state) => state.writing ?? state.play.rows.length === 0;

/** A figure that was opened and got neither name nor picture was not meant. */
function withoutNobody(play) {
  const isNobody = (f) => !f.name && !f.pic && P.linesOf(play, f.id).length === 0;
  return play.figures.some(isNobody) ? { ...play, figures: play.figures.filter((f) => !isNobody(f)) } : play;
}

export function reduce(state, action) {
  switch (action.type) {
    case "dir":
      return { ...state, dir: action.dir, stack: HOME, writing: null, says: null, play: withoutNobody(state.play) };
    case "start":
      return firstState(state.dir, action.start);
    case "open":
      return { ...state, stack: [...state.stack, action.view], says: null };
    case "back": {
      const depth = Math.max(1, action.depth ?? state.stack.length - 1);
      if (depth >= state.stack.length) return state;
      const stack = state.stack.slice(0, depth);
      const hasFigure = stack.some((s) => s.view === "figure");
      return { ...state, stack, play: hasFigure ? state.play : withoutNobody(state.play) };
    }
    // Something else about what is on top: a tab, the next line.
    case "turn":
      return { ...state, stack: [...state.stack.slice(0, -1), { ...topOf(state), ...action.to }] };
    case "newFigure": {
      const play = P.addFigure(state.play);
      const { id } = play.figures.at(-1);
      return { ...state, play, selected: id, stack: [...state.stack, { view: "figure", id, tab: "picture" }], says: null };
    }
    case "select":
      return { ...state, selected: action.id };
    case "writing":
      return { ...state, writing: action.is };
    case "typing":
      return action.line === state.typing ? state : { ...state, typing: action.line, writing: true };
    case "about":
      return { ...state, about: action.text };
    case "say":
      return { ...state, says: { text: action.text, isBad: Boolean(action.isBad) } };
    // `run` changes the play. With `says` it is told, and can be undone.
    case "play": {
      const play = action.run(state.play);
      if (play === state.play) return state;
      // An undo from before this change would take this one away as well.
      const untold = state.says?.before ? null : state.says;
      return { ...state, play, says: action.says ? { text: action.says, before: state.play } : untold };
    }
    case "undo":
      return state.says?.before ? { ...state, play: state.says.before, says: null } : state;
    case "hush":
      return { ...state, says: null };
    default:
      throw new Error(`unknown action ${action.type}`);
  }
}

export function createStore(state) {
  const listeners = new Set();
  return {
    getState: () => state,
    dispatch(action) {
      const next = reduce(state, action);
      if (next === state) return;
      state = next;
      for (const l of listeners) l();
    },
    subscribe: (l) => listeners.add(l),
  };
}
