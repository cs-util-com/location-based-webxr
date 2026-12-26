// Figures with very different outlines, drawn from plain shapes. They try out
// the neck finder, and stand in for pictures that a person has on the phone.
// The same shapes are painted on the page and filled as pixels in the tests.

const INK = "#2b2118";
const SKIN = "#e9b98f";

/** Shapes, from behind to the front. Lengths are px in a picture of 400 by
 *  800; `line` is the ink around it. */
const oval = (fill, x, y, rx, ry = rx, turn = 0, line = 6) => ({ kind: "oval", fill, x, y, rx, ry, turn, line });
const area = (fill, points, line = 6) => ({ kind: "area", fill, points, line });
/** A limb: a thick line with round ends. */
const limb = (fill, wide, points, line = 6) => ({ kind: "limb", fill, wide, points, line });

/** Two eyes and a closed mouth: one picture, nothing opens. */
const face = (x, y, k = 1) => [
  oval("#fff", x - 22 * k, y, 9 * k, 11 * k, 0, 3),
  oval("#fff", x + 22 * k, y, 9 * k, 11 * k, 0, 3),
  oval(INK, x - 21 * k, y + 1, 4 * k, 4 * k, 0, 0),
  oval(INK, x + 21 * k, y + 1, 4 * k, 4 * k, 0, 0),
  limb(INK, 4 * k, [[x - 15 * k, y + 34 * k], [x, y + 39 * k], [x + 15 * k, y + 34 * k]], 0),
];
const legs = (fill, x = 200, top = 520, foot = 770) => [
  limb(fill, 46, [[x - 34, top], [x - 38, foot]]),
  limb(fill, 46, [[x + 34, top], [x + 38, foot]]),
  oval(INK, x - 48, foot + 8, 36, 16),
  oval(INK, x + 48, foot + 8, 36, 16),
];
const torso = (fill, x = 200, top = 218) =>
  area(fill, [[x - 66, top], [x + 66, top], [x + 78, top + 110], [x + 70, top + 330], [x - 70, top + 330], [x - 78, top + 110]]);
const armsDown = (fill) => [
  limb(fill, 36, [[142, 240], [108, 350], [112, 460]]),
  limb(fill, 36, [[258, 240], [292, 350], [288, 460]]),
  oval(SKIN, 112, 476, 19),
  oval(SKIN, 288, 476, 19),
];
const throat = (x = 200, y = 180, h = 56) => area(SKIN, [[x - 21, y], [x + 21, y], [x + 21, y + h], [x - 21, y + h]]);

/** The robed body of the built-in figures, in this size. */
const robed = (robe, trim, skin) => [
  area(skin, [[175, 234], [225, 234], [225, 290], [175, 290]]),
  oval(INK, 162, 773, 40, 17),
  oval(INK, 238, 773, 40, 17),
  area(robe, [[122, 290], [278, 290], [308, 480], [338, 752], [200, 766], [62, 752], [92, 480]]),
  limb(robe, 41, [[119, 328], [76, 420], [100, 516]]),
  limb(robe, 41, [[281, 328], [324, 420], [300, 516]]),
  oval(skin, 118, 534, 19),
  oval(skin, 282, 534, 19),
  area(trim, [[164, 277], [118, 288], [86, 338], [200, 372], [314, 338], [282, 288], [236, 277]]),
];

/**
 * `neck` holds the rows where a person would cut head from body, `crown` the
 * top row of the head with what is on it, `mouth` the row of the lips; written
 * down from the drawing, not from what the finder says. `isNeckless`: there
 * is no neck, and `neck` are the rows where a nod still looks right.
 */
export const OUTLINES = [
  {
    id: "plain", name: "Ada", what: "Plain person", crown: 57, mouth: 162, neck: [186, 216],
    shapes: [...legs("#3d4a63"), throat(), torso("#5f8f7a"), ...armsDown("#5f8f7a"), oval("#6b4a2f", 200, 116, 60, 58), oval(SKIN, 200, 130, 50, 60), area("#6b4a2f", [[148, 112], [170, 76], [230, 76], [252, 112], [200, 94]], 3), ...face(200, 126)],
  },
  {
    id: "tall-hat", name: "Wizard", what: "Tall hat", crown: 7, mouth: 300, neck: [322, 352],
    shapes: [area("#4b3f78", [[150, 350], [250, 350], [320, 780], [80, 780]]), throat(200, 316, 50), limb("#4b3f78", 40, [[158, 380], [96, 470], [120, 560]]), limb("#4b3f78", 40, [[242, 380], [304, 470], [280, 560]]), oval(SKIN, 200, 268, 48, 58), ...face(200, 266), area("#4b3f78", [[96, 236], [160, 214], [206, 10], [246, 214], [304, 236], [200, 252]])],
  },
  {
    id: "wide-hair", name: "Bea", what: "Wide hair", crown: 27, mouth: 176, neck: [206, 236],
    shapes: [...legs("#7a4a5e", 200, 540), throat(200, 196, 54), torso("#d9a441", 200, 236), ...armsDown("#d9a441"), oval("#4a2f23", 200, 118, 122, 88), oval(SKIN, 200, 146, 48, 58), ...face(200, 142)],
  },
  {
    id: "long-hair", name: "Mia", what: "Hair over the neck", crown: 42, mouth: 162, neck: [190, 236],
    shapes: [...legs("#3d4a63"), torso("#a85c5c"), ...armsDown("#a85c5c"), area("#c98a3a", [[134, 110], [150, 62], [200, 45], [250, 62], [266, 110], [276, 270], [124, 270]]), throat(), oval(SKIN, 200, 128, 48, 60), ...face(200, 126)],
  },
  {
    id: "ghost", name: "Ghost", what: "No neck: a ghost", isNeckless: true, crown: 57, mouth: 224, neck: [246, 400],
    shapes: [area("#e8e6f2", [[80, 260], [96, 150], [140, 84], [200, 60], [260, 84], [304, 150], [320, 260], [326, 740], [286, 700], [244, 744], [200, 700], [156, 744], [114, 700], [74, 740]]), ...face(200, 170, 1.6)],
  },
  {
    id: "snowman", name: "Snowman", what: "Three balls", crown: 87, mouth: 199, neck: [232, 262],
    shapes: [oval("#f3f6fa", 200, 650, 140, 130), oval("#f3f6fa", 200, 390, 104, 144), oval("#f3f6fa", 200, 170, 78, 80), ...face(200, 163, 1.05), area("#e07b2f", [[200, 176], [252, 188], [200, 192]], 3)],
  },
  {
    id: "cat", name: "Cat", what: "Animal, tail beside the head", crown: 37, mouth: 183, neck: [205, 245],
    shapes: [limb("#8a8f9c", 34, [[262, 640], [340, 560], [350, 330], [322, 120]]), oval("#8a8f9c", 200, 520, 96, 252), oval("#8a8f9c", 200, 312, 66, 92), area("#8a8f9c", [[128, 130], [122, 40], [184, 90]]), area("#8a8f9c", [[272, 130], [278, 40], [216, 90]]), oval("#8a8f9c", 200, 150, 84, 76), ...face(200, 146, 1.1), oval(INK, 158, 766, 40, 20), oval(INK, 242, 766, 40, 20)],
  },
  {
    id: "dog", name: "Dog", what: "On four legs, from the side", crown: 255, mouth: 370, neck: [384, 440],
    shapes: [limb("#b98a55", 24, [[330, 470], [372, 400], [380, 330]]), limb("#b98a55", 40, [[150, 540], [140, 770]]), limb("#b98a55", 40, [[310, 540], [318, 770]]), oval("#b98a55", 228, 520, 122, 78), limb("#b98a55", 74, [[142, 480], [118, 380]]), oval("#b98a55", 108, 318, 62, 58), oval("#b98a55", 56, 344, 46, 28), oval("#7a5330", 146, 312, 22, 52, 0.2), oval(INK, 88, 304, 6, 7, 0, 0), oval(INK, 16, 336, 10, 9, 0, 0), limb(INK, 4, [[26, 362], [64, 364]], 0)],
  },
  {
    id: "arms-up", name: "Leo", what: "Both arms raised", crown: 127, mouth: 222, neck: [242, 266],
    shapes: [...legs("#3d4a63", 200, 550), throat(200, 236, 50), torso("#3f7fae", 200, 268), limb("#3f7fae", 36, [[150, 292], [84, 200], [72, 90]]), limb("#3f7fae", 36, [[250, 292], [316, 200], [328, 90]]), oval(SKIN, 70, 66, 24), oval(SKIN, 330, 66, 24), oval(SKIN, 200, 188, 50, 58), area("#3a2a20", [[148, 182], [156, 134], [244, 134], [252, 182], [200, 152]]), ...face(200, 186)],
  },
  {
    id: "wave", name: "Kim", what: "One hand high above the head", crown: 147, mouth: 246, neck: [268, 294],
    shapes: [...legs("#59636f", 200, 560), throat(200, 260, 50), torso("#c96f4a", 200, 292), limb("#c96f4a", 36, [[142, 314], [108, 420], [112, 530]]), oval(SKIN, 112, 546, 19), limb("#c96f4a", 36, [[252, 316], [304, 200], [292, 70]]), oval(SKIN, 290, 44, 27), oval("#3a2a20", 200, 200, 58, 52), oval(SKIN, 200, 212, 49, 56), ...face(200, 210)],
  },
  {
    id: "side", name: "Tom", what: "From the side", crown: 47, mouth: 166, neck: [192, 224],
    shapes: [limb("#3d4a63", 50, [[204, 520], [196, 770]]), limb("#3d4a63", 50, [[216, 520], [226, 770]]), oval(INK, 178, 776, 44, 16), oval(INK, 212, 778, 44, 16), limb(SKIN, 40, [[214, 160], [212, 250]]), oval("#7f9b52", 212, 390, 62, 168), limb("#7f9b52", 34, [[216, 270], [206, 390], [168, 470]]), oval(SKIN, 160, 478, 18), oval(SKIN, 202, 122, 58, 66), area(SKIN, [[148, 112], [118, 144], [152, 150]]), area("#6b4a2f", [[158, 78], [200, 50], [256, 70], [272, 130], [250, 176], [234, 110]]), oval("#6b4a2f", 280, 96, 26), oval(INK, 166, 114, 5, 7, 0, 0), limb(INK, 4, [[152, 166], [172, 168]], 0)],
  },
  {
    id: "half", name: "Noa", what: "Half a body", crown: 57, mouth: 312, neck: [376, 446],
    shapes: [area("#6a5a94", [[40, 797], [52, 520], [120, 458], [280, 458], [348, 520], [360, 797]]), throat(200, 366, 100), oval("#2f2622", 200, 196, 124, 136), oval(SKIN, 200, 236, 102, 138), area("#2f2622", [[96, 220], [120, 110], [280, 110], [304, 220], [200, 150]], 3), ...face(200, 226, 2.2)],
  },
  {
    id: "beard", name: "Smith", what: "Beard down to the chest", crown: 47, mouth: 172, neck: [196, 262],
    shapes: [...legs("#5a4632"), torso("#7b5a3a", 200, 226), ...armsDown("#7b5a3a"), throat(), oval(SKIN, 200, 120, 54, 70), ...face(200, 118), area("#d8d4cb", [[144, 142], [170, 160], [230, 160], [256, 142], [246, 230], [200, 316], [154, 230]]), limb(INK, 4, [[186, 172], [214, 172]], 0)],
  },
  {
    id: "big-head", name: "Pip", what: "Very large head", crown: 47, mouth: 330, neck: [388, 424],
    shapes: [limb("#4d7f78", 46, [[176, 640], [172, 770]]), limb("#4d7f78", 46, [[224, 640], [228, 770]]), area("#4d7f78", [[142, 420], [258, 420], [270, 670], [130, 670]]), limb("#4d7f78", 34, [[148, 446], [102, 530]]), limb("#4d7f78", 34, [[252, 446], [298, 530]]), throat(200, 380, 50), oval("#a3512f", 200, 208, 162, 158), oval(SKIN, 200, 236, 140, 150), ...face(200, 246, 2.3)],
  },
  {
    id: "small-head", name: "Giant", what: "Very small head", crown: 27, mouth: 82, neck: [92, 118],
    shapes: [limb("#59636f", 92, [[142, 470], [132, 750]]), limb("#59636f", 92, [[258, 470], [268, 750]]), area("#8f6f4a", [[70, 130], [160, 104], [240, 104], [330, 130], [310, 480], [90, 480]]), limb("#8f6f4a", 62, [[80, 150], [40, 330], [56, 480]]), limb("#8f6f4a", 62, [[320, 150], [360, 330], [344, 480]]), throat(200, 84, 40), oval(SKIN, 200, 62, 28, 32), ...face(200, 58, 0.6)],
  },
  {
    id: "chin", name: "Ruth", what: "A hand at the chin", crown: 57, mouth: 162, neck: [186, 216],
    shapes: [...legs("#5e4a63"), throat(), torso("#8f5f86"), limb("#8f5f86", 36, [[142, 240], [108, 350], [112, 460]]), oval(SKIN, 112, 476, 19), limb("#8f5f86", 36, [[258, 244], [320, 330], [256, 214]]), oval("#b9b4ac", 200, 112, 60, 54), oval(SKIN, 200, 130, 50, 60), ...face(200, 126), oval(SKIN, 248, 186, 19)],
  },
  {
    id: "penguin", name: "Penguin", what: "No neck: a bird", isNeckless: true, crown: 67, mouth: 200, neck: [226, 330],
    shapes: [area("#2f3a4d", [[118, 200], [140, 110], [200, 70], [260, 110], [282, 200], [330, 420], [312, 660], [250, 760], [150, 760], [88, 660], [70, 420]]), oval("#f5f3ee", 200, 480, 92, 236, 0, 0), oval("#fff", 172, 160, 13, 16, 0, 3), oval("#fff", 228, 160, 13, 16, 0, 3), oval(INK, 174, 162, 5, 5, 0, 0), oval(INK, 226, 162, 5, 5, 0, 0), area("#e9a13a", [[170, 192], [230, 192], [200, 222]], 4), oval("#e9a13a", 150, 772, 48, 18), oval("#e9a13a", 250, 772, 48, 18)],
  },
  {
    id: "staff", name: "Guard", what: "A staff taller than the head", crown: 107, mouth: 212, neck: [232, 262],
    shapes: [...legs("#444d66", 200, 550), throat(200, 224, 52), torso("#9c3f45", 200, 260), limb("#9c3f45", 36, [[142, 284], [108, 390], [112, 500]]), oval(SKIN, 112, 516, 19), limb("#8a6a3d", 14, [[336, 40], [336, 780]]), area("#c9ced8", [[318, 56], [336, 4], [354, 56], [336, 72]]), limb("#9c3f45", 36, [[258, 284], [300, 380], [332, 400]]), oval(SKIN, 336, 400, 20), oval(SKIN, 200, 178, 50, 60), area("#7d8596", [[142, 168], [150, 118], [200, 110], [250, 118], [258, 168]]), ...face(200, 176)],
  },
  {
    id: "jester", name: "Jester", what: "Cap with two horns", crown: 27, mouth: 208, neck: [246, 280],
    shapes: [...robed("#2f8f6b", "#fff3c4", SKIN), oval(SKIN, 200, 162, 81, 87), ...face(200, 150, 1.5), area("#2f8f6b", [[200, 31], [150, 28], [96, 54], [67, 148], [92, 116], [119, 125], [155, 107], [200, 105]]), area("#eeb63c", [[200, 31], [250, 28], [304, 54], [333, 148], [308, 116], [281, 125], [245, 107], [200, 105]]), oval("#fff3c4", 69, 156, 13), oval("#fff3c4", 331, 156, 13)],
  },
  {
    id: "squirrel", name: "Squirrel", what: "Animal, tail behind the body", crown: 22, mouth: 208, neck: [246, 280],
    shapes: [oval("#c07a3e", 328, 500, 56, 195, 0.1), ...robed("#c07a3e", "#f0d9b5", "#c07a3e"), oval("#c07a3e", 148, 66, 22, 42, -0.3), oval("#c07a3e", 252, 66, 22, 42, 0.3), oval("#c07a3e", 200, 162, 81, 87), ...face(200, 150, 1.5)],
  },
  {
    id: "rabbit", name: "Rabbit", what: "Long ears", crown: 27, mouth: 268, neck: [292, 330],
    shapes: [oval("#b7a48f", 164, 112, 24, 84, -0.12), oval("#b7a48f", 236, 112, 24, 84, 0.12), oval("#b7a48f", 200, 560, 104, 208), limb("#b7a48f", 38, [[140, 400], [92, 480], [120, 560]]), limb("#b7a48f", 38, [[260, 400], [308, 480], [280, 560]]), oval("#b7a48f", 200, 360, 62, 62), oval("#b7a48f", 200, 236, 72, 66), ...face(200, 228), oval(INK, 156, 770, 50, 20), oval(INK, 244, 770, 50, 20)],
  },
  {
    id: "robot", name: "Robot", what: "Square head, antenna", crown: 27, mouth: 222, neck: [257, 292],
    shapes: [...legs("#6d7a8c", 200, 600), limb("#6d7a8c", 8, [[200, 50], [200, 120]]), oval("#f2971f", 200, 42, 12), area("#9fb0c4", [[176, 240], [224, 240], [224, 310], [176, 310]]), area("#9fb0c4", [[112, 112], [288, 112], [288, 254], [112, 254]]), area("#7f91a8", [[104, 296], [296, 296], [280, 610], [120, 610]]), limb("#6d7a8c", 34, [[98, 326], [66, 440], [70, 550]]), limb("#6d7a8c", 34, [[302, 326], [334, 440], [330, 550]]), ...face(200, 180, 1.2)],
  },
  {
    id: "lady", name: "Lady", what: "Wide hat, wide dress", crown: 47, mouth: 204, neck: [230, 262],
    shapes: [area("#7c4d7e", [[156, 262], [244, 262], [234, 420], [368, 780], [32, 780], [166, 420]]), throat(200, 220, 52), limb("#7c4d7e", 28, [[160, 280], [112, 372], [150, 452]]), limb("#7c4d7e", 28, [[240, 280], [288, 372], [250, 452]]), oval(SKIN, 200, 176, 42, 52), ...face(200, 172, 0.9), oval("#d9c08a", 200, 132, 136, 22), area("#d9c08a", [[150, 128], [156, 54], [244, 54], [250, 128]])],
  },
  {
    id: "hips", name: "Max", what: "Hands on the hips", crown: 47, mouth: 152, neck: [176, 206],
    shapes: [...legs("#59636f"), throat(200, 170, 56), torso("#4f8a8b", 200, 208), limb("#4f8a8b", 36, [[140, 232], [62, 330], [134, 420]]), limb("#4f8a8b", 36, [[260, 232], [338, 330], [266, 420]]), oval(SKIN, 200, 118, 52, 60), area("#c98a3a", [[146, 112], [160, 50], [240, 50], [254, 112], [200, 86]]), ...face(200, 116)],
  },
  {
    id: "sitting", name: "Oma", what: "Sitting, from the side", crown: 77, mouth: 202, neck: [226, 260],
    shapes: [limb("#8a6a3d", 20, [[320, 330], [320, 780]]), limb("#8a6a3d", 20, [[320, 590], [150, 590], [150, 780]]), limb("#5e4a63", 60, [[256, 550], [120, 550], [108, 760]]), oval(INK, 88, 778, 44, 15), limb(SKIN, 40, [[238, 200], [246, 280]]), oval("#8f5f86", 252, 410, 66, 160), limb("#8f5f86", 34, [[244, 310], [206, 430], [130, 500]]), oval(SKIN, 120, 502, 18), oval(SKIN, 226, 154, 54, 62), area(SKIN, [[176, 148], [148, 176], [178, 182]]), oval("#d8d4cb", 246, 128, 52, 50), oval("#d8d4cb", 302, 118, 24), oval(INK, 188, 150, 5, 6, 0, 0), limb(INK, 4, [[176, 202], [198, 203]], 0)],
  },
  {
    id: "dragon", name: "Dragon", what: "Wings and horns", crown: 57, mouth: 214, neck: [238, 276],
    shapes: [area("#3f7a5a", [[170, 330], [40, 150], [10, 400], [70, 380], [90, 470], [160, 440]]), area("#3f7a5a", [[230, 330], [360, 150], [390, 400], [330, 380], [310, 470], [240, 440]]), limb("#5aa57a", 44, [[260, 700], [340, 730], [380, 660]]), oval("#5aa57a", 200, 530, 108, 230), oval("#5aa57a", 200, 340, 58, 90), area("#e8dcb8", [[140, 130], [118, 60], [176, 104]]), area("#e8dcb8", [[260, 130], [282, 60], [224, 104]]), oval("#5aa57a", 200, 176, 80, 72), ...face(200, 168, 1.2), oval(INK, 150, 768, 46, 18), oval(INK, 250, 768, 46, 18)],
  },
  // The finder's numbers were set on the ones above. These came afterwards.
  {
    id: "chef", isLater: true, name: "Chef", what: "Puffed hat", crown: 27, mouth: 234, neck: [258, 288],
    shapes: [...legs("#3a3f4d", 200, 560), throat(200, 250, 50), torso("#eceae4", 200, 290), limb("#eceae4", 38, [[140, 316], [104, 420], [112, 530]]), limb("#eceae4", 38, [[260, 316], [296, 420], [288, 530]]), oval(SKIN, 200, 200, 50, 58), ...face(200, 198), oval("#f7f6f2", 156, 86, 44, 42), oval("#f7f6f2", 244, 86, 44, 42), oval("#f7f6f2", 200, 72, 50, 42), area("#f7f6f2", [[150, 108], [250, 108], [250, 160], [150, 160]])],
  },
  {
    id: "knight", isLater: true, name: "Knight", what: "Plume and shield", crown: 27, mouth: 216, neck: [241, 272],
    shapes: [...legs("#8d97a8", 200, 550), area("#9fb0c4", [[172, 230], [228, 230], [228, 286], [172, 286]]), torso("#9fb0c4", 200, 274), limb("#9fb0c4", 40, [[142, 300], [96, 400], [110, 500]]), limb("#9fb0c4", 40, [[258, 300], [300, 380], [310, 440]]), area("#b8434e", [[248, 370], [386, 370], [380, 520], [318, 600], [254, 520]]), limb("#b8434e", 30, [[196, 110], [230, 45], [300, 60]]), area("#8d97a8", [[142, 160], [156, 110], [200, 92], [244, 110], [258, 160], [250, 238], [150, 238]]), limb(INK, 8, [[162, 172], [238, 172]], 0)],
  },
  {
    id: "plaits", isLater: true, name: "Heidi", what: "Two plaits beside the neck", crown: 47, mouth: 162, neck: [186, 216],
    shapes: [...legs("#e9b98f"), throat(), torso("#4d6fae"), ...armsDown("#eceae4"), oval("#d8a548", 200, 112, 62, 62), limb("#d8a548", 24, [[146, 130], [122, 190], [126, 290]]), limb("#d8a548", 24, [[254, 130], [278, 190], [274, 290]]), oval(SKIN, 200, 130, 50, 60), ...face(200, 126)],
  },
  {
    id: "alien", isLater: true, name: "Alien", what: "Feelers, thin neck", crown: 15, mouth: 262, neck: [297, 372],
    shapes: [limb("#79b56b", 8, [[150, 120], [110, 34]]), limb("#79b56b", 8, [[250, 120], [290, 34]]), oval("#f2971f", 108, 32, 14), oval("#f2971f", 292, 32, 14), limb("#79b56b", 22, [[200, 270], [200, 400]]), oval("#6f7fb8", 200, 540, 76, 160), limb("#79b56b", 24, [[138, 450], [80, 540], [96, 640]]), limb("#79b56b", 24, [[262, 450], [320, 540], [304, 640]]), limb("#79b56b", 28, [[176, 680], [168, 770]]), limb("#79b56b", 28, [[224, 680], [232, 770]]), oval("#79b56b", 200, 192, 116, 102), ...face(200, 190, 1.9)],
  },
  {
    id: "ruff", isLater: true, name: "Clown", what: "Wide ruff under the chin", crown: 27, mouth: 206, neck: [226, 246],
    shapes: [...legs("#c8374a", 200, 560), area("#eeb63c", [[132, 262], [268, 262], [300, 590], [100, 590]]), limb("#eeb63c", 42, [[134, 290], [88, 390], [96, 500]]), limb("#eeb63c", 42, [[266, 290], [312, 390], [304, 500]]), throat(200, 220, 30), oval("#f7f6f2", 200, 262, 104, 22), oval("#c8374a", 146, 136, 34, 36), oval("#c8374a", 254, 136, 34, 36), oval(SKIN, 200, 168, 54, 62), ...face(200, 166), area("#2f8f6b", [[164, 116], [200, 30], [236, 116]])],
  },
  {
    id: "tree", isLater: true, name: "Tree", what: "No neck: a tree with a face", isNeckless: true, crown: 27, mouth: 560, neck: [360, 470],
    shapes: [area("#7a5330", [[154, 360], [246, 360], [256, 700], [310, 776], [90, 776], [144, 700]]), limb("#7a5330", 26, [[160, 450], [90, 400], [60, 430]]), limb("#7a5330", 26, [[240, 450], [310, 400], [340, 430]]), oval("#4f8a4a", 200, 200, 150, 170), oval("#4f8a4a", 110, 260, 80, 80), oval("#4f8a4a", 290, 260, 80, 80), ...face(200, 520, 1.1)],
  },
];

export const WIDTH = 400;
export const HEIGHT = 800;

function toSegment(px, py, [ax, ay], [bx, by]) {
  const [dx, dy] = [bx - ax, by - ay];
  const k = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - k * dx, py - ay - k * dy);
}

/** How far a point is outside a shape, px; 0 and less is inside. */
function outside(shape, x, y) {
  if (shape.kind === "limb") {
    const { points, wide } = shape;
    return Math.min(...points.slice(1).map((b, i) => toSegment(x, y, points[i], b))) - wide / 2;
  }
  if (shape.kind === "oval") {
    const [c, s] = [Math.cos(shape.turn), Math.sin(shape.turn)];
    const [u, v] = [(x - shape.x) * c + (y - shape.y) * s, (y - shape.y) * c - (x - shape.x) * s];
    return (Math.hypot(u / shape.rx, v / shape.ry) - 1) * Math.min(shape.rx, shape.ry);
  }
  const { points } = shape;
  let isIn = false;
  let near = Infinity;
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length];
    near = Math.min(near, toSegment(x, y, a, b));
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) isIn = !isIn;
  });
  return isIn ? -near : near;
}

/** The box that a shape and its ink stay in: `[x0, y0, x1, y1]`. */
function boxOf(s) {
  if (s.kind === "oval") {
    const r = Math.max(s.rx, s.ry) + s.line;
    return [s.x - r, s.y - r, s.x + r, s.y + r];
  }
  const pad = (s.wide ?? 0) / 2 + s.line;
  const [xs, ys] = [0, 1].map((i) => s.points.map((p) => p[i]));
  return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
}

/** The outline as pixels, without a canvas: `scale` makes it larger, `ink`
 *  its line thicker (px at scale 1), `mirrored` turns it round. */
export function outlinePixels({ shapes }, { scale = 1, ink = 0, mirrored = false } = {}) {
  const width = Math.round(WIDTH * scale);
  const height = Math.round(HEIGHT * scale);
  const data = new Uint8ClampedArray(width * height * 4);
  for (const s of shapes) {
    const [x0, y0, x1, y1] = boxOf(s).map((v, i) => Math.floor((v + (i < 2 ? -ink : ink + 1)) * scale));
    for (let y = Math.max(0, y0); y < Math.min(height, y1 + 1); y++) {
      for (let x = Math.max(0, x0); x < Math.min(width, x1 + 1); x++) {
        const o = (y * width + (mirrored ? width - 1 - x : x)) * 4 + 3;
        if (data[o] === 0 && outside(s, (x + 0.5) / scale, (y + 0.5) / scale) <= s.line / 2 + ink) data[o] = 255;
      }
    }
  }
  return { width, height, data };
}

/** Paints one on a canvas of `WIDTH` by `HEIGHT`. */
export function paintOutline(c, { shapes }) {
  c.lineJoin = c.lineCap = "round";
  for (const s of shapes) {
    c.beginPath();
    if (s.kind === "limb") {
      s.points.forEach((p) => c.lineTo(...p));
      if (s.line) {
        c.strokeStyle = INK;
        c.lineWidth = s.wide + s.line;
        c.stroke();
      }
      c.strokeStyle = s.fill;
      c.lineWidth = s.wide - s.line;
      c.stroke();
      continue;
    }
    if (s.kind === "oval") c.ellipse(s.x, s.y, s.rx, s.ry, s.turn, 0, 7);
    else {
      s.points.forEach((p) => c.lineTo(...p));
      c.closePath();
    }
    c.fillStyle = s.fill;
    c.fill();
    if (!s.line) continue;
    c.strokeStyle = INK;
    c.lineWidth = s.line;
    c.stroke();
  }
}
