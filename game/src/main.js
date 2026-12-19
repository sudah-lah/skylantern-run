// main.js — Skylantern Run game loop and rules.
// Fly the gold rings in order over the Lantern Archipelago, gather lanterns
// for fuel, mind the masts and the stall, then land on runway 18 before dark.
// States: title -> flying <-> paused -> won / lost -> fly again.

import { buildSortie, startPose, terrainHeight, onRunway, RUNWAY, SORTIES } from "./world.js";
import { createFlight, stepFlight, drawPlane, airframeAxes, clamp } from "./plane.js";
import { makeCamera, drawScene, drawVignette, drawParticles } from "./render3d.js";
import { drawHud, drawTitle, drawEnd, drawPause, titleButtons, endButtons } from "./hud.js";
import { FlightInput } from "./input.js";
import { FlightAudio } from "./audio.js";
import { SHOT_SCENES, shotNameFromUrl } from "./shots.js";

const WIDTH = 1280;
const HEIGHT = 720;
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const input = new FlightInput(canvas);
const audio = new FlightAudio();

const game = {
  state: "title",
  selectedSortie: 2,
  sortie: SORTIES[1],
  world: buildSortie(2),
  flight: createFlight({ x: 150, y: 215, z: 980, yaw: -0.32, pitch: 0.02, speed: 46 }),
  score: 0, combo: 1, bestCombo: 1, comboTimer: 0,
  ringsPassed: 0, ringsTotal: 8, targetRing: 0,
  timeLeft: 240, time: 0,
  message: "", subMessage: "", messageTime: 0,
  target: null, particles: [],
  ringScore: 0, lanternScore: 0, lanternsGot: 0,
  endReason: "", rank: null, breakdown: [], isBest: false,
  bestScore: loadBestScore(),
  muted: false, stallBeepTimer: 0, trailTimer: 0,
  camYaw: -0.32, camPitch: 0,
  shotMode: false,
};

function loadBestScore() {
  try {
    return Number(window.localStorage.getItem("skylantern-best")) || 0;
  } catch {
    return 0;
  }
}

function saveBestScore() {
  try {
    window.localStorage.setItem("skylantern-best", String(game.bestScore));
  } catch {
    // Private mode etc.: the game plays the same without persistence.
  }
}

// Start (or restart) a sortie from the climb-out south of the strip.
function startSortie(sortieId) {
  game.world = buildSortie(sortieId);
  game.sortie = game.world.sortie;
  game.selectedSortie = sortieId;
  game.flight = createFlight(startPose());
  game.score = 0;
  game.combo = 1;
  game.bestCombo = 1;
  game.comboTimer = 0;
  game.ringsPassed = 0;
  game.ringsTotal = game.world.rings.length;
  game.targetRing = 0;
  game.timeLeft = game.sortie.timeLimit;
  game.ringScore = 0;
  game.lanternScore = 0;
  game.lanternsGot = 0;
  game.particles = [];
  game.rank = null;
  game.isBest = false;
  game.camYaw = game.flight.yaw;
  game.camPitch = 0;
  showMessage(game.sortie.name.toUpperCase(), game.sortie.brief, 3.6);
  game.state = "flying";
}

function showMessage(message, subMessage = "", seconds = 2.4) {
  game.message = message;
  game.subMessage = subMessage;
  game.messageTime = seconds;
}

// Burst of glowing particles at a world point (ring clear, lantern, crash).
function burst(x, y, z, colors, count, speed, life = 1.1, size = 0.55) {
  for (let i = 0; i < count; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const v = speed * (0.35 + Math.random() * 0.85);
    game.particles.push({
      x, y, z,
      vx: Math.sin(phi) * Math.cos(theta) * v,
      vy: Math.cos(phi) * v + speed * 0.25,
      vz: Math.sin(phi) * Math.sin(theta) * v,
      life: life * (0.6 + Math.random() * 0.7),
      maxLife: life,
      color: colors[i % colors.length],
      size: size * (0.7 + Math.random() * 0.8),
    });
  }
}

function updateParticles(dt) {
  for (const p of game.particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    p.vy -= 9 * dt;
    p.vx *= 1 - dt * 0.7;
    p.vz *= 1 - dt * 0.7;
  }
  game.particles = game.particles.filter((p) => p.life > 0);
  // drawParticles fades by life fraction.
  for (const p of game.particles) p.alpha = p.life / (p.maxLife || 1);
}

// Shortest signed angle from a to b, for camera smoothing and headings.
function angleDelta(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Chase camera behind and above the plane, lagging the turn a little so
// banking reads on screen instead of the world simply rotating.
function chaseCamera(dt) {
  const f = game.flight;
  game.camYaw += angleDelta(game.camYaw, f.yaw) * Math.min(1, dt * 3.4);
  const targetPitch = f.pitch * 0.55;
  game.camPitch += (targetPitch - game.camPitch) * Math.min(1, dt * 3.0);
  const cy = Math.cos(game.camYaw), sy = Math.sin(game.camYaw);
  const back = 23.5, up = 8.2;
  const shakeX = f.shake > 0 ? (Math.random() - 0.5) * f.shake * 2.4 : 0;
  const shakeY = f.shake > 0 ? (Math.random() - 0.5) * f.shake * 2.4 : 0;
  const camX = f.x - sy * back + shakeX;
  const camY = f.y + up - Math.sin(game.camPitch) * back * 0.6 + shakeY;
  const camZ = f.z + cy * back;
  // Look past the plane toward where the nose points.
  const lookX = f.x + sy * 85;
  const lookY = f.y + 3 + Math.sin(game.camPitch) * 60;
  const lookZ = f.z - cy * 85;
  const dx = lookX - camX, dy = lookY - camY, dz = lookZ - camZ;
  const yaw = Math.atan2(dx, -dz);
  const pitch = Math.asin(dy / Math.hypot(dx, dy, dz));
  return makeCamera(camX, Math.max(camY, terrainHeight(camX, camZ) + 6), camZ, yaw, pitch, WIDTH, HEIGHT);
}

// Slow orbit camera for the win/loss screens, plane framed with the island.
// The look point sits above the plane so she rests below the score panel.
function endCamera() {
  const f = game.flight;
  const orbit = game.time * 0.07 + 2.4;
  const dist = game.state === "won" ? 52 : 44;
  const camX = f.x + Math.sin(orbit) * dist;
  const camZ = f.z + Math.cos(orbit) * dist;
  const camY = f.y + 15;
  const dx = f.x - camX, dy = f.y + 19 - camY, dz = f.z - camZ;
  return makeCamera(camX, camY, camZ, Math.atan2(dx, -dz),
    Math.asin(dy / Math.hypot(dx, dy, dz)), WIDTH, HEIGHT);
}

// Title camera: offset to the side and looking above the plane, so she
// flies in the clear band between the rules panel and the sortie cards.
function titleCamera() {
  const f = game.flight;
  const { forward, right } = airframeAxes(f);
  const camX = f.x - forward.x * 28 + right.x * 12;
  const camY = f.y + 3;
  const camZ = f.z - forward.z * 28 + right.z * 12;
  const lookX = f.x + forward.x * 55;
  const lookY = f.y + 9;
  const lookZ = f.z + forward.z * 55;
  const dx = lookX - camX, dy = lookY - camY, dz = lookZ - camZ;
  return makeCamera(camX, camY, camZ, Math.atan2(dx, -dz),
    Math.asin(dy / Math.hypot(dx, dy, dz)), WIDTH, HEIGHT);
}

// Where the target marker should sit this frame (next ring, else runway).
function computeTarget(cam) {
  let point, label;
  if (game.targetRing < game.world.rings.length) {
    const ring = game.world.rings[game.targetRing];
    point = { x: ring.x, y: ring.y, z: ring.z };
    label = `RING ${ring.index + 1}`;
  } else {
    point = { x: RUNWAY.x, y: RUNWAY.y + 8, z: RUNWAY.z - RUNWAY.length / 2 + 40 };
    label = "RUNWAY 18";
  }
  const f = game.flight;
  const dist = Math.hypot(point.x - f.x, point.y - f.y, point.z - f.z);
  const dx = point.x - cam.x, dy = point.y - cam.y, dz = point.z - cam.z;
  const depth = dx * cam.forward.x + dy * cam.forward.y + dz * cam.forward.z;
  const sx = dx * cam.right.x + dy * cam.right.y + dz * cam.right.z;
  const sy = dx * cam.up.x + dy * cam.up.y + dz * cam.up.z;
  let screenX, screenY;
  if (depth > 4) {
    screenX = WIDTH / 2 + (cam.focal * sx) / depth;
    screenY = HEIGHT / 2 - (cam.focal * sy) / depth;
  } else {
    // Behind the camera: flip so the edge arrow still points the right way.
    screenX = WIDTH / 2 - sx * 40;
    screenY = HEIGHT / 2 + sy * 40;
  }
  const onScreen = depth > 4 && screenX > 90 && screenX < WIDTH - 90 &&
    screenY > 100 && screenY < HEIGHT - 190;
  game.target = { x: screenX, y: screenY, dist, label, onScreen };
}

// Ring crossing test between the previous and current positions.
function checkRingPass(prev) {
  if (game.targetRing >= game.world.rings.length) return;
  const ring = game.world.rings[game.targetRing];
  const f = game.flight;
  const prevSide = (prev.x - ring.x) * ring.nx + (prev.z - ring.z) * ring.nz;
  const side = (f.x - ring.x) * ring.nx + (f.z - ring.z) * ring.nz;
  if (prevSide === 0 || Math.sign(prevSide) === Math.sign(side)) return;
  // Interpolate the crossing point and measure how centred it was.
  const t = Math.abs(prevSide) / (Math.abs(prevSide) + Math.abs(side));
  const cx = prev.x + (f.x - prev.x) * t;
  const cy = prev.y + (f.y - prev.y) * t;
  const cz = prev.z + (f.z - prev.z) * t;
  const radial = Math.hypot(cx - ring.x, cy - ring.y, cz - ring.z);
  if (radial <= ring.radius) {
    ring.passed = true;
    game.targetRing++;
    game.ringsPassed++;
    game.comboTimer = 16;
    const centreBonus = Math.round(500 * (1 - radial / ring.radius));
    const points = (500 + centreBonus) * game.combo;
    game.score += points;
    game.ringScore += points;
    const centred = radial < ring.radius * 0.34;
    showMessage(
      `RING ${ring.index + 1} CLEAR  +${points.toLocaleString("en-US")}`,
      centred ? "Dead centre! Combo climbing" :
        game.targetRing >= game.world.rings.length ? "All rings clear — land on runway 18" :
        `Next: ring ${game.targetRing + 1}`,
    );
    burst(ring.x, ring.y, ring.z, ["#ffc440", "#fff3cf", "#ff9a5c", "#7ad98f"], 46, 26);
    audio.ringChime(game.combo);
    if (centred) audio.centreSparkle();
    game.combo = Math.min(5, game.combo + 1);
    game.bestCombo = Math.max(game.bestCombo, game.combo);
  } else if (radial <= ring.radius * 1.7) {
    game.combo = 1;
    showMessage("MISSED THE HOOP", "Combo lost — loop back through the gold ring", 2.2);
  }
}

// Lantern pickups: fuel, points, and a little combo time.
function checkLanterns() {
  const f = game.flight;
  for (const lantern of game.world.lanterns) {
    if (lantern.taken) continue;
    const d = Math.hypot(lantern.x - f.x, lantern.y - f.y, lantern.z - f.z);
    if (d < 17) {
      lantern.taken = true;
      game.lanternsGot++;
      game.lanternScore += 150;
      game.score += 150;
      f.fuel = Math.min(100, f.fuel + 17);
      game.comboTimer = Math.max(game.comboTimer, 8);
      burst(lantern.x, lantern.y, lantern.z, ["#ffb84d", "#ffe9a8", "#ff8a5c"], 22, 13, 0.9, 0.45);
      audio.lanternPickup();
      showMessage("LANTERN  +150", "Fuel topped up", 1.4);
    }
  }
}

// Mast and water-tower collisions: damage, shake, bounce away.
function checkTowers() {
  const f = game.flight;
  if (f.invulnerable > 0) return;
  for (const tower of game.world.towers) {
    const d = Math.hypot(tower.x - f.x, tower.z - f.z);
    if (d < 12 && f.y < tower.top && f.y > tower.ground) {
      f.hull -= 34;
      f.shake = 1;
      f.invulnerable = 2.5;
      const push = 26 / Math.max(4, d);
      f.x += (f.x - tower.x) * push * 0.4;
      f.z += (f.z - tower.z) * push * 0.4;
      burst(f.x, f.y, f.z, ["#ff8a6b", "#ffd9a0", "#8a8a8a"], 30, 18, 1.0, 0.5);
      audio.towerClip();
      if (f.hull <= 0) {
        endSortie(false, "Clipped a mast once too often — she came apart.");
      } else {
        showMessage("MAST STRIKE!", `Hull ${Math.max(0, Math.round(f.hull))}% — mind the red beacons`, 2.2);
      }
      return;
    }
  }
}

// Touchdown: judge the landing, or the crash, the moment wheels meet ground.
function checkGround() {
  const f = game.flight;
  const ground = terrainHeight(f.x, f.z);
  if (f.y > ground + 2.3) return;
  const headingErr = Math.min(
    Math.abs(angleDelta(f.yaw, 0)), Math.abs(angleDelta(f.yaw, Math.PI)),
  );
  if (onRunway(f.x, f.z, 5) && ground > 10) {
    if (game.targetRing < game.world.rings.length) {
      endSortie(false, "Landed early with rings still glowing. The crowd boos softly.");
    } else if (f.speed > 66) {
      endSortie(false, `Touched down at ${Math.round(f.speed * 1.944)} knots and ran out of strip.`);
    } else if (f.sink > 11) {
      endSortie(false, "Came down like a dropped piano. The gear folded.");
    } else if (headingErr > 0.5 || Math.abs(f.roll) > 0.4) {
      endSortie(false, "Touched down sideways and ground-looped into the grass.");
    } else {
      const centreOff = Math.abs(f.x - RUNWAY.x) / (RUNWAY.width / 2);
      const quality = clamp(1 - centreOff * 0.45 - Math.max(0, f.sink - 3) * 0.05 -
        Math.max(0, f.speed - 44) * 0.008, 0.15, 1);
      const landingBonus = Math.round(600 + quality * 700);
      const timeBonus = Math.round(game.timeLeft) * 8;
      const fuelBonus = Math.round(f.fuel) * 4;
      game.score += landingBonus + timeBonus + fuelBonus;
      game.breakdown = [
        [`Rings (${game.ringsTotal}, combo best ×${game.bestCombo})`, game.ringScore.toLocaleString("en-US")],
        ["Lanterns gathered", game.lanternScore.toLocaleString("en-US")],
        [`Landing — ${quality > 0.8 ? "greased it" : quality > 0.55 ? "smooth" : "firm"}`, landingBonus.toLocaleString("en-US")],
        ["Time + fuel in hand", (timeBonus + fuelBonus).toLocaleString("en-US")],
      ];
      f.y = RUNWAY.y + 2.3;
      f.pitch = 0;
      f.roll = 0;
      const par = game.ringsTotal * 1150 + 2300;
      game.rank = game.score >= par ? "S" : game.score >= par * 0.76 ? "A" :
        game.score >= par * 0.56 ? "B" : "C";
      audio.landingThump(quality);
      burst(f.x, f.y + 3, f.z, ["#ffc440", "#ffe9a8", "#7ad98f", "#ff9a5c"], 70, 22, 1.6, 0.5);
      endSortie(true, quality > 0.8
        ? "Greased it onto runway 18 as the lamps came on."
        : "Down safe on runway 18, lanterns still swinging.");
    }
    return;
  }
  if (ground < 1.6) {
    endSortie(false, "Ditched in the bay. The lanterns floated; the plane did not.");
  } else {
    endSortie(false, "Flew into the hillside. Terrain always wins.");
  }
}

function endSortie(won, reason) {
  game.state = won ? "won" : "lost";
  game.endReason = reason;
  if (!won) {
    game.breakdown = [
      [`Rings cleared (${game.ringsPassed} of ${game.ringsTotal})`, game.ringScore.toLocaleString("en-US")],
      ["Lanterns gathered", game.lanternScore.toLocaleString("en-US")],
    ];
    game.rank = null;
    const f = game.flight;
    burst(f.x, f.y + 2, f.z, ["#ff8a6b", "#5a5a5a", "#3a3a3a", "#ffb84d"], 60, 20, 1.8, 0.7);
    audio.crash();
  }
  audio.stopEngine();
  if (game.score > game.bestScore) {
    game.bestScore = game.score;
    game.isBest = true;
    saveBestScore();
  }
}

// One flying frame: input, physics substeps, rules, sound.
function updateFlying(dt) {
  const stick = input.sample(dt);
  const f = game.flight;
  const prev = { x: f.x, y: f.y, z: f.z };
  const wind = game.sortie.wind;
  const env = {
    windX: wind * (0.75 + 0.45 * Math.sin(game.time * 0.7)),
    windZ: wind * 0.35 * Math.sin(game.time * 0.43 + 1.7),
  };
  const steps = 2;
  for (let i = 0; i < steps; i++) stepFlight(f, stick, dt / steps, env);

  game.timeLeft -= dt;
  if (game.timeLeft <= 0) {
    endSortie(false, "Night fell over the archipelago with the course unfinished.");
    return;
  }
  if (game.comboTimer > 0) {
    game.comboTimer -= dt;
    if (game.comboTimer <= 0 && game.combo > 1) {
      game.combo = 1;
      showMessage("COMBO FADED", "Thread rings faster to keep it alive", 1.6);
    }
  }
  checkRingPass(prev);
  if (game.state !== "flying") return;
  checkLanterns();
  checkTowers();
  if (game.state !== "flying") return;
  checkGround();
  if (game.state !== "flying") return;

  // Soft world edge: warn, never wall.
  if (Math.hypot(f.x, f.z) > 3400 && game.messageTime <= 0) {
    showMessage("EDGE OF THE CHART", "Turn back toward the lanterns", 2.0);
  }
  // Wingtip lantern trails.
  game.trailTimer -= dt;
  if (game.trailTimer <= 0 && f.speed > 34) {
    game.trailTimer = 0.05;
    const { right } = airframeAxes(f);
    for (const side of [-1, 1]) {
      game.particles.push({
        x: f.x + right.x * side * 6.2, y: f.y + right.y * side * 6.2 - 0.4,
        z: f.z + right.z * side * 6.2,
        vx: 0, vy: -1.2, vz: 0, life: 0.85, maxLife: 0.85,
        color: side < 0 ? "rgba(255,120,90,0.8)" : "rgba(120,255,170,0.8)", size: 0.34,
      });
    }
  }
  if (f.stalled) {
    game.stallBeepTimer -= dt;
    if (game.stallBeepTimer <= 0) {
      game.stallBeepTimer = 1.3;
      audio.stallBeep();
    }
  }
  audio.updateEngine(f.throttle, f.speed, f.engineOn);
}

// Title backdrop: the plane cruises a slow circuit over the village.
function updateTitle(dt) {
  const f = game.flight;
  f.yaw += dt * 0.055;
  f.roll = Math.sin(game.time * 0.5) * 0.22;
  f.pitch = Math.sin(game.time * 0.8) * 0.045;
  f.speed = 46;
  f.throttle = 0.55;
  const { forward } = airframeAxes(f);
  f.x += forward.x * f.speed * dt;
  f.z += forward.z * f.speed * dt;
  f.y += Math.sin(game.time * 0.6) * dt * 3.2;
  f.y = clamp(f.y, 175, 255);
  // Keep the circuit over Lantern Isle.
  const dist = Math.hypot(f.x, f.z - 150);
  if (dist > 1050) f.yaw += angleDelta(f.yaw, Math.atan2(-f.x, f.z - 150)) * dt * 0.8;
}

function pointInButton(click, button) {
  return click.x >= button.x && click.x <= button.x + button.w &&
    click.y >= button.y && click.y <= button.y + button.h;
}

// Buttons and shortcut keys per state.
function handleUi() {
  const clicks = input.takeClicks();
  if (clicks.length > 0) audio.ensureStarted();
  if (input.wasPressed("m")) {
    game.muted = audio.toggleMute();
  }
  if (game.state === "title") {
    if (input.wasPressed("1")) selectSortie(1);
    if (input.wasPressed("2")) selectSortie(2);
    if (input.wasPressed("3")) selectSortie(3);
    if (input.wasPressed("enter", " ")) {
      audio.ensureStarted();
      audio.uiClick();
      startSortie(game.selectedSortie);
    }
    for (const click of clicks) {
      for (const button of titleButtons(WIDTH, HEIGHT)) {
        if (!pointInButton(click, button)) continue;
        audio.uiClick();
        if (button.id === "start") startSortie(game.selectedSortie);
        else selectSortie(Number(button.id.split("-")[1]));
      }
    }
  } else if (game.state === "flying") {
    if (input.wasPressed("p", "escape")) {
      game.state = "paused";
      audio.stopEngine();
    }
    if (input.wasPressed("r")) startSortie(game.sortie.id);
  } else if (game.state === "paused") {
    if (input.wasPressed("p", "escape", "enter")) game.state = "flying";
    if (input.wasPressed("r")) startSortie(game.sortie.id);
  } else if (game.state === "won" || game.state === "lost") {
    const won = game.state === "won";
    if (input.wasPressed("enter", " ")) {
      startSortie(won ? (game.sortie.id % 3) + 1 : game.sortie.id);
    }
    if (input.wasPressed("r")) startSortie(game.sortie.id);
    if (input.wasPressed("t", "escape")) toTitle();
    for (const click of clicks) {
      for (const button of endButtons(WIDTH, HEIGHT, won)) {
        if (!pointInButton(click, button)) continue;
        audio.uiClick();
        if (button.id === "next") startSortie((game.sortie.id % 3) + 1);
        else if (button.id === "again") startSortie(game.sortie.id);
        else toTitle();
      }
    }
  }
  input.pressed.clear();
}

function selectSortie(sortieId) {
  game.selectedSortie = sortieId;
  game.world = buildSortie(sortieId);
  game.sortie = game.world.sortie;
}

function toTitle() {
  game.state = "title";
  selectSortie(game.selectedSortie);
  game.flight = createFlight({ x: 150, y: 215, z: 980, yaw: -0.32, pitch: 0.02, speed: 46 });
  game.particles = [];
  audio.stopEngine();
}

// Render one frame for the current state.
function render(dt) {
  const cam = (game.state === "won" || game.state === "lost")
    ? endCamera()
    : game.state === "title"
      ? titleCamera()
      : chaseCamera(game.shotMode ? 10 : dt);
  const targetIndex = game.state === "title" ? 0 : game.targetRing;
  drawScene(ctx, cam, game.world, game.sortie.palette, game.time, targetIndex);
  drawParticles(ctx, cam, game.particles.map((p) => ({
    ...p, life: p.alpha !== undefined ? p.alpha : Math.min(1, p.life),
  })));
  drawPlane(ctx, cam.project, game.flight, game.time);
  drawVignette(ctx, WIDTH, HEIGHT);

  if (game.state === "title") {
    drawTitle(ctx, WIDTH, HEIGHT, game);
  } else if (game.state === "won" || game.state === "lost") {
    drawEnd(ctx, WIDTH, HEIGHT, game);
  } else {
    computeTarget(cam);
    drawHud(ctx, WIDTH, HEIGHT, game, game.time);
    if (game.state === "paused") drawPause(ctx, WIDTH, HEIGHT);
  }
}

// Apply a deterministic screenshot scene (see shots.js).
function applyShot(name) {
  const scene = SHOT_SCENES[name];
  game.shotMode = true;
  game.world = buildSortie(scene.sortieId);
  game.sortie = game.world.sortie;
  game.selectedSortie = scene.selectedSortie || scene.sortieId;
  game.state = scene.state;
  game.time = scene.time;
  game.score = scene.score || 0;
  game.combo = scene.combo || 1;
  game.bestCombo = Math.max(game.combo, 4);
  game.ringsPassed = scene.ringsPassed || 0;
  game.ringsTotal = game.world.rings.length;
  game.timeLeft = scene.timeLeft || game.sortie.timeLimit;
  game.endReason = scene.endReason || "";
  game.rank = scene.rank || null;
  game.breakdown = scene.breakdown || [];
  game.isBest = scene.state === "won";

  let pose = scene.pose;
  if (scene.beforeRing !== undefined) {
    const ring = game.world.rings[scene.beforeRing];
    pose = {
      x: ring.x - ring.nx * scene.distBefore,
      y: ring.y + (scene.altOffset || 0),
      z: ring.z - ring.nz * scene.distBefore,
      yaw: Math.atan2(ring.nx, -ring.nz),
      pitch: 0.015,
      speed: scene.speed || 62,
    };
    game.targetRing = scene.beforeRing;
  } else if (scene.allRingsPassed) {
    game.targetRing = game.world.rings.length;
  } else {
    game.targetRing = Math.min(scene.ringsPassed || 0, game.world.rings.length);
  }
  for (let i = 0; i < game.targetRing && i < game.world.rings.length; i++) {
    game.world.rings[i].passed = true;
  }
  game.flight = createFlight(pose);
  game.flight.throttle = scene.throttle !== undefined ? scene.throttle : 0.62;
  game.flight.fuel = scene.fuel !== undefined ? scene.fuel : 100;
  game.flight.hull = scene.hull !== undefined ? scene.hull : 100;
  game.flight.roll = scene.roll || 0;
  game.camYaw = game.flight.yaw;
  game.camPitch = game.flight.pitch * 0.55;
  if (scene.message) showMessage(scene.message, scene.subMessage || "", 99);
  // A few settled particles so bursts and trails read in the still.
  if (scene.state === "lost") {
    burst(game.flight.x, game.flight.y + 3, game.flight.z,
      ["#5a5a5a", "#3a3a3a", "#ff8a6b"], 26, 7, 2.4, 0.9);
  }
  if (scene.state === "won") {
    burst(game.flight.x, game.flight.y + 6, game.flight.z,
      ["#ffc440", "#ffe9a8", "#7ad98f"], 30, 12, 2.2, 0.5);
  }
  for (let i = 0; i < 40; i++) updateParticles(1 / 60);
}

// Main loop with a clamped timestep so tab-switches never teleport the plane.
let lastTimestamp = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastTimestamp) / 1000);
  lastTimestamp = now;
  if (!game.shotMode) {
    game.time += dt;
    handleUi();
    if (game.messageTime > 0) game.messageTime -= dt;
    if (game.state === "flying") updateFlying(dt);
    else if (game.state === "title") updateTitle(dt);
    if (game.state !== "paused") updateParticles(dt);
  }
  render(dt);
  if (game.shotMode && !window.__shotReady) {
    window.__shotReady = true;
  }
  requestAnimationFrame(frame);
}

const shot = shotNameFromUrl();
if (shot) applyShot(shot);
requestAnimationFrame(frame);
