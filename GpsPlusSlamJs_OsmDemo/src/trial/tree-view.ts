/**
 * The single mapped trees in ten forms of their own, for the tree trial: a
 * finer crown near the camera, a plain one farther off.
 * A trial: no sidecar and no test yet.
 */
import * as THREE from "three";
import { TRIAL_TREE_FIELDS, TRIAL_TREE_FORMS } from "osm-h3";

import { dice, Shape } from "./plant-shapes.js";

type Form = (typeof TRIAL_TREE_FORMS)[number];
type P = readonly [number, number, number];

/** Trees nearer than this get the finer form, metres. */
const NEAR_M = 130;
/** The camera moves this far before the trees are sorted again, metres. */
const STEP_M = 5;

/** A bough from the trunk into the crown. */
function bough(s: Shape, y: number, to: P, r: number): void {
  s.stem([0, y, 0], to, r, r * 0.55, 4);
}

/** Ball crowns: where each ball sits and how large it is. */
const BALLS: Partial<Record<Form, readonly (readonly [P, P])[]>> = {
  round: [
    [
      [0, 0.66, 0],
      [0.4, 0.27, 0.4],
    ],
    [
      [0.2, 0.52, 0.12],
      [0.28, 0.2, 0.28],
    ],
    [
      [-0.2, 0.55, 0.14],
      [0.28, 0.21, 0.28],
    ],
    [
      [0, 0.53, -0.24],
      [0.28, 0.2, 0.26],
    ],
    [
      [0.02, 0.83, 0.02],
      [0.26, 0.17, 0.26],
    ],
  ],
  tall: [
    [
      [0, 0.5, 0],
      [0.42, 0.22, 0.42],
    ],
    [
      [0.1, 0.68, 0.08],
      [0.36, 0.2, 0.34],
    ],
    [
      [-0.12, 0.6, -0.1],
      [0.34, 0.2, 0.34],
    ],
    [
      [0, 0.86, 0],
      [0.24, 0.15, 0.24],
    ],
  ],
  spreading: [
    [
      [0, 0.76, 0],
      [0.33, 0.21, 0.33],
    ],
    [
      [0.28, 0.63, 0.08],
      [0.23, 0.16, 0.24],
    ],
    [
      [-0.24, 0.66, 0.18],
      [0.25, 0.17, 0.24],
    ],
    [
      [-0.12, 0.62, -0.28],
      [0.26, 0.16, 0.22],
    ],
    [
      [0.18, 0.7, -0.22],
      [0.22, 0.16, 0.22],
    ],
    [
      [0.08, 0.65, 0.29],
      [0.22, 0.15, 0.2],
    ],
  ],
  birch: [
    [
      [0, 0.52, 0],
      [0.4, 0.17, 0.4],
    ],
    [
      [0.1, 0.68, 0.05],
      [0.34, 0.17, 0.34],
    ],
    [
      [-0.06, 0.84, 0],
      [0.24, 0.15, 0.24],
    ],
  ],
  small: [
    [
      [0, 0.62, 0],
      [0.38, 0.3, 0.38],
    ],
    [
      [0.22, 0.5, 0.14],
      [0.26, 0.22, 0.26],
    ],
    [
      [-0.2, 0.52, -0.16],
      [0.28, 0.23, 0.27],
    ],
  ],
  pine: [
    [
      [0, 0.86, 0],
      [0.36, 0.12, 0.34],
    ],
    [
      [0.24, 0.7, 0.06],
      [0.25, 0.09, 0.24],
    ],
    [
      [-0.22, 0.74, 0.12],
      [0.25, 0.09, 0.24],
    ],
    [
      [-0.04, 0.68, -0.26],
      [0.24, 0.085, 0.22],
    ],
  ],
};
/** Trunk height into the crown, and radius, both over the tree's height. */
const TRUNK: Record<Form, readonly [number, number]> = {
  round: [0.55, 0.018],
  tall: [0.5, 0.017],
  column: [0.2, 0.014],
  cone: [0.2, 0.014],
  spreading: [0.5, 0.024],
  weeping: [0.55, 0.026],
  birch: [0.75, 0.011],
  palm: [0.86, 0.016],
  small: [0.45, 0.018],
  pine: [0.84, 0.019],
};

/** A tree one metre high and one metre wide. */
function treeShape(
  form: Form,
  isNear: boolean,
  widthOverHeight: number,
): Shape {
  const s = new Shape();
  const rand = dice(TRIAL_TREE_FORMS.indexOf(form) + 71);
  const [trunkTop, girth] = TRUNK[form];
  // The box is stretched to the crown's width: the trunk takes that back.
  const r = girth / widthOverHeight;
  const sides = isNear ? 6 : 3;
  const bend = form === "palm" ? 0.06 : 0;
  s.stem([0, 0, 0], [bend * 0.4, trunkTop * 0.5, 0], r * 1.25, r * 0.9, sides);
  s.stem(
    [bend * 0.4, trunkTop * 0.5, 0],
    [bend, trunkTop, 0],
    r * 0.9,
    r * 0.62,
    sides,
  );
  const balls = BALLS[form];
  if (balls !== undefined) {
    if (isNear) {
      for (const [c, size] of balls) {
        s.ball(c, size, rand, 1, 0, 0.1);
        if (form !== "birch") {
          bough(s, trunkTop * 0.72, [c[0] * 0.8, c[1], c[2] * 0.8], r * 0.5);
        }
      }
    } else {
      for (const [c, size] of balls.slice(0, form === "spreading" ? 4 : 3)) {
        s.ball(c, [size[0] * 1.1, size[1] * 1.1, size[2] * 1.1], rand, 0);
      }
    }
    return s;
  }
  if (form === "cone" || form === "column") {
    const rings: (readonly [number, number])[] =
      form === "cone"
        ? [
            [0.08, 0.46],
            [0.2, 0.5],
            [0.42, 0.36],
            [0.66, 0.22],
            [0.86, 0.1],
          ]
        : [
            [0.08, 0.34],
            [0.26, 0.48],
            [0.5, 0.5],
            [0.74, 0.38],
            [0.92, 0.17],
          ];
    s.hull(
      isNear ? 9 : 5,
      isNear ? rings : rings.filter((_, i) => i % 2 === 0),
      rand,
      [form === "cone" ? 0.1 : 0.08, 1],
      0.09,
    );
    return s;
  }
  if (form === "weeping") {
    s.ball([0, 0.8, 0], [0.34, 0.2, 0.34], rand, isNear ? 1 : 0);
    const curtains = isNear ? 15 : 7;
    for (let i = 0; i < curtains; i += 1) {
      const a = (i / curtains) * Math.PI * 2 + rand() * 0.3;
      const out = 0.38 + rand() * 0.12;
      const w = isNear ? 0.13 : 0.26;
      const [c, d] = [Math.cos(a), Math.sin(a)];
      const [px, pz] = [-d * w, c * w];
      const top: P = [c * 0.18, 0.92, d * 0.18];
      const mid: P = [c * out, 0.66 + rand() * 0.08, d * out];
      const low: P = [c * out * 1.02, 0.14 + rand() * 0.18, d * out * 1.02];
      const [l, q]: [P, P] = [
        [mid[0] - px, mid[1], mid[2] - pz],
        [mid[0] + px, mid[1], mid[2] + pz],
      ];
      s.tri(top, l, q, [1.1, 0.98, 0.98]);
      s.tri(top, q, l, [1.1, 0.98, 0.98]);
      s.tri(l, low, q, [0.98, 0.72, 0.98]);
      s.tri(l, q, low, [0.9, 0.9, 0.66]);
    }
    return s;
  }
  // THE PALM: arching fronds from the head of the trunk.
  const fronds = isNear ? 13 : 7;
  for (let i = 0; i < fronds; i += 1) {
    const a = (i / fronds) * Math.PI * 2 * (isNear ? 2 : 1) + rand() * 0.3;
    const isHigh = isNear && i % 2 === 0;
    const out = isHigh ? 0.36 : 0.48;
    const rise = isHigh ? 0.13 : 0.05;
    const [c, d] = [Math.cos(a), Math.sin(a)];
    const w = isNear ? 0.075 : 0.13;
    const [px, pz] = [-d * w, c * w];
    const root: P = [bend, trunkTop - 0.01, 0];
    const mid: P = [bend + c * out * 0.55, trunkTop + rise, d * out * 0.55];
    const end: P = [bend + c * out, trunkTop - 0.1 + rise * 0.6, d * out];
    // A RIDGE along the middle: both halves hang.
    const [l, q]: [P, P] = [
      [mid[0] - px, mid[1] - 0.03, mid[2] - pz],
      [mid[0] + px, mid[1] - 0.03, mid[2] + pz],
    ];
    for (const [p, t] of [
      [l, 0.86],
      [q, 1.04],
    ] as const) {
      s.tri(root, mid, p, [0.8, t, t]);
      s.tri(root, p, mid, [0.6, t * 0.8, t * 0.8]);
      s.tri(mid, end, p, [t, t, t]);
      s.tri(mid, p, end, [t * 0.8, t * 0.8, t * 0.8]);
    }
  }
  return s;
}

const WIDTH_OVER_HEIGHT: Record<Form, number> = {
  round: 0.7,
  tall: 0.56,
  column: 0.27,
  cone: 0.4,
  spreading: 0.85,
  weeping: 1,
  birch: 0.42,
  palm: 0.45,
  small: 0.8,
  pine: 0.7,
};
const BARK = new THREE.Color(0x6a5c4e);
const TRUNK_COLOUR: Partial<Record<Form, THREE.Color>> = {
  birch: new THREE.Color(0xe4e0d6),
  palm: new THREE.Color(0x9a8a70),
  spreading: new THREE.Color(0x8b8069),
  pine: new THREE.Color(0x85583c),
};

function treeMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ roughness: 1, vertexColors: true });
}

interface FormMeshes {
  readonly near: readonly [THREE.InstancedMesh, THREE.InstancedMesh];
  readonly far: readonly [THREE.InstancedMesh, THREE.InstancedMesh];
  readonly at: readonly number[];
}

/** Splits a shape's triangles by their part: the crown and the wood. */
function split(shape: Shape): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const g = shape.build();
  const [position, normal, shade] = ["position", "normal", "plantShade"].map(
    (key) => g.getAttribute(key),
  ) as [THREE.BufferAttribute, THREE.BufferAttribute, THREE.BufferAttribute];
  return [0, 1].map((part) => {
    const [p, n, c]: number[][] = [[], [], []];
    for (let i = 0; i < position.count; i += 1) {
      if (shade.getY(i) !== part) continue;
      p!.push(position.getX(i), position.getY(i), position.getZ(i));
      n!.push(normal.getX(i), normal.getY(i), normal.getZ(i));
      const s = shade.getX(i);
      c!.push(s, s, s);
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.Float32BufferAttribute(p!, 3));
    out.setAttribute("normal", new THREE.Float32BufferAttribute(n!, 3));
    out.setAttribute("color", new THREE.Float32BufferAttribute(c!, 3));
    return out;
  }) as [THREE.BufferGeometry, THREE.BufferGeometry];
}

export class TrialTreeView {
  readonly object = new THREE.Group();
  private readonly crown = treeMaterial();
  private forms: FormMeshes[] = [];
  private data: Float32Array = new Float32Array();
  private sortedAt: THREE.Vector3 | undefined;
  count = 0;

  constructor() {
    this.object.name = "trial-trees";
  }

  build(data: Float32Array): void {
    this.data = data;
    this.count = data.length / TRIAL_TREE_FIELDS;
    this.sortedAt = undefined;
    for (const { near, far } of this.forms) {
      for (const mesh of [...near, ...far]) mesh.dispose();
    }
    this.object.clear();
    this.forms = [];
    TRIAL_TREE_FORMS.forEach((form, f) => {
      const at: number[] = [];
      for (let i = 0; i < data.length; i += TRIAL_TREE_FIELDS) {
        if (data[i] === f) at.push(i);
      }
      if (at.length === 0) return;
      const meshes = (isNear: boolean) =>
        split(treeShape(form, isNear, WIDTH_OVER_HEIGHT[form])).map(
          (geometry, part) => {
            const mesh = new THREE.InstancedMesh(
              geometry,
              this.crown,
              at.length,
            );
            mesh.count = 0;
            mesh.frustumCulled = false;
            mesh.receiveShadow = true;
            mesh.castShadow = true;
            mesh.name = `trial-tree-${form}-${part === 0 ? "crown" : "wood"}`;
            mesh.userData["cosmetic"] = true;
            mesh.userData["trialTrees"] = true;
            mesh.raycast = () => undefined;
            mesh.setColorAt(0, BARK);
            this.object.add(mesh);
            return mesh;
          },
        ) as unknown as readonly [THREE.InstancedMesh, THREE.InstancedMesh];
      this.forms.push({ near: meshes(true), far: meshes(false), at });
    });
  }

  stats(): Record<string, number> {
    let [triangles, calls] = [0, 0];
    for (const { near, far } of this.forms) {
      for (const mesh of [...near, ...far]) {
        if (mesh.count === 0) continue;
        calls += 1;
        triangles +=
          (mesh.count * mesh.geometry.getAttribute("position").count) / 3;
      }
    }
    return { trees: this.count, triangles, calls };
  }

  follow(eye: THREE.Vector3): void {
    if (this.sortedAt !== undefined && this.sortedAt.distanceTo(eye) < STEP_M) {
      return;
    }
    this.sortedAt = eye.clone();
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const leaf = new THREE.Color();
    for (const { near, far, at } of this.forms) {
      const form = TRIAL_TREE_FORMS[this.data[at[0]!]!]!;
      const wood = TRUNK_COLOUR[form] ?? BARK;
      let [n, m] = [0, 0];
      for (const i of at) {
        const [, x, h, y, yaw, tall, wide, rgb] = this.data.subarray(
          i,
          i + TRIAL_TREE_FIELDS,
        ) as unknown as readonly number[];
        const isNear = Math.hypot(x! - eye.x, h! - eye.y, -y! - eye.z) < NEAR_M;
        const [meshes, slot] = isNear ? [near, n++] : [far, m++];
        turn.setFromAxisAngle(up, yaw!);
        matrix.compose(
          new THREE.Vector3(x!, h! - 0.05, -y!),
          turn,
          new THREE.Vector3(wide!, tall!, wide!),
        );
        leaf.setHex(rgb!).multiplyScalar(0.84 + 0.3 * ((yaw! * 7.3) % 1));
        meshes[0].setMatrixAt(slot, matrix);
        meshes[0].setColorAt(slot, leaf);
        meshes[1].setMatrixAt(slot, matrix);
        meshes[1].setColorAt(slot, wood);
      }
      for (const [meshes, count] of [
        [near, n],
        [far, m],
      ] as const) {
        for (const mesh of meshes) {
          mesh.count = count;
          mesh.visible = count > 0;
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor !== null)
            mesh.instanceColor.needsUpdate = true;
        }
      }
    }
  }
}
