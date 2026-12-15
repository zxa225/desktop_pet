export const CAT_IDS = ["xiaoshazi", "kenken"];

export const CAT_META = {
  xiaoshazi: {
    id: "xiaoshazi",
    name: "小傻子",
    assets: {
      q: "../assets/cats/xiaoshazi_q.jpg",
      realistic3d: "../assets/cats/xiaoshazi_realistic3d.jpg",
    },
  },
  kenken: {
    id: "kenken",
    name: "肯肯",
    assets: {
      q: "../assets/cats/kenken_q.jpg",
      realistic3d: "../assets/cats/kenken_realistic3d.jpg",
    },
  },
};

export const PRESENCE_ROSTER = {
  solo_xiaoshazi: ["xiaoshazi"],
  solo_kenken: ["kenken"],
  duo: ["xiaoshazi", "kenken"],
};

export const DEFAULT_STATE = {
  presence: "duo",
  visualStyle: "q",
  catSize: "small",
  quiet: false,
  linkage: false,
  /** @type {"xiaoshazi"|"kenken"} */
  linkageActor: "xiaoshazi",
};

/** 小 / 中 / 大供用户选择 */
export const CAT_SIZE_PRESETS = {
  small: 96,
  medium: 128,
  large: 256,
};

/** Hitbox / layout size in CSS px. Live binding — mutated by setCatSizePreset(). */
export let CAT_SIZE = CAT_SIZE_PRESETS.small;

/**
 * @param {"small"|"medium"|"large"} key
 * @returns {boolean}
 */
export function setCatSizePreset(key) {
  const next = CAT_SIZE_PRESETS[key];
  if (!next) return false;
  CAT_SIZE = next;
  return true;
}

/** Shared floor inset so cats and props sit on the same ground line. */
export const GROUND_PAD = 24;

/**
 * Distance from feeder sprite center to cat center when eating.
 * Based on feeder art (bowl ~right/left half) rather than a large CAT_SIZE fraction,
 * so large size presets don't leave a big gap.
 */
export function feederCatSep() {
  const propH = CAT_SIZE * 0.8;
  const propW = propH * (322 / 384);
  return propW * 0.3 + CAT_SIZE * 0.22;
}

/**
 * GLB 放置目录：assets/cats/glb/
 * 优先加载 `${id}_${style}.glb`，其次 `${id}.glb`
 * 找不到则回退写实广告牌。
 */
export const GLB_DIR = "../assets/cats/glb";
