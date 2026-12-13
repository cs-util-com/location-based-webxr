/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from "vitest";

import {
  AR_REASON,
  attachColourSchemeSwitch,
  type ColourSchemeSwitch,
} from "./colour-scheme-switch.js";
import {
  COLOUR_SCHEME_NAMES,
  type ColourSchemeName,
} from "./colour-schemes.js";

/**
 * A second scheme to switch to. S4 ships the table with "today" only, so the
 * tests add an option the table does not know through a cast where they need
 * a switch; once the table has more (S5) they use its second entry.
 */
function setup(): {
  select: HTMLSelectElement;
  status: HTMLElement;
  choose: ReturnType<typeof vi.fn>;
  control: ColourSchemeSwitch;
  other: ColourSchemeName | undefined;
} {
  document.body.innerHTML =
    '<select id="s"></select><span id="t" role="status"></span>';
  const select = document.getElementById("s") as HTMLSelectElement;
  const status = document.getElementById("t") as HTMLElement;
  const choose = vi.fn();
  const control = attachColourSchemeSwitch({
    select,
    status,
    initial: "today",
    choose,
  });
  return { select, status, choose, control, other: COLOUR_SCHEME_NAMES[1] };
}

function pick(select: HTMLSelectElement, value: string): void {
  select.value = value;
  select.dispatchEvent(new Event("change"));
}

describe("attachColourSchemeSwitch", () => {
  it("lists every scheme by its label and shows the initial one", () => {
    // Why this test matters: the dropdown is the owner's comparison tool
    // (D5); a scheme missing from it cannot be rated.
    const { select, status } = setup();
    expect([...select.options].map((o) => o.value)).toEqual([
      ...COLOUR_SCHEME_NAMES,
      "timeofday",
    ]);
    expect(select.options[0]?.textContent).toBe("Today");
    expect(select.value).toBe("today");
    expect(select.disabled).toBe(false);
    expect(status.textContent).toBe("");
  });

  it("hides the painted scheme from the open list but keeps it selectable", () => {
    // Why this test matters: the painted look ships by link only until it is
    // the default; a hidden option still shows as the selected entry, where a
    // missing one would leave the select blank under `?scheme=painted`.
    const { select } = setup();
    const hidden = [...select.options]
      .filter((o) => o.hidden)
      .map((o) => o.value);
    expect(hidden).toEqual(["painted"]);
    select.value = "painted";
    expect(select.value).toBe("painted");
  });

  it("offers the time-of-day blend and ends its switch on the blend's echo", () => {
    // Why this test matters: the blend is one more choice of the same
    // dropdown; it must show as in progress until a mesh BUILT as the blend
    // is drawn, like any scheme, or the select unlocks over the old city.
    const { select, status, choose, control } = setup();
    expect(select.options[select.options.length - 1]?.textContent).toBe(
      "By time of day",
    );
    pick(select, "timeofday");
    expect(choose).toHaveBeenCalledWith("timeofday");
    expect(status.textContent).toBe("Applying By time of day...");
    control.meshDrawn("today");
    expect(control.pending()).toBe("timeofday");
    control.meshDrawn("timeofday");
    expect(control.pending()).toBeUndefined();
    expect(select.disabled).toBe(false);
  });

  it("ignores a value outside the table and re-picking the chosen scheme", () => {
    // Why this test matters: only the table's names may reach the store;
    // a tampered option must not start a switch that can never finish.
    const { select, choose } = setup();
    const rogue = document.createElement("option");
    rogue.value = "neon";
    select.append(rogue);
    pick(select, "neon");
    pick(select, "today");
    expect(choose).not.toHaveBeenCalled();
    expect(select.value).toBe("today");
  });
});

describe("a switch (needs a second scheme)", () => {
  it.runIf(COLOUR_SCHEME_NAMES.length > 1)(
    "is in progress until a mesh BUILT in the chosen scheme is drawn",
    () => {
      // Why this test matters: the root CLAUDE.md asks the final state to
      // reflect the durable end state; a full mesh from a pass still in
      // flight with the old scheme must not end the switch (plan 4.4).
      const { select, status, choose, control, other } = setup();
      const name = other as ColourSchemeName;
      pick(select, name);
      expect(choose).toHaveBeenCalledWith(name);
      expect(select.disabled).toBe(true);
      expect(status.textContent).toMatch(/^Applying .+\.\.\.$/);
      control.meshDrawn("today");
      expect(select.disabled).toBe(true);
      expect(control.pending()).toBe(name);
      control.meshDrawn(name);
      expect(select.disabled).toBe(false);
      expect(status.textContent).toBe("");
      expect(control.pending()).toBeUndefined();
    },
  );

  it.runIf(COLOUR_SCHEME_NAMES.length > 1)(
    "ends the switch on ANY failure, and keeps the choice unless its own build failed",
    () => {
      // Why this test matters: an Overpass or terrain error during the
      // switch's pass means the echo will never come, so waiting for it left
      // the select disabled for good. Any failure ends the wait; the choice
      // stays (the next pass builds it), and only the chosen scheme's own
      // build failure reverts to what is drawn.
      const { select, status, choose, control, other } = setup();
      const name = other as ColourSchemeName;
      pick(select, name);
      control.failed();
      expect(control.pending()).toBeUndefined();
      expect(select.disabled).toBe(false);
      expect(status.textContent).toBe("");
      expect(select.value).toBe(name);
      expect(choose).toHaveBeenLastCalledWith(name);

      // Another scheme's failure (a build already in flight) also keeps it.
      pick(select, "today");
      pick(select, name);
      control.failed("today");
      expect(control.pending()).toBeUndefined();
      expect(select.value).toBe(name);

      pick(select, "today");
      pick(select, name);
      control.failed(name);
      expect(control.pending()).toBeUndefined();
      expect(select.value).toBe("today");
      expect(select.disabled).toBe(false);
      expect(choose).toHaveBeenLastCalledWith("today");
    },
  );

  it.runIf(COLOUR_SCHEME_NAMES.length > 1)(
    "drops the wait on AR entry, whose pass builds the default",
    () => {
      // Why this test matters: AR builds today's colours (D9), so the echo
      // would never come and the select would stay disabled after AR.
      const { select, status, control, other } = setup();
      pick(select, other as ColourSchemeName);
      control.setArActive(true);
      expect(control.pending()).toBeUndefined();
      expect(status.textContent).toBe("");
      control.setArActive(false);
      expect(select.disabled).toBe(false);
    },
  );
});

describe("AR", () => {
  it("disables the select with its reason, and restores it on exit", () => {
    // Why this test matters: D9; a select that looks live in AR would invite
    // a choice AR then ignores.
    const { select, control } = setup();
    control.setArActive(true);
    expect(select.disabled).toBe(true);
    expect(select.title).toBe(AR_REASON);
    control.setArActive(false);
    expect(select.disabled).toBe(false);
    expect(select.title).toBe("");
  });

  it("ignores failures while nothing is pending and keeps the store's choice shown", () => {
    // Why this test matters: an ordinary build error must not dispatch a
    // scheme change behind the user's back.
    const { select, choose, control } = setup();
    control.failed("today");
    control.failed();
    control.meshDrawn("not-a-scheme");
    control.show("today");
    expect(choose).not.toHaveBeenCalled();
    expect(select.value).toBe("today");
  });
});
