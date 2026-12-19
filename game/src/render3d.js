// render3d.js — a small software 3D renderer on canvas 2D: sunset sky,
// heightfield islands, villages, lighthouse, glowing rings and the runway.
// Painter's algorithm throughout; no library, no assets, all procedural.

import { terrainHeight, RUNWAY } from "./world.js";
import { shadeColor } from "./plane.js";

// One palette per sortie: first light, lantern dusk, then full night.
export const PALETTES = {
  dawn: {
    sky: ["#2c3e70", "#7a5a8e", "#e07a5f", "#f7b267"],
    horizon: "#f2a56b", fog: [242, 165, 107],
    sun: "#ffe3ae", sunAzimuth: -0.95, sunHeight: 0.16, stars: 0.15,
    waterDeep: "#1d4e6b", waterShallow: "#3a8ea5",
    grassLow: "#5d9455", grassHigh: "#3f7350", forest: "#2c5a3c",
    sand: "#ecd3a0", rock: "#8a7a72", peak: "#cbb8a6",
    cloud: "rgba(255,205,170,0.5)", ambient: 1.0,
  },
  dusk: {
    sky: ["#1d2450", "#5b3a6e", "#c65d63", "#f49d5a"],
    horizon: "#e88a5c", fog: [232, 138, 92],
    sun: "#ffd9a0", sunAzimuth: -1.15, sunHeight: 0.07, stars: 0.45,
    waterDeep: "#173d5c", waterShallow: "#2f7590",
    grassLow: "#4c7f4e", grassHigh: "#356347", forest: "#23492f",
    sand: "#e2c491", rock: "#77665f", peak: "#b39d8b",
    cloud: "rgba(255,180,150,0.46)", ambient: 0.92,
  },
  night: {
    sky: ["#070d26", "#1c2350", "#4a3568", "#a85a63"],
    horizon: "#8a5a6e", fog: [110, 78, 102],
    sun: "#f7c98b", sunAzimuth: -1.32, sunHeight: 0.015, stars: 1.0,
    waterDeep: "#0e2c47", waterShallow: "#1f5570",
    grassLow: "#33573d", grassHigh: "#274a36", forest: "#183826",
    sand: "#bfa37e", rock: "#5c4f4c", peak: "#8d7a6e",
    cloud: "rgba(190,160,200,0.34)", ambient: 0.8,
  },
};

// Chase camera: position plus yaw/pitch; project() is the only way in.
export function makeCamera(x, y, z, yaw, pitch, width, height) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const forward = { x: sy * cp, y: sp, z: -cy * cp };
  const right = { x: cy, y: 0, z: sy };
  const up = {
    x: right.y * forward.z - right.z * forward.y,
    y: right.z * forward.x - right.x * forward.z,
    z: right.x * forward.y - right.y * forward.x,
  };
  const focal = (height / 2) / Math.tan((62 * Math.PI) / 360);
  const cam = { x, y, z, yaw, pitch, forward, right, up, focal, width, height };
  cam.project = (px, py, pz) => {
    const dx = px - x, dy = py - y, dz = pz - z;
    const depth = dx * forward.x + dy * forward.y + dz * forward.z;
    if (depth < 2.5) return null;
    const sx = dx * right.x + dy * right.y + dz * right.z;
    const sy2 = dx * up.x + dy * up.y + dz * up.z;
    return {
      x: width / 2 + (focal * sx) / depth,
      y: height / 2 - (focal * sy2) / depth,
      scale: focal / depth,
      depth,
    };
  };
  // Like project(), but clamps near points instead of dropping them,
  // so terrain cells crossing the camera plane still fill the frame.
  cam.projectClamped = (px, py, pz) => {
    const dx = px - x, dy = py - y, dz = pz - z;
    let depth = dx * forward.x + dy * forward.y + dz * forward.z;
    const rawDepth = depth;
    depth = Math.max(depth, 9);
    const sx = dx * right.x + dy * right.y + dz * right.z;
    const sy2 = dx * up.x + dy * up.y + dz * up.z;
    return {
      x: width / 2 + (focal * sx) / depth,
      y: height / 2 - (focal * sy2) / depth,
      scale: focal / depth,
      depth: rawDepth,
    };
  };
  return cam;
}

function fogMix(rgb, fog, depth) {
  const t = Math.min(0.88, Math.max(0, (depth - 420) / 2100));
  return `rgb(${Math.round(rgb[0] + (fog[0] - rgb[0]) * t)},${Math.round(rgb[1] + (fog[1] - rgb[1]) * t)},${Math.round(rgb[2] + (fog[2] - rgb[2]) * t)})`;
}

function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixHex(a, b, t) {
  const ca = hexRgb(a), cb = hexRgb(b);
  return [ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t];
}

// Deterministic cell hash for sparkle and forest patches.
function cellHash(ix, iz) {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = Math.imul(h ^ (h >> 13), 1274126177);
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

// Sky gradient, stars, sun and its glow, distant cloud banks.
function drawSky(ctx, cam, pal, time) {
  const { width, height } = cam;
  const grad = ctx.createLinearGradient(0, 0, 0, height * 0.78);
  grad.addColorStop(0, pal.sky[0]);
  grad.addColorStop(0.42, pal.sky[1]);
  grad.addColorStop(0.72, pal.sky[2]);
  grad.addColorStop(1, pal.sky[3]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Stars fade in as dusk deepens; they drift slowly against the heading.
  if (pal.stars > 0.03) {
    ctx.save();
    for (let i = 0; i < 150; i++) {
      const sx = ((cellHash(i, 7) * 2400 - cam.yaw * 420) % (width + 80) + width + 80) % (width + 80) - 40;
      const sy = cellHash(i, 13) * height * 0.46;
      const tw = 0.55 + 0.45 * Math.sin(time * 1.7 + i * 2.3);
      ctx.globalAlpha = pal.stars * tw * (1 - sy / (height * 0.55));
      ctx.fillStyle = "#fff6e0";
      ctx.fillRect(sx, sy, 2, 2);
    }
    ctx.restore();
  }

  // The sun sits low in the west; project its direction for the glow.
  const sunDir = {
    x: Math.sin(pal.sunAzimuth), y: pal.sunHeight, z: -Math.cos(pal.sunAzimuth),
  };
  const depth = sunDir.x * cam.forward.x + sunDir.y * cam.forward.y + sunDir.z * cam.forward.z;
  if (depth > 0.05) {
    const sx = width / 2 + (cam.focal * (sunDir.x * cam.right.x + sunDir.z * cam.right.z)) / depth;
    const sy = height / 2 - (cam.focal * (sunDir.x * cam.up.x + sunDir.y * cam.up.y + sunDir.z * cam.up.z)) / depth;
    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, 340);
    glow.addColorStop(0, "rgba(255,224,170,0.95)");
    glow.addColorStop(0.18, "rgba(255,183,110,0.55)");
    glow.addColorStop(1, "rgba(255,150,90,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(sx - 340, sy - 340, 680, 680);
    ctx.fillStyle = pal.sun;
    ctx.beginPath();
    ctx.arc(sx, sy, 34, 0, Math.PI * 2);
    ctx.fill();
  }
}

// Heightfield islands and the sea, as a sorted grid of shaded quads.
function drawTerrain(ctx, cam, pal, time) {
  const step = 44;
  const radius = 1584;
  const n = Math.floor((radius * 2) / step);
  const ox = Math.round((cam.x - radius) / step) * step;
  const oz = Math.round((cam.z - radius) / step) * step;
  const verts = [];
  for (let j = 0; j <= n; j++) {
    const row = [];
    for (let i = 0; i <= n; i++) {
      const x = ox + i * step;
      const z = oz + j * step;
      const h = terrainHeight(x, z);
      row.push({ x, z, h, p: cam.projectClamped(x, Math.max(h, 0), z) });
    }
    verts.push(row);
  }
  const cells = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = verts[j][i], b = verts[j][i + 1], c = verts[j + 1][i + 1], d = verts[j + 1][i];
      const depth = (a.p.depth + b.p.depth + c.p.depth + d.p.depth) / 4;
      if (depth < -step) continue;
      // Cheap frustum cull on screen bounds.
      const minX = Math.min(a.p.x, b.p.x, c.p.x, d.p.x);
      const maxX = Math.max(a.p.x, b.p.x, c.p.x, d.p.x);
      const minY = Math.min(a.p.y, b.p.y, c.p.y, d.p.y);
      const maxY = Math.max(a.p.y, b.p.y, c.p.y, d.p.y);
      if (maxX < -60 || minX > cam.width + 60 || maxY < -40 || minY > cam.height + 60) continue;
      cells.push({ a, b, c, d, depth, ix: Math.round(a.x / step), iz: Math.round(a.z / step) });
    }
  }
  cells.sort((p, q) => q.depth - p.depth);
  for (const cell of cells) {
    const h = (cell.a.h + cell.b.h + cell.c.h + cell.d.h) / 4;
    const slope = Math.max(
      Math.abs(cell.a.h - cell.c.h), Math.abs(cell.b.h - cell.d.h),
    ) / step;
    let rgb;
    if (h < 1.6) {
      const shallow = Math.min(1, Math.max(0, (h + 12) / 13.6));
      rgb = mixHex(pal.waterDeep, pal.waterShallow, shallow);
      // Sun glitter: a few cells flash as the light catches the swell.
      const glint = cellHash(cell.ix, cell.iz + Math.floor(time * 2));
      if (glint > 0.965) rgb = mixHex("#ffd9a0", pal.waterShallow, 0.35);
    } else if (h < 4.2) {
      rgb = mixHex(pal.sand, pal.grassLow, (h - 1.6) / 2.6);
    } else if (h < 60) {
      rgb = mixHex(pal.grassLow, pal.grassHigh, (h - 4) / 56);
      if (cellHash(cell.ix * 3, cell.iz * 3) > 0.62) rgb = mixHex(pal.forest, pal.grassHigh, 0.25);
    } else if (h < 92) {
      rgb = mixHex(pal.grassHigh, pal.rock, (h - 60) / 32);
    } else {
      rgb = mixHex(pal.rock, pal.peak, Math.min(1, (h - 92) / 40));
    }
    // Slope shading plus a per-cell jitter so fields and forest read as
    // texture instead of one flat green sheet.
    const jitter = 0.9 + cellHash(cell.ix * 7, cell.iz * 7) * 0.2;
    const shade = Math.max(0.58, Math.min(1.16, 1.06 - slope * 0.8)) * pal.ambient * jitter;
    rgb = rgb.map((v) => Math.min(255, v * shade));
    ctx.beginPath();
    ctx.moveTo(cell.a.p.x, cell.a.p.y);
    ctx.lineTo(cell.b.p.x, cell.b.p.y);
    ctx.lineTo(cell.c.p.x, cell.c.p.y);
    ctx.lineTo(cell.d.p.x, cell.d.p.y);
    ctx.closePath();
    ctx.fillStyle = fogMix(rgb, pal.fog, cell.depth);
    ctx.fill();
  }
}

// The runway: dark strip, threshold bars, centreline dashes, edge lights,
// and the big 36 at the south threshold so the approach reads instantly.
function drawRunway(ctx, cam, time) {
  const { x, z, y, length, width } = RUNWAY;
  const corners = [
    [x - width / 2, z - length / 2], [x + width / 2, z - length / 2],
    [x + width / 2, z + length / 2], [x - width / 2, z + length / 2],
  ].map(([px, pz]) => cam.projectClamped(px, y + 0.4, pz));
  if (corners.every((p) => p.depth < 0)) return;
  const poly = (pts, fill) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  poly(corners, "#3a3f4a");
  const strip = (cx, cz, w, l, fill) => {
    const pts = [
      [cx - w / 2, cz - l / 2], [cx + w / 2, cz - l / 2],
      [cx + w / 2, cz + l / 2], [cx - w / 2, cz + l / 2],
    ].map(([px, pz]) => cam.projectClamped(px, y + 0.7, pz));
    if (pts.some((p) => p.depth > 0)) poly(pts, fill);
  };
  // Threshold piano keys at both ends.
  for (const endZ of [z - length / 2 + 16, z + length / 2 - 16]) {
    for (let i = -2; i <= 2; i++) strip(x + i * 8.4, endZ, 4.6, 26, "#f4f1e6");
  }
  // Centreline dashes.
  for (let d = -length / 2 + 52; d < length / 2 - 40; d += 44) {
    strip(x, z + d, 2.2, 24, "rgba(244,241,230,0.92)");
  }
  // Edge lights, warm and steady, brighter as night falls.
  for (let d = -length / 2; d <= length / 2; d += 38) {
    for (const side of [-1, 1]) {
      const p = cam.project(x + side * (width / 2 + 3), y + 1.6, z + d);
      if (!p) continue;
      ctx.save();
      ctx.shadowColor = "#ffb84d";
      ctx.shadowBlur = 10;
      ctx.fillStyle = "#ffd9a0";
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(1.6, 0.55 * p.scale), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  // Approach light bar north of the runway-18 threshold, chasing to the strip.
  for (let i = 1; i <= 5; i++) {
    const p = cam.project(x, y + 1.2, z - length / 2 - i * 26);
    if (!p) continue;
    const on = Math.floor(time * 3 - i) % 5 === 0;
    ctx.save();
    ctx.shadowColor = "#fff3d6";
    ctx.shadowBlur = on ? 16 : 5;
    ctx.fillStyle = on ? "#fff8e6" : "#c9b18c";
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1.8, 0.7 * p.scale), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// One house: walls, pitched roof, and windows that glow at dusk.
function drawHouse(ctx, cam, house, pal) {
  const cos = Math.cos(house.rot), sin = Math.sin(house.rot);
  const local = (lx, ly, lz) => cam.project(
    house.x + lx * cos - lz * sin, house.ground + ly, house.z + lx * sin + lz * cos,
  );
  const w = house.w / 2, d = house.d / 2, h = house.h;
  const faces = [
    { pts: [[-w, 0, -d], [w, 0, -d], [w, h, -d], [-w, h, -d]], c: house.wall, s: 0.92 },
    { pts: [[w, 0, -d], [w, 0, d], [w, h, d], [w, h, -d]], c: house.wall, s: 0.78 },
    { pts: [[-w - 1.4, h, -d - 1.4], [w + 1.4, h, -d - 1.4], [0, h + h * 0.55, -d - 1.4]], c: house.roof, s: 0.95 },
    { pts: [[-w - 1.4, h, -d - 1.4], [0, h + h * 0.55, -d - 1.4], [0, h + h * 0.55, d + 1.4], [-w - 1.4, h, d + 1.4]], c: house.roof, s: 0.85 },
    { pts: [[w + 1.4, h, -d - 1.4], [w + 1.4, h, d + 1.4], [0, h + h * 0.55, d + 1.4], [0, h + h * 0.55, -d - 1.4]], c: house.roof, s: 1.02 },
  ];
  for (const face of faces) {
    const pts = face.pts.map(([lx, ly, lz]) => local(lx, ly, lz));
    if (pts.some((p) => !p)) continue;
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = shadeColor(face.c, face.s * pal.ambient);
    ctx.fill();
  }
  if (house.lit) {
    for (const wx of [-w * 0.45, w * 0.45]) {
      const p = local(wx, h * 0.52, -d - 0.2);
      if (!p) continue;
      const s = Math.max(1.4, 1.5 * p.scale);
      ctx.save();
      ctx.shadowColor = "#ffb84d";
      ctx.shadowBlur = 7;
      ctx.fillStyle = "#ffd98c";
      ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s * 1.25);
      ctx.restore();
    }
  }
}

// Trees: pines as layered cones, palms as a trunk with frond arcs.
function drawTree(ctx, cam, tree, pal) {
  const base = cam.project(tree.x, tree.ground, tree.z);
  if (!base || base.depth > 1900) return;
  const s = tree.s * base.scale;
  if (s < 1.2) return;
  if (tree.palm) {
    const top = cam.project(tree.x + 2.2 * tree.s, tree.ground + 15 * tree.s, tree.z);
    if (!top) return;
    ctx.strokeStyle = shadeColor("#7a5a40", pal.ambient);
    ctx.lineWidth = Math.max(1, 0.5 * s);
    ctx.beginPath();
    ctx.moveTo(base.x, base.y);
    ctx.quadraticCurveTo(base.x + 1.2 * s, (base.y + top.y) / 2, top.x, top.y);
    ctx.stroke();
    ctx.strokeStyle = shadeColor("#2f7a4a", pal.ambient);
    ctx.lineWidth = Math.max(1, 0.42 * s);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.4;
      ctx.beginPath();
      ctx.moveTo(top.x, top.y);
      ctx.quadraticCurveTo(
        top.x + Math.cos(ang) * 6.5 * s, top.y - 2.6 * s,
        top.x + Math.cos(ang) * 9.5 * s, top.y + 2.4 * s,
      );
      ctx.stroke();
    }
  } else {
    for (let layer = 0; layer < 3; layer++) {
      const ly = tree.ground + layer * 5.2 * tree.s;
      const apex = cam.project(tree.x, ly + 11 * tree.s, tree.z);
      const left = cam.project(tree.x - (6.4 - layer * 1.5) * tree.s, ly, tree.z);
      const right = cam.project(tree.x + (6.4 - layer * 1.5) * tree.s, ly, tree.z);
      if (!apex || !left || !right) continue;
      ctx.beginPath();
      ctx.moveTo(left.x, left.y);
      ctx.lineTo(apex.x, apex.y);
      ctx.lineTo(right.x, right.y);
      ctx.closePath();
      ctx.fillStyle = shadeColor(layer === 2 ? "#2c6b42" : "#21543a", pal.ambient);
      ctx.fill();
    }
  }
}

// Lighthouse with red bands and a rotating beam you can navigate by.
function drawLighthouse(ctx, cam, lh, pal, time) {
  const topY = lh.ground + lh.h;
  const bands = 5;
  for (let i = 0; i < bands; i++) {
    const y0 = lh.ground + (lh.h / bands) * i;
    const y1 = lh.ground + (lh.h / bands) * (i + 1);
    const r0 = 11 - i * 1.1, r1 = 11 - (i + 1) * 1.1;
    const pts = [
      cam.project(lh.x - r0, y0, lh.z), cam.project(lh.x + r0, y0, lh.z),
      cam.project(lh.x + r1, y1, lh.z), cam.project(lh.x - r1, y1, lh.z),
    ];
    if (pts.some((p) => !p)) continue;
    ctx.beginPath();
    pts.forEach((p, k) => (k === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = shadeColor(i % 2 ? "#c8452f" : "#f4ead6", pal.ambient);
    ctx.fill();
  }
  const lamp = cam.project(lh.x, topY + 5, lh.z);
  if (!lamp) return;
  // Rotating beam, drawn as a translucent wedge toward its current heading.
  const beamYaw = time * 0.55;
  const beamEnd = cam.project(
    lh.x + Math.sin(beamYaw) * 620, topY - 26, lh.z - Math.cos(beamYaw) * 620,
  );
  if (beamEnd) {
    const grad = ctx.createLinearGradient(lamp.x, lamp.y, beamEnd.x, beamEnd.y);
    grad.addColorStop(0, "rgba(255,240,200,0.5)");
    grad.addColorStop(1, "rgba(255,240,200,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(lamp.x, lamp.y);
    ctx.lineTo(beamEnd.x, beamEnd.y - 26 * beamEnd.scale * 8);
    ctx.lineTo(beamEnd.x, beamEnd.y + 26 * beamEnd.scale * 8);
    ctx.closePath();
    ctx.fill();
  }
  ctx.save();
  ctx.shadowColor = "#ffe9b0";
  ctx.shadowBlur = 26;
  ctx.fillStyle = "#fff3cf";
  ctx.beginPath();
  ctx.arc(lamp.x, lamp.y, Math.max(3, 3.4 * lamp.scale), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Radio mast / water tower obstacles with red beacons.
function drawTower(ctx, cam, tower, pal, time) {
  const base = cam.project(tower.x, tower.ground, tower.z);
  const top = cam.project(tower.x, tower.top, tower.z);
  if (!base || !top) return;
  ctx.strokeStyle = shadeColor("#4a4442", pal.ambient);
  ctx.lineWidth = Math.max(1, 0.55 * base.scale);
  for (const off of [-7, 7]) {
    const foot = cam.project(tower.x + off, tower.ground, tower.z);
    if (!foot) continue;
    ctx.beginPath();
    ctx.moveTo(foot.x, foot.y);
    ctx.lineTo(top.x, top.y);
    ctx.stroke();
  }
  for (let i = 1; i <= 4; i++) {
    const y = tower.ground + ((tower.top - tower.ground) * i) / 5;
    const half = 7 * (1 - i / 5.5);
    const l = cam.project(tower.x - half, y, tower.z);
    const r = cam.project(tower.x + half, y, tower.z);
    if (!l || !r) continue;
    ctx.beginPath();
    ctx.moveTo(l.x, l.y);
    ctx.lineTo(r.x, r.y);
    ctx.stroke();
  }
  if (tower.kind === "watertower") {
    ctx.fillStyle = shadeColor("#8a6a52", pal.ambient);
    ctx.beginPath();
    ctx.ellipse(top.x, top.y + 4 * top.scale, 9 * top.scale, 6 * top.scale, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const blink = Math.sin(time * 2.6 + tower.x) > 0 ? 1 : 0.18;
  ctx.save();
  ctx.globalAlpha = blink;
  ctx.shadowColor = "#ff3b30";
  ctx.shadowBlur = 14;
  ctx.fillStyle = "#ff5147";
  ctx.beginPath();
  ctx.arc(top.x, top.y - 2, Math.max(2, 0.9 * top.scale), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// A floating paper-lantern pickup, bobbing, with a warm halo.
export function drawLantern(ctx, cam, lantern, time) {
  const bobY = lantern.y + Math.sin(time * 1.6 + lantern.bob) * 2.4;
  const p = cam.project(lantern.x, bobY, lantern.z);
  if (!p) return;
  const r = Math.max(2, 3.1 * p.scale);
  const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.2);
  grad.addColorStop(0, "rgba(255,220,150,0.95)");
  grad.addColorStop(0.4, "rgba(255,170,80,0.4)");
  grad.addColorStop(1, "rgba(255,140,60,0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r * 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffb84d";
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, r * 0.8, r, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(160,80,30,0.8)";
  ctx.lineWidth = Math.max(1, r * 0.14);
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, r * 0.42, r, 0, 0, Math.PI * 2);
  ctx.stroke();
}

// One course ring: glowing hoop, lantern bulbs around it, its number,
// and for the active ring a light pillar so it can be found across the bay.
function drawRing(ctx, cam, ring, state, time) {
  const rightX = -ring.nz, rightZ = ring.nx;
  const pts = [];
  const segments = 44;
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const px = ring.x + rightX * Math.cos(a) * ring.radius;
    const pz = ring.z + rightZ * Math.cos(a) * ring.radius;
    const py = ring.y + Math.sin(a) * ring.radius;
    pts.push(cam.projectClamped(px, py, pz));
  }
  const centre = cam.project(ring.x, ring.y, ring.z);
  const colours = {
    target: ["rgba(255,196,64,0.28)", "#ffc440", "#fff3cf"],
    passed: ["rgba(90,220,150,0.10)", "rgba(90,220,150,0.55)", "rgba(190,255,220,0.8)"],
    future: ["rgba(140,220,255,0.08)", "rgba(140,220,255,0.42)", "rgba(220,245,255,0.6)"],
  }[state];
  const pulse = state === "target" ? 1 + Math.sin(time * 4.4) * 0.16 : 1;
  const baseScale = centre ? centre.scale : 1;

  if (state === "target") {
    // Light pillar from the sea to the ring, plus a halo disc inside it.
    const foot = cam.project(ring.x, Math.max(0, terrainHeight(ring.x, ring.z)), ring.z);
    if (centre && foot) {
      const grad = ctx.createLinearGradient(0, centre.y, 0, foot.y);
      grad.addColorStop(0, "rgba(255,196,64,0.30)");
      grad.addColorStop(1, "rgba(255,196,64,0.02)");
      ctx.fillStyle = grad;
      const wTop = ring.radius * baseScale * 0.9;
      const wFoot = Math.max(6, ring.radius * foot.scale * 0.55);
      ctx.beginPath();
      ctx.moveTo(centre.x - wTop, centre.y);
      ctx.lineTo(centre.x + wTop, centre.y);
      ctx.lineTo(foot.x + wFoot, foot.y);
      ctx.lineTo(foot.x - wFoot, foot.y);
      ctx.closePath();
      ctx.fill();
    }
  }

  const trace = () => {
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  };
  ctx.lineJoin = "round";
  trace();
  ctx.strokeStyle = colours[0];
  ctx.lineWidth = Math.max(3, 3.4 * baseScale * pulse);
  ctx.stroke();
  trace();
  ctx.strokeStyle = colours[1];
  ctx.lineWidth = Math.max(1.6, 1.35 * baseScale * pulse);
  ctx.stroke();
  trace();
  ctx.strokeStyle = colours[2];
  ctx.lineWidth = Math.max(1, 0.55 * baseScale);
  ctx.stroke();

  // Lantern bulbs strung around the hoop.
  for (let i = 0; i < 12; i++) {
    const p = pts[Math.floor((i / 12) * segments)];
    if (!p || p.depth < 3) continue;
    ctx.save();
    ctx.shadowColor = colours[1];
    ctx.shadowBlur = state === "target" ? 12 : 5;
    ctx.fillStyle = colours[2];
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1.4, 0.5 * p.scale), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Ring number at the top of the hoop, big enough to read in a thumbnail.
  if (centre && centre.depth < 1500) {
    const top = cam.project(ring.x, ring.y + ring.radius + 9, ring.z);
    if (top) {
      const size = Math.max(15, Math.min(46, 11 * baseScale));
      ctx.save();
      ctx.font = `800 ${size}px "Segoe UI", Arial, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.shadowColor = "rgba(20,10,30,0.85)";
      ctx.shadowBlur = 6;
      ctx.fillStyle = state === "target" ? "#ffe9a8" : "rgba(235,248,255,0.85)";
      ctx.fillText(String(ring.index + 1), top.x, top.y);
      ctx.restore();
    }
  }
}

// Sailboats and fishing boats riding the swell.
function drawBoat(ctx, cam, boat, pal, time) {
  const bob = Math.sin(time * 1.3 + boat.x * 0.01) * 0.5;
  const hull = [
    cam.project(boat.x - 7, 1 + bob, boat.z), cam.project(boat.x + 7, 1 + bob, boat.z),
    cam.project(boat.x + 4.5, 3.4 + bob, boat.z), cam.project(boat.x - 4.5, 3.4 + bob, boat.z),
  ];
  if (hull.some((p) => !p)) return;
  ctx.beginPath();
  hull.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.fillStyle = shadeColor("#6e4a38", pal.ambient);
  ctx.fill();
  if (boat.sail) {
    const mast = cam.project(boat.x, 17 + bob, boat.z);
    const foot = cam.project(boat.x + 6, 3.6 + bob, boat.z);
    if (mast && foot) {
      ctx.beginPath();
      ctx.moveTo(hull[2].x, hull[2].y);
      ctx.lineTo(mast.x, mast.y);
      ctx.lineTo(foot.x, foot.y);
      ctx.closePath();
      ctx.fillStyle = "rgba(250,243,226,0.94)";
      ctx.fill();
    }
  }
  // A lantern on the stern, because this is that kind of archipelago.
  const lamp = cam.project(boat.x - 6, 5.4 + bob, boat.z);
  if (lamp) {
    ctx.save();
    ctx.shadowColor = "#ffb84d";
    ctx.shadowBlur = 10;
    ctx.fillStyle = "#ffd98c";
    ctx.beginPath();
    ctx.arc(lamp.x, lamp.y, Math.max(1.5, 0.7 * lamp.scale), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// Puffy sunset clouds as clusters of soft ellipses.
function drawClouds(ctx, cam, clouds, pal, time) {
  for (const cloud of clouds) {
    const x = cloud.x + ((time * cloud.drift) % 400);
    const p = cam.project(x, cloud.y, cloud.z);
    if (!p || p.depth > 5200) continue;
    const s = cloud.s * p.scale * 0.52;
    if (s < 6) continue;
    ctx.save();
    // Dusky underside first, offset down, then the lit tops over it so the
    // cloud reads as a volume catching the last light, not a flat disc.
    ctx.fillStyle = "rgba(74,48,86,0.38)";
    for (const [ox, oy, r] of [[0, 0.16, 0.94], [-0.5, 0.24, 0.66], [0.52, 0.26, 0.7]]) {
      ctx.beginPath();
      ctx.ellipse(p.x + ox * s, p.y + oy * s * 0.42, r * s, r * s * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = pal.cloud;
    for (const [ox, oy, r] of [[0, 0, 1], [-0.55, 0.1, 0.72], [0.55, 0.12, 0.78], [-0.2, -0.22, 0.66], [0.28, -0.18, 0.6]]) {
      ctx.beginPath();
      ctx.ellipse(p.x + ox * s, p.y + oy * s * 0.42, r * s, r * s * 0.36, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

// A loose V of seabirds crossing the bay, wings flapping.
function drawBirds(ctx, cam, time) {
  ctx.save();
  ctx.strokeStyle = "rgba(30,22,40,0.75)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 7; i++) {
    const bx = -900 + ((time * 26 + i * 60) % 2400);
    const bz = -700 + Math.abs(i - 3) * 46;
    const by = 265 + Math.sin(time * 0.9 + i) * 9 - Math.abs(i - 3) * 5;
    const p = cam.project(bx, by, bz);
    if (!p || p.depth > 2600) continue;
    const s = Math.max(2.5, 3.2 * p.scale);
    const flap = Math.sin(time * 7 + i * 1.4) * s * 0.55;
    ctx.beginPath();
    ctx.moveTo(p.x - s, p.y + flap);
    ctx.quadraticCurveTo(p.x - s * 0.3, p.y - s * 0.3, p.x, p.y);
    ctx.quadraticCurveTo(p.x + s * 0.3, p.y - s * 0.3, p.x + s, p.y + flap);
    ctx.stroke();
  }
  ctx.restore();
}

// Sparkle particles (ring bursts, lantern pickups, smoke handled by colour).
export function drawParticles(ctx, cam, particles) {
  for (const particle of particles) {
    const p = cam.project(particle.x, particle.y, particle.z);
    if (!p) continue;
    const r = Math.max(1.2, particle.size * p.scale);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, particle.life));
    ctx.fillStyle = particle.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// Whole scene except the aircraft and HUD, which the caller draws on top.
export function drawScene(ctx, cam, world, paletteName, time, targetRingIndex) {
  const pal = PALETTES[paletteName] || PALETTES.dusk;
  drawSky(ctx, cam, pal, time);
  drawClouds(ctx, cam, world.clouds, pal, time);
  drawTerrain(ctx, cam, pal, time);
  drawRunway(ctx, cam, time);

  // Everything standing on the ground, far to near.
  const items = [];
  const push = (x, y, z, draw) => {
    const p = cam.project(x, y, z);
    if (p && p.depth < 3400) items.push({ depth: p.depth, draw });
  };
  for (const house of world.houses) push(house.x, house.ground + 8, house.z, () => drawHouse(ctx, cam, house, pal));
  for (const tree of world.trees) push(tree.x, tree.ground + 8, tree.z, () => drawTree(ctx, cam, tree, pal));
  for (const boat of world.boats) push(boat.x, 4, boat.z, () => drawBoat(ctx, cam, boat, pal, time));
  for (const tower of world.towers) push(tower.x, tower.top, tower.z, () => drawTower(ctx, cam, tower, pal, time));
  push(world.lighthouse.x, world.lighthouse.ground + 40, world.lighthouse.z,
    () => drawLighthouse(ctx, cam, world.lighthouse, pal, time));
  for (const lantern of world.lanterns) {
    if (!lantern.taken) push(lantern.x, lantern.y, lantern.z, () => drawLantern(ctx, cam, lantern, time));
  }
  items.sort((a, b) => b.depth - a.depth);
  for (const item of items) item.draw();

  // Rings last among world objects so the target hoop is never hidden.
  const ringsByDepth = world.rings
    .map((ring) => ({ ring, p: cam.project(ring.x, ring.y, ring.z) }))
    .filter(({ p }) => p && p.depth < 4200)
    .sort((a, b) => b.p.depth - a.p.depth);
  for (const { ring } of ringsByDepth) {
    const state = ring.passed ? "passed" : ring.index === targetRingIndex ? "target" : "future";
    drawRing(ctx, cam, ring, state, time);
  }
  drawBirds(ctx, cam, time);
}

// Soft vignette to seat the HUD and deepen the corners of the frame.
export function drawVignette(ctx, width, height) {
  const grad = ctx.createRadialGradient(
    width / 2, height / 2, height * 0.42, width / 2, height / 2, height * 0.98,
  );
  grad.addColorStop(0, "rgba(10,6,20,0)");
  grad.addColorStop(1, "rgba(10,6,20,0.42)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
}
