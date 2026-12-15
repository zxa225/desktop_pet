import { CAT_SIZE, DEFAULT_STATE, feederCatSep, setCatSizePreset } from "./core/config.js";
import { PresenceDirector } from "./core/PresenceDirector.js";
import { DuoDirector } from "./core/DuoDirector.js";
import { LinkageDirector } from "./core/LinkageDirector.js";
import { PetRenderer } from "./render/PetRenderer.js";

const catsLayer = document.getElementById("cats");
const propsLayer = document.getElementById("props");
const stage3d = document.getElementById("stage3d");
const hintEl = document.getElementById("hint");

const state = { ...DEFAULT_STATE };
let pointerX = window.innerWidth / 2;
let lastMotion = { x: pointerX, at: 0 };

const petRenderer = new PetRenderer(stage3d);
const linkage = new LinkageDirector(document.getElementById("desk"));

function getWorld() {
  return {
    width: window.innerWidth,
    height: window.innerHeight,
    groundPad: petRenderer.getGroundPadPx(), // === GROUND_PAD, shared with props
  };
}

const presence = new PresenceDirector(catsLayer, getWorld);
const duo = new DuoDirector();

/**
 * Desktop props stay hidden until a feed / snack / litter moment needs them.
 * @param {string} id
 * @param {string} label
 * @param {string} imgSrc
 * @param {number} xRatio
 * @param {number} sizeRatio height relative to CAT_SIZE
 */
function createProp(id, label, imgSrc, xRatio, sizeRatio = 0.78) {
  const el = document.createElement("div");
  el.className = "prop is-hidden";
  el.dataset.propId = id;
  el.title = label;
  const img = document.createElement("img");
  img.className = "prop-sprite";
  img.src = imgSrc;
  img.alt = label;
  img.draggable = false;
  el.appendChild(img);
  propsLayer.appendChild(el);
  /** @type {number | null} dynamic horizontal center in px; null falls back to xRatio */
  let customX = null;

  const getX = () => {
    const w = getWorld();
    const raw = customX != null ? customX : w.width * xRatio;
    const pad = Math.max(40, Math.round(CAT_SIZE * sizeRatio * 0.5));
    return Math.max(pad, Math.min(w.width - pad, raw));
  };

  const place = () => {
    const w = getWorld();
    el.style.left = `${getX()}px`;
    el.style.top = "auto";
    el.style.bottom = `${w.groundPad}px`;
    el.style.setProperty("--prop-h", `${Math.round(CAT_SIZE * sizeRatio)}px`);
  };
  place();

  const setX = (px) => {
    customX = px;
    place();
  };

  const resetX = () => {
    customX = null;
    place();
  };

  const setFlipped = (flipped) => {
    el.classList.toggle("is-flipped", Boolean(flipped));
  };

  /** @type {ReturnType<typeof setTimeout> | null} */
  let hideTimer = null;
  let sticky = false;

  const clearHide = () => {
    if (hideTimer != null) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  };

  const hide = () => {
    if (sticky) return;
    clearHide();
    el.classList.add("is-hidden");
    el.classList.remove("feeding", "dirty", "shaking");
  };

  /** Force-hide even while sticky — used when another exclusive prop takes over. */
  const forceHide = () => {
    clearHide();
    sticky = false;
    el.classList.add("is-hidden");
    el.classList.remove("feeding", "dirty", "shaking");
  };

  /**
   * @param {number} [ms] auto-hide after ms; omit / 0 keeps until hide()/clean()
   * @param {{ sticky?: boolean }} [opts]
   */
  const show = (ms = 10000, opts = {}) => {
    clearHide();
    sticky = Boolean(opts.sticky);
    el.classList.remove("is-hidden");
    if (!sticky && ms > 0) {
      hideTimer = setTimeout(() => {
        hideTimer = null;
        hide();
      }, ms);
    }
  };

  const pulse = () => {
    el.classList.remove("feeding");
    void el.offsetWidth;
    el.classList.add("feeding");
  };

  const markDirty = (ms = 6000) => {
    el.classList.add("dirty");
    show(ms);
  };

  const clean = () => {
    el.classList.remove("dirty");
    sticky = false;
    show(1600);
  };

  const setSrc = (src) => {
    if (img.getAttribute("src") !== src) img.src = src;
  };

  /** Keep visible until releaseStickyHide — used while a cat is on the snack box. */
  const holdSticky = () => {
    clearHide();
    sticky = true;
    el.classList.remove("is-hidden");
  };

  const releaseStickyHide = (ms = 700) => {
    sticky = false;
    show(ms);
  };

  return {
    id,
    el,
    place,
    x: getX,
    setX,
    resetX,
    setFlipped,
    setSrc,
    show,
    hide,
    forceHide,
    pulse,
    markDirty,
    clean,
    holdSticky,
    releaseStickyHide,
    isVisible: () => !el.classList.contains("is-hidden"),
  };
}

const FEEDER_FULL_SRC = "../assets/props/feeder.png";
const FEEDER_EMPTY_SRC = "../assets/props/feeder_empty.png";
// Preload empty-bowl sprite so switching full <-> empty never flickers.
new Image().src = FEEDER_EMPTY_SRC;

// 饭盆已并入自动喂食机；道具默认隐藏，用到再出现
const props = {
  feeder: createProp("feeder", "自动喂食机", FEEDER_FULL_SRC, 0.28, 0.8),
  snack: createProp("snack", "零食盒", "../assets/props/snack.png", 0.72, 0.62),
  litter: createProp("litter", "猫砂桶", "../assets/props/litter.png", 0.88, 0.88),
};

/** Snack box is held sticky while Xiaoshazi is approaching / perched / dismounting. */
let snackHeldForPerch = false;
/** Feeder stays sticky until every cat finishes the meal (rush / lick / bully). */
let feederHeldForMeal = false;
/** Litter bucket stays visible while a cat is using it, then auto-hides. */
let litterHeldForUse = false;
let lastScrapeFxAt = 0;

/** @type {Array<"feeder"|"snack"|"litter">} */
const pendingPropQueue = [];

/** Which prop session is currently occupying the desktop, including fade-out. */
function activePropSession() {
  const cats = presence.list();
  if (feederHeldForMeal || props.feeder.isVisible() || cats.some(isFeederMealAction)) {
    return "feeder";
  }
  if (snackHeldForPerch || props.snack.isVisible() || cats.some((c) => c.isSnackPerchAction)) {
    return "snack";
  }
  if (litterHeldForUse || props.litter.isVisible() || cats.some((c) => c.isLitterAction)) {
    return "litter";
  }
  return null;
}

/**
 * Queue a prop to appear after the current session fully ends.
 * Duplicate requests of the same prop are collapsed.
 * @param {"feeder"|"snack"|"litter"} id
 */
function enqueueProp(id) {
  if (!pendingPropQueue.includes(id)) pendingPropQueue.push(id);
}

/**
 * @param {"feeder"|"snack"|"litter"} id
 * @returns {boolean} true if this prop may start now
 */
function canStartProp(id) {
  const busy = activePropSession();
  return !busy || busy === id;
}

/**
 * Only one desktop prop may be visible at a time.
 * Callers must wait until the current session ends before using this.
 * @param {"feeder"|"snack"|"litter"} id
 */
function exclusiveProp(id) {
  for (const [key, prop] of Object.entries(props)) {
    if (key === id) continue;
    prop.forceHide();
  }
}

function flushPendingProps() {
  if (activePropSession() || !pendingPropQueue.length) return;
  const next = pendingPropQueue.shift();
  if (next === "feeder") feedFood();
  else if (next === "snack") feedSnack();
  else if (next === "litter") triggerKenkenLitter();
}

props.feeder.el.addEventListener("click", () => feedFood());
props.snack.el.addEventListener("click", () => feedSnack());
props.litter.el.addEventListener("click", () => {
  props.litter.clean();
  const kk = presence.get("kenken");
  kk?.say("（已铲）");
});

function broadcastMotion(x, reason) {
  lastMotion = { x, at: performance.now(), reason };
  if (state.quiet || state.linkage) return;
  const kk = presence.get("kenken");
  if (kk && !kk.busy && !kk.dragging && Math.random() < 0.85) {
    kk.goToMotion(x, "curious_check");
  }
}

function hideAllProps() {
  pendingPropQueue.length = 0;
  feederHeldForMeal = false;
  snackHeldForPerch = false;
  litterHeldForUse = false;
  for (const prop of Object.values(props)) {
    prop.forceHide();
  }
}

function setLinkage(enable) {
  if (state.linkage === enable) return;
  state.linkage = enable;
  document.body.classList.toggle("linked", enable);
  if (enable) {
    duo.interrupt(presence.list());
    hideAllProps();
    for (const cat of presence.list()) {
      cat.clearPerch();
      cat.setAction("idle_sit", 2000);
      cat.syncDom();
    }
    document.getElementById("bubbles").replaceChildren();
    linkage.show(state.linkageActor, state.visualStyle);
  } else {
    linkage.hide();
    for (const cat of presence.list()) cat.setAction("idle_sit", 2000);
  }
  window.petBridge?.setIgnoreMouse?.(true);
}

/**
 * Flip feeder so the open stainless bowl faces the cat.
 * Unflipped art has the open bowl on the RIGHT.
 */
function flipFeederTowardCat(cat) {
  if (!cat) return;
  const catCenter = cat.x + CAT_SIZE / 2;
  props.feeder.setFlipped(catCenter <= props.feeder.x());
}

/**
 * Bring feeder next to a stationary cat (empty-bowl lick).
 * Meals keep the feeder fixed and move the cat instead.
 */
function placeFeederBesideCat(cat) {
  if (!cat) return;
  const w = getWorld();
  const margin = Math.max(48, Math.round(CAT_SIZE * 0.45));
  const sep = feederCatSep();
  let facing = cat.facing >= 0 ? 1 : -1;
  const catCenter = cat.x + CAT_SIZE / 2;
  let targetX = catCenter + facing * sep;
  if (targetX < margin) {
    facing = 1;
    cat.facing = 1;
    targetX = catCenter + sep;
  } else if (targetX > w.width - margin) {
    facing = -1;
    cat.facing = -1;
    targetX = catCenter - sep;
  }
  props.feeder.setX(targetX);
  props.feeder.setFlipped(facing > 0);
}

/** True while a cat is walking to / eating at the feeder. */
function isFeederMealAction(cat) {
  return (
    cat.action === "feeder_rush" ||
    cat.action === "hint_lick_bowl" ||
    cat.action === "food_bully"
  );
}

/** Home the feeder, keep it sticky until the meal fully ends. */
function prepareFeederMeal() {
  if (!canStartProp("feeder")) {
    enqueueProp("feeder");
    return null;
  }
  exclusiveProp("feeder");
  props.feeder.setSrc(FEEDER_FULL_SRC);
  props.feeder.resetX();
  props.feeder.holdSticky();
  feederHeldForMeal = true;
  return props.feeder.x();
}

function feedFood() {
  if (state.linkage) return;
  if (!canStartProp("feeder")) {
    enqueueProp("feeder");
    return;
  }
  const feederX = prepareFeederMeal();
  if (feederX == null) return;
  props.feeder.pulse();
  const cats = presence.list();
  const primary = cats.find((c) => c.id === "kenken") || cats[0];
  if (primary) flipFeederTowardCat(primary);
  broadcastMotion(feederX, "food");
  if (cats.length >= 2) {
    duo.startFeederBully(performance.now(), cats, feederX, true);
    return;
  }
  const sep = feederCatSep();
  for (const cat of cats) {
    const dir = cat.x + CAT_SIZE / 2 <= feederX ? 1 : -1;
    cat.eatFacing = dir;
    cat.hunger = Math.max(0, cat.hunger - 25);
    cat.goToMotion(feederX - dir * sep, "feeder_rush");
    cat.say("开饭啦！");
  }
}

function snackPerchHeight() {
  // Match snack sprite height (sizeRatio 0.62) so paws rest on the lid.
  return Math.round(CAT_SIZE * 0.55);
}

function litterRimHeight() {
  // Top-entry lid / grate platform height (~77% of litter sprite height 0.88 * CAT_SIZE).
  return Math.round(CAT_SIZE * 0.68);
}

/**
 * Place the litter bucket a short walking distance from Kenken so he walks over,
 * jumps up, climbs inside, poops, emerges, scratches the rim, and jumps off.
 * @param {import("./core/CatAgent.js").CatAgent} cat
 */
function placeLitterForCat(cat) {
  const w = getWorld();
  const margin = Math.max(88, Math.round(CAT_SIZE * 1.1));
  const walkDist = Math.max(130, Math.round(CAT_SIZE * 1.55));
  const catCenter = cat.x + CAT_SIZE / 2;
  let dir = cat.facing >= 0 ? 1 : -1;
  let tx = catCenter + dir * walkDist;
  if (tx < margin || tx > w.width - margin) {
    dir = -dir;
    tx = catCenter + dir * walkDist;
  }
  tx = Math.max(margin, Math.min(w.width - margin, tx));
  if (!canStartProp("litter")) {
    enqueueProp("litter");
    return null;
  }
  exclusiveProp("litter");
  props.litter.el.classList.remove("dirty", "shaking");
  props.litter.setX(tx);
  props.litter.holdSticky();
  litterHeldForUse = true;
  return props.litter.x();
}

function triggerKenkenLitter() {
  if (state.linkage) return;
  const kk = presence.get("kenken");
  if (!kk || kk.dragging || kk.isLitterAction) return;
  if (!canStartProp("litter")) {
    enqueueProp("litter");
    return;
  }
  if (duo.active) duo.interrupt(presence.list());
  kk.toilet = 10;
  const litterX = placeLitterForCat(kk);
  if (litterX == null) return;
  kk.startLitterUse(litterX, litterRimHeight());
}

function feedSnack() {
  if (state.linkage) return;
  if (!canStartProp("snack")) {
    enqueueProp("snack");
    return;
  }
  if (duo.active) duo.interrupt(presence.list());
  exclusiveProp("snack");
  props.snack.show(14000);
  snackHeldForPerch = true;
  broadcastMotion(props.snack.x(), "snack");
  const xs = presence.get("xiaoshazi");
  const kk = presence.get("kenken");
  if (xs) {
    xs.hunger = Math.max(0, xs.hunger - 30);
    xs.social = Math.min(100, xs.social + 8);
    xs.startSnackPerch(props.snack.x(), snackPerchHeight());
    xs.say("（跳上去！）");
  }
  if (kk) {
    kk.goToMotion(props.snack.x() - CAT_SIZE * 0.9, "curious_check");
    kk.say("（先来看热闹）");
  }
}

async function applyPresence(value) {
  duo.interrupt(presence.list());
  await presence.setPresence(value);
  state.presence = value;
}

function applyStyle(value) {
  state.visualStyle = value;
  presence.setStyle(value);
  petRenderer.setStyle(value);
}

function applyCatSize(value) {
  if (!setCatSizePreset(value)) return;
  state.catSize = value;
  presence.resize();
  petRenderer.setCatSize();
  for (const cat of presence.list()) cat.syncDom();
  Object.values(props).forEach((p) => p.place());
}

function updateMouseIgnore(e) {
  if (linkage.drag) return;
  const hit = document.elementFromPoint(e.clientX, e.clientY);
  const interactive = hit?.closest?.(state.linkage ? ".desk-handle" : ".cat, .prop, #hint");
  window.petBridge?.setIgnoreMouse?.(!interactive);
}

// Electron's click-through forwarding delivers mouse moves, even over transparent pixels.
window.addEventListener("mousemove", (e) => {
  pointerX = e.clientX;
  updateMouseIgnore(e);
  if (Math.random() < 0.01) broadcastMotion(e.clientX, "cursor");
});
window.addEventListener("pointerup", updateMouseIgnore);

window.addEventListener("resize", () => {
  presence.resize();
  petRenderer.resize();
  Object.values(props).forEach((p) => p.place());
  if (state.linkage) linkage.resize();
});

document.addEventListener("contextmenu", (e) => {
  if (e.target.closest(".cat, .prop, .desk-handle")) {
    e.preventDefault();
    window.petBridge?.showMenu?.();
  }
});

// click empty desktop area: ignore mouse passthrough experiment — keep interactive for props/cats
let lastTick = performance.now();

/** Spawn tiny rim-scrape sparks / litter grains where Kenken's right paw rakes the bucket edge. */
function spawnLitterScrapeFx() {
  const host = props.litter.el;
  if (!host || host.classList.contains("is-hidden")) return;
  const fx = document.createElement("div");
  fx.className = "litter-scrape-fx";
  host.appendChild(fx);
  setTimeout(() => fx.remove(), 460);
}

function tick(now) {
  const dt = Math.min(0.05, (now - lastTick) / 1000);
  lastTick = now;
  if (state.linkage) {
    linkage.update(now);
    requestAnimationFrame(tick);
    return;
  }

  const ctx = {
    quiet: state.quiet,
    pointerX,
    snackX: props.snack.x(),
    snackPerchH: snackPerchHeight(),
    litterX: props.litter.x(),
    litterRimH: litterRimHeight(),
    motionX: lastMotion.x,
    canStartProp,
    deferPropUntilFree: (id) => {
      if (canStartProp(id)) return false;
      enqueueProp(id);
      return true;
    },
    onNeedFeeder: (cat) => {
      if (!canStartProp("feeder")) {
        enqueueProp("feeder");
        return;
      }
      exclusiveProp("feeder");
      props.feeder.setSrc(FEEDER_EMPTY_SRC);
      if (cat) placeFeederBesideCat(cat);
      props.feeder.holdSticky();
      feederHeldForMeal = true;
    },
    onNeedSnack: () => {
      if (!canStartProp("snack")) {
        enqueueProp("snack");
        return;
      }
      exclusiveProp("snack");
      props.snack.show(14000);
      snackHeldForPerch = true;
    },
    onLitterStart: (cat) => placeLitterForCat(cat),
    onLitterPoop: () => {
      props.litter.el.classList.add("dirty");
    },
    onLitterDone: () => {
      litterHeldForUse = false;
      props.litter.el.classList.remove("shaking");
      props.litter.releaseStickyHide(900);
    },
    onSnackDismountDone: () => {
      snackHeldForPerch = false;
      props.snack.releaseStickyHide(800);
    },
  };

  const cats = presence.list();
  for (const cat of cats) {
    cat.update(dt, now, ctx);
  }

  // Snack stays until Xiaoshazi finishes jumping down — never vanish under her.
  // If another exclusive prop took over, snackHeldForPerch was cleared already.
  const xs = presence.get("xiaoshazi");
  if (xs?.isSnackPerchAction) {
    snackHeldForPerch = true;
    props.snack.holdSticky();
  } else if (snackHeldForPerch) {
    snackHeldForPerch = false;
    props.snack.releaseStickyHide(800);
  }

  duo.update(dt, now, cats, state.quiet, {
    bowlX: props.feeder.x(),
    prepareFeederMeal,
    onFeederEmpty: () => props.feeder.setSrc(FEEDER_EMPTY_SRC),
  });

  // Keep feeder visible through the whole meal (travel can exceed the old 14s timer).
  const mealActive =
    duo.active?.type === "duo_feeder_bully" || cats.some(isFeederMealAction);
  if (mealActive) {
    feederHeldForMeal = true;
    props.feeder.holdSticky();
  } else if (feederHeldForMeal) {
    feederHeldForMeal = false;
    props.feeder.releaseStickyHide(1200);
  }

  // Keep litter bucket visible through the whole routine, shake while inside/scratching,
  // then auto-hide cleanly once Kenken hops off.
  const litterCat = cats.find((c) => c.isLitterAction);
  if (litterCat) {
    litterHeldForUse = true;
    props.litter.holdSticky();
    const shaking =
      litterCat.action === "litter_inside" || litterCat.action === "litter_scratch";
    props.litter.el.classList.toggle("shaking", shaking);
    if (litterCat.action === "litter_scratch" && now - lastScrapeFxAt > 440) {
      lastScrapeFxAt = now;
      spawnLitterScrapeFx();
    }
  } else if (litterHeldForUse) {
    litterHeldForUse = false;
    props.litter.el.classList.remove("shaking");
    props.litter.releaseStickyHide(900);
  }

  // Meals: feeder stays put — only flip the open bowl toward the eater.
  const eater = cats.find(isFeederMealAction);
  if (eater && props.feeder.isVisible()) {
    flipFeederTowardCat(eater);
  }

  // After the current prop fully fades out, start the next queued session.
  flushPendingProps();

  petRenderer.sync(cats, now / 1000);
  requestAnimationFrame(tick);
}

/** @returns {boolean} whether linkage should be turned on after the first paint */
function applySavedSettings(saved) {
  if (!saved || typeof saved !== "object") return false;
  if (saved.presence === "solo_xiaoshazi" || saved.presence === "solo_kenken" || saved.presence === "duo") {
    state.presence = saved.presence;
  }
  if (saved.style === "q" || saved.style === "realistic3d") {
    state.visualStyle = saved.style;
  }
  if (saved.catSize === "small" || saved.catSize === "medium" || saved.catSize === "large") {
    state.catSize = saved.catSize;
  }
  if (typeof saved.quiet === "boolean") state.quiet = saved.quiet;
  if (saved.linkageActor === "xiaoshazi" || saved.linkageActor === "kenken") {
    state.linkageActor = saved.linkageActor;
  }
  return Boolean(saved.linkage);
}

async function boot() {
  let resumeLinkage = false;
  if (window.petBridge?.getSettings) {
    try {
      resumeLinkage = applySavedSettings(await window.petBridge.getSettings());
    } catch (err) {
      console.error("读取本地配置失败", err);
    }
  }

  await applyPresence(state.presence);
  applyStyle(state.visualStyle);
  applyCatSize(state.catSize);
  if (resumeLinkage) setLinkage(true);
  requestAnimationFrame(tick);

  setTimeout(() => hintEl.classList.add("fade"), 6000);

  // occasional ambient motion for kenken curiosity
  setInterval(() => {
    if (state.quiet || state.linkage) return;
    if (Math.random() < 0.4) {
      const x = 80 + Math.random() * (window.innerWidth - 160);
      broadcastMotion(x, "ambient");
    }
  }, 28000);

  if (window.petBridge?.onLinkageInput) {
    window.petBridge.onLinkageInput((ev) => linkage.onInput(ev));
  }

  if (window.petBridge?.onCommand) {
    window.petBridge.onCommand(async (cmd) => {
      if (!cmd?.type) return;
      if (cmd.type === "linkage") {
        setLinkage(Boolean(cmd.value));
        return;
      }
      if (cmd.type === "linkageActor") {
        state.linkageActor = cmd.value === "kenken" ? "kenken" : "xiaoshazi";
        if (state.linkage) linkage.show(state.linkageActor, state.visualStyle);
        return;
      }
      // Linkage mode freezes feed / duo / quiet / presence switches from old menus.
      if (state.linkage) return;
      if (cmd.type === "presence") await applyPresence(cmd.value);
      if (cmd.type === "style") applyStyle(cmd.value);
      if (cmd.type === "size") applyCatSize(cmd.value);
      if (cmd.type === "feed" && cmd.value === "food") feedFood();
      if (cmd.type === "feed" && cmd.value === "snack") feedSnack();
      if (cmd.type === "litter") {
        if (!presence.get("kenken")) await applyPresence("duo");
        triggerKenkenLitter();
      }
      if (cmd.type === "feeder") feedFood();
      if (cmd.type === "quiet") state.quiet = Boolean(cmd.value);
      if (cmd.type === "duo") {
        const cats = presence.list();
        if (cats.length < 2) await applyPresence("duo");
        const now = performance.now();
        if (cmd.value === "ambush") duo.startKenkenAmbush(now, presence.list());
        if (cmd.value === "bully") feedFood();
        if (cmd.value === "groom") duo.startMutualGroom(now, presence.list());
        if (cmd.value === "confront") duo.startConfront(now, presence.list());
      }
      if (cmd.type === "pose") {
        duo.interrupt(presence.list());
        for (const cat of presence.list()) {
          if (cmd.value === "groom") {
            cat.setAction("groom", 4500);
            cat.say("舔舔毛～");
          } else if (cmd.value === "belly") {
            cat.setAction("aff_belly_up", 5500);
            cat.say("翻肚皮 rua～");
          }
        }
      }
    });
  }
}

boot();
