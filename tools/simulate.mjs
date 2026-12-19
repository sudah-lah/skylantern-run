// tools/simulate.mjs — headless autopilot playtest in Node.
// Flies each sortie with the real physics (game/src/plane.js) and course
// (game/src/world.js): steers ring to ring, then flies the approach and
// lands on runway 18. Also unit-checks stall, throttle and ring geometry.
//   node tools/simulate.mjs

import { buildSortie, startPose, terrainHeight, onRunway, RUNWAY } from "../game/src/world.js";
import { createFlight, stepFlight, STALL_SPEED } from "../game/src/plane.js";

let failures = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
}

function angleDelta(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// One autopilot frame toward a target point at a desired speed.
function autopilot(f, target, desiredSpeed, dt) {
  const desiredYaw = Math.atan2(target.x - f.x, -(target.z - f.z));
  const yawErr = angleDelta(f.yaw, desiredYaw);
  const rollIn = Math.max(-1, Math.min(1, yawErr * 2.3));
  const dist = Math.hypot(target.x - f.x, target.z - f.z);
  const desiredPitch = Math.max(-0.34, Math.min(0.34,
    Math.atan2(target.y - f.y, Math.max(60, dist))));
  const pitchIn = Math.max(-1, Math.min(1, desiredPitch / 0.52));
  const throttleIn = f.speed < desiredSpeed - 2 ? 1 : f.speed > desiredSpeed + 3 ? -1 : 0;
  return { pitchIn, rollIn, throttleIn };
}

function flySortie(sortieId) {
  const world = buildSortie(sortieId);
  const f = createFlight(startPose());
  const dt = 1 / 60;
  let targetRing = 0;
  let ringsPassed = 0;
  let lanterns = 0;
  let minGroundClearance = Infinity;
  let phase = "rings";
  let reapproach = null;
  let outcome = "timeout";
  const maxTime = world.sortie.timeLimit;
  let t = 0;

  for (; t < maxTime; t += dt) {
    const prev = { x: f.x, y: f.y, z: f.z };
    let target, desiredSpeed = 56;
    if (phase === "rings") {
      const ring = world.rings[targetRing];
      // Line-following: aim at a point on the course line through the hoop,
      // 210 m ahead of the plane's projection, so cross-track error decays
      // instead of the plane orbiting a fixed point. After a miss, fly a
      // teardrop back to a re-approach gate offset from the line.
      const relX = f.x - ring.x, relZ = f.z - ring.z;
      const along = relX * ring.nx + relZ * ring.nz;
      if (reapproach) {
        target = reapproach;
        if (Math.hypot(f.x - target.x, f.z - target.z) < 210) reapproach = null;
      } else if (along > 40) {
        const cross = relX * -ring.nz + relZ * ring.nx;
        const side = cross >= 0 ? 1 : -1;
        reapproach = {
          x: ring.x - ring.nx * 680 + -ring.nz * side * 380,
          y: ring.y,
          z: ring.z - ring.nz * 680 + ring.nx * side * 380,
        };
        target = reapproach;
      } else {
        target = {
          x: ring.x + ring.nx * (along + 210),
          y: ring.y,
          z: ring.z + ring.nz * (along + 210),
        };
      }
    } else if (phase === "approach") {
      // Join final north of the field, aligned southbound with runway 18.
      target = { x: RUNWAY.x, y: RUNWAY.y + 62, z: RUNWAY.z - RUNWAY.length / 2 - 520 };
      desiredSpeed = 50;
      if (Math.hypot(f.x - target.x, f.z - target.z) < 260) phase = "final";
    } else {
      // Glidepath line-following: stay on the centreline, descend at a
      // steady slope to a touchdown point just past the threshold.
      const touchdownZ = RUNWAY.z - RUNWAY.length / 2 + 110;
      const glideY = RUNWAY.y - 5 + Math.max(0, touchdownZ - f.z) * 0.11;
      target = { x: RUNWAY.x, y: glideY, z: f.z + 170 };
      desiredSpeed = 43;
    }
    const wind = world.sortie.wind;
    stepFlight(f, autopilot(f, target, desiredSpeed, dt), dt, {
      windX: wind * (0.75 + 0.45 * Math.sin(t * 0.7)),
      windZ: wind * 0.35 * Math.sin(t * 0.43 + 1.7),
    });

    if (phase === "rings") {
      const ring = world.rings[targetRing];
      const prevSide = (prev.x - ring.x) * ring.nx + (prev.z - ring.z) * ring.nz;
      const side = (f.x - ring.x) * ring.nx + (f.z - ring.z) * ring.nz;
      if (prevSide !== 0 && Math.sign(prevSide) !== Math.sign(side)) {
        const tt = Math.abs(prevSide) / (Math.abs(prevSide) + Math.abs(side));
        const cx = prev.x + (f.x - prev.x) * tt;
        const cy = prev.y + (f.y - prev.y) * tt;
        const cz = prev.z + (f.z - prev.z) * tt;
        const radial = Math.hypot(cx - ring.x, cy - ring.y, cz - ring.z);
        if (radial <= ring.radius) {
          ringsPassed++;
          targetRing++;
          if (targetRing >= world.rings.length) phase = "approach";
        }
      }
    }
    for (const lantern of world.lanterns) {
      if (!lantern.taken &&
          Math.hypot(lantern.x - f.x, lantern.y - f.y, lantern.z - f.z) < 17) {
        lantern.taken = true;
        lanterns++;
        f.fuel = Math.min(100, f.fuel + 17);
      }
    }
    const ground = terrainHeight(f.x, f.z);
    minGroundClearance = Math.min(minGroundClearance, f.y - ground);
    if (f.y <= ground + 2.3) {
      const headingErr = Math.min(Math.abs(angleDelta(f.yaw, 0)), Math.abs(angleDelta(f.yaw, Math.PI)));
      if (onRunway(f.x, f.z, 5) && phase !== "rings" && f.speed <= 66 &&
          f.sink <= 11 && headingErr <= 0.5 && Math.abs(f.roll) <= 0.4) {
        outcome = `landed at ${Math.round(f.speed * 1.944)} kt, sink ${f.sink.toFixed(1)} m/s`;
      } else {
        outcome = `ground contact (${phase}) at (${Math.round(f.x)},${Math.round(f.z)}) ` +
          `${Math.round(f.speed * 1.944)} kt sink ${f.sink.toFixed(1)}`;
      }
      break;
    }
  }
  return { ringsPassed, ringsTotal: world.rings.length, lanterns, time: t,
    fuel: f.fuel, outcome, minGroundClearance };
}

for (const sortieId of [1, 2, 3]) {
  const r = flySortie(sortieId);
  console.log(
    `Sortie ${sortieId}: rings ${r.ringsPassed}/${r.ringsTotal}, lanterns ${r.lanterns}, ` +
    `time ${r.time.toFixed(0)}s, fuel left ${r.fuel.toFixed(0)}%, ` +
    `min clearance ${r.minGroundClearance.toFixed(0)} m, outcome: ${r.outcome}`,
  );
  check(`sortie ${sortieId} autopilot clears every ring`, r.ringsPassed === r.ringsTotal);
  check(`sortie ${sortieId} autopilot lands on runway 18`, r.outcome.startsWith("landed"));
  check(`sortie ${sortieId} finishes with fuel in hand`, r.fuel > 0, `${r.fuel.toFixed(0)}%`);
}

// Physics unit checks.
{
  const f = createFlight({ x: 0, y: 300, z: 0, yaw: 0, pitch: 0, speed: 60 });
  for (let i = 0; i < 600; i++) stepFlight(f, { pitchIn: 0, rollIn: 0, throttleIn: 1 }, 1 / 60);
  check("full throttle accelerates past cruise", f.speed > 78, `${f.speed.toFixed(0)} m/s`);
}
{
  const f = createFlight({ x: 0, y: 300, z: 0, yaw: 0, pitch: 0.3, speed: 40 });
  f.throttle = 0;
  let stalled = false;
  for (let i = 0; i < 600; i++) {
    stepFlight(f, { pitchIn: 1, rollIn: 0, throttleIn: -1 }, 1 / 60);
    if (f.stalled) stalled = true;
  }
  check("holding the nose up at idle stalls the wing", stalled, `speed ${f.speed.toFixed(0)} m/s`);
  check("stall speed constant is sane", STALL_SPEED > 20 && STALL_SPEED < 34);
}
{
  // A banked turn actually changes heading at a flyable rate.
  const f = createFlight({ x: 0, y: 300, z: 0, yaw: 0, pitch: 0, speed: 62 });
  for (let i = 0; i < 300; i++) stepFlight(f, { pitchIn: 0.1, rollIn: 1, throttleIn: 0 }, 1 / 60);
  const turned = Math.abs(angleDelta(0, f.yaw)) * 180 / Math.PI;
  check("full bank turns ~90 degrees in 5 s", turned > 55 && turned < 160, `${turned.toFixed(0)} deg`);
}
{
  // Every ring sits safely above its terrain and the runway shelf is flat.
  let ok = true;
  for (const sortieId of [1, 2, 3]) {
    for (const ring of buildSortie(sortieId).rings) {
      if (ring.y - terrainHeight(ring.x, ring.z) < 55) ok = false;
    }
  }
  check("all rings clear their terrain by 55 m+", ok);
  const shelf = terrainHeight(RUNWAY.x, RUNWAY.z);
  check("runway shelf is level", Math.abs(shelf - RUNWAY.y) < 0.5, `${shelf.toFixed(1)} m`);
}

console.log(failures === 0 ? "\nALL SIMULATION CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
