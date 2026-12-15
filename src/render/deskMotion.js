export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const smoothstep = (v) => {
  const t = clamp(v, 0, 1);
  return t * t * (3 - 2 * t);
};

// A stroke lifts before landing, briefly compresses on contact, then releases.
export function keyStroke(age) {
  if (age < 0 || age >= 230) return { lift: 0, press: 0 };
  const lift = age < 55 ? smoothstep(age / 55) : 1 - smoothstep((age - 55) / 65);
  const press = smoothstep((age - 95) / 25) * (1 - smoothstep((age - 145) / 85));
  return { lift: lift * 22, press };
}

export function mouseClick(age) {
  if (age < 0 || age >= 210) return 0;
  return smoothstep(age / 28) * (1 - smoothstep((age - 85) / 125));
}

// Solve a fixed-length limb; the caller selects which way the elbow bends.
export function solveForeleg(shoulder, wrist, upper, lower, side) {
  const dx = wrist.x - shoulder.x;
  const dy = wrist.y - shoulder.y;
  const distance = Math.hypot(dx, dy);
  const d = clamp(distance, Math.abs(upper - lower) + 0.001, upper + lower - 0.001);
  const ux = distance > 0.001 ? dx / distance : 0;
  const uy = distance > 0.001 ? dy / distance : 1;
  const along = (upper * upper - lower * lower + d * d) / (2 * d);
  const bend = Math.sqrt(Math.max(0, upper * upper - along * along));
  return {
    elbow: { x: shoulder.x + ux * along + uy * bend * side,
      y: shoulder.y + uy * along - ux * bend * side },
    wrist: { x: shoulder.x + ux * d, y: shoulder.y + uy * d },
  };
}
