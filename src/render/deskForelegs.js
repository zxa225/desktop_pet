import { clamp, smoothstep, solveForeleg } from "./deskMotion.js";

// Source-image landmarks, independent of the silhouette's tail and hind feet.
const LANDMARKS = {
  xiaoshazi_q: [
    [[450,595,47],[478,690,46],[506,790,35],[520,846,40],[529,876,46],[529,907,30]],
    [[658,595,34],[640,690,38],[616,790,34],[614,842,39],[619,872,44],[619,899,28]],
  ],
  xiaoshazi_realistic3d: [
    [[425,601,43],[450,700,43],[474,804,35],[488,877,39],[495,909,46],[495,939,29]],
    [[630,601,35],[612,700,37],[594,804,34],[590,870,38],[595,902,45],[595,931,28]],
  ],
  kenken_q: [
    [[463,626,49],[493,710,48],[517,787,42],[529,818,46],[535,848,54],[535,875,34]],
    [[693,626,49],[673,710,47],[654,787,43],[649,818,46],[650,846,53],[650,873,33]],
  ],
  kenken_realistic3d: [
    [[437,600,46],[467,691,45],[490,770,39],[503,799,44],[513,826,50],[513,853,31]],
    [[659,600,45],[637,691,43],[619,770,39],[616,799,44],[621,825,50],[621,852,31]],
  ],
};

function surface(w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c.getContext("2d");
}

export function prepareForelegs(src, key, body) {
  const w = src.width, h = src.height;
  const contours = LANDMARKS[key].map(points =>
    points.map(([x, y, r]) => [x * w / 1024, y * h / 1024, r * w / 1024]));
  rebuildTorso(src, body, contours);
  return contours.map((rows) => {
    const ctx = surface(w, h);
    ctx.save();
    ctx.beginPath();
    rows.forEach(([x,y,r], i) => i ? ctx.lineTo(x-r,y) : ctx.moveTo(x-r,y));
    for (const [x,y,r] of [...rows].reverse()) ctx.lineTo(x+r,y);
    ctx.closePath(); ctx.clip();
    ctx.drawImage(src, 0, 0);
    // Blend the shoulder into the chest instead of exposing a cut edge.
    ctx.globalCompositeOperation = "destination-in";
    const fade = ctx.createLinearGradient(0, rows[0][1], 0, rows[0][1] + 45*h/1024);
    fade.addColorStop(0, "transparent"); fade.addColorStop(1, "white");
    ctx.fillStyle = fade; ctx.fillRect(0, 0, w, h);
    ctx.restore();
    return { image: ctx.canvas, rows };
  });
}

function contourAt(rows, y) {
  for (let i = 1; i < rows.length; i++) {
    if (y > rows[i][1]) continue;
    const a = rows[i - 1], b = rows[i];
    const t = clamp((y - a[1]) / (b[1] - a[1]), 0, 1);
    return { x: a[0] + (b[0] - a[0]) * t, r: a[2] + (b[2] - a[2]) * t };
  }
  const last = rows.at(-1);
  return { x: last[0], r: last[2] };
}

function rebuildTorso(src, body, contours) {
  const w = src.width, h = src.height;
  const original = src.getContext("2d").getImageData(0, 0, w, h).data;
  const rebuilt = body.getImageData(0, 0, w, h);
  const pixels = rebuilt.data;
  const mid = (contours[0][0][0] + contours[1][0][0]) / 2;
  const bottom = (contours[0][3][1] + contours[1][3][1]) / 2 - 12 * h / 1024;
  const halfWidth = (contours[1][0][0] - contours[0][0][0]) / 2 + 65 * w / 1024;
  const pixel = (x, y) => (clamp(Math.round(y), 0, h - 1) * w + clamp(Math.round(x), 0, w - 1)) * 4;

  const top = Math.min(...contours.map(rows => rows[0][1]));
  for (let y = Math.ceil(top); y <= Math.min(h - 1, Math.ceil(bottom + 2 * h / 1024)); y++) {
    const a = contourAt(contours[0], y), b = contourAt(contours[1], y);
    const left = Math.max(0, Math.floor(a.x - a.r - 20 * w / 1024));
    const right = Math.min(w - 1, Math.ceil(b.x + b.r + 20 * w / 1024));
    for (let px = left; px <= right; px++) {
      const i = (y * w + px) * 4;
      if (!original[i + 3]) continue;
      const blend = smoothstep((y - top) / (80 * h / 1024)) *
        smoothstep(Math.min(px - left, right - px) / (40 * w / 1024));
      // Extend intact chest fur down behind the limb. Sampling the sides of
      // the old leg would copy its sock/stripes into the stationary torso.
      const chest = pixel(mid + (px - mid) * 0.45,
        top - 100 * h / 1024 + (y - top) * 0.25);
      // Preserve the original alpha exactly throughout the chest.
      // The moving limb's shoulder fade must never become a hole in the body.
      for (let channel = 0; channel < 3; channel++) {
        const fur = original[chest + channel];
        pixels[i + channel] = original[i + channel] * (1 - blend) + fur * blend;
      }
    }
  }

  // Retire the old feet below a rounded belly. Alpha feathering belongs only
  // on this exterior silhouette, never inside the chest or the shoulder socket.
  const lastY = Math.min(h - 1, Math.ceil(Math.max(...contours.map(rows => rows.at(-1)[1])) + 2));
  for (let y = Math.floor(bottom - 16 * h / 1024); y <= lastY; y++) {
    const left = contourAt(contours[0], y), right = contourAt(contours[1], y);
    const x0 = Math.max(0, Math.floor(left.x - left.r));
    const x1 = Math.min(w - 1, Math.ceil(right.x + right.r));
    for (let x = x0; x <= x1; x++) {
      const edge = bottom - 12 * h / 1024 * ((x - mid) / halfWidth) ** 2;
      const opacity = 1 - smoothstep((y - edge) / (3 * h / 1024));
      const i = (y * w + x) * 4 + 3;
      pixels[i] = original[i] * opacity;
    }
  }
  body.putImageData(rebuilt, 0, 0);
}

export function toScreen(art, x, y) {
  return { x: art.fit.ox + x*art.fit.s, y: art.fit.oy + y*art.fit.s };
}

export function deskLayout(art) {
  const keys = art.legs.map(({rows}) => toScreen(art, rows[4][0], rows[4][1]));
  const y = Math.max(keys[0].y, keys[1].y);
  keys.forEach(p => { p.y = y; });
  const width = Math.max(160, keys[1].x - keys[0].x + 100);
  const x = (keys[0].x + keys[1].x - width) / 2;
  const keyboardY = y - 19;
  const mouseWidth = 64, mouseHeight = 76;
  const mouseX = x - mouseWidth / 2 - 18;
  const mouseTop = keyboardY + (60 - mouseHeight) / 2;
  // The devices share a center line. The contact is on the rotated buttons,
  // while the mouse rectangle stays beside the keyboard rather than the cat.
  return { keys, x, y: keyboardY, width, height: 60, mouse: {
    x: mouseX, y: mouseTop + mouseHeight * 0.55,
    left: mouseX - mouseWidth / 2, top: mouseTop,
    width: mouseWidth, height: mouseHeight,
  } };
}

export function deskInteractionPose(art, { reach = 0, dx = 0, dy = 0, pressed = 0,
  taps = [0, 0], lifts = [0, 0] } = {}) {
  const layout = deskLayout(art);
  const blend = smoothstep(reach);
  const shoulderL = toScreen(art, art.legs[0].rows[0][0], art.legs[0].rows[0][1]);
  const shoulderR = toScreen(art, art.legs[1].rows[0][0], art.legs[1].rows[0][1]);
  const pivot = { x: (shoulderL.x + shoulderR.x) / 2, y: layout.keys[0].y - 8 };
  const rotation = -0.06 * blend;
  const scaleX = 1 - 0.065 * blend;
  const a = Math.cos(rotation) * scaleX, b = Math.sin(rotation) * scaleX;
  const c = -Math.sin(rotation), d = Math.cos(rotation);
  const body = { a, b, c, d,
    e: pivot.x - a * pivot.x - c * pivot.y - 44 * blend + dx * 0.12 * blend,
    f: pivot.y - b * pivot.x - d * pivot.y + 40 * blend + dy * 0.08 * blend };
  const mouse = { ...layout.mouse,
    x: layout.mouse.x + dx, y: layout.mouse.y + dy,
    left: layout.mouse.left + dx, top: layout.mouse.top + dy + pressed * 1.5 };
  const targets = layout.keys.map(p => ({ ...p }));
  targets[0].x += (mouse.x - targets[0].x) * blend;
  targets[0].y += (mouse.y - targets[0].y) * blend;
  return { layout, body, mouse, targets,
    lifts: [lifts[0] * (1 - blend) + Math.sin(Math.PI * reach) * 12, lifts[1]],
    presses: [taps[0] * (1 - blend) + pressed * blend * 1.6, taps[1]] };
}

export function bodyPoint(point, transform) {
  if (!transform) return point;
  return { x: transform.a * point.x + transform.c * point.y + transform.e,
    y: transform.b * point.x + transform.d * point.y + transform.f };
}

function triangle(ctx, image, source, dest) {
  const [a,b,c] = source, [p,q,r] = dest;
  const sx=b[0]-a[0], sy=b[1]-a[1], tx=c[0]-a[0], ty=c[1]-a[1];
  const det=sx*ty-sy*tx;
  if (Math.abs(det)<0.001) return;
  const ax=((q.x-p.x)*ty-(r.x-p.x)*sy)/det;
  const bx=((r.x-p.x)*sx-(q.x-p.x)*tx)/det;
  const ay=((q.y-p.y)*ty-(r.y-p.y)*sy)/det;
  const by=((r.y-p.y)*sx-(q.y-p.y)*tx)/det;
  ctx.save(); ctx.beginPath();
  const mx=(p.x+q.x+r.x)/3, my=(p.y+q.y+r.y)/3;
  dest.forEach((v,i) => {
    const len=Math.hypot(v.x-mx,v.y-my)||1;
    const x=v.x+(v.x-mx)/len*0.4, y=v.y+(v.y-my)/len*0.4;
    if (i) ctx.lineTo(x,y); else ctx.moveTo(x,y);
  });
  ctx.closePath(); ctx.clip();
  ctx.transform(ax,ay,bx,by,p.x-ax*a[0]-bx*a[1],p.y-ay*a[0]-by*a[1]);
  ctx.drawImage(image,0,0); ctx.restore();
}

export function forelegPose(art, index, target, lift = 0, press = 0, transform) {
  const {rows}=art.legs[index];
  const s=art.fit.s, root=rows[0], wristRow=rows[3], paw=rows[4];
  const shoulder=bodyPoint(toScreen(art,root[0],root[1]), transform);
  const length=Math.hypot(wristRow[0]-root[0],wristRow[1]-root[1])*s*1.01;
  const toe=(paw[1]-wristRow[1])*s;
  const goal={x:target.x,y:target.y-toe-lift+press*2};
  const {elbow,wrist}=solveForeleg(shoulder,goal,length*0.53,length*0.47,index?1:-1);
  return { shoulder, elbow, wrist, goal };
}

export function drawForeleg(ctx, art, index, target, lift, press, transform) {
  const {image,rows}=art.legs[index];
  const s=art.fit.s, root=rows[0], wristRow=rows[3];
  const {shoulder,elbow,wrist}=forelegPose(art,index,target,lift,press,transform);
  // Most flexion points back toward the desk. Project a small part sideways,
  // so a lifted paw bends at the elbow without flaring or crossing the chest.
  const mid = { x: (shoulder.x+wrist.x)/2, y: (shoulder.y+wrist.y)/2 };
  const control={x:mid.x+(elbow.x-mid.x)*0.7,y:mid.y+(elbow.y-mid.y)*0.7};
  const contour=[], mapped=[];
  for(let i=0;i<rows.length-1;i++){
    const a=rows[i],b=rows[i+1];
    const n=Math.max(1,Math.ceil((b[1]-a[1])*s/7));
    for(let j=0;j<n;j++) contour.push(a.map((v,k)=>v+(b[k]-v)*j/n));
  }
  contour.push(rows.at(-1));
  for(const [x,y,width] of contour){
    const u=(y-root[1])/(wristRow[1]-root[1]);
    let p,angle;
    if(u<=1){
      p={x:(1-u)**2*shoulder.x+2*u*(1-u)*control.x+u*u*wrist.x,
        y:(1-u)**2*shoulder.y+2*u*(1-u)*control.y+u*u*wrist.y};
      angle=clamp(Math.atan2((1-u)*(control.x-shoulder.x)+u*(wrist.x-control.x),
        (1-u)*(control.y-shoulder.y)+u*(wrist.y-control.y)),-0.8,0.8);
      angle*=1-smoothstep((u-0.7)/0.3);
    }else{
      p={x:wrist.x,y:wrist.y+(y-wristRow[1])*s*(1-press*0.07)}; angle=0;
    }
    const r=width*s*(1+press*0.025);
    mapped.push([{x:p.x-Math.cos(angle)*r,y:p.y+Math.sin(angle)*r},
      {x:p.x+Math.cos(angle)*r,y:p.y-Math.sin(angle)*r}]);
  }
  for(let i=0;i<contour.length-1;i++){
    const [x,y,r]=contour[i],[nx,ny,nr]=contour[i+1];
    triangle(ctx,image,[[x-r,y],[x+r,y],[nx-nr,ny]],[mapped[i][0],mapped[i][1],mapped[i+1][0]]);
    triangle(ctx,image,[[x+r,y],[nx+nr,ny],[nx-nr,ny]],[mapped[i][1],mapped[i+1][1],mapped[i+1][0]]);
  }
}
