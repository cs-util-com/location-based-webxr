// The scenes on the phone and what can be done with them, for both pages.
// Everything lives in memory; a wait is a timer.
import { FILES, NOW, STATES } from "./data.js";
import { copyOf, copyWords } from "./words.js";

const WAIT_S = { file: 3, save: 1.2, look: 0.8 };

const isEmpty = (scene) => scene.takes.length === 0 && !scene.name;
/** Where a scene stands among the others. */
const since = (scene) => scene.openedAt ?? scene.at;

export const openOf = (s) => s.scenes.find((scene) => scene.id === s.openId) ?? null;
/** The scenes beside the open one, newest first; it returns to its place. */
export const othersOf = (s) =>
  s.scenes
    .filter((scene) => scene.id !== s.openId)
    .reverse()
    .sort((a, b) => since(b).localeCompare(since(a)));
/** Whether "New scene" would change anything. */
export const canBegin = (s) => s.openId === null || !isEmpty(openOf(s));

/** `name`: one of `STATES`. The page draws `shelf.state` after every change. */
export function createShelf(name = "first") {
  const shelf = {};
  const listeners = [];
  let timer = 0;
  let made = 0;

  function set(change) {
    shelf.state = { ...shelf.state, ...change };
    for (const run of listeners) run(shelf.state);
  }
  const later = (seconds, run) => {
    clearTimeout(timer);
    timer = setTimeout(run, seconds * 1000);
  };
  const changed = (id, more) => shelf.state.scenes.map((one) => (one.id === id ? { ...one, ...more } : one));

  /** The scenes with the name that is being written: whatever else is tapped
   *  keeps it. */
  function named() {
    const { draft, openId, scenes } = shelf.state;
    return draft === null ? scenes : changed(openId, { name: draft.trim().replace(/\s+/g, " ") });
  }
  /** What is left when the open scene makes room: an empty one goes. */
  const kept = () => named().filter((scene) => scene.id !== shelf.state.openId || !isEmpty(scene));
  const QUIET = { draft: null, notice: null, sheet: null };

  function arrive({ scene, refusal }) {
    if (refusal) return set({ file: null, notice: { isBad: true, text: refusal } });
    const { id, ...content } = scene;
    const own = { ...content, id: `${id}-${++made}`, from: id, openedAt: NOW, savedAt: undefined };
    const scenes = [...kept(), own];
    const n = copyOf(scenes, own);
    const text = `You had this scene already. This is a ${copyWords(n)}.`;
    set({ scenes, file: null, openId: own.id, notice: n > 1 ? { isBad: false, text } : null });
  }

  Object.assign(shelf, {
    subscribe: (run) => void listeners.push(run),

    /** Goes to one of `STATES`. */
    load(to) {
      clearTimeout(timer);
      const { scenes, file, seconds, sheet = null, isWarned = false } = STATES[to];
      // Oldest first, so that of two copies the first comes first.
      const own = [...scenes].reverse();
      set({ name: to, scenes: own, openId: scenes[0]?.id ?? null, file: null, saving: false, looking: false });
      set({ ...QUIET, sheet, isWarned, said: "" });
      if (file) shelf.openFile(file, seconds);
    },

    open: (id) => set({ scenes: kept(), ...QUIET, openId: id }),
    begin() {
      if (!canBegin(shelf.state)) return set({ sheet: null });
      const id = `new-${++made}`;
      set({ scenes: [...kept(), { id, at: NOW, name: "", takes: [] }], ...QUIET, openId: id });
    },
    /** Looks again whether the other tab has let go: the second time it has. */
    tryAgain() {
      const { openId, notice } = shelf.state;
      set({ looking: true, notice: null });
      later(WAIT_S.look, () => {
        if (notice) return set({ looking: false, scenes: changed(openId, { isElsewhere: false }) });
        set({ looking: false, notice: { isBad: true, text: "It is still open in the other tab." } });
      });
    },
    startAr: () => set({ said: "AR starts here." }),

    startNaming: () => set({ draft: openOf(shelf.state).name }),
    /** Not drawn anew: the field shows it already. */
    write: (text) => void (shelf.state.draft = text),
    keepName: () => set({ scenes: named(), draft: null }),
    dropName: () => set({ draft: null }),

    /** Without `file`, a tap: there the phone's own list of files comes up. */
    openFile(file, seconds = WAIT_S.file) {
      const said = file ? "" : "The phone asks for the file here.";
      set({ scenes: named(), ...QUIET, file: { seconds }, said });
      later(seconds, () => arrive(FILES[file ?? "sent"]));
    },
    callOff() {
      clearTimeout(timer);
      set({ file: null });
    },

    show: (sheet) => set({ scenes: named(), draft: null, sheet }),
    dismiss: () => set({ notice: null }),
    settle: () => set({ isWarned: false }),
    save() {
      const { openId } = shelf.state;
      set({ scenes: named(), draft: null, saving: true });
      later(WAIT_S.save, () => set({ saving: false, isWarned: false, scenes: changed(openId, { savedAt: NOW }) }));
    },
    remove() {
      const { scenes, openId } = shelf.state;
      set({ ...QUIET, scenes: scenes.filter((scene) => scene.id !== openId), openId: null, isWarned: false });
    },
  });
  shelf.load(name);
  return shelf;
}
