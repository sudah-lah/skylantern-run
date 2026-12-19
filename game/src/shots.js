// shots.js — deterministic screenshot scenes, reached with ?shot=<name>.
// Each scene describes a frozen moment of the real game (same renderer,
// same HUD) so the entry screenshots are honest renders of play.
// main.js applies the descriptor, renders a few settled frames, then sets
// window.__shotReady for the screenshot script.

export const SHOT_SCENES = {
  // Cover: chase view at lantern dusk, gold ring ahead, full HUD lit.
  flight: {
    state: "flying", sortieId: 2, time: 26.4,
    beforeRing: 2, distBefore: 195, altOffset: 6,
    speed: 64, throttle: 0.68, fuel: 78, hull: 100, roll: -0.14,
    score: 2450, combo: 3, ringsPassed: 2, timeLeft: 171,
    message: "RING 2 CLEAR  +750", subMessage: "Combo ×3 — keep her centred",
  },
  // Title over the live archipelago, rules and sortie cards readable.
  title: {
    state: "title", sortieId: 2, selectedSortie: 2, time: 14.2,
    pose: { x: 150, y: 215, z: 980, yaw: -0.32, pitch: 0.02, speed: 46 },
  },
  // Final approach: every ring done, runway 18 lit ahead, slow and low.
  runway: {
    state: "flying", sortieId: 2, time: 96.8,
    pose: { x: 430, y: 66, z: -130, yaw: Math.PI, pitch: -0.07, speed: 47 },
    throttle: 0.34, fuel: 41, hull: 100, roll: 0.03,
    score: 6980, combo: 4, ringsPassed: 8, allRingsPassed: true, timeLeft: 58,
    message: "ALL RINGS CLEAR", subMessage: "Bring her home — slow, gentle, centreline",
  },
  // Win screen on the strip at dusk, rank medallion and score breakdown.
  win: {
    state: "won", sortieId: 2, time: 132.5,
    pose: { x: 430, y: 29.4, z: 330, yaw: 0, pitch: 0, speed: 0 },
    throttle: 0, fuel: 36, hull: 100,
    score: 8640, combo: 4, ringsPassed: 8, timeLeft: 44,
    endReason: "Greased it onto runway 18 as the lamps came on.",
    rank: "A",
    breakdown: [
      ["Rings (8, combo best ×5)", "5,940"],
      ["Lanterns gathered", "900"],
      ["Landing — smooth, centred", "1,120"],
      ["Time + fuel in hand", "680"],
    ],
  },
  // Loss screen: clipped a mast in the dark. Kept for completeness;
  // the entry screenshots use flight / title / runway / win.
  loss: {
    state: "lost", sortieId: 3, time: 61.3,
    pose: { x: -210, y: 96, z: -190, yaw: 0.7, pitch: -0.28, speed: 0 },
    throttle: 0, fuel: 52, hull: 0, roll: 0.85,
    score: 3120, combo: 1, ringsPassed: 4, timeLeft: 129,
    endReason: "Clipped the radio mast over Lantern Isle.",
    breakdown: [
      ["Rings cleared (4 of 10)", "2,770"],
      ["Lanterns gathered", "350"],
    ],
  },
};

// The requested shot name from the URL, or null for normal play.
export function shotNameFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const name = params.get("shot");
    return name && SHOT_SCENES[name] ? name : null;
  } catch {
    return null;
  }
}
