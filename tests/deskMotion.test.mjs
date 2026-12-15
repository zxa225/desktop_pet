import test from "node:test";
import assert from "node:assert/strict";
import { keyStroke, mouseClick, solveForeleg } from "../src/render/deskMotion.js";
import { LinkageDirector } from "../src/core/LinkageDirector.js";
import { keyboardSide } from "../src/core/keyboardSide.js";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { UiohookKey } = require("uiohook-napi");

test("a key stroke lifts before contact and fully releases", () => {
  assert.deepEqual(keyStroke(-1), { lift: 0, press: 0 });
  assert.deepEqual(keyStroke(Infinity), { lift: 0, press: 0 });
  assert.equal(keyStroke(55).lift, 22);
  assert.equal(keyStroke(55).press, 0);
  assert.equal(keyStroke(120).lift, 0);
  assert.equal(keyStroke(120).press, 1);
  assert.deepEqual(keyStroke(230), { lift: 0, press: 0 });
  for (let age = 1; age < 250; age++) {
    const a = keyStroke(age - 1), b = keyStroke(age);
    assert.ok(Math.abs(a.lift - b.lift) < 0.61);
    assert.ok(Math.abs(a.press - b.press) < 0.07);
  }
});

test("physical keyboard halves choose a consistent paw, with a center-key fallback", () => {
  for (const name of ["1", "5", "Q", "T", "A", "G", "Z", "B", "F1", "F6",
    "Escape", "Tab", "CapsLock", "Shift", "Ctrl", "Alt", "Meta", "Backquote"]) {
    assert.equal(keyboardSide({ keycode: UiohookKey[name], label: name }, 1), 0, name);
    assert.equal(keyboardSide({ label: name }, 1), 0, name + " label");
  }
  for (const name of ["6", "0", "Y", "P", "H", "L", "N", "M", "F7", "F12",
    "Enter", "Backspace", "ShiftRight", "CtrlRight", "AltRight", "MetaRight",
    "BracketLeft", "ArrowLeft", "Delete", "Home", "Numpad0", "NumpadEnter", "NumpadHome"]) {
    assert.equal(keyboardSide({ keycode: UiohookKey[name], label: name }), 1, name);
    assert.equal(keyboardSide({ label: name }), 1, name + " label");
  }
  assert.equal(keyboardSide({ keycode: UiohookKey.A, label: "中" }, 1), 0);
  assert.equal(keyboardSide({ keycode: UiohookKey.P, label: "中" }), 1);
  assert.equal(keyboardSide({ label: "KeyQ" }), 0);
  assert.equal(keyboardSide({ label: "Digit9" }), 1);
  for (const fallback of [0, 1]) {
    assert.equal(keyboardSide({ keycode: UiohookKey.Space, label: "Space" }, fallback), fallback);
    assert.equal(keyboardSide({ label: "Unknown" }, fallback), fallback);
  }
});

test("forelegs preserve both bone lengths even for unreachable targets", () => {
  const shoulder = { x: 310, y: 190 };
  for (const side of [-1, 1]) {
    for (const goal of [{x:310,y:190},{x:240,y:255},{x:340,y:290},{x:0,y:900}]) {
      const { elbow, wrist } = solveForeleg(shoulder, goal, 48, 42, side);
      assert.ok(Object.values(elbow).every(Number.isFinite));
      assert.ok(Object.values(wrist).every(Number.isFinite));
      assert.ok(Math.abs(Math.hypot(elbow.x-shoulder.x,elbow.y-shoulder.y)-48)<1e-6);
      assert.ok(Math.abs(Math.hypot(wrist.x-elbow.x,wrist.y-elbow.y)-42)<1e-6);
      assert.ok(Math.hypot(wrist.x-shoulder.x,wrist.y-shoulder.y)<90);
    }
  }
});

test("mouse clicks hold briefly and release smoothly", () => {
  assert.equal(mouseClick(-1), 0);
  assert.equal(mouseClick(Infinity), 0);
  assert.equal(mouseClick(0), 0);
  assert.equal(mouseClick(28), 1);
  assert.equal(mouseClick(85), 1);
  assert.equal(mouseClick(210), 0);
  for (let age = 1; age < 240; age++) {
    assert.ok(Math.abs(mouseClick(age) - mouseClick(age - 1)) < 0.06);
  }
});

test("typing, mouse dragging, handover and release stay continuous and settle", () => {
  const saved = { window: globalThis.window, document: globalThis.document, performance: globalThis.performance };
  let now = 1000;
  globalThis.performance = { now: () => now };
  globalThis.window = { addEventListener() {} };
  globalThis.document = { createElement: () => ({ style: {}, remove() {} }) };
  const handle = { addEventListener() {} };
  const canvas = { getContext: () => ({ clearRect() {} }) };
  const el = { hidden: false, querySelector: s => s === "canvas" ? canvas : handle, appendChild() {} };
  try {
    const director = new LinkageDirector(el);
    director.width = 400; director.height = 320; director.resetInput();
    let frame;
    director.view.draw = (_now, pose) => { frame = structuredClone(pose); };
    const tick = (ms = 16) => { now += ms; director.update(now); return frame; };
    const advance = ms => { for (let t = 0; t < ms; t += 16) tick(); };
    director.onInput({ kind: "keydown", label: "a" });
    assert.equal(director.taps[0], now);
    tick();
    director.onInput({ kind: "keydown", label: "a" });
    assert.equal(director.queuedTaps[0], true);
    assert.equal(director.taps[1], -Infinity);
    director.onInput({ kind: "keydown", label: "j" });
    assert.equal(director.taps[1], now);
    let peakLift = 0;
    for(let i = 0; i < 8; i++) peakLift = Math.max(peakLift, tick().lifts[1]);
    assert.ok(peakLift > 17);
    advance(320);
    assert.ok(frame.lifts.every(v => v < 1));
    director.onInput({ kind: "mousemove", x: 100, y: 100 });
    director.onInput({ kind: "mousemove", x: 250, y: 200 });
    director.onInput({ kind: "mousedown" });
    advance(400);
    assert.equal(frame.reach, 1);
    assert.ok(frame.pressed > 0.99);
    assert.ok(Math.abs(frame.dx) <= 14 && Math.abs(frame.dy) <= 9);
    assert.ok(frame.dx > 13 && frame.dy > 8);
    const stationary = { x: frame.dx, y: frame.dy };
    advance(400);
    assert.ok(Math.abs(frame.dx - stationary.x) < 0.1);
    assert.ok(Math.abs(frame.dy - stationary.y) < 0.1);
    advance(900);
    assert.equal(director.dirty, false);
    assert.equal(frame.pressed, 1);
    const oldLeft = director.taps[0];
    director.onInput({ kind: "keydown", label: "c" });
    assert.equal(director.taps[0], oldLeft);
    assert.equal(director.taps[1], now);
    let previous = tick();
    let repeatLift = 0;
    for (let i = 0; i < 60; i++) {
      if (i % 3 === 0) director.onInput({ kind: "keydown", label: "d" });
      const current = tick();
      assert.ok(Math.abs(current.lifts[1] - previous.lifts[1]) < 9);
      assert.equal(current.reach, 1);
      repeatLift = Math.max(repeatLift, current.lifts[1]);
      previous = current;
    }
    assert.ok(repeatLift > 17);
    director.onInput({ kind: "mouseup" });
    advance(3200);
    assert.equal(frame.reach, 0);
    assert.equal(frame.pressed, 0);
    assert.deepEqual(frame.lifts, [0, 0]);
    assert.deepEqual(frame.taps, [0, 0]);
    assert.equal(frame.dx, 0); assert.equal(frame.dy, 0);
    assert.equal(director.dirty, false);
    director.resetInput();
    // A brief click from the keyboard must still produce a press after contact.
    director.onInput({ kind: "mousedown", button: 1 });
    tick();
    director.onInput({ kind: "mouseup", button: 1 });
    let maximumPress = 0;
    for(let i = 0; i < 38; i++) {
      const current = tick();
      if(current.reach >= 0.9) maximumPress = Math.max(maximumPress, current.pressed);
      else assert.equal(current.pressed, 0);
    }
    assert.ok(maximumPress > 0.9);
    assert.equal(director.pendingClick, false);
    advance(3200);
    assert.equal(director.dirty, false);
    director.onInput({ kind: "mousedown", button: 1 });
    director.onInput({ kind: "mousedown", button: 2 });
    director.onInput({ kind: "mouseup", button: 1 });
    assert.equal(director.mouseDown, true);
    director.onInput({ kind: "mouseup", button: 2 });
    assert.equal(director.mouseDown, false);
    director.resetInput();
    director.onInput({ kind: "mousemove", x: 100, y: 100 });
    assert.ok(tick().reach > 0);
    director.onInput({ kind: "mousemove", x: 160, y: 100 });
    advance(320);
    assert.equal(frame.reach, 1);
    director.onInput({ kind: "keydown", keycode: UiohookKey.Q, label: "Q" });
    assert.equal(director.pendingLeftKey, true);
    let returnLift = 0;
    for(let i = 0; i < 35; i++) {
      const current = tick();
      if(current.reach < 0.1) returnLift = Math.max(returnLift, current.lifts[0]);
    }
    assert.ok(returnLift > 17);
    assert.equal(director.pendingLeftKey, false);
    advance(3200);
    assert.equal(director.dirty, false);
  } finally {
    Object.assign(globalThis, saved);
  }
});
