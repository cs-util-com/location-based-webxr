// The still picture is there from the start; the scene takes its place as soon
// as it can draw.
import { startScene } from "./scene";

const page = document.documentElement;
try {
  // The class comes first: a hidden handle has no size to place it by.
  page.classList.add("ready");
  startScene();
} catch (error) {
  page.classList.remove("ready");
  // eslint-disable-next-line no-console -- says why the page shows a still
  console.warn("The scene cannot run, the page shows a still:", error);
}
