import * as THREE from "three";
import { createRealCatBillboard, animateRealCatBillboard } from "./createRealCatBillboard.js";
import { CAT_SIZE, GROUND_PAD } from "../core/config.js";

/**
 * Transparent Three.js layer — sprite/billboard animation only.
 * Orthographic camera is locked to screen pixels so cats share the
 * same ground line as CSS props (bottom = GROUND_PAD).
 */
export class PetRenderer {
  /**
   * @param {HTMLElement} host
   */
  constructor(host) {
    this.host = host;
    this.style = "q";
    /** @type {Map<string, THREE.Object3D>} */
    this.models = new Map();
    /** @type {Map<string, Promise<THREE.Object3D>>} */
    this.loading = new Map();
    this._lastSyncTime = performance.now() / 1000;

    this.renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      premultipliedAlpha: false,
    });
    this.renderer.localClippingEnabled = true;
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.domElement.style.cssText =
      "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;";
    host.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2000);
    this.camera.position.set(0, 0, 100);
    this.camera.lookAt(0, 0, 0);

    // Flat lighting still helps chroma-keyed sprites a bit if maps ever use lit mats
    const hemi = new THREE.HemisphereLight(0xffffff, 0x7a8490, 1.0);
    this.scene.add(hemi);

    this.viewW = 1;
    this.viewH = 1;
    this.resize();
  }

  resize() {
    const w = this.host.clientWidth || window.innerWidth;
    const h = this.host.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.viewW = w;
    this.viewH = h;
    this.camera.left = -w / 2;
    this.camera.right = w / 2;
    this.camera.top = h / 2;
    this.camera.bottom = -h / 2;
    this.camera.updateProjectionMatrix();
  }

  /** DOM / CSS ground inset — same value props use. */
  getGroundPadPx() {
    return GROUND_PAD;
  }

  /**
   * Map hitbox top-left (CSS px) to ortho world (origin = screen center, y up).
   * Cat feet sit on the bottom edge of the hitbox (supports perchLift via displayY).
   */
  screenToWorld(x, y) {
    const cx = x + CAT_SIZE / 2;
    const feetFromTop = y + CAT_SIZE;
    return {
      x: cx - this.viewW / 2,
      y: this.viewH / 2 - feetFromTop,
      z: 0,
    };
  }

  async ensureCat(id, style) {
    const existing = this.models.get(id);
    if (existing && existing.userData.style === style) return existing;

    const key = `${id}:${style}`;
    if (this.loading.has(key)) return this.loading.get(key);

    const p = (async () => {
      if (existing) {
        this.scene.remove(existing);
        this.disposeObject(existing);
        this.models.delete(id);
      }

      let model = null;
      try {
        model = await createRealCatBillboard(id, style);
      } catch (err) {
        console.error("[billboard] load failed", id, err);
        this.loading.delete(key);
        return null;
      }

      this.scene.add(model);
      this.models.set(id, model);
      this.loading.delete(key);
      return model;
    })();

    this.loading.set(key, p);
    return p;
  }

  removeCat(id) {
    const model = this.models.get(id);
    if (!model) return;
    this.scene.remove(model);
    this.disposeObject(model);
    this.models.delete(id);
  }

  setStyle(style) {
    this.style = style;
    for (const id of [...this.models.keys()]) {
      void this.ensureCat(id, style);
    }
  }

  /** Update billboard pixel scale after user picks 小/中/大. */
  setCatSize(sizePx = CAT_SIZE) {
    for (const model of this.models.values()) {
      model.scale.setScalar(sizePx);
    }
  }

  disposeObject(root) {
    root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m.map) m.map.dispose();
          m.dispose();
        }
      }
    });
  }

  /**
   * @param {import("../core/CatAgent.js").CatAgent[]} cats
   * @param {number} timeSec
   */
  sync(cats, timeSec) {
    this._lastSyncTime = timeSec;

    const live = new Set(cats.map((c) => c.id));
    for (const id of [...this.models.keys()]) {
      if (!live.has(id)) this.removeCat(id);
    }

    for (const cat of cats) {
      void this.ensureCat(cat.id, cat.style || this.style);
      const model = this.models.get(cat.id);
      if (!model) continue;
      const pos = this.screenToWorld(cat.x, cat.displayY());
      model.position.x = pos.x;
      model.position.z = pos.z;
      model.position.y = pos.y;

      const clipBottomWorldY =
        cat.litterClipLift > 0
          ? -this.viewH / 2 + GROUND_PAD + cat.litterClipLift
          : null;

      animateRealCatBillboard(model, cat.action, timeSec, {
        facing: cat.facing,
        dragging: cat.dragging,
        walkDistance: cat.walkDistance || 0,
        moving: Boolean(cat.isMovingAction),
        jumpProgress: cat.jumpProgress || 0,
        clipBottomWorldY,
      });
      model.visible = cat.alive && !cat.hiddenInLitter;
    }

    this.renderer.render(this.scene, this.camera);
  }
}
