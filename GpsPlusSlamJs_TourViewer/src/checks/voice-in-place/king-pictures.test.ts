// @vitest-environment jsdom
/**
 * Why these tests matter: the painter shrinks a picture that is too tall for
 * it. Sized by its pixels, the king would then shrink too, and float with
 * his mouth where the voice is and his feet in the air.
 */
import { Texture } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { paintFigure } from "../../character-canvas";
import { paintKing } from "./king-pictures";

vi.mock("../../character-canvas");
vi.mock("../../world-part", () => ({ canvasTexture: () => new Texture() }));

afterEach(() => vi.restoreAllMocks());

describe("the king's pictures", () => {
  it.each([1, 0.5])("keep their metres when painted at %d", (scale) => {
    const nothing = (): void => {};
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      new Proxy({}, { get: () => nothing, set: () => true }) as never,
    );
    vi.mocked(paintFigure).mockImplementation((source) => {
      const figureW = source.width * scale;
      const figureH = source.height * scale;
      const pad = 0.01 * figureH;
      const front = document.createElement("canvas");
      front.width = figureW + 2 * pad;
      front.height = figureH + 2 * pad;
      return { front, back: front, figureW, figureH, pad };
    });
    const { head, body } = paintKing();
    for (const picture of Object.values(body)) {
      expect(picture.heightM).toBeCloseTo(1.34 * 1.02, 2);
      expect(picture.widthM).toBeCloseTo(0.76 + 1.34 * 0.02, 2);
    }
    expect(head.front.heightM).toBeCloseTo(0.62 * 1.02, 2);
  });
});
