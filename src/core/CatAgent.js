import { CAT_META, CAT_SIZE, GROUND_PAD } from "./config.js";

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function rand(min, max) {
  return min + Math.random() * (max - min);
}

export class CatAgent {
  /**
   * @param {string} id
   * @param {HTMLElement} layer
   * @param {{ style: string, world: { width: number, height: number } }} opts
   */
  constructor(id, layer, opts) {
    this.id = id;
    this.meta = CAT_META[id];
    this.layer = layer;
    this.style = opts.style;
    this.world = opts.world;

    this.x = rand(80, Math.max(100, this.world.width - 200));
    this.y = this.world.height - CAT_SIZE - (this.world.groundPad ?? GROUND_PAD);
    this.facing = Math.random() < 0.5 ? 1 : -1;
    this.action = "idle_sit";
    this.actionUntil = 0;
    this.targetX = this.x;
    this.speed = id === "kenken" ? 55 : 70;
    this.hunger = rand(20, 45);
    this.social = rand(40, 70);
    this.toilet = rand(10, 40);
    this.grumpy = rand(10, 30);
    this.dragging = false;
    this.alive = true;
    this.busy = false;
    /** cumulative pixels traveled while locomoting — drives walk cycle */
    this.walkDistance = 0;
    this._lastX = this.x;
    /** Feet lift above ground (px). Used when sitting on the snack box or litter rim. */
    this.perchLift = 0;
    /** When > 0, clip rendered cat sprite below this lift above ground (entering/emerging litter). */
    this.litterClipLift = 0;
    /** True while cat is fully inside the litter bucket doing business. */
    this.hiddenInLitter = false;
    this.litterRimLift = 0;
    this.litterClipH = 0;
    this.jumpFromLift = 0;
    this.jumpToLift = 0;
    this.jumpProgress = 0;
    this.jumpDuration = 0.42;
    this.dismountFromX = 0;
    this.dismountToX = 0;

    // Invisible hitbox over the 3D cat for drag / click
    this.el = document.createElement("div");
    this.el.className = "cat hitbox entering";
    this.el.dataset.catId = id;
    this.el.title = this.meta.name;
    this.layer.appendChild(this.el);

    this.syncDom();
    setTimeout(() => this.el.classList.remove("entering"), 600);

    this._onPointerDown = this.onPointerDown.bind(this);
    this.el.addEventListener("pointerdown", this._onPointerDown);
  }

  applyStyle(style) {
    this.style = style;
  }

  setWorld(world) {
    this.world = world;
    this.y = world.height - CAT_SIZE - (world.groundPad ?? GROUND_PAD);
    this.x = clamp(this.x, 0, world.width - CAT_SIZE);
  }

  groundY() {
    return this.world.height - CAT_SIZE - (this.world.groundPad ?? GROUND_PAD);
  }

  /** Hitbox top for rendering (higher = smaller CSS top when perched). */
  displayY() {
    if (this.dragging) return this.y;
    return this.groundY() - this.perchLift;
  }

  clearPerch() {
    this.perchLift = 0;
    this.litterClipLift = 0;
    this.hiddenInLitter = false;
    this.jumpProgress = 0;
    this.jumpFromLift = 0;
    this.jumpToLift = 0;
  }

  /**
   * Walk beside the snack box, leap diagonally up onto the lid, sit for a while.
   * @param {number} snackCenterX
   * @param {number} perchHeightPx
   */
  startSnackPerch(snackCenterX, perchHeightPx) {
    if (this.dragging || this.busy) return;
    if (this.action === "snack_sit") {
      this.actionUntil = performance.now() + 5200;
      return;
    }
    if (this.action === "snack_jump" || this.action === "snack_dismount") return;
    const lidX = clamp(snackCenterX - CAT_SIZE / 2, 0, this.world.width - CAT_SIZE);
    // Approach to the near side of the box first so the jump up has a clear diagonal arc.
    const fromLeft = this.x + CAT_SIZE / 2 <= snackCenterX;
    const takeoffSide = fromLeft ? -1 : 1;
    const takeoffX = clamp(
      lidX + takeoffSide * Math.max(CAT_SIZE * 0.52, 46),
      8,
      this.world.width - CAT_SIZE - 8
    );
    this.snackLidX = lidX;
    this.targetX = takeoffX;
    this.jumpToLift = Math.max(28, perchHeightPx);
    this.facing = lidX >= takeoffX ? 1 : -1;
    this.setAction("snack_approach", 6500);
  }

  /** Leap down from the snack lid with crouch -> parabolic arc -> landing squash. */
  beginSnackDismount() {
    if (this.dragging) return;
    if (this.action === "snack_dismount") return;
    const liftNow = Math.max(this.perchLift, this.jumpToLift);
    if (liftNow <= 1 && this.action !== "snack_sit" && this.action !== "snack_jump") {
      this.clearPerch();
      return;
    }
    this.jumpFromLift = Math.max(liftNow, 28);
    this.jumpToLift = 0;
    this.jumpProgress = 0;
    this.jumpDuration = 0.68;
    this.dismountFromX = this.x;
    const hopDist = Math.max(CAT_SIZE * 0.78, 72);
    let hopDir = this.facing >= 0 ? 1 : -1;
    if (hopDir > 0 && this.x + hopDist > this.world.width - CAT_SIZE - 16) hopDir = -1;
    if (hopDir < 0 && this.x - hopDist < 16) hopDir = 1;
    this.facing = hopDir;
    this.dismountToX = clamp(
      this.x + hopDir * hopDist,
      12,
      this.world.width - CAT_SIZE - 12
    );
    this.setAction("snack_dismount", Math.round(this.jumpDuration * 1000) + 180);
    this.say("跳下来～");
  }

  /**
   * Full top-entry litter routine:
   * approach -> jump up -> dive inside -> poop -> emerge from top -> right-paw scratch rim -> jump down.
   * @param {number} litterCenterX
   * @param {number} rimHeightPx
   */
  startLitterUse(litterCenterX, rimHeightPx) {
    if (this.dragging || this.busy) return;
    if (this.isLitterAction) return;
    const holeX = clamp(litterCenterX - CAT_SIZE / 2, 0, this.world.width - CAT_SIZE);
    const fromLeft = this.x + CAT_SIZE / 2 <= litterCenterX;
    const takeoffSide = fromLeft ? -1 : 1;
    const takeoffX = clamp(
      holeX + takeoffSide * Math.max(CAT_SIZE * 0.56, 52),
      8,
      this.world.width - CAT_SIZE - 8
    );
    const rimLift = Math.max(30, rimHeightPx);
    this.litterHoleX = holeX;
    // Slight leftward offset + facing=1 puts Kenken's foreground right front paw directly over the right rim.
    this.litterGrateX = clamp(
      holeX - Math.round(CAT_SIZE * 0.06),
      8,
      this.world.width - CAT_SIZE - 8
    );
    this.litterRimLift = rimLift;
    this.litterClipH = Math.round(rimLift * 1.06);
    this.litterClipLift = 0;
    this.hiddenInLitter = false;
    this.targetX = takeoffX;
    this.facing = takeoffX >= this.x ? 1 : -1;
    const dist = Math.abs(this.x - takeoffX);
    const walkDur = clamp((dist / Math.max(40, this.speed * 1.25)) * 1000 + 1400, 2600, 12000);
    this.setAction("litter_approach", walkDur);
    this.say("去上个厕所");
  }

  beginLitterJumpUp() {
    this.jumpFromLift = this.perchLift;
    this.jumpToLift = this.litterRimLift || Math.round(CAT_SIZE * 0.68);
    this.jumpFromX = this.x;
    this.jumpToX = this.litterHoleX ?? this.targetX;
    this.facing = this.jumpToX >= this.jumpFromX ? 1 : -1;
    this.jumpProgress = 0;
    this.jumpDuration = 0.62;
    this.litterClipLift = 0;
    this.hiddenInLitter = false;
    this.setAction("litter_jump_up", Math.round(this.jumpDuration * 1000) + 180);
  }

  beginLitterDismount() {
    if (this.dragging) return;
    if (this.action === "litter_dismount") return;
    this.litterClipLift = 0;
    this.hiddenInLitter = false;
    const liftNow = Math.max(this.perchLift, this.litterRimLift, this.jumpToLift);
    if (liftNow <= 1) {
      this.clearPerch();
      this.setAction("idle_sit", 1600);
      return;
    }
    this.jumpFromLift = Math.max(liftNow, 28);
    this.jumpToLift = 0;
    this.jumpProgress = 0;
    this.jumpDuration = 0.62;
    this.dismountFromX = this.x;
    const hopDist = Math.max(CAT_SIZE * 0.72, 66);
    let hopDir = this.facing >= 0 ? 1 : -1;
    if (hopDir > 0 && this.x + hopDist > this.world.width - CAT_SIZE - 16) hopDir = -1;
    if (hopDir < 0 && this.x - hopDist < 16) hopDir = 1;
    this.facing = hopDir;
    this.dismountToX = clamp(
      this.x + hopDir * hopDist,
      12,
      this.world.width - CAT_SIZE - 12
    );
    this.setAction("litter_dismount", Math.round(this.jumpDuration * 1000) + 160);
  }

  syncDom() {
    this.el.style.width = `${CAT_SIZE}px`;
    this.el.style.height = `${CAT_SIZE}px`;
    this.el.style.left = `${this.x}px`;
    this.el.style.top = `${this.displayY()}px`;
    this.el.style.pointerEvents = this.hiddenInLitter ? "none" : "";
    this.el.classList.toggle("dragging", this.dragging);
  }

  say(text, ms = 1600) {
    const bubbleLayer = document.getElementById("bubbles");
    if (!bubbleLayer) return;
    const b = document.createElement("div");
    b.className = "bubble show";
    b.textContent = text;
    bubbleLayer.appendChild(b);
    b.style.left = `${this.x + CAT_SIZE / 2}px`;
    b.style.top = `${this.displayY() - 8}px`;
    setTimeout(() => {
      b.classList.remove("show");
      setTimeout(() => b.remove(), 200);
    }, ms);
  }

  setAction(action, durationMs = 2000) {
    if (this.dragging) return;
    // Hard guard: never walk/idle floating in mid-air if switched out of a perch action.
    const perchActions = [
      "snack_approach",
      "snack_jump",
      "snack_sit",
      "snack_dismount",
      "litter_approach",
      "litter_jump_up",
      "litter_enter",
      "litter_inside",
      "litter_emerge",
      "litter_scratch",
      "litter_dismount",
      "litter_no_cover",
    ];
    if (!perchActions.includes(action) && (this.perchLift !== 0 || this.litterClipLift > 0 || this.hiddenInLitter)) {
      this.clearPerch();
    }
    this.action = action;
    this.actionUntil = performance.now() + durationMs;
    if (action === "walk") {
      const margin = 40;
      this.targetX = rand(margin, Math.max(margin + 10, this.world.width - CAT_SIZE - margin));
      this.faceToward(this.targetX + CAT_SIZE / 2, 8);
    }
    if (action === "aff_belly_up") this.say("rua？");
    if (action === "aff_rub_feet") this.say("脚");
    if (action === "curious_check") this.say("啥动静？");
  }

  lookAt(x) {
    this.faceToward(x);
  }

  /**
   * Face a world X with hysteresis so tiny position noise never flips the sprite.
   * @param {number} worldX
   * @param {number} [deadzonePx]
   */
  faceToward(worldX, deadzonePx = 14) {
    const center = this.x + CAT_SIZE / 2;
    const dx = worldX - center;
    if (dx > deadzonePx) this.facing = 1;
    else if (dx < -deadzonePx) this.facing = -1;
  }

  /**
   * Move toward a target without overshooting (avoids left/right sprite flicker).
   * Returns signed step taken.
   */
  stepToward(targetX, speedPx, dt) {
    const dx = targetX - this.x;
    if (Math.abs(dx) < 0.5) {
      this.x = targetX;
      return 0;
    }
    this.faceToward(targetX + CAT_SIZE / 2, 8);
    const step = Math.min(Math.abs(dx), Math.max(0, speedPx) * dt);
    this.x += Math.sign(dx) * step;
    return step;
  }

  forceAffection() {
    if (this.id === "xiaoshazi") this.setAction("aff_rub_feet", 3200);
    else this.setAction("aff_belly_up", 4200);
    this.social = clamp(this.social + 12, 0, 100);
  }

  onPointerDown(e) {
    if (e.button === 2) {
      e.preventDefault();
      window.petBridge?.showMenu?.();
      return;
    }
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const now = performance.now();
    if (this._lastClick && now - this._lastClick < 320) {
      this.forceAffection();
      this._lastClick = 0;
      return;
    }
    this._lastClick = now;

    this.lookAt(e.clientX);
    this.social = clamp(this.social + 4, 0, 100);

    if (this.action === "aff_belly_up" && this.id === "kenken") {
      this.say("嗯");
      this.social = clamp(this.social + 6, 0, 100);
    }

    this.dragging = true;
    this.busy = true;
    this.clearPerch();
    this.action = "idle_stand";
    this.dragDx = e.clientX - this.x;
    this.dragDy = e.clientY - this.y;
    this.el.setPointerCapture(e.pointerId);
    this.syncDom();

    const move = (ev) => {
      this.x = clamp(ev.clientX - this.dragDx, -20, this.world.width - CAT_SIZE + 20);
      this.y = clamp(ev.clientY - this.dragDy, 0, this.world.height - 40);
      this.syncDom();
    };
    const up = () => {
      this.dragging = false;
      this.busy = false;
      this.y = this.groundY();
      this.setAction("idle_sit", rand(1800, 4000));
      this.el.releasePointerCapture(e.pointerId);
      this.el.removeEventListener("pointermove", move);
      this.el.removeEventListener("pointerup", up);
      this.syncDom();
    };
    this.el.addEventListener("pointermove", move);
    this.el.addEventListener("pointerup", up);
  }

  get isMovingAction() {
    return [
      "walk",
      "run",
      "sneak",
      "feeder_rush",
      "curious_check",
      "aff_rub_feet",
      "hint_snack_box",
      "snack_approach",
      "litter_approach",
    ].includes(this.action);
  }

  get isSnackPerchAction() {
    return ["snack_approach", "snack_jump", "snack_sit", "snack_dismount"].includes(this.action);
  }

  get isLitterAction() {
    return [
      "litter_approach",
      "litter_jump_up",
      "litter_enter",
      "litter_inside",
      "litter_emerge",
      "litter_scratch",
      "litter_dismount",
      "litter_no_cover",
    ].includes(this.action);
  }

  /**
   * Smoothly walk/run toward targetX (used by DuoDirector scripts so cats never teleport).
   * Returns true once arrived within arriveEps pixels.
   */
  moveToward(targetX, speedMult, dt, arriveEps = 6) {
    const clamped = clamp(targetX, 16, Math.max(20, this.world.width - CAT_SIZE - 16));
    const dx = clamped - this.x;
    if (Math.abs(dx) <= arriveEps) {
      this.x = clamped;
      this.syncDom();
      return true;
    }
    const stepped = this.stepToward(clamped, this.speed * speedMult, dt);
    this.walkDistance += Math.abs(stepped);
    this.syncDom();
    return false;
  }

  update(dt, now, ctx) {
    if (!this.alive || this.dragging) {
      this.syncDom();
      return;
    }

    this.hunger = clamp(this.hunger + dt * 0.8, 0, 100);
    this.toilet = clamp(this.toilet + dt * 0.35, 0, 100);
    this.social = clamp(this.social - dt * 0.2, 0, 100);

    if (this.busy) {
      this.syncDom();
      return;
    }

    const xBefore = this.x;

    if (this.action === "walk") {
      this.stepToward(this.targetX, this.speed, dt);
      if (Math.abs(this.x - this.targetX) < 4) {
        this.x = this.targetX;
        this.setAction(Math.random() < 0.5 ? "idle_sit" : "idle_loaf", rand(2000, 5000));
      }
    } else if (this.action === "aff_rub_feet") {
      const footX = clamp(
        (ctx.pointerX ?? this.world.width / 2) - CAT_SIZE / 2,
        20,
        this.world.width - CAT_SIZE - 20
      );
      this.faceToward(footX + CAT_SIZE / 2, 18);
      this.stepToward(footX, this.speed * 1.25, dt);
    } else if (this.action === "curious_check") {
      const tx = clamp(
        (ctx.motionX ?? this.targetX + CAT_SIZE / 2) - CAT_SIZE / 2,
        20,
        this.world.width - CAT_SIZE - 20
      );
      this.faceToward(tx + CAT_SIZE / 2, 18);
      this.stepToward(tx, this.speed * 1.4, dt);
      if (Math.abs(this.x - tx) < 10 && now > this.actionUntil - 500) {
        this.setAction("idle_sit", 2000);
      }
    } else if (this.action === "feeder_rush") {
      const tx = this.targetX;
      const dx = tx - this.x;
      if (Math.abs(dx) <= 8) {
        this.x = tx;
        if (this.eatFacing) this.facing = this.eatFacing;
        this.setAction("hint_lick_bowl", 3500);
      } else {
        this.stepToward(tx, this.speed * 1.55, dt);
      }
    } else if (this.action === "hint_snack_box" || this.action === "snack_approach") {
      const tx =
        this.action === "snack_approach"
          ? this.targetX
          : (ctx.snackX ?? this.world.width * 0.72) - CAT_SIZE / 2;
      const dx = tx - this.x;
      if (Math.abs(dx) <= 8) {
        this.x = tx;
        if (this.action === "snack_approach") {
          this.jumpFromLift = this.perchLift;
          this.jumpFromX = this.x;
          this.jumpToX = this.snackLidX ?? this.targetX;
          this.faceToward(this.jumpToX + CAT_SIZE / 2, 8);
          this.jumpProgress = 0;
          this.jumpDuration = 0.62;
          this.setAction("snack_jump", Math.round(this.jumpDuration * 1000) + 160);
        }
      } else {
        this.stepToward(tx, this.speed * (this.action === "snack_approach" ? 1.4 : 1), dt);
      }
    } else if (this.action === "snack_jump" || this.action === "snack_dismount") {
      this.jumpProgress = Math.min(1, this.jumpProgress + dt / Math.max(0.25, this.jumpDuration));
      const t = this.jumpProgress;
      // 0..0.16 anticipation crouch | 0.16..0.86 parabolic airborne arc | 0.86..1.0 landing squash
      if (this.action === "snack_jump") {
        const fromX = this.jumpFromX ?? this.x;
        const toX = this.jumpToX ?? this.snackLidX ?? this.targetX;
        if (t < 0.16) {
          this.perchLift = this.jumpFromLift;
          this.x = fromX;
        } else if (t < 0.86) {
          const u = (t - 0.16) / 0.7;
          const apex = this.jumpToLift + Math.max(24, this.jumpToLift * 0.35);
          // Quadratic Bezier through apex so cat rises above the lid and lands cleanly on top
          this.perchLift =
            (1 - u) * (1 - u) * this.jumpFromLift +
            2 * (1 - u) * u * apex +
            u * u * this.jumpToLift;
          this.x = fromX + (toX - fromX) * u;
        } else {
          this.perchLift = this.jumpToLift;
          this.x = toX;
        }
      } else {
        const fromX = this.dismountFromX ?? this.x;
        const toX = this.dismountToX ?? this.x;
        if (t < 0.16) {
          this.perchLift = this.jumpFromLift;
          this.x = fromX;
        } else if (t < 0.86) {
          const u = (t - 0.16) / 0.7;
          const apex = this.jumpFromLift + Math.max(26, this.jumpFromLift * 0.42);
          // Quadratic Bezier off the lid: springs slightly upward first, arcs out, lands at y=0
          this.perchLift =
            (1 - u) * (1 - u) * this.jumpFromLift +
            2 * (1 - u) * u * apex;
          this.x = fromX + (toX - fromX) * u;
        } else {
          this.perchLift = 0;
          this.x = toX;
        }
      }
      if (t >= 1) {
        if (this.action === "snack_jump") {
          this.perchLift = this.jumpToLift;
          this.x = this.jumpToX ?? this.snackLidX ?? this.targetX;
          this.targetX = this.x;
          this.setAction("snack_sit", 5200);
          this.say("我宣布这里是我的！");
        } else {
          this.x = this.dismountToX ?? this.x;
          this.clearPerch();
          this.setAction("idle_sit", 1800);
          ctx.onSnackDismountDone?.();
        }
      }
    } else if (this.action === "snack_sit") {
      this.perchLift = Math.max(this.jumpToLift, 28);
      this.x = this.snackLidX ?? this.targetX;
    } else if (this.action === "litter_approach") {
      const tx = this.targetX;
      const dx = tx - this.x;
      if (Math.abs(dx) <= 8) {
        this.x = tx;
        this.beginLitterJumpUp();
      } else {
        this.stepToward(tx, this.speed * 1.25, dt);
      }
    } else if (this.action === "litter_jump_up") {
      this.jumpProgress = Math.min(1, this.jumpProgress + dt / Math.max(0.25, this.jumpDuration));
      const t = this.jumpProgress;
      const fromX = this.jumpFromX ?? this.x;
      const toX = this.jumpToX ?? this.litterHoleX ?? this.targetX;
      if (t < 0.16) {
        this.perchLift = this.jumpFromLift;
        this.x = fromX;
      } else if (t < 0.86) {
        const u = (t - 0.16) / 0.7;
        const apex = this.jumpToLift + Math.max(24, this.jumpToLift * 0.36);
        this.perchLift =
          (1 - u) * (1 - u) * this.jumpFromLift +
          2 * (1 - u) * u * apex +
          u * u * this.jumpToLift;
        this.x = fromX + (toX - fromX) * u;
      } else {
        this.perchLift = this.jumpToLift;
        this.x = toX;
      }
      if (t >= 1) {
        // Landed on rim -> dive down into the top-entry hole.
        this.x = toX;
        this.targetX = toX;
        this.jumpFromLift = this.litterRimLift || this.jumpToLift;
        this.jumpToLift = -Math.round(CAT_SIZE * 0.12);
        this.perchLift = this.jumpFromLift;
        this.litterClipLift = this.litterClipH || Math.round(CAT_SIZE * 0.72);
        this.jumpProgress = 0;
        this.jumpDuration = 0.85;
        this.setAction("litter_enter", Math.round(this.jumpDuration * 1000) + 180);
      }
    } else if (this.action === "litter_enter") {
      this.jumpProgress = Math.min(1, this.jumpProgress + dt / Math.max(0.3, this.jumpDuration));
      const t = this.jumpProgress;
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      this.x = this.litterHoleX ?? this.x;
      this.perchLift = this.jumpFromLift + (this.jumpToLift - this.jumpFromLift) * ease;
      this.litterClipLift = this.litterClipH || Math.round(CAT_SIZE * 0.72);
      if (t >= 1) {
        // Fully inside the bucket doing business.
        this.hiddenInLitter = true;
        this.perchLift = this.litterRimLift || Math.round(CAT_SIZE * 0.68);
        this.setAction("litter_inside", 2300);
        this.say("……（拉屎中）", 1900);
        ctx.onLitterPoop?.(this);
      }
    } else if (this.action === "litter_inside") {
      this.hiddenInLitter = true;
      this.x = this.litterHoleX ?? this.x;
      this.perchLift = this.litterRimLift || Math.round(CAT_SIZE * 0.68);
    } else if (this.action === "litter_emerge") {
      this.jumpProgress = Math.min(1, this.jumpProgress + dt / Math.max(0.35, this.jumpDuration));
      const t = this.jumpProgress;
      const fromX = this.litterHoleX ?? this.x;
      const toX = this.litterGrateX ?? fromX;
      // Rise smoothly out of the top hole, bottom clipped at the rim.
      const ease = 1 - Math.pow(1 - t, 2.6);
      this.facing = 1;
      this.hiddenInLitter = false;
      this.litterClipLift = this.litterClipH || Math.round(CAT_SIZE * 0.72);
      this.perchLift = this.jumpFromLift + (this.jumpToLift - this.jumpFromLift) * ease;
      this.x = fromX + (toX - fromX) * ease;
      if (t >= 1) {
        this.litterClipLift = 0;
        this.perchLift = this.litterRimLift || this.jumpToLift;
        this.x = toX;
        this.targetX = toX;
        this.facing = 1;
        this.setAction("litter_scratch", 2800);
        this.say("扒拉扒拉", 1800);
      }
    } else if (this.action === "litter_scratch" || this.action === "litter_no_cover") {
      this.litterClipLift = 0;
      this.hiddenInLitter = false;
      this.facing = 1; // Unflipped sprite lifts cat's RIGHT front paw.
      this.perchLift = Math.max(this.litterRimLift || this.jumpToLift, 30);
      const baseX = this.litterGrateX ?? this.targetX ?? this.x;
      this.x = baseX + Math.sin(now / 140) * Math.max(1.5, CAT_SIZE * 0.018);
    } else if (this.action === "litter_dismount") {
      this.litterClipLift = 0;
      this.hiddenInLitter = false;
      this.jumpProgress = Math.min(1, this.jumpProgress + dt / Math.max(0.25, this.jumpDuration));
      const t = this.jumpProgress;
      const fromX = this.dismountFromX ?? this.x;
      const toX = this.dismountToX ?? this.x;
      if (t < 0.16) {
        this.perchLift = this.jumpFromLift;
        this.x = fromX;
      } else if (t < 0.86) {
        const u = (t - 0.16) / 0.7;
        const apex = this.jumpFromLift + Math.max(22, this.jumpFromLift * 0.34);
        this.perchLift =
          (1 - u) * (1 - u) * this.jumpFromLift + 2 * (1 - u) * u * apex;
        this.x = fromX + (toX - fromX) * u;
      } else {
        this.perchLift = 0;
        this.x = toX;
      }
      if (t >= 1) {
        this.x = this.dismountToX ?? this.x;
        this.clearPerch();
        this.setAction("idle_sit", 1800);
        this.say("上完就走");
        ctx.onLitterDone?.(this);
      }
    }

    if (this.isMovingAction) {
      this.walkDistance += Math.abs(this.x - xBefore);
    }

    const locomotionHold = [
      "walk",
      "aff_rub_feet",
      "curious_check",
      "feeder_rush",
      "snack_approach",
      "litter_approach",
    ];
    const jumpHold = [
      "snack_jump",
      "snack_dismount",
      "litter_jump_up",
      "litter_enter",
      "litter_emerge",
      "litter_dismount",
    ];
    if (now >= this.actionUntil && !locomotionHold.includes(this.action) && !jumpHold.includes(this.action)) {
      if (this.action === "snack_sit") {
        this.beginSnackDismount();
      } else if (this.action === "litter_inside") {
        // Done pooping -> climb out of top hole facing right.
        this.hiddenInLitter = false;
        this.facing = 1;
        this.x = this.litterHoleX ?? this.x;
        this.jumpFromLift = -Math.round(CAT_SIZE * 0.1);
        this.jumpToLift = this.litterRimLift || Math.round(CAT_SIZE * 0.68);
        this.perchLift = this.jumpFromLift;
        this.litterClipLift = this.litterClipH || Math.round(CAT_SIZE * 0.72);
        this.jumpProgress = 0;
        this.jumpDuration = 0.95;
        this.setAction("litter_emerge", Math.round(this.jumpDuration * 1000) + 180);
      } else if (this.action === "litter_scratch" || this.action === "litter_no_cover") {
        this.beginLitterDismount();
      } else {
        if (!this.isSnackPerchAction && !this.isLitterAction) this.clearPerch();
        this.pickIdle(ctx);
      }
    } else if (now >= this.actionUntil && locomotionHold.includes(this.action)) {
      if (this.action === "feeder_rush") {
        // Snap to bowl if the walk timed out mid-way — never eat empty air.
        this.x = this.targetX;
        if (this.eatFacing) this.facing = this.eatFacing;
        this.setAction("hint_lick_bowl", 3500);
      } else if (this.action === "snack_approach") {
        this.jumpFromLift = this.perchLift;
        this.jumpFromX = this.x;
        this.jumpToX = this.snackLidX ?? this.targetX;
        this.facing = this.jumpToX >= this.jumpFromX ? 1 : -1;
        this.jumpProgress = 0;
        this.jumpDuration = 0.62;
        this.setAction("snack_jump", Math.round(this.jumpDuration * 1000) + 160);
      } else if (this.action === "litter_approach") {
        this.x = this.targetX;
        this.beginLitterJumpUp();
      } else this.pickIdle(ctx);
    }

    this.x = clamp(this.x, 0, this.world.width - CAT_SIZE);
    this.syncDom();
  }

  pickIdle(ctx) {
    if (ctx.quiet) {
      this.setAction(Math.random() < 0.6 ? "sleep" : "idle_sit", rand(4000, 9000));
      return;
    }

    if (this.id === "kenken" && this.hunger > 55 && Math.random() < 0.35) {
      if (ctx.deferPropUntilFree?.("feeder")) {
        this.setAction("idle_sit", rand(1600, 2800));
        return;
      }
      this.setAction("hint_lick_bowl", 3000);
      this.say("空的也要舔");
      ctx.onNeedFeeder?.(this);
      return;
    }
    if (this.id === "xiaoshazi" && this.hunger > 70 && Math.random() < 0.3) {
      if (ctx.deferPropUntilFree?.("snack")) {
        this.setAction("idle_sit", rand(1600, 2800));
        return;
      }
      const snackX = ctx.snackX ?? this.world.width * 0.72;
      const perchH = ctx.snackPerchH ?? Math.round(CAT_SIZE * 0.55);
      this.startSnackPerch(snackX, perchH);
      this.say("……（盯）");
      ctx.onNeedSnack?.(this);
      return;
    }
    if (this.id === "kenken" && this.toilet > 80 && Math.random() < 0.25) {
      if (ctx.deferPropUntilFree?.("litter")) {
        this.setAction("idle_sit", rand(1600, 2800));
        return;
      }
      this.toilet = 10;
      const litterX = ctx.onLitterStart?.(this) ?? this.x + CAT_SIZE / 2;
      const rimH = ctx.litterRimH ?? Math.round(CAT_SIZE * 0.68);
      this.startLitterUse(litterX, rimH);
      return;
    }

    const r = Math.random();
    if (r < 0.28) this.setAction("walk", rand(2500, 5500));
    else if (r < 0.44) this.setAction("idle_sit", rand(2500, 5000));
    else if (r < 0.62) this.setAction("groom", rand(2800, 4600));
    else if (r < (this.id === "kenken" ? 0.8 : 0.72)) this.setAction("aff_belly_up", rand(3500, 5800));
    else if (r < 0.88) this.setAction("idle_loaf", rand(2500, 5000));
    else if (r < 0.93) this.setAction("look_around", rand(1400, 2400));
    else this.setAction("sleep", rand(5000, 9500));
  }

  goToMotion(x, kind = "curious_check") {
    if (this.dragging || this.busy) return;
    this.targetX = clamp(x - CAT_SIZE / 2, 0, this.world.width - CAT_SIZE);
    let dur = 2200;
    if (kind === "feeder_rush") {
      const dist = Math.abs(this.x - this.targetX);
      const sps = Math.max(40, this.speed * 1.55);
      dur = Math.min(16000, Math.max(3200, (dist / sps) * 1000 + 600));
    }
    this.setAction(kind, dur);
  }

  async leave() {
    this.alive = false;
    this.el.classList.add("leaving");
    await new Promise((r) => setTimeout(r, 280));
    this.el.removeEventListener("pointerdown", this._onPointerDown);
    this.el.remove();
  }
}
