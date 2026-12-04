import * as THREE from "three";
import { CAT_SIZE } from "../core/config.js";
import { actionToClip, loadClipLibrary, createSpriteAnimator } from "./spriteAnim.js";

function poseDir(id, style) {
  return `../assets/cats/poses/${id}_${style}`;
}

function makePlane(map, h) {
  const aspect = map?.userData?.aspect || 1;
  const geo = new THREE.PlaneGeometry(h * aspect, h);
  const mat = new THREE.MeshBasicMaterial({
    map: map || null,
    transparent: true,
    opacity: 1,
    alphaTest: 0.12,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = h * 0.5;
  return mesh;
}

function applyMapToMesh(mesh, map, baseH) {
  if (!mesh || !map) return;
  if (mesh.material.map !== map) {
    mesh.material.map = map;
    mesh.material.needsUpdate = true;
  }
  const aspect = map.userData.aspect || 1;
  const w = baseH * aspect;
  const hw = w / 2;
  const hh = baseH / 2;
  const pos = mesh.geometry.attributes.position;
  // update plane extents without full rebuild when possible
  if (pos && pos.count >= 4) {
    // PlaneGeometry default: -w/2..w/2, -h/2..h/2 — recreate if aspect changed a lot
    const curW = Math.abs(pos.getX(0)) * 2;
    if (Math.abs(curW - w) > 0.01) {
      mesh.geometry.dispose();
      mesh.geometry = new THREE.PlaneGeometry(w, baseH);
    }
  } else {
    mesh.geometry.dispose();
    mesh.geometry = new THREE.PlaneGeometry(w, baseH);
  }
  void hw;
  void hh;
}

/**
 * Photoreal / Q billboard driven by SpriteAnimator (clips + transitions + crossfade).
 */
export async function createRealCatBillboard(id, style = "q") {
  const dir = poseDir(id, style);
  const clips = await loadClipLibrary(dir);
  const animator = createSpriteAnimator(clips, {
    stridePx: id === "kenken" ? 5.5 : 6.5,
    crossfadeSec: 0.14,
  });

  // Plane height in local units; root.scale maps 1 unit → CAT_SIZE screen px (ortho).
  const h = 1;
  const boot = clips.sit?.frames?.[0] || clips.walk?.frames?.[0] || Object.values(clips)[0]?.frames?.[0];
  if (!boot) throw new Error(`no clips for ${id}_${style}`);

  const clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e6);
  const mesh = makePlane(boot, h);
  const meshFade = makePlane(boot, h);
  mesh.material.clippingPlanes = [clipPlane];
  meshFade.material.clippingPlanes = [clipPlane];
  meshFade.visible = false;
  meshFade.material.opacity = 0;
  meshFade.material.alphaTest = 0.02;

  const pivot = new THREE.Group();
  pivot.add(mesh);
  pivot.add(meshFade);

  const root = new THREE.Group();
  root.add(pivot);
  // Ortho camera uses screen pixels: visual height ≈ CAT_SIZE.
  root.scale.setScalar(CAT_SIZE);
  root.userData = {
    id,
    style,
    kind: "billboard",
    mesh,
    meshFade,
    clipPlane,
    pivot,
    animator,
    clips,
    baseH: h,
    baseY: 0,
    textureFacing: 1,
    lastAction: null,
    lastTimeSec: null,
  };
  return root;
}

function facingScaleX(root, facing) {
  const art = root.userData.textureFacing ?? 1;
  const want = facing >= 0 ? 1 : -1;
  return want * art;
}

/**
 * @param {import("three").Object3D} root
 * @param {string} action
 * @param {number} timeSec
 * @param {{ facing?: number, dragging?: boolean, walkDistance?: number, moving?: boolean }} opts
 */
export function animateRealCatBillboard(root, action, timeSec, opts = {}) {
  if (!root?.userData?.mesh || !root.userData.animator) return;
  const { mesh, meshFade, clipPlane, pivot, animator, baseH } = root.userData;
  if (clipPlane) {
    // Keep clip plane attached permanently (avoids shader recompilation); push far away when inactive.
    clipPlane.constant = opts.clipBottomWorldY != null ? -opts.clipBottomWorldY : 1e6;
  }
  const facing = opts.facing ?? 1;
  const sx = facingScaleX(root, facing);

  const prev = root.userData.lastTimeSec;
  const dt = prev == null ? 1 / 60 : Math.min(0.05, Math.max(0, timeSec - prev));
  root.userData.lastTimeSec = timeSec;

  let targetClip = actionToClip(action);
  if (opts.dragging) targetClip = "sit";
  // look_around: hysteresis so we don't thrash sit/back every frame
  if (action === "look_around" && !opts.dragging) {
    const prev = root.userData.lookClip || "sit";
    const wave = Math.sin(timeSec * 1.1);
    if (prev === "sit" && wave > 0.7) root.userData.lookClip = "back";
    else if (prev === "back" && wave < 0.2) root.userData.lookClip = "sit";
    targetClip = root.userData.lookClip || "sit";
  }

  const disp = animator.update(dt, {
    targetClip,
    walkDistance: opts.walkDistance ?? 0,
  });

  applyMapToMesh(mesh, disp.mapA, baseH);
  mesh.material.opacity = disp.fade > 0 ? 1 - disp.fade : 1;
  mesh.material.transparent = true;
  mesh.material.alphaTest = disp.fade > 0 ? 0.02 : 0.12;
  mesh.visible = true;

  if (disp.fade > 0 && disp.mapB) {
    applyMapToMesh(meshFade, disp.mapB, baseH);
    meshFade.material.opacity = disp.fade;
    meshFade.visible = true;
  } else {
    meshFade.visible = false;
    meshFade.material.opacity = 0;
  }

  pivot.scale.x = sx;
  pivot.scale.y = 1;
  pivot.position.y = 0;
  mesh.scale.set(1, 1, 1);
  meshFade.scale.set(1, 1, 1);
  root.rotation.y = 0;

  // Keep feet on root.position (set by PetRenderer); never overwrite root.y.
  mesh.position.y = baseH * 0.5;
  meshFade.position.y = baseH * 0.5;
  mesh.rotation.z = 0;
  meshFade.rotation.z = 0;

  if (opts.dragging) {
    pivot.position.y = 0.04;
    mesh.rotation.z = sx >= 0 ? -0.12 : 0.12;
    meshFade.rotation.z = mesh.rotation.z;
    return;
  }

  if (disp.isWalk) {
    mesh.position.y = baseH * 0.5;
    meshFade.position.y = baseH * 0.5;
    return;
  }

  // Snack / litter leap up & jump down: crouch -> airborne stretch & pitch -> landing squash.
  // Note: mesh is inside pivot (which already applies scale.x = sx), so positive
  // rotation.z always pitches nose-UP and negative rotation.z always pitches nose-DOWN.
  if (
    action === "snack_jump" ||
    action === "snack_dismount" ||
    action === "litter_jump_up" ||
    action === "litter_dismount"
  ) {
    const t = Math.max(0, Math.min(1, opts.jumpProgress ?? 0.5));
    const isDown = action === "snack_dismount" || action === "litter_dismount";
    let sy = 1;
    let sxMul = 1;
    let pitch = 0;
    if (t < 0.16) {
      // Anticipation crouch before springing
      const k = Math.sin((t / 0.16) * Math.PI);
      sy = 1 - 0.16 * k;
      sxMul = 1 + 0.12 * k;
      pitch = isDown ? -0.08 * k : 0.08 * k;
    } else if (t < 0.86) {
      // Airborne arc: nose up at takeoff -> nose down into landing
      const u = (t - 0.16) / 0.7;
      const air = Math.sin(u * Math.PI);
      sy = 1 + 0.08 * air;
      sxMul = 1 - 0.05 * air;
      pitch = isDown ? 0.22 * (1 - u) - 0.34 * u : 0.26 * (1 - u) - 0.14 * u;
    } else {
      // Soft landing squash & rebound
      const k = Math.sin(((t - 0.86) / 0.14) * Math.PI);
      sy = 1 - 0.18 * k;
      sxMul = 1 + 0.14 * k;
      pitch = 0;
    }
    pivot.scale.y = sy;
    pivot.scale.x = sx * sxMul;
    mesh.rotation.z = pitch;
    meshFade.rotation.z = pitch;
    return;
  }

  // Dive head-first into the top-entry litter hole (bottom clipped at the bucket rim).
  if (action === "litter_enter") {
    const t = Math.max(0, Math.min(1, opts.jumpProgress ?? 0));
    const dive = Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.5);
    pivot.scale.y = 1 + 0.06 * dive;
    pivot.scale.x = sx * (1 - 0.08 * dive);
    mesh.rotation.z = -0.26 * dive;
    meshFade.rotation.z = mesh.rotation.z;
    return;
  }

  // Emerge upward out of the top-entry litter hole (bottom clipped at the bucket rim).
  if (action === "litter_emerge") {
    const t = Math.max(0, Math.min(1, opts.jumpProgress ?? 0));
    const settle = 1 - t;
    pivot.scale.y = 1 + 0.04 * Math.sin(t * Math.PI);
    pivot.scale.x = sx * (1 - 0.04 * Math.sin(t * Math.PI));
    mesh.rotation.z = 0.09 * settle;
    meshFade.rotation.z = mesh.rotation.z;
    return;
  }

  // Right-front-paw scratching along the litter rim: lean nose-down toward the rim
  // in sync with the 8-frame paw-raking cycle (fps=11 -> ~0.73s per rake).
  if (action === "litter_scratch" || action === "litter_no_cover") {
    const scrape = Math.sin(timeSec * 8.6);
    const press = Math.max(0, -scrape);
    pivot.scale.y = 1 - 0.03 * press;
    pivot.scale.x = sx * (1 + 0.02 * press);
    mesh.rotation.z = -0.11 - 0.045 * press;
    meshFade.rotation.z = mesh.rotation.z;
    return;
  }

  if (
    disp.baseClip === "sleep" ||
    disp.baseClip === "belly" ||
    disp.baseClip === "groom" ||
    disp.baseClip === "pounce" ||
    disp.baseClip === "eat"
  ) {
    return;
  }
  if (disp.baseClip === "sit" || disp.baseClip === "sit_side") {
    const s = 1 + Math.sin(timeSec * 2.0) * 0.004;
    pivot.scale.y = s;
    pivot.scale.x = sx * s;
  }
}
