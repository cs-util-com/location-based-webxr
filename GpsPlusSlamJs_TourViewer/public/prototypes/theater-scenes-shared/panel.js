// The switch between the states. It is not part of the page and says so; the
// address keeps the state, so that a link leads to it.
import { STATES } from "./data.js";
import { h } from "./parts.js";

const wanted = () => {
  const name = location.hash.slice(1);
  return name in STATES ? name : "four";
};

export function mountPanel(shelf) {
  const groups = Object.groupBy(Object.entries(STATES), ([, state]) => state.group);
  const options = Object.entries(groups).map(([label, states]) =>
    h(
      "optgroup",
      { label },
      states.map(([value, state]) => h("option", { value }, state.label)),
    ),
  );
  const go = () => shelf.load(select.value);
  const select = h("select", { "aria-label": "State of the prototype", change: go }, options);
  const again = h("button", { type: "button", click: go }, "Again");
  const says = h("p", { hidden: true });
  document.body.append(
    h(
      "aside",
      { class: "panel", "aria-label": "Not part of the page" },
      says,
      h("span", {}, "Not part of the page"),
      select,
      again,
    ),
  );

  let timer = 0;
  shelf.subscribe((state) => {
    select.value = state.name;
    history.replaceState(null, "", `#${state.name}`);
    if (!state.said) return;
    says.textContent = `In the real page: ${state.said}`;
    says.hidden = false;
    shelf.state.said = "";
    clearTimeout(timer);
    timer = setTimeout(() => (says.hidden = true), 3000);
  });
  addEventListener("hashchange", () => shelf.load(wanted()));
  shelf.load(wanted());
}
