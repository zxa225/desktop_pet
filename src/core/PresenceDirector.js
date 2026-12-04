import { PRESENCE_ROSTER } from "./config.js";
import { CatAgent } from "./CatAgent.js";

export class PresenceDirector {
  /**
   * @param {HTMLElement} layer
   * @param {() => { width: number, height: number }} getWorld
   */
  constructor(layer, getWorld) {
    this.layer = layer;
    this.getWorld = getWorld;
    /** @type {Map<string, CatAgent>} */
    this.cats = new Map();
    this.presence = "duo";
    this.style = "q";
  }

  roster() {
    return PRESENCE_ROSTER[this.presence] || ["xiaoshazi"];
  }

  list() {
    return [...this.cats.values()];
  }

  async setPresence(presence) {
    if (!PRESENCE_ROSTER[presence]) return;
    this.presence = presence;
    const want = new Set(this.roster());

    // leave
    for (const [id, cat] of [...this.cats.entries()]) {
      if (!want.has(id)) {
        this.cats.delete(id);
        await cat.leave();
      }
    }

    // enter
    const world = this.getWorld();
    for (const id of want) {
      if (!this.cats.has(id)) {
        const cat = new CatAgent(id, this.layer, { style: this.style, world });
        // stagger positions
        if (id === "xiaoshazi") cat.x = Math.min(cat.x, world.width * 0.35);
        if (id === "kenken") cat.x = Math.max(cat.x, world.width * 0.55);
        cat.syncDom();
        this.cats.set(id, cat);
      }
    }
  }

  setStyle(style) {
    this.style = style;
    for (const cat of this.cats.values()) cat.applyStyle(style);
  }

  resize() {
    const world = this.getWorld();
    for (const cat of this.cats.values()) {
      cat.setWorld(world);
      cat.syncDom();
    }
  }

  get(id) {
    return this.cats.get(id);
  }
}
