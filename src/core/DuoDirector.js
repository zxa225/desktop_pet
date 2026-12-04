import { CAT_SIZE, feederCatSep } from "./config.js";

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/** Time budget so cats finish walking to the bowl before "eating air". */
function travelBudgetMs(cat, targetX, speedMult) {
  const dist = Math.abs(cat.x - targetX);
  const sps = Math.max(40, cat.speed * speedMult);
  return Math.min(18000, Math.max(4000, (dist / sps) * 1000 + 900));
}

/**
 * Duo interaction director:
 *  - duo_feeder_bully: 小傻子抢猫粮（肯肯先吃 → 小傻子冲过来拍走 → 自己霸占粮盆）
 *  - duo_kenken_ambush: 肯肯从背后偷袭（悄悄绕后 → 扑上去 → 小傻子回头反击 → 肯肯溜走翻肚皮装无辜）
 *  - duo_mutual_groom: 两只猫凑一起互相舔毛贴贴
 *  - duo_confront: 对峙轻拍
 */
export class DuoDirector {
  constructor() {
    this.cooldownUntil = 0;
    this.feederCooldownUntil = 0;
    this.active = null;
  }

  /**
   * @param {number} dt
   * @param {number} now
   * @param {import("./CatAgent.js").CatAgent[]} cats
   * @param {boolean} quiet
   * @param {{ bowlX?: number, onFeederBullyStart?: () => void }} [worldCtx]
   */
  update(dt, now, cats, quiet, worldCtx = {}) {
    if (quiet || cats.length < 2) {
      if (this.active) this.interrupt(cats);
      return;
    }
    if (this.active) {
      this.tickActive(dt, now, cats, worldCtx);
      return;
    }
    if (now < this.cooldownUntil) return;
    if (
      cats.some(
        (c) => c.dragging || c.busy || c.isSnackPerchAction || c.isLitterAction || c.perchLift > 0
      )
    )
      return;

    // 约每帧小概率触发（平均 12–25 秒触发一次互动，冷却 22–38 秒）
    const r = Math.random();
    if (r < 0.0022) {
      this.startKenkenAmbush(now, cats);
    } else if (r < 0.0038 && now >= this.feederCooldownUntil) {
      // Reset / show feeder FIRST, then compute eat slots from the final position.
      const feederX = worldCtx.prepareFeederMeal?.() ?? worldCtx.bowlX ?? window.innerWidth * 0.28;
      this.startFeederBully(now, cats, feederX, false);
    } else if (r < 0.0052) {
      this.startMutualGroom(now, cats);
    } else if (r < 0.0062) {
      this.startConfront(now, cats);
    }
  }

  /**
   * 肯肯从背后偷袭小傻子
   */
  startKenkenAmbush(now, cats) {
    const xs = cats.find((c) => c.id === "xiaoshazi");
    const kk = cats.find((c) => c.id === "kenken");
    if (!xs || !kk) return;
    if (this.active) this.interrupt(cats);

    xs.busy = true;
    kk.busy = true;
    // 小傻子先背对肯肯舔毛/发呆（面朝远离肯肯的一侧）
    xs.facing = kk.x + CAT_SIZE / 2 < xs.x + CAT_SIZE / 2 ? 1 : -1;
    xs.setAction(Math.random() < 0.5 ? "groom" : "idle_sit", 9000);

    const sneakX = this.ambushSneakX(xs, kk);
    const sneakDist = Math.abs(kk.x - sneakX);
    const sneakMs = Math.min(
      14000,
      Math.max(3200, (sneakDist / Math.max(40, kk.speed * 0.95)) * 1000 + 800)
    );
    kk.setAction("sneak", sneakMs + 800);
    kk.say("（悄悄绕后…）");

    this.active = {
      type: "duo_kenken_ambush",
      phase: 0,
      until: now + sneakMs,
      sneakX,
      behindDir: -xs.facing,
      pounceStartX: 0,
    };
    this.cooldownUntil = now + 26_000;
  }

  /** Preferred stand-behind slot for Kenken relative to Xiaoshazi (~one body gap). */
  ambushSneakX(xs, kk) {
    const gap = Math.max(58, Math.round(CAT_SIZE * 0.62));
    // Prefer the side Kenken is already closer to — avoid crossing the whole screen.
    const leftX = xs.x - gap;
    const rightX = xs.x + gap;
    const preferLeft = Math.abs(kk.x - leftX) <= Math.abs(kk.x - rightX);
    let sneakX = preferLeft ? leftX : rightX;
    const minX = 24;
    const maxX = Math.max(30, xs.world.width - CAT_SIZE - 24);
    if (sneakX < minX) sneakX = rightX;
    if (sneakX > maxX) sneakX = leftX;
    sneakX = clamp(sneakX, minX, maxX);
    // If clamping pushed the slot far from Xiaoshazi (near screen edge), hug the nearer side.
    if (Math.abs(sneakX - xs.x) > gap * 1.6) {
      sneakX = clamp(xs.x + (kk.x < xs.x ? -1 : 1) * Math.min(gap, 48), minX, maxX);
    }
    return sneakX;
  }

  /**
   * 小傻子抢猫粮
   * @param {boolean} [force] 手动点击道具/菜单时无视冷却
   */
  startFeederBully(now, cats, feederX, force = true) {
    if (cats.length < 2) {
      const kk = cats.find((c) => c.id === "kenken");
      const xs = cats.find((c) => c.id === "xiaoshazi");
      const solo = kk || xs;
      if (solo) {
        const sep = feederCatSep();
        const dir = solo.x + CAT_SIZE / 2 <= feederX ? 1 : -1;
        solo.eatFacing = dir;
        // goToMotion subtracts CAT_SIZE/2 — pass world center of eat slot
        solo.goToMotion(feederX - dir * sep, "feeder_rush");
        solo.hunger = Math.max(0, solo.hunger - 35);
        if (xs && !kk) xs.say("我的！");
      }
      return;
    }
    if (!force && now < this.feederCooldownUntil) return;
    if (this.active) this.interrupt(cats);

    const xs = cats.find((c) => c.id === "xiaoshazi");
    const kk = cats.find((c) => c.id === "kenken");
    if (!xs || !kk) return;

    kk.busy = true;
    xs.busy = true;
    const sep = feederCatSep();
    const kkDir = kk.x + CAT_SIZE / 2 <= feederX ? 1 : -1;
    const kkEatX = clamp(
      feederX - kkDir * sep - CAT_SIZE / 2,
      24,
      Math.max(30, kk.world.width - CAT_SIZE - 24)
    );
    kk.eatFacing = kkDir;
    kk.targetX = kkEatX;
    const rushMs = travelBudgetMs(kk, kkEatX, 1.7);
    kk.setAction("feeder_rush", rushMs + 500);
    kk.say("开饭啦！");
    xs.setAction("look_around", rushMs);
    xs.lookAt(feederX);

    this.active = {
      type: "duo_feeder_bully",
      phase: 0,
      until: now + rushMs,
      feederX,
      kkDir,
      bowlX: kkEatX,
      retreatX: clamp(kkEatX + (kkEatX > kk.world.width * 0.5 ? -140 : 140), 24, kk.world.width - CAT_SIZE - 24),
    };
    this.feederCooldownUntil = now + 35_000;
    this.cooldownUntil = now + 24_000;
  }

  /**
   * 两只猫贴贴互相舔毛
   */
  startMutualGroom(now, cats) {
    const xs = cats.find((c) => c.id === "xiaoshazi");
    const kk = cats.find((c) => c.id === "kenken");
    if (!xs || !kk) return;
    if (this.active) this.interrupt(cats);

    xs.busy = true;
    kk.busy = true;
    const side = kk.x >= xs.x ? 1 : -1;
    const meetX = clamp(xs.x + side * 74, 24, xs.world.width - CAT_SIZE - 24);
    xs.setAction("idle_sit", 6000);
    xs.lookAt(kk.x);
    kk.setAction("walk", 6000);
    kk.say("贴贴～");

    this.active = {
      type: "duo_mutual_groom",
      phase: 0,
      until: now + 5000,
      meetX,
    };
    this.cooldownUntil = now + 26_000;
  }

  /**
   * 对峙 + 轻拍
   */
  startConfront(now, cats) {
    const xs = cats.find((c) => c.id === "xiaoshazi");
    const kk = cats.find((c) => c.id === "kenken");
    if (!xs || !kk) return;
    if (this.active) this.interrupt(cats);

    xs.busy = true;
    kk.busy = true;
    const mid = clamp((xs.x + kk.x) / 2, 90, xs.world.width - CAT_SIZE - 90);
    const xsTarget = clamp(mid - 46, 20, xs.world.width - CAT_SIZE - 20);
    const kkTarget = clamp(mid + 46, 20, xs.world.width - CAT_SIZE - 20);
    xs.setAction("walk", 5000);
    kk.setAction("walk", 5000);

    this.active = {
      type: "duo_confront",
      phase: 0,
      until: now + 5000,
      xsTarget,
      kkTarget,
    };
    this.cooldownUntil = now + 30_000;
  }

  tickActive(dt, now, cats, worldCtx = {}) {
    if (!this.active) return;
    const xs = cats.find((c) => c.id === "xiaoshazi");
    const kk = cats.find((c) => c.id === "kenken");
    if (!xs || !kk || xs.dragging || kk.dragging) {
      this.interrupt(cats);
      return;
    }

    // 1) 肯肯从背后偷袭
    if (this.active.type === "duo_kenken_ambush") {
      if (this.active.phase === 0) {
        // Keep sneak target locked behind Xiaoshazi as she idles.
        this.active.sneakX = this.ambushSneakX(xs, kk);
        const arrived = kk.moveToward(this.active.sneakX, 0.95, dt, 10);
        const closeEnough = Math.abs(kk.x - xs.x) <= Math.max(78, CAT_SIZE * 0.85);
        if ((arrived && closeEnough) || (now >= this.active.until && closeEnough)) {
          kk.lookAt(xs.x + CAT_SIZE / 2);
          kk.setAction("ambush_pounce", 1400);
          kk.say("看招！偷袭！");
          // Leap toward Xiaoshazi's center, not a long empty dash.
          const toward = Math.sign(xs.x - kk.x) || kk.facing;
          this.active.pounceTargetX = clamp(
            kk.x + toward * Math.min(42, Math.max(24, Math.abs(xs.x - kk.x) * 0.55)),
            20,
            kk.world.width - CAT_SIZE - 20
          );
          this.active.phase = 1;
          this.active.until = now + 1100;
        } else if (now >= this.active.until && !closeEnough) {
          // Timed out still far away: soft-warp to the behind slot, then pounce.
          kk.x = this.active.sneakX;
          kk.lookAt(xs.x + CAT_SIZE / 2);
          kk.setAction("ambush_pounce", 1400);
          kk.say("看招！偷袭！");
          const toward = Math.sign(xs.x - kk.x) || kk.facing;
          this.active.pounceTargetX = clamp(
            kk.x + toward * 36,
            20,
            kk.world.width - CAT_SIZE - 20
          );
          this.active.phase = 1;
          this.active.until = now + 1100;
        }
      } else if (this.active.phase === 1) {
        // 扑上去向前猛窜一小段
        kk.moveToward(this.active.pounceTargetX, 1.3, dt, 4);
        if (now >= this.active.until) {
          // 小傻子吓一跳，转身反拍
          xs.lookAt(kk.x + CAT_SIZE / 2);
          xs.setAction("swat", 1400);
          xs.say("干嘛！找打！");
          kk.setAction("feeder_rush", 2400);
          kk.say("溜了溜了～");
          const fleeDir = kk.x <= xs.x ? -1 : 1;
          this.active.fleeX = clamp(
            xs.x + fleeDir * 120,
            24,
            kk.world.width - CAT_SIZE - 24
          );
          this.active.phase = 2;
          this.active.until = now + 2200;
        }
      } else if (this.active.phase === 2) {
        const fled = kk.moveToward(this.active.fleeX, 1.55, dt, 8);
        if (fled && kk.action === "feeder_rush") {
          kk.lookAt(xs.x + CAT_SIZE / 2);
          kk.setAction("aff_belly_up", 3800);
          kk.say("我只是路过…");
        }
        if (now >= this.active.until) {
          xs.busy = false;
          kk.busy = false;
          xs.setAction("groom", 3000);
          xs.say("哼");
          if (kk.action !== "aff_belly_up") {
            kk.lookAt(xs.x + CAT_SIZE / 2);
            kk.setAction("aff_belly_up", 3800);
            kk.say("rua？");
          }
          this.active = null;
        }
      }
      return;
    }

    // 2) 小傻子抢猫粮
    if (this.active.type === "duo_feeder_bully") {
      const feederX = this.active.feederX ?? this.active.bowlX + CAT_SIZE * 0.5;
      if (this.active.phase === 0) {
        // 肯肯必须先到粮盆，超时则吸附到盆边再开吃（避免半路舔空气）
        const arrived = kk.moveToward(this.active.bowlX, 1.7, dt, 8);
        xs.lookAt(kk.x);
        if (arrived || now >= this.active.until) {
          kk.x = this.active.bowlX;
          kk.facing = this.active.kkDir ?? (kk.x + CAT_SIZE / 2 <= feederX ? 1 : -1);
          kk.setAction("hint_lick_bowl", 4000);
          kk.hunger = Math.max(0, kk.hunger - 15);
          kk.say("真香～");
          this.active.phase = 1;
          this.active.until = now + 1500;
        }
      } else if (this.active.phase === 1) {
        // 肯肯吃一小会，小傻子发现并冲过来
        kk.x = this.active.bowlX;
        kk.facing = this.active.kkDir ?? kk.facing;
        if (now >= this.active.until) {
          const approachX =
            xs.x < this.active.bowlX ? this.active.bowlX - 28 : this.active.bowlX + 28;
          xs.setAction("feeder_rush", travelBudgetMs(xs, approachX, 1.85) + 500);
          xs.say("我的猫粮！");
          this.active.phase = 2;
          this.active.until = now + travelBudgetMs(xs, approachX, 1.85);
        }
      } else if (this.active.phase === 2) {
        // 小傻子跑向粮盆
        const approachX =
          xs.x < this.active.bowlX ? this.active.bowlX - 28 : this.active.bowlX + 28;
        const arrived = xs.moveToward(approachX, 1.85, dt, 10);
        if (arrived || now >= this.active.until) {
          xs.x = approachX;
          xs.lookAt(kk.x);
          xs.setAction("swat", 1200);
          xs.say("让开！我的！");
          kk.setAction("walk", 3000);
          kk.say("冤枉…");
          const xsDir = xs.x + CAT_SIZE / 2 <= feederX ? 1 : -1;
          this.active.xsDir = xsDir;
          this.active.xsEatX = clamp(
            feederX - xsDir * feederCatSep() - CAT_SIZE / 2,
            24,
            Math.max(30, xs.world.width - CAT_SIZE - 24)
          );
          xs.eatFacing = xsDir;
          this.active.phase = 3;
          this.active.until = now + 1200;
        }
      } else if (this.active.phase === 3) {
        // 肯肯被挤退，小傻子占盆
        kk.moveToward(this.active.retreatX, 1.2, dt, 8);
        if (now >= this.active.until) {
          xs.x = this.active.xsEatX ?? this.active.bowlX;
          xs.facing = this.active.xsDir ?? (xs.x + CAT_SIZE / 2 <= feederX ? 1 : -1);
          xs.setAction("food_bully", 4200);
          xs.hunger = Math.max(0, xs.hunger - 40);
          xs.say("都是我的～");
          this.active.phase = 4;
          this.active.until = now + 4200;
        }
      } else if (this.active.phase === 4) {
        xs.x = this.active.xsEatX ?? this.active.bowlX;
        xs.facing = this.active.xsDir ?? (xs.x + CAT_SIZE / 2 <= feederX ? 1 : -1);
        const backed = kk.moveToward(this.active.retreatX, 1.15, dt, 8);
        if (backed && kk.action === "walk") {
          kk.lookAt(xs.x);
          kk.setAction("eaten_away", 3500);
          kk.say("……");
        }
        if (now >= this.active.until) {
          xs.busy = false;
          kk.busy = false;
          xs.setAction("groom", 3400);
          xs.say("吃饱舔舔");
          kk.setAction("aff_belly_up", 4200);
          kk.say("求安慰…");
          worldCtx.onFeederEmpty?.();
          this.active = null;
        }
      }
      return;
    }

    // 3) 贴贴互相舔毛
    if (this.active.type === "duo_mutual_groom") {
      if (this.active.phase === 0) {
        const arrived = kk.moveToward(this.active.meetX, 1.0, dt, 8);
        xs.lookAt(kk.x);
        if (arrived || now >= this.active.until) {
          xs.lookAt(kk.x);
          kk.lookAt(xs.x);
          xs.setAction("groom", 4200);
          kk.setAction("groom", 4200);
          xs.say("舔舔～");
          kk.say("舒服～");
          this.active.phase = 1;
          this.active.until = now + 4200;
        }
      } else if (this.active.phase === 1 && now >= this.active.until) {
        xs.busy = false;
        kk.busy = false;
        xs.setAction("idle_sit", 2500);
        kk.setAction("aff_belly_up", 3800);
        this.active = null;
      }
      return;
    }

    // 4) 对峙轻拍
    if (this.active.type === "duo_confront") {
      if (this.active.phase === 0) {
        const a = xs.moveToward(this.active.xsTarget, 1.0, dt, 8);
        const b = kk.moveToward(this.active.kkTarget, 1.0, dt, 8);
        if ((a && b) || now >= this.active.until) {
          xs.lookAt(kk.x);
          kk.lookAt(xs.x);
          xs.setAction("confront_forward", 2000);
          kk.setAction("confront_stare", 2000);
          xs.say("盯——");
          kk.say("干啥？");
          this.active.phase = 1;
          this.active.until = now + 2000;
        }
      } else if (this.active.phase === 1 && now >= this.active.until) {
        xs.setAction("swat", 1200);
        xs.say("哼！");
        kk.setAction("eaten_away", 1800);
        kk.say("你先动手的");
        this.active.phase = 2;
        this.active.until = now + 1500;
      } else if (this.active.phase === 2 && now >= this.active.until) {
        xs.busy = false;
        kk.busy = false;
        xs.setAction("groom", 2800);
        kk.setAction("groom", 2800);
        this.active = null;
      }
    }
  }

  interrupt(cats) {
    this.active = null;
    cats.forEach((c) => {
      c.busy = false;
      // Prefer animated dismount if perched; otherwise clear instantly.
      if (c.isSnackPerchAction && c.action !== "snack_approach") c.beginSnackDismount?.();
      else if (
        c.isLitterAction &&
        !["litter_approach", "litter_inside", "litter_dismount"].includes(c.action)
      ) {
        c.beginLitterDismount?.();
      } else {
        c.clearPerch?.();
      }
      if (!c.dragging && !c.isSnackPerchAction && !c.isLitterAction) c.setAction("idle_sit", 2000);
    });
  }
}
