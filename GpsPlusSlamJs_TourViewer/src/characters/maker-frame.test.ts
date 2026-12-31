// @vitest-environment jsdom
/**
 * Why these tests matter: the page and the editor around it are never compiled
 * against each other. A word that one of them spells in another way opens the
 * wrong character, or cuts off a save without anybody being told.
 */
import { expect, it } from "vitest";
import {
  endOfWorkIn,
  makerAsked,
  makerInEditor,
  offerEndOfWork,
} from "./maker-frame";

it("the page reads what the editor asks for", () => {
  for (const isNew of [true, false]) {
    const { search } = new URL(makerInEditor("https://a.example/m", isNew));
    expect(makerAsked(search)).toEqual({ isInEditor: true, isNew });
  }
  expect(makerAsked("")).toEqual({ isInEditor: false, isNew: false });
  expect(makerAsked("?start=new&utm=x")).toEqual({
    isInEditor: false,
    isNew: true,
  });
});

it("the editor finds the end of the work only where a page offers one", () => {
  const frame = document.createElement("iframe");
  expect(endOfWorkIn(frame)).toBeNull();
  document.body.append(frame);
  expect(endOfWorkIn(frame)).toBeNull();
  const end = () => Promise.resolve(true);
  offerEndOfWork(frame.contentWindow!, end);
  expect(endOfWorkIn(frame)).toBe(end);
});
