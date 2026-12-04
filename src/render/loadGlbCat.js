import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const loader = new GLTFLoader();

/** Our action id → candidate clip name fragments (case-insensitive) */
const ACTION_CLIP_ALIASES = {
  idle_sit: ["idle_sit", "sit", "idle", "sitting"],
  idle_stand: ["idle_stand", "stand", "idle"],
  idle_loaf: ["loaf", "idle_loaf", "sit", "idle"],
  walk: ["walk", "run_walk", "locomotion"],
  run: ["run", "walk"],
  sleep: ["sleep", "lie", "lay"],
  groom: ["groom", "lick", "idle"],
  look_around: ["look", "look_around", "idle"],
  aff_belly_up: ["belly", "belly_up", "roll", "idle"],
  aff_rub_feet: ["rub", "walk", "idle"],
  curious_check: ["curious", "walk", "look", "idle"],
  feeder_rush: ["run", "walk"],
  hint_lick_bowl: ["eat", "lick", "sit", "idle"],
  hint_snack_box: ["jump", "sit", "idle"],
  food_bully: ["eat", "sit", "idle"],
  swat: ["swat", "attack", "hit", "idle"],
  ambush_pounce: ["pounce", "jump", "attack", "run"],
  confront_forward: ["confront", "idle_sit", "sit", "idle"],
  confront_stare: ["stare", "sit", "idle"],
  litter_approach: ["walk", "run"],
  litter_jump_up: ["pounce", "jump", "idle"],
  litter_enter: ["pounce", "sit", "idle"],
  litter_inside: ["sit", "idle"],
  litter_emerge: ["sit", "pounce", "idle"],
  litter_scratch: ["groom", "dig", "scratch", "sit", "idle"],
  litter_dismount: ["pounce", "jump", "walk", "idle"],
  litter_no_cover: ["groom", "sit", "idle"],
  eaten_away: ["sad", "sit", "idle"],
};

const MANIFEST_URL = "../assets/cats/glb/manifest.json";

/** @type {Promise<object|null>|null} */
let manifestPromise = null;

function loadManifest() {
  if (!manifestPromise) {
    manifestPromise = fetch(MANIFEST_URL)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return manifestPromise;
}

function resolveGlbUrl(id, style, manifest) {
  const base = "../assets/cats/glb";
  const urls = [];
  const entry = manifest?.[id];
  if (typeof entry === "string") {
    urls.push(entry.includes("/") ? entry : `${base}/${entry}`);
  } else if (entry && typeof entry === "object") {
    const named = entry[style] || entry.default || entry.q || entry.realistic3d;
    if (named) urls.push(named.includes("/") ? named : `${base}/${named}`);
  }
  // only probe conventional names if manifest explicitly enables scan
  if (manifest?.scanFiles === true) {
    urls.push(`${base}/${id}_${style}.glb`, `${base}/${id}.glb`);
  }
  return [...new Set(urls)];
}

function tryLoadWithTimeout(url, ms = 2500) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    const timer = setTimeout(() => finish(null), ms);
    loader.load(
      url,
      (gltf) => {
        clearTimeout(timer);
        finish(gltf);
      },
      undefined,
      () => {
        clearTimeout(timer);
        finish(null);
      }
    );
  });
}

function fitToHeight(root, targetH = 1.05) {
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  box.getSize(size);
  const h = Math.max(size.y, 0.001);
  const s = targetH / h;
  root.scale.multiplyScalar(s);
  const box2 = new THREE.Box3().setFromObject(root);
  root.position.y -= box2.min.y;
}

function buildActionMap(mixer, clips) {
  const byName = new Map();
  for (const clip of clips) {
    byName.set(clip.name.toLowerCase(), clip);
  }

  const actions = {};
  for (const [actionId, aliases] of Object.entries(ACTION_CLIP_ALIASES)) {
    let found = null;
    for (const alias of aliases) {
      for (const [name, clip] of byName) {
        if (name === alias || name.includes(alias)) {
          found = mixer.clipAction(clip);
          break;
        }
      }
      if (found) break;
    }
    actions[actionId] = found;
  }
  if (clips[0]) {
    const fallback = mixer.clipAction(clips[0]);
    for (const key of Object.keys(ACTION_CLIP_ALIASES)) {
      if (!actions[key]) actions[key] = fallback;
    }
  }
  return actions;
}

/**
 * Load cat .glb if listed in manifest. Returns null when unavailable.
 * @param {"xiaoshazi"|"kenken"} id
 * @param {"q"|"realistic3d"} style
 */
export async function loadGlbCat(id, style = "q") {
  const manifest = await loadManifest();
  const urls = resolveGlbUrl(id, style, manifest || {});
  // No manifest entries → skip GLB instantly (avoid file:// probe hang)
  if (!urls.length) return null;

  let gltf = null;
  let usedUrl = "";
  for (const url of urls) {
    gltf = await tryLoadWithTimeout(url, 3000);
    if (gltf) {
      usedUrl = url;
      break;
    }
  }
  if (!gltf) return null;

  const root = new THREE.Group();
  root.name = `glb_${id}_${style}`;
  const model = gltf.scene;
  root.add(model);

  fitToHeight(model, style === "q" ? 1.12 : 1.05);
  root.scale.setScalar(style === "q" ? 46 : 42);

  const mixer = new THREE.AnimationMixer(model);
  const actions = buildActionMap(mixer, gltf.animations || []);

  root.userData = {
    id,
    style,
    kind: "glb",
    mixer,
    actions,
    currentAction: null,
    currentActionId: "",
    yawOffset: Math.PI,
    source: usedUrl,
    clipNames: (gltf.animations || []).map((c) => c.name),
  };

  const idle = actions.idle_sit || actions.idle_stand;
  if (idle) {
    idle.reset().fadeIn(0.2).play();
    root.userData.currentAction = idle;
    root.userData.currentActionId = "idle_sit";
  }

  console.info(`[glb] loaded ${usedUrl}`, root.userData.clipNames);
  return root;
}

/**
 * @param {THREE.Object3D} root
 * @param {string} actionId
 * @param {number} dt
 * @param {{ facing?: number, dragging?: boolean }} opts
 */
export function animateGlbCat(root, actionId, dt, opts = {}) {
  if (!root?.userData || root.userData.kind !== "glb") return;
  const { mixer, actions, yawOffset } = root.userData;
  const facing = opts.facing ?? 1;

  const yaw = (facing >= 0 ? 0 : Math.PI) + (yawOffset || 0);
  root.rotation.y = yaw;

  if (opts.dragging) {
    root.rotation.z = facing >= 0 ? -0.1 : 0.1;
  } else {
    root.rotation.z = 0;
  }

  const next = actions[actionId] || actions.idle_sit || actions.walk;
  if (next && root.userData.currentActionId !== actionId) {
    const prev = root.userData.currentAction;
    if (prev && prev !== next) prev.fadeOut(0.2);
    next.reset().setEffectiveTimeScale(1).fadeIn(0.2).play();
    next.setLoop(THREE.LoopRepeat, Infinity);
    if (["swat", "ambush_pounce"].includes(actionId)) {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
    }
    root.userData.currentAction = next;
    root.userData.currentActionId = actionId;
  }

  mixer?.update(dt);
}
