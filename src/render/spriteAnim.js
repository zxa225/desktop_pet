import { loadChromaTexture } from "./chromaTexture.js";

const LOCOMOTION = new Set([
  "walk",
  "run",
  "sneak",
  "feeder_rush",
  "curious_check",
  "aff_rub_feet",
  "hint_snack_box",
  "snack_approach",
]);

/** Logical CatAgent action → looping clip name */
export function actionToClip(action) {
  if (LOCOMOTION.has(action)) return "walk";
  switch (action) {
    case "aff_belly_up":
      return "belly";
    case "groom":
      return "groom";
    case "ambush_pounce":
    case "swat":
    case "snack_jump":
    case "snack_dismount":
      return "pounce";
    case "hint_lick_bowl":
    case "food_bully":
    case "eat":
      return "eat";
    case "sleep":
    case "idle_loaf":
    case "litter_no_cover":
      return "sleep";
    case "look_around":
    case "snack_sit":
      return "sit";
    case "confront_forward":
    case "confront_stare":
    case "eaten_away":
      return "sit_side";
    default:
      return "sit";
  }
}

/** fromClip|toClip → single transition clip name */
const TRANSITION_TABLE = {
  "sit|walk": "sit_to_walk",
  "groom|walk": "sit_to_walk",
  "sit_side|walk": "sit_to_walk",
  "eat|walk": "sit_to_walk",
  "back|walk": "sit_to_walk",
  "walk|sit": "walk_to_sit",
  "walk|groom": "walk_to_sit",
  "walk|sit_side": "walk_to_sit",
  "walk|eat": "walk_to_sit",
  "walk|back": "walk_to_sit",
  "pounce|sit": "walk_to_sit",
  "pounce|groom": "walk_to_sit",
  "sit|sleep": "sit_to_sleep",
  "groom|sleep": "sit_to_sleep",
  "sit_side|sleep": "sit_to_sleep",
  "eat|sleep": "sit_to_sleep",
  "back|sleep": "sit_to_sleep",
  "sleep|sit": "sleep_to_sit",
  "sleep|groom": "sleep_to_sit",
  "sleep|sit_side": "sleep_to_sit",
  "sleep|eat": "sleep_to_sit",
  "sleep|back": "sleep_to_sit",
  "sit|belly": "sit_to_belly",
  "groom|belly": "sit_to_belly",
  "sit_side|belly": "sit_to_belly",
  "eat|belly": "sit_to_belly",
  "back|belly": "sit_to_belly",
  "belly|sit": "belly_to_sit",
  "belly|groom": "belly_to_sit",
  "belly|sit_side": "belly_to_sit",
  "belly|eat": "belly_to_sit",
  "belly|back": "belly_to_sit",
};

function transitionName(fromClip, toClip) {
  if (!fromClip || fromClip === toClip) return null;
  return TRANSITION_TABLE[`${fromClip}|${toClip}`] || null;
}

async function tryLoadFrame(dir, name) {
  try {
    return await loadChromaTexture(`${dir}/${name}`);
  } catch {
    return null;
  }
}

async function loadNumberedFrames(dir, prefix, max = 16) {
  const frames = [];
  for (let i = 0; i < max; i++) {
    const tex = await tryLoadFrame(dir, `${prefix}${i}.jpg`);
    if (!tex) break;
    frames.push(tex);
  }
  return frames;
}

const LOOP_SPECS = [
  { name: "sit", fps: 4 },
  { name: "groom", fps: 7 },
  { name: "belly", fps: 6 },
  { name: "pounce", fps: 10 },
  { name: "eat", fps: 6 },
  { name: "sit_side", fps: 6 },
  { name: "sleep", fps: 4 },
  { name: "back", fps: 4 },
  { name: "stand", fps: 4 },
];

const TRANSITION_NAMES = [
  "sit_to_walk",
  "walk_to_sit",
  "sit_to_sleep",
  "sleep_to_sit",
  "sit_to_belly",
  "belly_to_sit",
];

/**
 * Load clip library from a pose pack directory (parallel across clip types).
 * @param {string} dir
 */
export async function loadClipLibrary(dir) {
  /** @type {Record<string, { frames: import("three").Texture[], loop: boolean, fps: number, drive: "time"|"distance" }>} */
  const clips = {};

  const walkTask = (async () => {
    const walkFrames = await loadNumberedFrames(dir, "walk", 16);
    if (!walkFrames.length) {
      const w = await tryLoadFrame(dir, "walk.jpg");
      if (w) walkFrames.push(w);
    }
    const walkLoop =
      walkFrames.length >= 4
        ? walkFrames
        : walkFrames.length === 3
          ? [walkFrames[0], walkFrames[1], walkFrames[2], walkFrames[1]]
          : walkFrames.length === 2
            ? [walkFrames[0], walkFrames[1], walkFrames[0], walkFrames[1]]
            : walkFrames;
    if (walkLoop.length) {
      clips.walk = { frames: walkLoop, loop: true, fps: 12, drive: "distance" };
    }
  })();

  const loopTasks = LOOP_SPECS.map(async ({ name, fps }) => {
    const numbered = await loadNumberedFrames(dir, name, 16);
    const single = numbered.length ? null : await tryLoadFrame(dir, `${name}.jpg`);
    const frames = numbered.length ? numbered : single ? [single] : [];
    if (frames.length) {
      clips[name] = { frames, loop: true, fps, drive: "time" };
    }
  });

  const transTasks = TRANSITION_NAMES.map(async (name) => {
    const frames = await loadNumberedFrames(dir, name, 12);
    if (frames.length) {
      clips[name] = { frames, loop: false, fps: 12, drive: "time" };
    }
  });

  await Promise.all([walkTask, ...loopTasks, ...transTasks]);
  return clips;
}

/**
 * @param {Record<string, { frames: import("three").Texture[], loop: boolean, fps: number, drive: "time"|"distance" }>} clips
 * @param {{ stridePx?: number, crossfadeSec?: number }} opts
 */
export function createSpriteAnimator(clips, opts = {}) {
  const stridePx = opts.stridePx ?? 6.5;
  const crossfadeSec = opts.crossfadeSec ?? 0.14;

  const state = {
    baseClip: "sit",
    playing: "sit",
    pending: null,
    chain: [],
    frame: 0,
    timeAcc: 0,
    walkMarker: 0,
    fade: 0,
    fadeFrom: null,
    fadeTo: null,
    fading: false,
  };

  function clipOf(name) {
    return clips[name] || null;
  }

  function firstFrame(name) {
    const c = clipOf(name);
    return c?.frames?.[0] || null;
  }

  function currentTex() {
    const c = clipOf(state.playing);
    if (!c?.frames?.length) return firstFrame("sit");
    return c.frames[Math.min(state.frame, c.frames.length - 1)];
  }

  function startClip(name, { resetWalk = false } = {}) {
    const c = clipOf(name);
    if (!c) return false;
    state.playing = name;
    state.frame = 0;
    state.timeAcc = 0;
    if (resetWalk || name === "walk") state.walkMarker = 0;
    return true;
  }

  function beginCrossfade(fromTex, toClip) {
    const to = clipOf(toClip);
    if (!to) return false;
    state.fading = true;
    state.fade = 0;
    state.fadeFrom = fromTex || currentTex();
    state.fadeTo = to.frames[0];
    state.baseClip = toClip;
    state.playing = toClip;
    state.frame = 0;
    state.timeAcc = 0;
    state.pending = null;
    state.chain = [];
    if (toClip === "walk") state.walkMarker = 0;
    return true;
  }

  function resolveTransitionPath(fromBase, toClip) {
    if (fromBase === toClip) return [];
    // Two-step chains via sit
    const pushIf = (arr, name) => {
      if (clipOf(name)) arr.push(name);
    };
    if (fromBase === "sleep" && (toClip === "walk" || toClip === "pounce")) {
      const path = [];
      pushIf(path, "sleep_to_sit");
      pushIf(path, "sit_to_walk");
      return path;
    }
    if (fromBase === "sleep" && toClip === "belly") {
      const path = [];
      pushIf(path, "sleep_to_sit");
      pushIf(path, "sit_to_belly");
      return path;
    }
    if ((fromBase === "walk" || fromBase === "pounce") && toClip === "sleep") {
      const path = [];
      pushIf(path, "walk_to_sit");
      pushIf(path, "sit_to_sleep");
      return path;
    }
    if ((fromBase === "walk" || fromBase === "pounce") && toClip === "belly") {
      const path = [];
      pushIf(path, "walk_to_sit");
      pushIf(path, "sit_to_belly");
      return path;
    }
    if (fromBase === "belly" && (toClip === "walk" || toClip === "pounce")) {
      const path = [];
      pushIf(path, "belly_to_sit");
      pushIf(path, "sit_to_walk");
      return path;
    }
    if (fromBase === "belly" && toClip === "sleep") {
      const path = [];
      pushIf(path, "belly_to_sit");
      pushIf(path, "sit_to_sleep");
      return path;
    }
    const one = transitionName(fromBase, toClip);
    if (one && clipOf(one)) return [one];
    return [];
  }

  function request(toClip) {
    if (!clipOf(toClip)) toClip = clipOf("sit") ? "sit" : Object.keys(clips)[0];
    if (!toClip) return;

    if (state.pending === toClip && state.playing !== state.baseClip) return;
    if (state.playing === toClip && !state.pending && !state.chain.length && !state.fading) {
      state.baseClip = toClip;
      return;
    }
    if (state.baseClip === toClip && state.playing === toClip && !state.fading) return;

    const fromBase = state.baseClip;
    if (fromBase === toClip && state.playing === toClip) return;

    const path = resolveTransitionPath(fromBase, toClip);
    if (path.length) {
      state.chain = path.slice(1);
      state.pending = toClip;
      startClip(path[0]);
      state.fading = false;
      return;
    }

    beginCrossfade(currentTex(), toClip);
  }

  function advancePlaying(dt, walkDistance) {
    const c = clipOf(state.playing);
    if (!c?.frames?.length) return;

    if (c.drive === "distance" && state.playing === "walk") {
      const phase = (walkDistance / stridePx) % c.frames.length;
      state.frame = Math.floor(phase) % c.frames.length;
      state.walkMarker = phase;
      return;
    }

    state.timeAcc += dt;
    const frameDur = 1 / Math.max(1, c.fps);
    while (state.timeAcc >= frameDur) {
      state.timeAcc -= frameDur;
      if (state.frame < c.frames.length - 1) {
        state.frame += 1;
      } else if (c.loop) {
        state.frame = 0;
      } else {
        if (state.chain.length) {
          const next = state.chain.shift();
          startClip(next);
        } else if (state.pending) {
          const target = state.pending;
          state.pending = null;
          state.baseClip = target;
          startClip(target, { resetWalk: target === "walk" });
        } else {
          state.baseClip = state.playing;
        }
        break;
      }
    }
  }

  function update(dt, optsIn) {
    const target = optsIn.targetClip;
    if (target) request(target);

    if (state.fading) {
      state.fade = Math.min(1, state.fade + dt / crossfadeSec);
      if (state.fade >= 1) {
        state.fading = false;
        state.fadeFrom = null;
        state.fadeTo = null;
        state.fade = 0;
      }
    }

    advancePlaying(dt, optsIn.walkDistance ?? 0);

    const mapA = state.fading ? state.fadeFrom : currentTex();
    const mapB = state.fading ? state.fadeTo || currentTex() : null;
    const fade = state.fading ? state.fade : 0;

    return {
      mapA,
      mapB,
      fade,
      playing: state.playing,
      baseClip: state.baseClip,
      frame: state.frame,
      walkPhase: state.walkMarker,
      isWalk: state.playing === "walk" && state.baseClip === "walk" && !state.fading,
    };
  }

  if (clipOf("sit")) {
    state.baseClip = "sit";
    state.playing = "sit";
  } else {
    const first = Object.keys(clips)[0];
    state.baseClip = first;
    state.playing = first;
  }

  return {
    clips,
    request,
    update,
    get stridePx() {
      return stridePx;
    },
  };
}
