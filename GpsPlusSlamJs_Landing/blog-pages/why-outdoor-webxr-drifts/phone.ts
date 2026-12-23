// What stands on the drawn phone: its state in a few words, one button, and
// the brackets around the printed code.

const ICONS = {
  slip: "M3 12h3l2-7 4 14 4-11 2 4h3",
  again: "M4 12a8 8 0 1 1 2.600 5.900M4 19v-5h5",
  walk: "M8 5v7l-1 2M8 5c-2 0-3 2-3 4s1 3 1 5 3 1 3-1 1-3 1-5-1-3-2-3zM7 17v1M16 8c-1 0-2 1-2 3s1 3 1 5 3 2 3 0 1-3 1-5-1-3-3-3zM16 20v1",
  away: "M3 12s3.500-6 9-6 9 6 9 6-3.500 6-9 6-9-6-9-6M4 4l16 16",
  code: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M9 9h2v2H9zM14 14h1v1h-1zM14 9h1M9 14h1",
} as const;

/** The colour of a cause; none for "all is well". */
type Tone = "slip" | "fit" | "";

export interface PhoneScreen {
  /** The outline of the phone, moved by the stage. */
  readonly frame: HTMLElement;
  readonly button: HTMLButtonElement;
  /** Shows a state, and tells it to screen readers unless `aloud` is false. */
  say(words: string, tone?: Tone, aloud?: boolean): void;
  /**
   * Shows the button.
   *
   * @param options.hold it works while it is held down, not on a click
   */
  offer(
    icon: keyof typeof ICONS,
    words: string,
    options?: { tone?: Tone; hold?: boolean },
  ): void;
  /** Takes the button away. */
  offerNothing(): void;
  /** The button is one to be held down. */
  isHold(): boolean;
  /** The button pulses a few times, from the start; false stops it. */
  invite(isOn: boolean): void;
  /** The brackets are closed around the code. */
  lock(locked: boolean): void;
  /** Places the brackets, in pixels of the phone; null hides them. */
  frameCode(
    at: { x: number; y: number; scale: number; opacity: number } | null,
  ): void;
}

/**
 * @param find returns an element of `page.html` by its id
 */
export function createPhoneScreen(
  find: <T extends Element>(id: string) => T,
): PhoneScreen {
  const frame = find<HTMLElement>("phone");
  const pill = find<HTMLElement>("pill");
  const live = find<HTMLElement>("live");
  const button = find<HTMLButtonElement>("act");
  const icon = find<SVGPathElement>("icon");
  const brackets = find<HTMLElement>("brackets");
  const setText = (parent: Element, words: string) => {
    const text = parent.lastElementChild;
    if (text && text.textContent !== words) {
      text.textContent = words;
    }
  };
  return {
    frame,
    button,
    say(words, tone = "", aloud = true) {
      setText(pill, words);
      pill.dataset["tone"] = tone;
      if (aloud) {
        live.textContent = words;
      }
    },
    offer(name, words, { tone = "fit", hold = false } = {}) {
      button.hidden = false;
      icon.setAttribute("d", ICONS[name]);
      setText(button, words);
      button.dataset["tone"] = tone;
      button.toggleAttribute("data-hold", hold);
    },
    offerNothing() {
      button.hidden = true;
      button.removeAttribute("data-hold");
    },
    isHold: () => button.hasAttribute("data-hold"),
    invite(isOn) {
      button.classList.remove("invite");
      if (isOn) {
        void button.offsetWidth; // Without this the pulse would not start anew.
        button.classList.add("invite");
      }
    },
    lock: (locked) => {
      brackets.classList.toggle("lock", locked);
    },
    frameCode(at) {
      brackets.style.opacity = String(at?.opacity ?? 0);
      if (at) {
        brackets.style.transform = `translate(${at.x}px,${at.y}px) scale(${at.scale})`;
      }
    },
  };
}
