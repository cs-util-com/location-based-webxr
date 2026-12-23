/**
 * The three things that stand in the scene of `ar-gestures.html`: a model, a
 * picture and a pin, built in code so that the page loads nothing.
 *
 * Sidecar: `gesture-bodies.ts.md`.
 */
import * as THREE from "three";
import type { GestureItemId } from "./gesture-items";

const RED = 0xe0473c;

function mesh(
  geometry: THREE.BufferGeometry,
  color: number,
  y: number,
): THREE.Mesh {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
  const made = new THREE.Mesh(geometry, material);
  made.position.y = y;
  return made;
}

/** A small statue: a head with a nose, so that one sees where it faces. */
function modelBody(): THREE.Object3D {
  const body = new THREE.Group();
  const nose = mesh(new THREE.ConeGeometry(0.05, 0.16, 20), 0xd9a441, 1.02);
  nose.rotation.x = Math.PI / 2;
  nose.position.z = 0.2;
  body.add(
    mesh(new THREE.BoxGeometry(0.56, 0.12, 0.56), 0x6f8296, 0.06),
    mesh(new THREE.CylinderGeometry(0.11, 0.2, 0.7, 32), 0x8fa3b8, 0.47),
    mesh(new THREE.SphereGeometry(0.17, 32, 20), 0xd9a441, 1),
    nose,
  );
  return body;
}

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;

/** What `draw` paints, as a plane with a plain back. */
function plate(
  size: { readonly widthM: number; readonly heightM: number; back: number },
  draw: Draw,
): THREE.Object3D {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = Math.round((1024 * size.heightM) / size.widthM);
  const g = canvas.getContext("2d");
  if (g === null) throw new Error("no 2D canvas for the items' pictures");
  draw(g, canvas.width, canvas.height);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const geometry = new THREE.PlaneGeometry(size.widthM, size.heightM);
  const both = new THREE.Group();
  both.add(
    new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map })),
    new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({ color: size.back, side: THREE.BackSide }),
    ),
  );
  return both;
}

const drawLandscape: Draw = (g, w, h) => {
  const sky = g.createLinearGradient(0, 0, 0, h * 0.7);
  sky.addColorStop(0, "#3a7bbf");
  sky.addColorStop(1, "#f6d9a8");
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  g.fillStyle = "#fff3c4";
  g.beginPath();
  g.arc(w * 0.72, h * 0.3, 58, 0, 7);
  g.fill();
  const ridge = (color: string, points: readonly number[]) => {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(0, h);
    points.forEach((y, i) => g.lineTo((w * i) / (points.length - 1), h * y));
    g.lineTo(w, h);
    g.fill();
  };
  ridge("#5f7f8f", [0.62, 0.4, 0.55, 0.38, 0.58, 0.5]);
  ridge("#3f6b52", [0.7, 0.62, 0.74, 0.6, 0.72, 0.64]);
  ridge("#28483a", [0.86, 0.8, 0.88, 0.84, 0.78, 0.86]);
  g.lineWidth = 36;
  g.strokeStyle = "#ffffff";
  g.strokeRect(18, 18, w - 36, h - 36);
};

const drawSign: Draw = (g, w, h) => {
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, w, h);
  g.lineWidth = 32;
  g.strokeStyle = "#e0473c";
  g.strokeRect(16, 16, w - 32, h - 32);
  g.fillStyle = "#1b2430";
  g.font = "bold 180px system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("Meet here", w / 2, h / 2 + 8);
};

/** A framed landscape, standing on its lower edge. */
function pictureBody(): THREE.Object3D {
  const picture = plate(
    { widthM: 1, heightM: 0.75, back: 0x3b4652 },
    drawLandscape,
  );
  picture.position.y = 0.375;
  const body = new THREE.Group();
  body.add(picture);
  return body;
}

/** A post with a sign that reads from the front. */
function pinBody(): THREE.Object3D {
  const sign = plate({ widthM: 0.62, heightM: 0.24, back: 0x7a2a24 }, drawSign);
  sign.position.set(0, 0.76, 0.03);
  const body = new THREE.Group();
  body.add(
    mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.9, 12), RED, 0.45),
    mesh(new THREE.SphereGeometry(0.06, 20, 12), RED, 0.94),
    sign,
  );
  return body;
}

const BODIES: Readonly<Record<GestureItemId, () => THREE.Object3D>> = {
  model: modelBody,
  picture: pictureBody,
  pin: pinBody,
};

export interface GestureBody {
  /** One metre at its largest side, its base at the origin, facing +z. */
  readonly body: THREE.Object3D;
  /** Its outline at that size, from any side. */
  readonly halfWidth: number;
  readonly height: number;
}

export function gestureBody(id: GestureItemId): GestureBody {
  const made = BODIES[id]();
  const size = new THREE.Box3()
    .setFromObject(made)
    .getSize(new THREE.Vector3());
  made.scale.setScalar(1 / Math.max(size.x, size.y, size.z));
  const body = new THREE.Group();
  body.add(made);
  const { min, max } = new THREE.Box3().setFromObject(body);
  return {
    body,
    halfWidth: Math.max(-min.x, max.x, -min.z, max.z),
    height: max.y,
  };
}
