import { loadChromaTexture } from "./chromaTexture.js";
import { prepareForelegs, deskLayout, drawForeleg, deskInteractionPose } from "./deskForelegs.js";
import { clamp } from "./deskMotion.js";

function surface(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext("2d");
}

async function portrait(key) {
  const texture = await loadChromaTexture(`../assets/cats/poses/desk/${key}.jpg`);
  const src = texture.image;
  const w = src.width, h = src.height;
  const data = src.getContext("2d").getImageData(0, 0, w, h).data;
  let minX = w, minY = h, maxX = 0, maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] <= 32) continue;
      minX = Math.min(minX, x); minY = Math.min(minY, y);
      maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    }
  }
  const body = surface(w, h);
  body.drawImage(src, 0, 0);
  const legs = prepareForelegs(src, key, body);
  texture.dispose();
  const bw = maxX - minX + 1, bh = maxY - minY + 1;
  const s = Math.min(500 / bw, 300 / bh);
  return { body: body.canvas, legs, fit: { s, ox: (600 - bw * s) / 2 - minX * s, oy: 6 - minY * s } };
}

async function prop(name) {
  const image = new Image();
  image.src = `../assets/props/${name}.svg`;
  await image.decode();
  return image;
}

function body(ctx, art, transform) {
  const { s, ox, oy } = art.fit;
  ctx.save();
  if (transform) ctx.transform(transform.a, transform.b, transform.c, transform.d, transform.e, transform.f);
  ctx.drawImage(art.body, ox, oy, art.body.width * s, art.body.height * s);
  ctx.restore();
}

function drawDeviceFacingCat(ctx, image, x, y, width, height) {
  ctx.save();
  ctx.translate(x + width, y + height);
  ctx.rotate(Math.PI);
  ctx.drawImage(image, 0, 0, width, height);
  ctx.restore();
}

function drawMouse(ctx, image, mouse, pressed, click) {
  const { left, top, width, height } = mouse;
  ctx.save();
  ctx.fillStyle = "rgba(60,70,80,.16)";
  ctx.beginPath();
  ctx.ellipse(left + width / 2, top + height - 7, width * 0.38, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  drawDeviceFacingCat(ctx, image, left, top, width, height);
  // Tint and depress the button under the toes. The outline remains visible
  // around the paw so a click is readable at the small desktop-pet size.
  if (pressed > 0.01) {
    ctx.globalAlpha = pressed * 0.72;
    ctx.fillStyle = "#8fa8c4";
    ctx.strokeStyle = "#536e8e";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(mouse.x, top + height * 0.69, width * 0.29, height * 0.16, 0, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
  }
  if (click > 0.01) {
    ctx.globalAlpha = click * 0.8;
    ctx.strokeStyle = "#718aa5";
    ctx.lineWidth = 2;
    for (const sign of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(mouse.x + sign * (width * 0.39 + 3), mouse.y + 2);
      ctx.lineTo(mouse.x + sign * (width * 0.39 + 9), mouse.y + 5);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export class DeskRenderer {
  constructor(canvas) {
    this.ctx = canvas.getContext("2d");
    this.cache = new Map();
  }

  async setActor(actor, style) {
    const key = `${actor}_${style}`;
    if (key === this.key) return;
    this.key = key;
    try {
      this.devices ??= Promise.all([prop("keyboard"), prop("mouse")]);
      if (!this.cache.has(key)) this.cache.set(key, portrait(key));
      const [art, devices] = await Promise.all([this.cache.get(key), this.devices]);
      if (key !== this.key) return;
      this.devicesReady = devices;
      this.previous = this.art === art ? null : this.art;
      this.art = art;
      this.start = performance.now();
      this.animating = true;
    } catch (error) {
      this.cache.delete(key);
      this.devices = null;
      if (key === this.key) this.key = null;
      console.error("联动坐姿加载失败", error);
    }
  }

  clear() {
    this.key = this.art = this.previous = null;
    this.animating = false;
    this.ctx.clearRect(0, 0, 600, 480);
  }

  draw(now, input = {}) {
    if (!this.art || !this.devicesReady) return;
    const ctx = this.ctx;
    const [keyboard, mouse] = this.devicesReady;
    const t = this.previous ? clamp((now - this.start) / 480, 0, 1) : 1;
    this.animating = t < 1;
    ctx.clearRect(0, 0, 600, 480);
    if (this.previous) {
      ctx.save();
      ctx.translate(-448 * Math.max(0, (t - 0.24) / 0.76), 0);
      body(ctx, this.previous);
      deskLayout(this.previous).keys.forEach((p, i) => drawForeleg(ctx, this.previous, i, p, 0, 0));
      ctx.restore();
      if (!this.animating) this.previous = null;
    }

    const art = this.art;
    const { layout, body: transform, mouse: mousePose, targets, lifts: lift, presses: press } = deskInteractionPose(art, input);
    ctx.save();
    ctx.translate(500 * (1 - t) ** 2, 0);
    body(ctx, art, transform);
    drawDeviceFacingCat(ctx, keyboard, layout.x, layout.y, layout.width, layout.height);
    drawMouse(ctx, mouse, mousePose, input.pressed ?? 0, input.click ?? 0);
    targets.forEach((p, i) => {
      ctx.save();
      ctx.globalAlpha = 0.17 * (1 - clamp(lift[i] / 24, 0, 0.8));
      ctx.fillStyle = "#4b3d32";
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 7, 14 + lift[i] * 0.15, 4, 0, 0, Math.PI * 2);
      ctx.fill(); ctx.restore();
      drawForeleg(ctx, art, i, p, lift[i], press[i], transform);
    });
    ctx.restore();
  }
}
