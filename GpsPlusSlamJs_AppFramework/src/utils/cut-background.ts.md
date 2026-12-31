# cut-background.ts

Remove a flat background from one decoded picture, or use its existing transparency. The functions run synchronously on typed arrays. An app can call them inside its own Worker.

## Public API

- `RgbaImage` holds positive integer dimensions and a row-major `Uint8ClampedArray` with four bytes per pixel, red, green, blue and alpha.
- `cutPicture(img, { settings, known, crop }?)` returns a new RGBA picture. With a known colour it multiplies the cut alpha by the original opacity. Otherwise the cut supplies the entire alpha. Set `crop: true` to trim transparent margins up to the first nonzero alpha on each side, including soft edges.
- `cutImage(cut, width, height)` joins an existing cut into a fresh full-size picture. The colour buffer has four bytes per pixel. The separate alpha replaces the fourth byte.
- `BackgroundSettings` defaults to `BACKGROUND_SETTINGS`. The numeric limits are in `BACKGROUND_RANGES`. The alpha threshold is 32 to discard faint pixels. The other defaults are discussed below.
- `cutBackground(img, settings?, known?): Cut`: `{ alpha, rgb, mode, bg?, specks }`.
  - **Alpha mode**, when more than 1 % of sampled pixels have alpha under 250: alpha under `alphaThr` becomes 0, 240 and above becomes 255; `specks` is 0.
  - **Flat mode** otherwise: the border's median colour (the lower middle of an even count, the framework's `lowerMedian`, so always an observed value) is the background; a flood fill from the border takes every pixel within `whiteTol` of it, so light pixels enclosed by the outline (eye whites) stay figure.
    - With `shadowOn` the fill also passes light, colourless pixels (every channel at least `shadowFloor`, channels within `shadowSpread`): a soft ground shadow under a pose.
    - Then every separate figure piece under `islandMin` pixels (8-connected) becomes background and is counted in `specks`.
    - Edge pixels get an alpha ramp of width `edgeSoft` and the background colour is taken out of them.
  - With `known`, the background's colour that the caller has found, it is always flat mode with that colour, and neither the border nor the alpha is judged. The caller then sees to the alpha of the picture itself. What is see-through in it (under `alphaThr`) does not count as figure where a picture that is almost all figure is refused.
  - Refuses a painted checkerboard (two alternating border colours), a busy border, a picture with no figure, and one that is almost all figure.
- `CutError` carries a phase, code, message and detail. The background phase uses `BackgroundErrorCode`. A painted checkerboard gives `checkerboard`, a busy border or over 85 % figure gives `busy`, and under 0.5 % figure or a crop with no visible pixels gives `empty`.

## Invariants

- The input stays unchanged. Mismatched buffer sizes, invalid dimensions, settings outside their ranges and known colours outside three channels of 0 to 255 raise `RangeError`. When combining alpha, a soft edge can round the last visible pixel down to zero even after the foreground check passes. Cropping therefore checks the final alpha. The caller decides how large a picture to decode.
- On a flat background the island filter runs before edge softening, so a spark of fewer than `islandMin` pixels is cleaned away there; a transparent picture keeps every spark.
- Pieces enclosed by a figure (eye whites) belong to the figure's piece, so the island filter never removes them.

## Example

```ts
import { cutPicture } from 'gps-plus-slam-app-framework/utils/cut-background';

const figure = cutPicture(image, { crop: true });
```

## The shadow pass and its sweep

Image AIs often draw a soft grey ground shadow under each pose. With the prototype's cut (tolerance 28, no shadow pass) a shadow darker than about 230 on a 254 background is kept as figure: every pose's feet move down onto it (4-27 px at 2528 x 1696, so the character would float above the ground) and thousands of grey pixels stay around the feet.

The question was whether a larger tolerance plus the island filter is enough, or whether a separate shadow pass is needed. Synthetic sheets with known truth (shadow core 190-245, noise 0-8, grey figures 150-230 with and without an outline, light coloured figures without an outline), at 800 x 520 and at 2528 x 1696, gave the same verdict at both sizes:

- **Tolerance alone** cuts a 190 shadow only from tolerance 72 up, and from 56 up it eats light coloured figures without an outline (cream, light blue, skin): refused as "no figure" or cut in half. No tolerance passes both, so the shadow pass is kept.
- **Shadow pass**, tolerance 16-40, floor 150-170, spread 20-28: every shadow case clean (no leak, feet within 1 px, eye whites kept, nothing lost).
  - Spread 6-12 fails at noise 4-8 (a noisy shadow is not colourless enough); floor 190 and above fails the 190 shadow; floor 150 also eats a 150 grey figure without an outline.
  - Tolerance 56 and above eats the light coloured figures again.
- **The price at the chosen defaults:** a grey figure lighter than the floor with **no outline** (grey 190, 230) is taken as background and refused as "no figure". A grey figure with an outline is safe at every grey (the outline stops the fill). A colourless anti-aliasing pixel lighter than the floor goes with the background, so an outline keeps only its darker edge pixels (pinned in `cut-background.test.ts`).
- **Island filter** (N 0-256): no effect on any synthetic shadow case once the shadow pass is on (clean at every N). With tolerance alone it cut the leaked pieces (8-connected) from up to 135 to 4-29. Its committed evidence is the injected-speck test. Speck counts depend on the counting method, so both 4- and 8-connected counts were recorded.
- **Chosen:** tolerance 28 (the prototype's; 16-40 give the same verdict and the lower end keeps more light colours), `shadowOn` true, floor 170, spread 20, `islandMin` 64, `edgeSoft` 96 (the prototype's fixed ramp).
- Not covered by synthetic sheets: real JPEG artefacts and painted (not flat) shadows. The maker's "Adjust the cut" sliders exist for those.
- Node timing at 2528 x 1696 on a desktop: cut 315 ms, the whole analysis 841 ms.

- Noise extends the eaten band slightly below the floor: without an outline and with noise 4, a grey fill of 166-169 already loses edge pixels (a pixel goes once all three channels round up to 170), from a few pixels at 166 (not in every seed) to a few hundred at 169; 165 and darker lose none. Measured over six seeds at 700 and 892 px wide; both sides are pinned in `sheet-cut-shadow.test.ts`.

## Tests

- `cut-background.test.ts` covers white and coloured backgrounds, enclosed whites, real and combined alpha, soft edges, cropping, invalid input and each refusal.
- `cut-background.property.test.ts` compares the island filter with a plain labelling on random small pictures: diagonals, picture edges, row ends and the exact limit.
- The tour viewer exercises the shadow and island settings on synthetic sheets in `sheet-cut-shadow.test.ts`.
