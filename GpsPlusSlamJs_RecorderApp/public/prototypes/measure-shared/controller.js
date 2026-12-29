// The rules of measuring, once for every page: when a point finishes, what
// choosing a point offers, what a move of the tracking does. A page calls
// these and shows `view()`, `question()` and the messages in its own way.
import {
  addRay,
  cancelRetake,
  clearOpenRays,
  closeArea,
  deletePoint,
  dropOpenPoint,
  emptyDocument,
  finishLine,
  finishPoint,
  reopen,
  retakePoint,
  undo,
  viewOf,
} from './model.js';
import { SETTINGS } from './settings.js';

/**
 * @param onChange called after every change, also of the question
 * @param onMessage called with a name and data; the names are in NOTES.md
 * @param log from `createLog`, optional
 */
export function createMeasuring({
  settings = SETTINGS,
  onChange = () => {},
  onMessage = () => {},
  log = null,
} = {}) {
  let state = emptyDocument(settings);
  let question = null;

  const tell = (name, data = {}) => {
    log?.addEvent(name, data);
    onMessage(name, data);
  };
  /** Takes over a changed state. Gives false when the step did nothing. */
  const move = (next) => {
    const isNew = next !== state;
    const hadQuestion = question !== null;
    state = next;
    question = null;
    if (isNew || hadQuestion) onChange();
    return isNew;
  };
  const accept = () => {
    const { open } = viewOf(state);
    if (!move(finishPoint(state))) return false;
    tell('point-finished', {
      pointId: open.pointId,
      isRetake: open.isRetake,
      acceptedAs: open.quality.state,
    });
    return true;
  };

  return {
    state: () => state,
    view: () => viewOf(state),
    /** `{ pointId, measurementId, options, closeProblem }` or null. */
    question: () => question,

    /** Adds a ray of `stage.fireRay()`. Gives the quality it led to, or null. */
    fire(ray) {
      if (!ray) return null;
      const before = state.open?.rays.length ?? 0;
      if (!move(addRay(state, ray))) {
        tell('no-more-rays');
        return null;
      }
      const { pointId, rays, quality } = viewOf(state).open;
      log?.addRay(ray, pointId, quality);
      if (rays.length <= before) tell('rays-dropped', { pointId });
      if (quality.isComplete) accept();
      return quality;
    },
    /** Accepts the point from three rays on, a weak one too. */
    accept,
    /** Ends the line. The next ray starts the next measurement. */
    finishLine: () => move(finishLine(state)),

    /** An existing point was chosen: asks what to do with it. */
    choose(pointId) {
      const { measurements, active, whyNotClose } = viewOf(state);
      const holder = measurements.find((m) =>
        m.points.some((p) => p.id === pointId)
      );
      if (!holder) return null;
      const isFirst = holder === active && holder.points[0].id === pointId;
      question = {
        pointId,
        measurementId: holder.id,
        options: [
          ...(isFirst && !whyNotClose ? ['close'] : []),
          'retake',
          'delete',
        ],
        /** Only for the first point: why closing is not offered. */
        closeProblem: isFirst ? whyNotClose : null,
      };
      onChange();
      return question;
    },
    /** One of the question's options, or null for "never mind". */
    answer(option) {
      if (!question || (option && !question.options.includes(option))) {
        return false;
      }
      const { pointId } = question;
      const isDone = move(
        {
          close: closeArea,
          retake: (s) => retakePoint(s, pointId),
          delete: (s) => deletePoint(s, pointId),
        }[option]?.(state) ?? state
      );
      if (isDone) log?.addEvent(option, { pointId });
      return isDone;
    },

    cancelRetake: () => move(cancelRetake(state)),
    reopen: (measurementId) => move(reopen(state, measurementId)),
    undo: () => move(undo(state)),
    /** Leaving the measuring: an open point goes, the line stays. */
    leave: () => move(dropOpenPoint(state)),
    /** Forgets everything, also what undo could bring back. */
    clear: () => move({ ...emptyDocument(settings), nextId: state.nextId }),
    /** Call this on the stage's `frameMoved`. */
    frameMoved(data = {}) {
      const pointId = state.open?.pointId;
      log?.addEvent('frame-moved', data);
      if (move(clearOpenRays(state))) tell('rays-dropped', { pointId });
    },
  };
}
