// world.js — the Lantern Archipelago: island heightfield, the ring course,
// the runway, villages, lighthouse, towers, boats and floating lanterns.
// Everything is deterministic from a seed so a sortie is the same for everyone.

// Small seeded RNG (mulberry32) so scenery placement never changes between runs.
export function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Islands of the archipelago: centre, radius and peak height in metres.
// The big island in the middle carries the village and the runway.
export const ISLANDS = [
  { x: 0, z: 0, r: 760, h: 96, name: "Lantern Isle" },
  { x: -1250, z: -900, r: 520, h: 130, name: "Ember Peak" },
  { x: 1350, z: -1050, r: 470, h: 84, name: "Gull Rock" },
  { x: -1500, z: 650, r: 560, h: 104, name: "Palm Hollow" },
  { x: 1550, z: 800, r: 620, h: 118, name: "Cinder Bay" },
  { x: -350, z: -1750, r: 430, h: 76, name: "North Cay" },
  { x: 500, z: 1750, r: 500, h: 88, name: "South Cay" },
  { x: -2300, z: -250, r: 640, h: 140, name: "Westwall" },
  { x: 2350, z: -150, r: 600, h: 122, name: "Eastwall" },
];

// The runway sits on a flattened shelf on Lantern Isle's east shore,
// pointing north (heading 000). Length and width in metres.
export const RUNWAY = {
  x: 430, z: 330, y: 27, heading: 0, length: 460, width: 48,
};

// Smooth value-noise-ish swell so hills are not perfect cones.
function swell(x, z) {
  return (
    Math.sin(x * 0.0085 + Math.sin(z * 0.0061) * 2.1) * 0.55 +
    Math.sin(z * 0.0107 + Math.sin(x * 0.0053) * 1.7) * 0.45
  );
}

// Terrain height at a point. Sea level is 0; anything below ~1.5 is water.
export function terrainHeight(x, z) {
  let h = -14;
  for (const isl of ISLANDS) {
    const dx = x - isl.x;
    const dz = z - isl.z;
    const d2 = (dx * dx + dz * dz) / (isl.r * isl.r);
    if (d2 > 4.5) continue;
    const dome = isl.h * Math.exp(-d2 * 1.55);
    const ridge = dome * 0.15 * swell(x, z);
    h = Math.max(h, dome + ridge - 3);
  }
  // Flatten a shelf for the runway and its apron so landings are fair.
  const rx = Math.abs(x - RUNWAY.x);
  const rz = Math.abs(z - RUNWAY.z);
  const shelf = Math.max(rx / (RUNWAY.width * 2.6), rz / (RUNWAY.length * 0.78));
  if (shelf < 1.6) {
    const t = Math.min(1, Math.max(0, (shelf - 0.55) / 1.05));
    const blend = t * t * (3 - 2 * t);
    h = RUNWAY.y * (1 - blend) + h * blend;
  }
  return h;
}

// True when a point is over the runway strip itself (for landing checks).
export function onRunway(x, z, margin = 0) {
  return (
    Math.abs(x - RUNWAY.x) <= RUNWAY.width / 2 + margin &&
    Math.abs(z - RUNWAY.z) <= RUNWAY.length / 2 + margin
  );
}

// The three sorties. Later sorties: more rings, tighter rings, wind, dusk deepens.
export const SORTIES = [
  {
    id: 1, name: "Sortie 1 · First Light", rings: 6, ringRadius: 38,
    timeLimit: 240, wind: 0, palette: "dawn",
    brief: "Six wide rings over Lantern Isle, then bring her home to the strip.",
  },
  {
    id: 2, name: "Sortie 2 · Lantern Dusk", rings: 8, ringRadius: 32,
    timeLimit: 275, wind: 3.2, palette: "dusk",
    brief: "Eight rings, a crosswind off Ember Peak, and the lamps coming on.",
  },
  {
    id: 3, name: "Sortie 3 · Night Run", rings: 10, ringRadius: 26,
    timeLimit: 310, wind: 5.0, palette: "night",
    brief: "Ten tight rings in the dark. Follow the gold ring and the beacon.",
  },
];

// Hand-flown waypoints per sortie: a circuit that starts south of Lantern
// Isle, climbs the west shore, rounds the lighthouse, runs east across the
// north, then turns south onto final for runway 18. Each entry is
// [x, z, planned altitude]; altitude is raised over high ground.
const COURSE_POINTS = {
  1: [
    [430, 1050, 150],  // climb-out south of the strip
    [80, 400, 190],    // over the village rooftops
    [-460, -80, 235],  // across the island spine
    [-150, -980, 265], // North Cay gap
    [760, -760, 210],  // Gull Rock shoulder
    [430, -320, 125],  // final gate, aligned with runway 18
  ],
  2: [
    [430, 1050, 150],
    [120, 420, 190],
    [-420, -60, 230],
    [-980, -520, 260],   // toward Ember Peak
    [-1250, -1180, 300], // round the lighthouse rock
    [-420, -1420, 250],
    [700, -1100, 215],
    [430, -320, 125],
  ],
  3: [
    [430, 1050, 150],
    [120, 420, 190],
    [-420, -60, 230],
    [-980, -520, 260],
    [-1250, -1180, 300],
    [-420, -1420, 250],
    [520, -1250, 220],
    [1180, -620, 200],   // down the east channel
    [900, -120, 165],    // Cinder Bay turn onto base
    [430, -320, 120],
  ],
};

// Build one sortie: rings with course normals, lantern pickups between rings,
// obstacle towers, and all the scenery the renderer draws.
export function buildSortie(sortieId) {
  const sortie = SORTIES[sortieId - 1] || SORTIES[0];
  const rng = makeRng(1200 + sortieId * 77);
  const points = COURSE_POINTS[sortie.id];
  const rings = points.map(([x, z, alt], i) => {
    const ground = terrainHeight(x, z);
    const y = Math.max(alt, ground + 62);
    const next = points[i + 1] || [RUNWAY.x, RUNWAY.z];
    const prev = points[i - 1] || [x, z + 500];
    let nx = next[0] - prev[0];
    let nz = next[1] - prev[1];
    const len = Math.hypot(nx, nz) || 1;
    nx /= len; nz /= len;
    return {
      index: i, x, y, z, nx, nz,
      radius: sortie.ringRadius,
      passed: false, missedFlash: 0,
    };
  });

  // Floating paper lanterns strung between rings: +fuel, +score, +combo time.
  const lanterns = [];
  for (let i = 0; i < rings.length; i++) {
    const a = rings[i];
    const b = rings[i + 1] || { x: RUNWAY.x, y: RUNWAY.y + 55, z: RUNWAY.z };
    for (let k = 1; k <= 2; k++) {
      const t = k / 3;
      lanterns.push({
        x: a.x + (b.x - a.x) * t + (rng() - 0.5) * 70,
        y: a.y + (b.y - a.y) * t + (rng() - 0.5) * 26,
        z: a.z + (b.z - a.z) * t + (rng() - 0.5) * 70,
        taken: false, bob: rng() * Math.PI * 2,
      });
    }
  }

  // Radio masts and a water tower: real obstacles near (not on) the course.
  const towers = [
    { x: -180, z: -240, top: 0, kind: "mast" },
    { x: 760, z: -340, top: 0, kind: "mast" },
    { x: -760, z: 320, top: 0, kind: "mast" },
    { x: 210, z: 640, top: 0, kind: "watertower" },
    { x: 1080, z: 520, top: 0, kind: "mast" },
  ].map((t) => ({ ...t, ground: terrainHeight(t.x, t.z), top: terrainHeight(t.x, t.z) + 88 }));

  const scenery = buildScenery(rng);
  return { sortie, rings, lanterns, towers, ...scenery };
}

// Villages, palms, pines, boats, clouds and the lighthouse, placed once per sortie.
function buildScenery(rng) {
  const houses = [];
  const trees = [];
  // Village clusters on Lantern Isle and Cinder Bay: lit windows at dusk.
  const villages = [
    { x: 60, z: 430, n: 46, spread: 300 },
    { x: -260, z: 60, n: 26, spread: 220 },
    { x: 1420, z: 720, n: 22, spread: 240 },
    { x: -1420, z: 600, n: 18, spread: 220 },
  ];
  for (const v of villages) {
    for (let i = 0; i < v.n; i++) {
      const x = v.x + (rng() - 0.5) * 2 * v.spread;
      const z = v.z + (rng() - 0.5) * 2 * v.spread;
      const g = terrainHeight(x, z);
      // Keep the runway-18 approach corridor clear of rooftops and trees.
      const inApproach = Math.abs(x - RUNWAY.x) < 95 && z > -560 && z < 720;
      if (g < 4 || g > 58 || onRunway(x, z, 90) || inApproach) continue;
      houses.push({
        x, z, ground: g, w: 17 + rng() * 15, d: 15 + rng() * 12,
        h: 12 + rng() * 11, rot: rng() * Math.PI,
        wall: ["#f2e3c8", "#e8cfae", "#f6ead6", "#e3b98f"][Math.floor(rng() * 4)],
        roof: ["#a84a3a", "#8c3b34", "#b85c40", "#7a4a3a"][Math.floor(rng() * 4)],
        lit: rng() > 0.25,
      });
    }
  }
  // Trees everywhere the ground is green and not too steep or built on.
  for (let i = 0; i < 900 && trees.length < 340; i++) {
    const isl = ISLANDS[Math.floor(rng() * ISLANDS.length)];
    const ang = rng() * Math.PI * 2;
    const dist = Math.sqrt(rng()) * isl.r * 0.92;
    const x = isl.x + Math.cos(ang) * dist;
    const z = isl.z + Math.sin(ang) * dist;
    const g = terrainHeight(x, z);
    const inApproach = Math.abs(x - RUNWAY.x) < 95 && z > -560 && z < 720;
    if (g < 5 || g > 74 || onRunway(x, z, 70) || inApproach) continue;
    trees.push({ x, z, ground: g, s: 1.15 + rng() * 1.1, palm: g < 22 && rng() > 0.45 });
  }
  const boats = [];
  for (let i = 0; i < 14; i++) {
    const x = (rng() - 0.5) * 4200;
    const z = (rng() - 0.5) * 4200;
    if (terrainHeight(x, z) > -4) continue;
    boats.push({ x, z, rot: rng() * Math.PI * 2, sail: rng() > 0.4 });
  }
  const clouds = [];
  for (let i = 0; i < 46; i++) {
    clouds.push({
      x: (rng() - 0.5) * 5600, y: 520 + rng() * 340, z: (rng() - 0.5) * 5600,
      s: 120 + rng() * 220, drift: 1.5 + rng() * 2.5,
    });
  }
  const lighthouse = { x: -1250, z: -900, ground: terrainHeight(-1250, -900), h: 74 };
  return { houses, trees, boats, clouds, lighthouse };
}

// Where the plane starts a sortie: south of the strip, already flying north.
export function startPose() {
  return { x: 430, y: 130, z: 1520, yaw: 0, pitch: 0.04, speed: 58 };
}
