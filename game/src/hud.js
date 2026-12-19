// hud.js — everything drawn over the 3D scene: the flight HUD with lit
// instruments (horizon, airspeed, altimeter, compass), score and timer,
// the target arrow, and the title / win / loss / pause screens.

import { headingDeg, STALL_SPEED } from "./plane.js";

const INK = "#fff6e3";
const AMBER = "#ffc440";
const PANEL = "rgba(18,12,34,0.58)";
const PANEL_EDGE = "rgba(255,196,100,0.45)";

function panel(ctx, x, y, w, h, r = 14) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = PANEL;
  ctx.fill();
  ctx.strokeStyle = PANEL_EDGE;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function text(ctx, str, x, y, { size = 20, weight = 700, color = INK, align = "left", font = '"Segoe UI", Arial, sans-serif', shadow = true } = {}) {
  ctx.save();
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  if (shadow) {
    ctx.shadowColor = "rgba(10,6,24,0.9)";
    ctx.shadowBlur = 5;
  }
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
  ctx.restore();
}

export function formatTime(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// Compass strip across the top centre, heading bug in the middle.
function drawCompass(ctx, width, heading) {
  const w = 420, x = width / 2 - w / 2, y = 16;
  panel(ctx, x, y, w, 44, 12);
  const pxPerDeg = w / 90;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x + 4, y + 4, w - 8, 36, 9);
  ctx.clip();
  for (let d = -60; d <= 60; d += 5) {
    const deg = ((Math.round(heading / 5) * 5 + d) % 360 + 360) % 360;
    const sx = width / 2 + (deg - heading + (deg - heading > 180 ? -360 : deg - heading < -180 ? 360 : 0)) * pxPerDeg;
    if (sx < x + 8 || sx > x + w - 8) continue;
    const cardinal = { 0: "N", 45: "NE", 90: "E", 135: "SE", 180: "S", 225: "SW", 270: "W", 315: "NW" }[deg];
    if (cardinal) {
      text(ctx, cardinal, sx, y + 22, { size: cardinal.length === 1 ? 24 : 17, align: "center", color: cardinal === "N" ? "#ff8a6b" : INK });
    } else if (deg % 30 === 0) {
      text(ctx, String(deg / 10).padStart(2, "0"), sx, y + 22, { size: 15, align: "center", color: "rgba(255,246,227,0.75)" });
    } else {
      ctx.fillStyle = "rgba(255,246,227,0.5)";
      ctx.fillRect(sx - 1, y + 16, 2, 12);
    }
  }
  ctx.restore();
  // Heading bug + digital readout.
  ctx.fillStyle = AMBER;
  ctx.beginPath();
  ctx.moveTo(width / 2 - 9, y + 2);
  ctx.lineTo(width / 2 + 9, y + 2);
  ctx.lineTo(width / 2, y + 14);
  ctx.closePath();
  ctx.fill();
  text(ctx, `HDG ${String(Math.round(heading)).padStart(3, "0")}°`, width / 2, y + 62, {
    size: 19, align: "center", color: AMBER,
  });
}

// A vertical tape (airspeed left, altitude right) with a big digital window.
function drawTape(ctx, x, y, w, h, value, unit, label, step, dangerBelow = null) {
  panel(ctx, x, y, w, h, 12);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x + 3, y + 3, w - 6, h - 6, 10);
  ctx.clip();
  const pxPerUnit = h / (step * 6);
  const base = Math.round(value / step) * step;
  for (let v = base - step * 4; v <= base + step * 4; v += step) {
    if (v < 0) continue;
    const sy = y + h / 2 - (v - value) * pxPerUnit;
    if (sy < y + 8 || sy > y + h - 8) continue;
    ctx.fillStyle = dangerBelow !== null && v < dangerBelow ? "#ff6b57" : "rgba(255,246,227,0.65)";
    ctx.fillRect(x + w - 18, sy - 1, 12, 2);
    text(ctx, String(v), x + w - 24, sy, { size: 15, align: "right", color: "rgba(255,246,227,0.8)" });
  }
  ctx.restore();
  // Digital window in the middle.
  ctx.beginPath();
  ctx.roundRect(x + 6, y + h / 2 - 27, w - 12, 54, 9);
  ctx.fillStyle = "rgba(10,8,26,0.88)";
  ctx.fill();
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 2;
  ctx.stroke();
  text(ctx, String(Math.round(value)), x + w / 2, y + h / 2 - 6, { size: 34, weight: 800, align: "center" });
  text(ctx, unit, x + w / 2, y + h / 2 + 17, { size: 14, align: "center", color: AMBER });
  text(ctx, label, x + w / 2, y - 16, { size: 16, align: "center", color: INK });
}

// One round gauge with a needle, tick labels and a lit amber rim.
function drawGauge(ctx, cx, cy, r, value, min, max, label, ticks) {
  ctx.save();
  const grad = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
  grad.addColorStop(0, "#2c2444");
  grad.addColorStop(1, "#14102a");
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = "rgba(255,196,100,0.75)";
  ctx.lineWidth = 2.5;
  ctx.stroke();
  const angleFor = (v) => Math.PI * 0.75 + ((v - min) / (max - min)) * Math.PI * 1.5;
  for (const tick of ticks) {
    const a = angleFor(tick);
    const x1 = cx + Math.cos(a) * r * 0.78, y1 = cy + Math.sin(a) * r * 0.78;
    const x2 = cx + Math.cos(a) * r * 0.9, y2 = cy + Math.sin(a) * r * 0.9;
    ctx.strokeStyle = "rgba(255,246,227,0.8)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    text(ctx, String(tick), cx + Math.cos(a) * r * 0.6, cy + Math.sin(a) * r * 0.6, {
      size: 13, align: "center", shadow: false,
    });
  }
  const a = angleFor(Math.max(min, Math.min(max, value)));
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 3.5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(a) * r * 0.16, cy - Math.sin(a) * r * 0.16);
  ctx.lineTo(cx + Math.cos(a) * r * 0.82, cy + Math.sin(a) * r * 0.82);
  ctx.stroke();
  ctx.fillStyle = "#f6ead2";
  ctx.beginPath();
  ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
  ctx.fill();
  text(ctx, label, cx, cy + r * 0.38, { size: 11, align: "center", color: AMBER, shadow: false });
  ctx.restore();
}

// Artificial horizon: sky/ground ball that rolls and pitches with the plane.
function drawHorizon(ctx, cx, cy, r, pitch, roll) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-roll);
  const pitchPx = Math.max(-r, Math.min(r, pitch * r * 1.5));
  ctx.fillStyle = "#4a7fb8";
  ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = "#8a5a38";
  ctx.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = "#fff6e3";
  ctx.fillRect(-r * 1.6, pitchPx - 1.5, r * 3.2, 3);
  for (const deg of [-20, -10, 10, 20]) {
    const ly = pitchPx + (deg * Math.PI / 180) * r * 1.5;
    ctx.fillRect(-r * 0.32, ly - 1, r * 0.64, 2);
  }
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255,196,100,0.75)";
  ctx.lineWidth = 2.5;
  ctx.stroke();
  // Fixed aircraft symbol.
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, cy);
  ctx.lineTo(cx - r * 0.2, cy);
  ctx.lineTo(cx, cy + r * 0.14);
  ctx.lineTo(cx + r * 0.2, cy);
  ctx.lineTo(cx + r * 0.62, cy);
  ctx.stroke();
  text(ctx, "ATT", cx, cy + r * 0.68, { size: 12, align: "center", color: AMBER, shadow: false });
  ctx.restore();
}

// Bottom instrument cluster: horizon, airspeed, altimeter, compass card,
// throttle lever and the fuel / hull bars. This is the "instruments lit".
function drawInstrumentCluster(ctx, width, height, flight) {
  const w = 640, h = 132, x = width / 2 - w / 2, y = height - h - 12;
  panel(ctx, x, y, w, h, 18);
  const cy = y + h / 2;
  drawHorizon(ctx, x + 84, cy, 52, flight.pitch, flight.roll);
  drawGauge(ctx, x + 212, cy, 52, flight.speed * 1.944, 0, 220, "KNOTS", [0, 55, 110, 165, 220]);
  drawGauge(ctx, x + 340, cy, 52, Math.max(0, flight.y * 3.281), 0, 2000, "ALT FT", [0, 500, 1000, 1500, 2000]);
  drawGauge(ctx, x + 468, cy, 52, headingDeg(flight), 0, 360, "HDG", [0, 90, 180, 270]);

  // Throttle lever.
  const tx = x + 548, ty = y + 22, th = h - 44;
  text(ctx, "THR", tx + 14, y + 14, { size: 13, align: "center", color: AMBER });
  ctx.beginPath();
  ctx.roundRect(tx, ty, 28, th, 8);
  ctx.fillStyle = "rgba(10,8,26,0.85)";
  ctx.fill();
  ctx.strokeStyle = PANEL_EDGE;
  ctx.stroke();
  const fillH = th * flight.throttle;
  const grad = ctx.createLinearGradient(0, ty + th, 0, ty);
  grad.addColorStop(0, "#e07a3e");
  grad.addColorStop(1, "#ffc440");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(tx + 3, ty + th - fillH, 22, Math.max(4, fillH - 2), 6);
  ctx.fill();

  // Fuel and hull bars stacked at the right edge of the cluster.
  const bar = (bx, by, bw, frac, color, label) => {
    text(ctx, label, bx, by - 9, { size: 12, color: AMBER });
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, 11, 5);
    ctx.fillStyle = "rgba(10,8,26,0.85)";
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(bx + 1.5, by + 1.5, Math.max(3, (bw - 3) * Math.max(0, Math.min(1, frac))), 8, 4);
    ctx.fill();
  };
  bar(x + 588, y + 34, 40, flight.fuel / 100, flight.fuel < 22 ? "#ff6b57" : "#ffb84d", "FUEL");
  bar(x + 588, y + 74, 40, flight.hull / 100, flight.hull < 40 ? "#ff6b57" : "#7ad98f", "HULL");
}

// Score block top-left; timer and sortie top-right.
function drawScoreBlock(ctx, width, game) {
  panel(ctx, 18, 16, 252, 104, 14);
  text(ctx, "SCORE", 36, 40, { size: 15, color: AMBER });
  text(ctx, game.score.toLocaleString("en-US"), 36, 72, { size: 38, weight: 800 });
  const comboText = game.combo > 1 ? `COMBO ×${game.combo}` : "combo ×1";
  text(ctx, comboText, 36, 102, { size: 17, color: game.combo > 1 ? "#7ad98f" : "rgba(255,246,227,0.7)" });

  panel(ctx, width - 270, 16, 252, 104, 14);
  text(ctx, game.sortie.name.toUpperCase(), width - 36, 40, { size: 15, align: "right", color: AMBER });
  const lowTime = game.timeLeft < 30;
  text(ctx, formatTime(game.timeLeft), width - 36, 72, {
    size: 38, weight: 800, align: "right", color: lowTime ? "#ff6b57" : INK,
  });
  text(ctx, `RINGS ${game.ringsPassed} / ${game.ringsTotal}`, width - 36, 102, { size: 17, align: "right" });
}

// Arrow + distance to the next ring (or the runway on final).
function drawTargetMarker(ctx, width, height, target, time) {
  if (!target) return;
  const { x, y, dist, label, onScreen } = target;
  if (onScreen) {
    const s = 17 + Math.sin(time * 5) * 3;
    ctx.save();
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, y - s);
    ctx.lineTo(x + s, y);
    ctx.lineTo(x, y + s);
    ctx.lineTo(x - s, y);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
    text(ctx, `${label} · ${Math.round(dist)} m`, x, y + s + 20, { size: 18, align: "center", color: AMBER });
  } else {
    // Clamp to a screen edge and point the way.
    const cx = width / 2, cy = height / 2;
    const angle = Math.atan2(y - cy, x - cx);
    const ex = Math.max(70, Math.min(width - 70, cx + Math.cos(angle) * (width / 2 - 90)));
    const ey = Math.max(110, Math.min(height - 190, cy + Math.sin(angle) * (height / 2 - 110)));
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(angle);
    ctx.fillStyle = AMBER;
    ctx.shadowColor = "rgba(10,6,24,0.8)";
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.moveTo(26, 0);
    ctx.lineTo(-14, -15);
    ctx.lineTo(-6, 0);
    ctx.lineTo(-14, 15);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    text(ctx, `${label} ${Math.round(dist)} m`, ex, ey + 38, { size: 18, align: "center", color: AMBER });
  }
}

// Centre-screen event message ("RING 3/8  +750") and warning banners.
function drawMessages(ctx, width, height, game, time) {
  if (game.message && game.messageTime > 0) {
    const alpha = Math.min(1, game.messageTime / 0.5);
    ctx.save();
    ctx.globalAlpha = alpha;
    text(ctx, game.message, width / 2, height * 0.24, { size: 44, weight: 800, align: "center", color: "#ffe9a8" });
    if (game.subMessage) {
      text(ctx, game.subMessage, width / 2, height * 0.24 + 42, { size: 22, align: "center" });
    }
    ctx.restore();
  }
  const warnings = [];
  if (game.flight.stalled) warnings.push("STALL — NOSE DOWN, ADD POWER");
  if (game.flight.fuel <= 0) warnings.push("ENGINE OUT — GLIDE TO THE STRIP");
  else if (game.flight.fuel < 18) warnings.push("LOW FUEL — CATCH A LANTERN");
  if (game.flight.hull < 40) warnings.push("HULL DAMAGED");
  warnings.forEach((warning, i) => {
    if (Math.sin(time * 6) < -0.55 && i === 0) return; // blink the first
    const w = 470;
    panel(ctx, width / 2 - w / 2, 118 + i * 42, w, 36, 10);
    text(ctx, warning, width / 2, 118 + i * 42 + 18, { size: 19, weight: 800, align: "center", color: "#ff8a6b" });
  });
}

// The whole in-flight HUD.
export function drawHud(ctx, width, height, game, time) {
  const flight = game.flight;
  drawScoreBlock(ctx, width, game);
  drawCompass(ctx, width, headingDeg(flight));
  drawTape(ctx, 18, height / 2 - 150, 108, 300, flight.speed * 1.944, "KNOTS", "AIRSPEED", 20, STALL_SPEED * 1.944);
  drawTape(ctx, width - 126, height / 2 - 150, 108, 300, Math.max(0, flight.y * 3.281), "FEET", "ALTITUDE", 200);
  drawInstrumentCluster(ctx, width, height, flight);
  drawTargetMarker(ctx, width, height, game.target, time);
  drawMessages(ctx, width, height, game, time);
  // Vertical-speed hint under the altitude tape.
  const vs = Math.round(-flight.sink * 196.85);
  text(ctx, `V/S ${vs >= 0 ? "+" : ""}${vs} ft/min`, width - 72, height / 2 + 172, {
    size: 16, align: "center", color: vs < -700 ? "#ff8a6b" : "rgba(255,246,227,0.85)",
  });
  text(ctx, game.muted ? "M · sound off" : "P pause · M mute · R restart", width - 20, height - 22, {
    size: 14, align: "right", color: "rgba(255,246,227,0.65)",
  });
}

// ---------------------------------------------------------------------------
// Screens. Button rectangles are exported so main.js hit-tests the same layout.
// ---------------------------------------------------------------------------

export function titleButtons(width, height) {
  const buttons = [];
  for (let i = 0; i < 3; i++) {
    buttons.push({ id: `sortie-${i + 1}`, x: width / 2 - 372 + i * 256, y: height - 218, w: 232, h: 86 });
  }
  buttons.push({ id: "start", x: width / 2 - 150, y: height - 112, w: 300, h: 62 });
  return buttons;
}

export function endButtons(width, height, won) {
  const y = height - 108;
  if (won) {
    return [
      { id: "next", x: width / 2 - 356, y, w: 224, h: 58 },
      { id: "again", x: width / 2 - 112, y, w: 224, h: 58 },
      { id: "title", x: width / 2 + 132, y, w: 224, h: 58 },
    ];
  }
  return [
    { id: "again", x: width / 2 - 236, y, w: 224, h: 58 },
    { id: "title", x: width / 2 + 12, y, w: 224, h: 58 },
  ];
}

function drawButton(ctx, button, label, { primary = false, selected = false, sub = null } = {}) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(button.x, button.y, button.w, button.h, 14);
  if (primary) {
    const grad = ctx.createLinearGradient(0, button.y, 0, button.y + button.h);
    grad.addColorStop(0, "#ffb84d");
    grad.addColorStop(1, "#e07a3e");
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = selected ? "rgba(255,180,80,0.32)" : "rgba(18,12,34,0.62)";
  }
  ctx.fill();
  ctx.strokeStyle = selected || primary ? "#ffe9a8" : PANEL_EDGE;
  ctx.lineWidth = selected ? 3 : 1.5;
  ctx.stroke();
  text(ctx, label, button.x + button.w / 2, button.y + button.h / 2 - (sub ? 13 : 0), {
    size: primary ? 27 : 21, weight: 800, align: "center",
    color: primary ? "#3a1c10" : INK, shadow: !primary,
  });
  if (sub) {
    text(ctx, sub, button.x + button.w / 2, button.y + button.h / 2 + 19, {
      size: 15, align: "center", color: "rgba(255,246,227,0.85)",
    });
  }
  ctx.restore();
}

// Title screen over the live scene: name, the 30-second rules, sortie cards.
export function drawTitle(ctx, width, height, state) {
  const shade = ctx.createLinearGradient(0, 0, 0, height);
  shade.addColorStop(0, "rgba(16,10,32,0.42)");
  shade.addColorStop(0.45, "rgba(16,10,32,0.05)");
  shade.addColorStop(1, "rgba(16,10,32,0.55)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);

  text(ctx, "SKYLANTERN RUN", width / 2, 92, {
    size: 86, weight: 800, align: "center", color: "#ffe9a8",
    font: 'Georgia, "Times New Roman", serif',
  });
  text(ctx, "Thread the glowing rings over the Lantern Archipelago — then land her home before dark.", width / 2, 146, {
    size: 22, align: "center",
  });

  // How to play, one glance.
  const px = width / 2 - 430, py = 178, pw = 860, ph = 168;
  panel(ctx, px, py, pw, ph, 16);
  const lines = [
    ["FLY", "← → or A/D bank · ↑ climb · ↓ descend · mouse steers too"],
    ["POWER", "W / S throttle — too slow stalls, too fast on landing breaks her"],
    ["SCORE", "Gold ring next: centre hits and combos multiply. Lanterns = fuel + points"],
    ["LAND", "After the last ring, line up on runway 18, slow and gentle, wheels down"],
  ];
  lines.forEach(([label, body], i) => {
    const ly = py + 34 + i * 38;
    text(ctx, label, px + 34, ly, { size: 19, weight: 800, color: AMBER });
    text(ctx, body, px + 132, ly, { size: 20 });
  });

  const buttons = titleButtons(width, height);
  const sortieInfo = [
    ["1 · FIRST LIGHT", "6 wide rings · calm"],
    ["2 · LANTERN DUSK", "8 rings · crosswind"],
    ["3 · NIGHT RUN", "10 tight rings · dark"],
  ];
  buttons.slice(0, 3).forEach((button, i) => {
    drawButton(ctx, button, sortieInfo[i][0], {
      selected: state.selectedSortie === i + 1, sub: sortieInfo[i][1],
    });
  });
  drawButton(ctx, buttons[3], "TAKE OFF  ✈", { primary: true });
  if (state.bestScore > 0) {
    text(ctx, `Best score ${state.bestScore.toLocaleString("en-US")}`, width / 2, height - 30, {
      size: 17, align: "center", color: "rgba(255,246,227,0.8)",
    });
  }
  text(ctx, "Enter also takes off · 1/2/3 pick a sortie · P pause · M mute", width / 2, height - 238, {
    size: 16, align: "center", color: "rgba(255,246,227,0.75)",
  });
}

// Win / loss screen with the score breakdown and rank.
export function drawEnd(ctx, width, height, game) {
  const won = game.state === "won";
  ctx.fillStyle = won ? "rgba(14,20,30,0.24)" : "rgba(30,10,18,0.42)";
  ctx.fillRect(0, 0, width, height);
  const pw = 700, ph = 414, px = width / 2 - pw / 2, py = 52;
  panel(ctx, px, py, pw, ph, 20);
  text(ctx, won ? "LANDED — SORTIE COMPLETE" : "SORTIE LOST", width / 2, py + 50, {
    size: 37, weight: 800, align: "center", color: won ? "#ffe9a8" : "#ff9a7a",
    font: 'Georgia, "Times New Roman", serif',
  });
  text(ctx, game.endReason, width / 2, py + 94, { size: 20, align: "center" });

  if (won && game.rank) {
    // Rank medallion.
    const cx = px + 108, cy = py + 218;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 66, 0, Math.PI * 2);
    const grad = ctx.createRadialGradient(cx - 18, cy - 22, 8, cx, cy, 70);
    grad.addColorStop(0, "#ffe9a8");
    grad.addColorStop(1, "#d98a3e");
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = "#fff3cf";
    ctx.lineWidth = 3;
    ctx.stroke();
    text(ctx, game.rank, cx, cy + 2, { size: 72, weight: 800, align: "center", color: "#4a2410", shadow: false });
    ctx.restore();
    text(ctx, "RANK", cx, cy + 92, { size: 15, align: "center", color: AMBER });
  }

  const rows = game.breakdown || [];
  const rowX = won ? px + 216 : px + 70;
  const rowW = won ? pw - 286 : pw - 140;
  rows.forEach(([label, value], i) => {
    const ly = py + 150 + i * 40;
    text(ctx, label, rowX, ly, { size: 20, color: "rgba(255,246,227,0.88)" });
    text(ctx, value, rowX + rowW, ly, { size: 20, weight: 800, align: "right" });
    ctx.strokeStyle = "rgba(255,196,100,0.22)";
    ctx.beginPath();
    ctx.moveTo(rowX, ly + 19);
    ctx.lineTo(rowX + rowW, ly + 19);
    ctx.stroke();
  });
  text(ctx, "TOTAL", rowX, py + 150 + rows.length * 40 + 8, { size: 23, weight: 800, color: AMBER });
  text(ctx, game.score.toLocaleString("en-US"), rowX + rowW, py + 150 + rows.length * 40 + 8, {
    size: 30, weight: 800, align: "right", color: "#ffe9a8",
  });
  if (game.isBest) {
    text(ctx, "★ New best score ★", width / 2, py + ph - 26, { size: 19, align: "center", color: "#7ad98f" });
  }

  const labels = won
    ? { next: game.sortie.id >= 3 ? "FLY SORTIE 1" : `NEXT: SORTIE ${game.sortie.id + 1}`, again: "FLY IT AGAIN", title: "TITLE" }
    : { again: "TRY AGAIN", title: "TITLE" };
  for (const button of endButtons(width, height, won)) {
    drawButton(ctx, button, labels[button.id], { primary: button.id === "next" || (!won && button.id === "again") });
  }
}

// Pause overlay with the controls recap.
export function drawPause(ctx, width, height) {
  ctx.fillStyle = "rgba(12,8,28,0.55)";
  ctx.fillRect(0, 0, width, height);
  const pw = 520, ph = 330, px = width / 2 - pw / 2, py = height / 2 - ph / 2;
  panel(ctx, px, py, pw, ph, 18);
  text(ctx, "PAUSED", width / 2, py + 52, {
    size: 44, weight: 800, align: "center", color: "#ffe9a8",
    font: 'Georgia, "Times New Roman", serif',
  });
  const lines = [
    "← → / A D — bank and turn",
    "↑ climb · ↓ descend · mouse steers",
    "W / S — throttle up / down",
    "Gold ring next · lanterns refuel",
    "Land slow on runway 18 to finish",
  ];
  lines.forEach((line, i) => {
    text(ctx, line, width / 2, py + 112 + i * 36, { size: 20, align: "center" });
  });
  text(ctx, "P or Esc to resume · R restart · M mute", width / 2, py + ph - 34, {
    size: 17, align: "center", color: AMBER,
  });
}
