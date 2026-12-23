// The text and the still pictures come first; the rooms are loaded and built
// after them. Whatever goes wrong leaves the stills in place.

import { guardSlidersIn } from "../../src/slider-scroll-guard";

const page = document.documentElement;

function showStills(reason: unknown): void {
  page.classList.remove("ready");
  page.classList.add("flat");
  // eslint-disable-next-line no-console -- says why the page shows stills
  console.warn("The scenes cannot run, the page shows stills:", reason);
}

async function start(): Promise<void> {
  try {
    const { buildRooms } = await import("./rooms");
    await buildRooms(
      () => page.classList.add("ready"),
      () => showStills("the drawing context was lost"),
    );
  } catch (error) {
    showStills(error);
  }
}

guardSlidersIn(document);

const later = (): void => {
  setTimeout(() => void start(), 60);
};
if (document.readyState === "complete") {
  later();
} else {
  addEventListener("load", later);
}
