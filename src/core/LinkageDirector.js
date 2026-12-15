import { CAT_SIZE, GROUND_PAD } from "./config.js";
import { DeskRenderer } from "../render/DeskRenderer.js";
import { keyStroke, mouseClick } from "../render/deskMotion.js";
import { keyboardSide } from "./keyboardSide.js";

const SPECIAL_LABELS = {
  Space: "␣",
  Enter: "↵",
  Return: "↵",
  Backspace: "⌫",
  Tab: "⇥",
  Escape: "Esc",
  CapsLock: "Caps",
  Shift: "⇧",
  ShiftLeft: "⇧",
  ShiftRight: "⇧",
  Ctrl: "Ctrl",
  CtrlLeft: "Ctrl",
  CtrlRight: "Ctrl",
  Alt: "Alt",
  AltLeft: "Alt",
  AltRight: "Alt",
  Meta: "Win",
  MetaLeft: "Win",
  MetaRight: "Win",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Delete: "Del",
  Insert: "Ins",
  Home: "Home",
  End: "End",
  PageUp: "PgUp",
  PageDown: "PgDn",
};

// The desk owns its screen position; peripheral input only drives the paws.
export class LinkageDirector {
  constructor(el) {
    this.el = el;
    this.view = new DeskRenderer(el.querySelector("canvas"));
    this.handle = el.querySelector(".desk-handle");
    this.drag = null;
    this.handle.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || this.drag) return;
      e.preventDefault();
      this.handle.setPointerCapture(e.pointerId);
      this.drag = { id: e.pointerId, dx: e.clientX - this.x, dy: e.clientY - this.y };
      this.resetInput();
      window.petBridge?.setIgnoreMouse?.(false);
    });
    this.handle.addEventListener("pointermove", (e) => {
      if (this.drag?.id !== e.pointerId) return;
      this.place(e.clientX - this.drag.dx, e.clientY - this.drag.dy);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      this.handle.addEventListener(type, (e) => {
        if (this.drag?.id === e.pointerId) this.endDrag();
      });
    }
    window.addEventListener("blur", () => this.endDrag());
  }

  endDrag() {
    if (!this.drag) return;
    const { id } = this.drag;
    this.drag = null;
    if (this.handle.hasPointerCapture(id)) this.handle.releasePointerCapture(id);
    window.petBridge?.setIgnoreMouse?.(true);
  }

  place(x, y) {
    this.x = clamp(x, 0, window.innerWidth - this.width);
    this.y = clamp(y, 0, window.innerHeight - this.height);
    this.el.style.transform = `translate(${this.x}px, ${this.y}px)`;
  }

  resize() {
    // Taller than the walking cat so the ears and the desk both stay on screen.
    this.height = Math.min(Math.max(CAT_SIZE * 1.65, 168), window.innerHeight * 0.62, window.innerWidth / 1.2);
    this.width = this.height * 1.25;
    this.el.style.width = `${this.width}px`;
    this.el.style.height = `${this.height}px`;
    this.place(this.x ?? window.innerWidth * 0.36 - this.width / 2,
      this.y ?? window.innerHeight - GROUND_PAD - this.height);
  }

  show(actor, style) {
    this.resize();
    this.resetInput();
    this.el.hidden = false;
    this.view.setActor(actor, style);
  }

  hide() {
    this.endDrag();
    this.el.hidden = true;
    this.el.querySelectorAll(".key-float").forEach((el) => el.remove());
    this.view.clear();
    this.resetInput();
  }

  resetInput() {
    this.mouseDown = false;
    this.lastMove = this.lastPress = this.lastKey = -Infinity;
    this.taps = [-Infinity, -Infinity];
    this.queuedTaps = [false, false];
    this.nextPaw = 0;
    this.pendingLeftKey = false;
    this.cursor = null;
    this.dx = this.dy = this.reach = 0;
    this.mouseX = this.mouseY = this.press = 0;
    this.click = 0;
    this.pendingClick = false;
    this.clickStarted = -Infinity;
    this.mouseButtons = new Set();
    this.lifts = [0, 0];
    this.presses = [0, 0];
    this.lastFrame = null;
    this.dirty = true;
  }

  /**
   * @param {{ kind: string, x?: number, y?: number, button?: number, keycode?: number, label?: string }} ev
   */
  onInput(ev) {
    if (this.el.hidden || this.drag || !ev?.kind) return;
    const now = performance.now();
    if (ev.kind === "keydown") {
      // Reserve the mouse paw during a held/queued click. Otherwise the physical
      // key region selects the paw, including repeated keys on the same side.
      const mouseBusy = this.mouseDown || this.pendingClick || now - this.clickStarted < 210;
      const side = mouseBusy ? 1 : keyboardSide(ev, this.nextPaw);
      this.nextPaw = 1 - side;
      this.lastKey = now;
      if (side === 0 && this.reach > 0.08) this.pendingLeftKey = true;
      else this.startKeyStroke(side, now);
      const label = formatKeyLabel(ev.label) || keycodeToLabel(ev.keycode) || "•";
      spawnKeyFloat(this.el, label, this.width * (side ? 0.62 : 0.46), this.height * 0.72);
    } else if (ev.kind === "mousemove") {
      if (this.cursor) {
        this.dx = clamp(this.dx + (ev.x - this.cursor.x) * 0.45, -14, 14);
        this.dy = clamp(this.dy + (ev.y - this.cursor.y) * 0.45, -9, 9);
      }
      this.cursor = { x: ev.x, y: ev.y };
      this.lastMove = now;
    } else if (ev.kind === "mousedown") {
      this.mouseButtons.add(ev.button ?? 1);
      this.mouseDown = true;
      this.lastPress = now;
      this.pendingClick = true;
    } else if (ev.kind === "mouseup") {
      this.mouseButtons.delete(ev.button ?? 1);
      this.mouseDown = this.mouseButtons.size > 0;
      this.lastMove = now;
    } else {
      return;
    }
    this.dirty = true;
  }

  startKeyStroke(side, now) {
    // Let a visible lift land before the next stroke on the same paw. Rapid
    // typing/key repeat would otherwise restart anticipation every few ms.
    if (now - this.taps[side] < 165) this.queuedTaps[side] = true;
    else {
      this.taps[side] = now;
      this.queuedTaps[side] = false;
    }
  }

  update(now) {
    if (!this.dirty && !this.view.animating) return;
    const dt = clamp(now - (this.lastFrame ?? now - 16), 0, 48);
    this.lastFrame = now;
    const sinceMove = now - this.lastMove;
    const pressed = this.mouseDown || now - this.lastPress < 115;
    const usingMouse = pressed || this.pendingClick || now - this.clickStarted < 210 ||
      (this.lastMove > this.lastKey && sinceMove < 850);
    const target = usingMouse ? 1 : 0;
    this.reach += clamp(target - this.reach, -dt / 260, dt / 260);
    // Start the stroke after the left paw has returned from the mouse, so it
    // does not finish its keyboard animation while still in mid-air.
    if (this.pendingLeftKey && this.reach <= 0.08) {
      this.startKeyStroke(0, now);
      this.pendingLeftKey = false;
    }
    if (this.pendingClick && this.reach >= 0.9) {
      this.clickStarted = now;
      this.pendingClick = false;
    }
    this.click = mouseClick(now - this.clickStarted);
    const pressGoal = this.mouseDown && this.reach >= 0.9 ? 1 : this.click;
    const ease = 1 - Math.exp(-dt / 38);
    const settle = (value, goal, amount = ease) => Math.abs(goal - value) < 0.001 ? goal : value + (goal - value) * amount;
    this.press = settle(this.press, pressGoal, 1 - Math.exp(-dt / 22));
    this.mouseX = settle(this.mouseX, this.dx);
    this.mouseY = settle(this.mouseY, this.dy);
    // Keep the new position while using the mouse, then return it when the paw
    // leaves. A stationary physical mouse must not visibly slide under the paw.
    if (!usingMouse && this.reach < 0.5) {
      this.dx *= Math.exp(-dt / 180);
      this.dy *= Math.exp(-dt / 180);
    }
    if (Math.abs(this.dx) < 0.001) this.dx = 0;
    if (Math.abs(this.dy) < 0.001) this.dy = 0;
    this.taps.forEach((at, i) => {
      if (this.queuedTaps[i] && now - at >= 165) {
        this.taps[i] = at = now;
        this.queuedTaps[i] = false;
      }
      const stroke = keyStroke(now - at);
      this.lifts[i] = settle(this.lifts[i], stroke.lift, 1 - Math.exp(-dt / 20));
      this.presses[i] = settle(this.presses[i], stroke.press);
    });
    this.dirty = this.reach !== target || sinceMove < 880 || now - this.lastKey < 240 ||
      now - this.lastPress < 160 || this.press !== pressGoal ||
      this.pendingClick || this.pendingLeftKey || this.queuedTaps.some(Boolean) || this.click !== 0 ||
      this.mouseX !== this.dx || this.mouseY !== this.dy ||
      (!usingMouse && (this.dx !== 0 || this.dy !== 0)) ||
      this.lifts.some(v => v !== 0) || this.presses.some(v => v !== 0);
    this.view.draw(now, {
      taps: this.presses, lifts: this.lifts, reach: this.reach, pressed: this.press,
      dx: this.mouseX, dy: this.mouseY, click: this.click,
    });
  }
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/** @param {string|null|undefined} raw */
function formatKeyLabel(raw) {
  if (!raw) return null;
  if (SPECIAL_LABELS[raw]) return SPECIAL_LABELS[raw];
  if (raw.length === 1) return raw.toUpperCase();
  if (/^F\d+$/i.test(raw)) return raw.toUpperCase();
  if (raw.startsWith("Numpad")) return raw.replace("Numpad", "") || "Num";
  if (/^\d$/.test(raw)) return raw;
  return raw.length <= 4 ? raw : raw.slice(0, 3);
}

/**
 * @param {number|undefined} keycode
 * @param {Record<number, string>} [labels]
 */
export function keycodeToLabel(keycode, labels) {
  if (keycode == null) return null;
  const raw = labels?.[keycode];
  if (!raw) {
    if (keycode >= 2 && keycode <= 11) {
      return keycode === 11 ? "0" : String(keycode - 1);
    }
    return null;
  }
  return formatKeyLabel(raw);
}

/**
 * @param {HTMLElement} layer
 * @param {string} label
 * @param {number} x
 * @param {number} top
 */
function spawnKeyFloat(layer, label, x, top) {
  const el = document.createElement("div");
  el.className = "key-float";
  el.textContent = label;
  const jitter = (Math.random() - 0.5) * 36;
  el.style.left = `${x + jitter}px`;
  el.style.top = `${top}px`;
  layer.appendChild(el);
  setTimeout(() => el.remove(), 780);
}
