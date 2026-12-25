import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closePage, faultsOf, openPage } from "../theater-scenes-shared/page.test-helper.js";

let page;
beforeEach(async () => {
  page = await openPage(new URL("index.html", import.meta.url), () => import("./main.js"));
});
afterEach(closePage);

const title = () => page.all("h2")[0].textContent;

describe("one scene on the page", () => {
  it("has one filled button at most and no word of ours in every state", () => {
    // Why this test matters: a state seen once a month is looked at by nobody.
    expect(faultsOf(page)).toEqual([]);
  });

  it("shows only the start on the first visit", () => {
    page.state("first");
    expect(page.all("button").map((button) => button.textContent)).toEqual(["Start AR", "Open a file"]);
  });

  it("opens another scene from the sheet, which goes", () => {
    page.tap("3 other scenes");
    expect(page.all("li")).toHaveLength(3);
    page.tap("Who sat on the crown?");
    expect(page.all("li")).toEqual([]);
    expect(title()).toBe("Who sat on the crown?");
  });

  it("shows the others themselves after the open one is deleted", () => {
    page.tap("Delete");
    page.tap("Delete for good");
    expect(title()).toBe("Your scenes");
    expect(page.all("li")).toHaveLength(3);
  });

  it("asks before it deletes, and says when a copy is safe", () => {
    // Why this test matters: voices that are deleted cannot be acted again.
    page.tap("Delete");
    page.tap("Save a copy first");
    vi.runAllTimers();
    expect(page.text()).toContain("Last copy: today, 20:30");
    page.tap("Keep it");
    expect(title()).toBe("The stolen nut");
  });
});
