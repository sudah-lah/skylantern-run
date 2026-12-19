// plane.js — the little lantern-plane: flight physics (pure, node-testable)
// and the polygon model the chase camera sees. No DOM in here.

export const STALL_SPEED = 27;      // m/s, below this the nose drops
export const MAX_SPEED = 118;       // m/s in a dive
export const CRUISE_SPEED = 62;     // m/s where she is happiest

// Fresh flight state at a pose. Units: metres, m/s, radians. yaw 0 = north.
export function createFlight(pose) {
  return {
    x: pose.x, y: pose.y, z: pose.z,
    yaw: pose.yaw || 0, pitch: pose.pitch || 0, roll: 0,
    speed: pose.speed || CRUISE_SPEED,
    throttle: 0.62, fuel: 100, hull: 100,
    sink: 0, stalled: false, engineOn: true,
    invulnerable: 0, shake: 0,
  };
}

// Unit vectors of the airframe in world space, for physics and drawing.
export function airframeAxes(f) {
  const cy = Math.cos(f.yaw), sy = Math.sin(f.yaw);
  const cp = Math.cos(f.pitch), sp = Math.sin(f.pitch);
  const forward = { x: sy * cp, y: sp, z: -cy * cp };
  const right0 = { x: cy, y: 0, z: sy };
  const up0 = {
    x: right0.y * forward.z - right0.z * forward.y,
    y: right0.z * forward.x - right0.x * forward.z,
    z: right0.x * forward.y - right0.y * forward.x,
  };
  const cr = Math.cos(f.roll), sr = Math.sin(f.roll);
  const right = {
    x: right0.x * cr - up0.x * sr,
    y: right0.y * cr - up0.y * sr,
    z: right0.z * cr - up0.z * sr,
  };
  const up = {
    x: right0.x * sr + up0.x * cr,
    y: right0.y * sr + up0.y * cr,
    z: right0.z * sr + up0.z * cr,
  };
  return { forward, right, up };
}

// One physics step. input: {pitchIn, rollIn, throttleIn} each -1..1
// (pitchIn +1 climbs, rollIn +1 banks right). env: {windX, windZ}.
export function stepFlight(f, input, dt, env = {}) {
  const authority = Math.min(1, Math.max(0.25, f.speed / CRUISE_SPEED));

  // Throttle lever moves, engine answers with a little lag built into speed.
  f.throttle = clamp(f.throttle + input.throttleIn * dt * 0.55, 0, 1);
  f.engineOn = f.fuel > 0;
  const thrust = f.engineOn ? f.throttle * 26 : 0;
  const drag = 0.0038 * f.speed * f.speed + 1.6;
  const gravityAlongPath = -Math.sin(f.pitch) * 21;
  f.speed = clamp(f.speed + (thrust - drag + gravityAlongPath) * dt, 8, MAX_SPEED);

  // Roll toward the stick, turn rate grows with bank and shrinks with speed.
  const targetRoll = input.rollIn * 1.05;
  f.roll += (targetRoll - f.roll) * Math.min(1, dt * 4.2);
  const turnRate = (Math.sin(f.roll) * 19.5) / Math.max(24, f.speed);
  f.yaw += turnRate * dt;

  // Pitch toward the stick; a stalled wing drops the nose by itself.
  f.stalled = f.speed < STALL_SPEED;
  let targetPitch = input.pitchIn * 0.52 * authority;
  if (f.stalled) targetPitch = -0.42;
  const pitchRate = f.stalled ? 1.6 : 2.6;
  f.pitch += clamp(targetPitch - f.pitch, -pitchRate * dt, pitchRate * dt);

  // Move along the nose, plus wind drift, plus stall sink.
  const { forward } = airframeAxes(f);
  const sink = f.stalled ? (STALL_SPEED - f.speed) * 0.55 : 0;
  f.sink = -forward.y * f.speed + sink;
  f.x += (forward.x * f.speed + (env.windX || 0)) * dt;
  f.y += (forward.y * f.speed - sink) * dt;
  f.z += (forward.z * f.speed + (env.windZ || 0)) * dt;

  // Fuel burn follows the throttle: ~3.5 minutes at cruise, far less at
  // full power, so lanterns matter but a careful pilot can finish dry-ish.
  if (f.engineOn) f.fuel = Math.max(0, f.fuel - dt * (0.14 + f.throttle * 0.44));
  f.invulnerable = Math.max(0, f.invulnerable - dt);
  f.shake = Math.max(0, f.shake - dt * 2.2);
  return f;
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Heading in degrees 000-359 for the HUD, from yaw radians.
export function headingDeg(f) {
  const d = ((f.yaw * 180) / Math.PI) % 360;
  return (d + 360) % 360;
}

// ---------------------------------------------------------------------------
// The aircraft model: a cream-and-coral parasol monoplane with paper lanterns
// slung under the wings. Built from shaded polygons in local space
// (x right, y up, z toward the tail), projected by the caller's camera.
// ---------------------------------------------------------------------------

const CREAM = "#f6ead2";
const CORAL = "#d8543e";
const TEAL = "#1f6f6b";
const DARK = "#33302e";

// Local-space parts: each is a polygon with a base colour and a shade factor.
function planeParts(propAngle, time) {
  const parts = [];
  const quad = (pts, color, shade) => parts.push({ pts, color, shade });
  // Fuselage: nose (-4.6) to tail (4.4), tapered box sections.
  const sec = [
    { z: -4.6, w: 0.52, top: 0.62, bot: -0.55 },
    { z: -2.6, w: 0.78, top: 0.92, bot: -0.78 },
    { z: -0.4, w: 0.86, top: 1.02, bot: -0.82 },
    { z: 1.8, w: 0.62, top: 0.82, bot: -0.6 },
    { z: 4.4, w: 0.16, top: 0.42, bot: 0.05 },
  ];
  for (let i = 0; i < sec.length - 1; i++) {
    const a = sec[i], b = sec[i + 1];
    quad([[-a.w, a.top, a.z], [a.w, a.top, a.z], [b.w, b.top, b.z], [-b.w, b.top, b.z]], CREAM, 1.0); // deck
    quad([[a.w, a.top, a.z], [a.w, a.bot, a.z], [b.w, b.bot, b.z], [b.w, b.top, b.z]], CORAL, 0.82); // right flank
    quad([[-a.w, a.bot, a.z], [-a.w, a.top, a.z], [-b.w, b.top, b.z], [-b.w, b.bot, b.z]], CORAL, 0.68); // left flank
    quad([[-a.w, a.bot, a.z], [a.w, a.bot, a.z], [b.w, b.bot, b.z], [-b.w, b.bot, b.z]], TEAL, 0.55); // belly
  }
  // Engine cowling ring and spinner.
  quad([[-0.56, 0.66, -4.62], [0.56, 0.66, -4.62], [0.56, -0.6, -4.62], [-0.56, -0.6, -4.62]], TEAL, 0.9);
  // Main wing (parasol, above the fuselage) with coral tips.
  quad([[-6.4, 1.42, -1.5], [-1.1, 1.58, -1.7], [-1.1, 1.58, 0.5], [-6.4, 1.42, 0.3]], CREAM, 0.96);
  quad([[1.1, 1.58, -1.7], [6.4, 1.42, -1.5], [6.4, 1.42, 0.3], [1.1, 1.58, 0.5]], CREAM, 1.04);
  quad([[-6.4, 1.42, -1.5], [-5.1, 1.46, -1.56], [-5.1, 1.46, 0.36], [-6.4, 1.42, 0.3]], CORAL, 0.95);
  quad([[5.1, 1.46, -1.56], [6.4, 1.42, -1.5], [6.4, 1.42, 0.3], [5.1, 1.46, 0.36]], CORAL, 1.0);
  quad([[-1.1, 1.58, -1.7], [1.1, 1.58, -1.7], [1.1, 1.58, 0.5], [-1.1, 1.58, 0.5]], TEAL, 1.0);
  // Wing struts.
  quad([[-0.7, -0.5, -1.2], [-3.4, 1.4, -1.35], [-3.25, 1.4, -1.1], [-0.55, -0.5, -0.95]], DARK, 0.8);
  quad([[0.7, -0.5, -1.2], [0.55, -0.5, -0.95], [3.25, 1.4, -1.1], [3.4, 1.4, -1.35]], DARK, 0.9);
  // Tailplane and fin with a lantern roundel.
  quad([[-2.3, 0.42, 3.7], [0, 0.5, 3.55], [0, 0.5, 4.55], [-2.3, 0.42, 4.6]], CORAL, 0.95);
  quad([[0, 0.5, 3.55], [2.3, 0.42, 3.7], [2.3, 0.42, 4.6], [0, 0.5, 4.55]], CORAL, 1.02);
  quad([[0, 0.4, 3.3], [0, 1.95, 4.15], [0, 1.9, 4.62], [0, 0.42, 4.62]], TEAL, 0.92);
  // Canopy glass, lit from inside by the instrument glow.
  quad([[-0.52, 1.0, -0.9], [0.52, 1.0, -0.9], [0.44, 1.52, -0.15], [-0.44, 1.52, -0.15]], "#9fd8e8", 1.15);
  quad([[-0.52, 1.0, -0.9], [-0.44, 1.52, -0.15], [-0.4, 1.44, 0.85], [-0.5, 0.98, 0.9]], "#6fb6cc", 0.95);
  quad([[0.52, 1.0, -0.9], [0.5, 0.98, 0.9], [0.4, 1.44, 0.85], [0.44, 1.52, -0.15]], "#bfe6f2", 1.05);
  // Fixed landing gear with spats.
  quad([[-1.15, -1.85, -1.7], [-0.72, -1.85, -1.7], [-0.72, -1.25, -0.9], [-1.15, -1.25, -0.9]], DARK, 0.7);
  quad([[0.72, -1.85, -1.7], [1.15, -1.85, -1.7], [1.15, -1.25, -0.9], [0.72, -1.25, -0.9]], DARK, 0.8);
  // Propeller: blurred disc plus two blades at the current angle.
  const bx = Math.cos(propAngle) * 2.05, by = Math.sin(propAngle) * 2.05;
  quad([[-bx * 0.14, -by * 0.14, -4.78], [bx, by, -4.78], [bx * 0.86, by * 0.86 + 0.12, -4.78]], "#4a3428", 1.0);
  quad([[bx * 0.14, by * 0.14, -4.78], [-bx, -by, -4.78], [-bx * 0.86, -by * 0.86 - 0.12, -4.78]], "#4a3428", 0.9);
  return parts;
}

// Shade a #rrggbb colour by a factor, for cheap directional lighting.
export function shadeColor(hex, factor) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.round(((n >> 16) & 255) * factor));
  const g = Math.min(255, Math.round(((n >> 8) & 255) * factor));
  const b = Math.min(255, Math.round((n & 255) * factor));
  return `rgb(${r},${g},${b})`;
}

// Draw the aircraft. project(x,y,z) -> {x, y, scale, depth} | null.
// Returns screen position of the nose for HUD effects, or null if off-screen.
export function drawPlane(ctx, project, f, time, opts = {}) {
  const { forward, right, up } = airframeAxes(f);
  const S = 1.3; // model scale: she should fill the chase frame
  const toWorld = ([lx, ly, lz]) => ({
    x: f.x + (right.x * lx + up.x * ly - forward.x * lz) * S,
    y: f.y + (right.y * lx + up.y * ly - forward.y * lz) * S,
    z: f.z + (right.z * lx + up.z * ly - forward.z * lz) * S,
  });
  const propAngle = time * (6 + f.throttle * 46);
  const parts = planeParts(propAngle, time)
    .map((part) => {
      const pts = part.pts.map((p) => project(...Object.values(toWorld(p))));
      const depth = pts.reduce((s, p) => s + (p ? p.depth : 0), 0) / pts.length;
      return { ...part, pts, depth };
    })
    .filter((part) => part.pts.every(Boolean))
    .sort((a, b) => b.depth - a.depth);

  // Prop blur disc behind the blades.
  const nose = project(f.x + forward.x * 6.2, f.y + forward.y * 6.2, f.z + forward.z * 6.2);
  if (nose && f.engineOn) {
    ctx.save();
    ctx.globalAlpha = 0.16 + f.throttle * 0.12;
    ctx.fillStyle = "#ffe9c9";
    ctx.beginPath();
    ctx.ellipse(nose.x, nose.y, 2.1 * nose.scale, 2.1 * nose.scale, -f.roll, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  for (const part of parts) {
    ctx.beginPath();
    part.pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = shadeColor(part.color, part.shade);
    ctx.fill();
    ctx.strokeStyle = "rgba(43,26,32,0.35)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Navigation lights: red left, green right, white tail, all blinking.
  const blink = Math.sin(time * 5.2) > 0.25 ? 1 : 0.25;
  const lights = [
    { p: [-6.4, 1.45, -0.6], c: "#ff4a3c", a: blink },
    { p: [6.4, 1.45, -0.6], c: "#3cff7a", a: blink },
    { p: [0, 0.55, 4.62], c: "#ffffff", a: 0.9 },
  ];
  for (const light of lights) {
    const w = toWorld(light.p);
    const s = project(w.x, w.y, w.z);
    if (!s) continue;
    ctx.save();
    ctx.globalAlpha = light.a;
    ctx.shadowColor = light.c;
    ctx.shadowBlur = 14;
    ctx.fillStyle = light.c;
    ctx.beginPath();
    ctx.arc(s.x, s.y, Math.max(2, 0.16 * s.scale), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Paper lanterns slung under each wing, swinging gently, always lit.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const sway = Math.sin(time * 2.1 + i * 1.3 + side) * 0.16;
      const w = toWorld([side * (2.1 + i * 1.7), 0.72 - i * 0.1, -0.55 + sway]);
      const s = project(w.x, w.y, w.z);
      if (!s) continue;
      const r = Math.max(2.5, 0.34 * s.scale);
      const grad = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r * 2.6);
      grad.addColorStop(0, "rgba(255,214,140,0.95)");
      grad.addColorStop(0.35, "rgba(255,166,77,0.55)");
      grad.addColorStop(1, "rgba(255,140,60,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r * 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = i % 2 ? "#ffb84d" : "#ff8a5c";
      ctx.beginPath();
      ctx.ellipse(s.x, s.y, r * 0.78, r, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return nose;
}
