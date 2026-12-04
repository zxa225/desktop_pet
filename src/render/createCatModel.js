import * as THREE from "../../node_modules/three/build/three.module.js";

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.78,
    metalness: 0.02,
    flatShading: false,
  });
}

function addMesh(parent, geo, material, pos, rot, scale, name) {
  const mesh = new THREE.Mesh(geo, material);
  if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
  if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
  if (scale) mesh.scale.set(scale[0], scale[1], scale[2]);
  if (name) mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  parent.add(mesh);
  return mesh;
}

/**
 * Build a stylized hierarchical cat. Transparent scene — no photo backdrop.
 * @param {"xiaoshazi"|"kenken"} id
 * @param {"q"|"realistic3d"} style
 */
export function createCatModel(id, style = "q") {
  const q = style === "q";
  const root = new THREE.Group();
  root.name = `cat_${id}_${style}`;

  const rig = {
    root,
    body: new THREE.Group(),
    chest: new THREE.Group(),
    head: new THREE.Group(),
    tail: new THREE.Group(),
    legFL: new THREE.Group(),
    legFR: new THREE.Group(),
    legBL: new THREE.Group(),
    legBR: new THREE.Group(),
    earL: new THREE.Group(),
    earR: new THREE.Group(),
  };

  // palette
  let orange, cream, white, nose, eye;
  if (id === "kenken") {
    orange = 0xd2a06a; // cream-ginger
    cream = 0xe0b888;
    white = 0xf7f4ef;
    nose = 0xf2a0b0;
    eye = 0xb87333;
  } else {
    orange = 0xe0893a;
    cream = 0xf0a85a;
    white = 0xffffff;
    nose = 0xf2a0b0;
    eye = 0xc59c3b;
  }

  const mOrange = mat(orange);
  const mCream = mat(cream);
  const mWhite = mat(white);
  const mNose = mat(nose, { roughness: 0.45 });
  const mEye = mat(eye, { roughness: 0.35 });
  const mPupil = mat(0x1a120c, { roughness: 0.4 });
  const mStripe = mat(id === "kenken" ? 0xc48a4e : 0xc46a22);

  // proportions
  const headScale = q ? 1.28 : 1.05;
  const bodyThick = q ? (id === "xiaoshazi" ? 1.12 : 0.92) : id === "xiaoshazi" ? 1.08 : 0.9;
  const legLen = id === "kenken" ? (q ? 0.55 : 0.62) : q ? 0.85 : 0.95;
  const legThick = id === "kenken" ? 1.15 : 1.0;

  root.add(rig.body);
  rig.body.position.set(0, 0.55 * legLen + 0.35, 0);

  // torso
  const bodyGeo = new THREE.SphereGeometry(0.42 * bodyThick, 20, 16);
  bodyGeo.scale(1.15, 0.85, 0.75);
  addMesh(rig.body, bodyGeo, id === "kenken" ? mWhite : mOrange, [0, 0, 0], null, null, "torso");

  // belly / chest white
  const chestGeo = new THREE.SphereGeometry(0.28, 16, 12);
  chestGeo.scale(0.85, 1.0, 0.7);
  addMesh(rig.body, chestGeo, mWhite, [0.12, -0.05, 0.12], null, null, "chestFur");

  // kenken flank patch / xiaoshazi stays orange sides
  if (id === "kenken") {
    const patch = new THREE.SphereGeometry(0.16, 12, 10);
    addMesh(rig.body, patch, mCream, [-0.12, 0.05, 0.28], null, [1.2, 1, 0.7], "flankPatch");
  } else {
    // soft stripe blobs
    for (const z of [-0.22, 0, 0.22]) {
      const s = new THREE.SphereGeometry(0.07, 8, 8);
      addMesh(rig.body, s, mStripe, [-0.05, 0.12, z], null, [1.6, 0.5, 0.7], "stripe");
    }
  }

  // head
  rig.body.add(rig.head);
  rig.head.position.set(0.38, 0.28, 0);
  const headGeo = new THREE.SphereGeometry(0.28 * headScale, 20, 16);
  addMesh(
    rig.head,
    headGeo,
    id === "kenken" ? mWhite : mOrange,
    [0, 0, 0],
    null,
    null,
    "head"
  );

  // face mask / blaze
  if (id === "kenken") {
    addMesh(rig.head, new THREE.SphereGeometry(0.2 * headScale, 14, 12), mCream, [-0.02, 0.08, 0], null, [0.95, 0.7, 1.05], "mask");
    addMesh(rig.head, new THREE.SphereGeometry(0.12 * headScale, 12, 10), mWhite, [0.12, 0.0, 0], null, [0.7, 1.1, 0.85], "blaze");
  } else {
    addMesh(rig.head, new THREE.SphereGeometry(0.14 * headScale, 12, 10), mWhite, [0.14, -0.02, 0], null, [0.8, 0.9, 1.0], "muzzle");
  }

  // ears
  rig.head.add(rig.earL);
  rig.head.add(rig.earR);
  rig.earL.position.set(-0.02, 0.22 * headScale, 0.14);
  rig.earR.position.set(-0.02, 0.22 * headScale, -0.14);
  const earGeo = new THREE.ConeGeometry(0.09 * headScale, 0.16 * headScale, 10);
  addMesh(rig.earL, earGeo, id === "kenken" ? mCream : mOrange, [0, 0.06, 0], [-0.2, 0, 0.15]);
  addMesh(rig.earR, earGeo, id === "kenken" ? mCream : mOrange, [0, 0.06, 0], [-0.2, 0, -0.15]);
  addMesh(rig.earL, new THREE.ConeGeometry(0.05 * headScale, 0.1 * headScale, 8), mWhite, [0.01, 0.04, 0], [-0.2, 0, 0.15]);
  addMesh(rig.earR, new THREE.ConeGeometry(0.05 * headScale, 0.1 * headScale, 8), mWhite, [0.01, 0.04, 0], [-0.2, 0, -0.15]);

  // eyes
  const eyeY = 0.04;
  const eyeZ = 0.11 * headScale;
  addMesh(rig.head, new THREE.SphereGeometry(0.055 * headScale, 12, 10), mEye, [0.18, eyeY, eyeZ]);
  addMesh(rig.head, new THREE.SphereGeometry(0.055 * headScale, 12, 10), mEye, [0.18, eyeY, -eyeZ]);
  addMesh(rig.head, new THREE.SphereGeometry(0.025 * headScale, 10, 8), mPupil, [0.225, eyeY, eyeZ]);
  addMesh(rig.head, new THREE.SphereGeometry(0.025 * headScale, 10, 8), mPupil, [0.225, eyeY, -eyeZ]);

  // nose
  addMesh(rig.head, new THREE.SphereGeometry(0.03 * headScale, 10, 8), mNose, [0.27, -0.02, 0], null, [1, 0.7, 0.8]);

  // legs
  const legParent = rig.body;
  const legY = -0.28;
  const places = [
    [rig.legFL, 0.18, legY, 0.16],
    [rig.legFR, 0.18, legY, -0.16],
    [rig.legBL, -0.22, legY, 0.16],
    [rig.legBR, -0.22, legY, -0.16],
  ];
  for (const [g, x, y, z] of places) {
    legParent.add(g);
    g.position.set(x, y, z);
    const upper = new THREE.CapsuleGeometry(0.07 * legThick, 0.22 * legLen, 4, 8);
    addMesh(g, upper, id === "kenken" ? mWhite : mOrange, [0, -0.14 * legLen, 0]);
    const paw = new THREE.SphereGeometry(0.08 * legThick, 10, 8);
    addMesh(g, paw, mWhite, [0.02, -0.28 * legLen, 0], null, [1.1, 0.7, 1.2], "paw");
  }

  // tail
  rig.body.add(rig.tail);
  rig.tail.position.set(-0.4, 0.1, 0);
  const tailMat = id === "kenken" ? mCream : mOrange;
  const t1 = addMesh(rig.tail, new THREE.CapsuleGeometry(0.06, 0.22, 4, 8), tailMat, [-0.12, 0.05, 0], [0, 0, 1.0]);
  const t2g = new THREE.Group();
  rig.tail.add(t2g);
  t2g.position.set(-0.24, 0.12, 0);
  addMesh(t2g, new THREE.CapsuleGeometry(0.05, 0.2, 4, 8), id === "kenken" ? mCream : mStripe, [-0.1, 0.05, 0], [0, 0, 0.9]);
  rig.tailTip = t2g;

  // store rest poses
  root.userData.rig = rig;
  root.userData.id = id;
  root.userData.style = style;
  root.userData.base = {
    bodyY: rig.body.position.y,
    headRot: [0, 0, 0],
    bodyRot: [0, 0, 0],
  };

  // face +Z is side; we want cat looking +X (screen right when facing=1).
  // Model built along +X as forward.
  root.scale.setScalar(q ? 58 : 52);
  return root;
}
