import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closePage, faultsOf, openPage } from "../theater-scenes-shared/page.test-helper.js";

let page;
beforeEach(async () => {
  page = await openPage(new URL("index.html", import.meta.url), () => import("./main.js"));
});
afterEach(closePage);

const top = () => page.all(".card.open h2")[0]?.textContent;

describe("the scenes as cards", () => {
  it("has one filled button at most and no word of ours in every state", () => {
    // Why this test matters: a state seen once a month is looked at by nobody.
    expect(faultsOf(page)).toEqual([]);
  });

  it("shows no list on the first visit", () => {
    page.state("first");
    expect(page.all("ul, .card")).toEqual([]);
    page.tap("Open a file");
    vi.runAllTimers();
    expect(top()).toBe("The wedding toast");
  });

  it("puts a tapped card on top and keeps the name that was being written", () => {
    page.tap("Change the name");
    page.write("Nuts!");
    page.tap("Who sat on the crown?");
    expect(top()).toBe("Who sat on the crown?");
    expect(page.all("li strong").map((title) => title.textContent)).toContain("Nuts!");
  });

  it("shows the others after the open one is deleted", () => {
    page.tap("Copy or delete");
    page.tap("Delete this scene");
    page.tap("Delete for good");
    expect(top()).toBeUndefined();
    expect(page.all("li")).toHaveLength(3);
  });

  it("marks the copy and not the scene it was made from", () => {
    page.state("again");
    vi.runAllTimers();
    page.tap("Who sat on the crown?");
    const cards = page
      .all("li")
      .map((card) => [card.querySelector("strong").textContent, card.querySelector(".mark")?.textContent]);
    expect(cards.slice(0, 2)).toEqual([
      ["The stolen nut (2)", "Second copy"],
      ["The stolen nut", undefined],
    ]);
  });
});
