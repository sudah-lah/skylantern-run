// input.js — keyboard and mouse flight controls.
// Arrows / A,D bank and pitch, W/S (or Shift/Ctrl) work the throttle,
// and the mouse steers by its offset from screen centre when it moves.

export class FlightInput {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.mouseX = 0.5;       // normalised 0..1 across the canvas
    this.mouseY = 0.5;
    this.mouseActive = false;
    this.mouseIdleTime = 99;
    this.pressed = new Set(); // edge-triggered keys, consumed by main.js
    this.clicks = [];         // {x, y} in canvas pixels, consumed by main.js

    window.addEventListener("keydown", (e) => {
      const key = e.key.toLowerCase();
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) {
        e.preventDefault();
      }
      if (!e.repeat) this.pressed.add(key);
      this.keys.add(key);
    });
    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.key.toLowerCase());
    });
    window.addEventListener("blur", () => this.keys.clear());

    canvas.addEventListener("mousemove", (e) => {
      const rect = canvas.getBoundingClientRect();
      this.mouseX = (e.clientX - rect.left) / rect.width;
      this.mouseY = (e.clientY - rect.top) / rect.height;
      this.mouseActive = true;
      this.mouseIdleTime = 0;
    });
    canvas.addEventListener("mousedown", (e) => {
      const rect = canvas.getBoundingClientRect();
      this.clicks.push({
        x: ((e.clientX - rect.left) / rect.width) * canvas.width,
        y: ((e.clientY - rect.top) / rect.height) * canvas.height,
      });
    });
    // Touch: drag to steer, tap for buttons. Same normalised mouse fields.
    canvas.addEventListener("touchmove", (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const touch = e.touches[0];
      this.mouseX = (touch.clientX - rect.left) / rect.width;
      this.mouseY = (touch.clientY - rect.top) / rect.height;
      this.mouseActive = true;
      this.mouseIdleTime = 0;
    }, { passive: false });
    canvas.addEventListener("touchstart", (e) => {
      const rect = canvas.getBoundingClientRect();
      const touch = e.touches[0];
      this.clicks.push({
        x: ((touch.clientX - rect.left) / rect.width) * canvas.width,
        y: ((touch.clientY - rect.top) / rect.height) * canvas.height,
      });
    }, { passive: true });
  }

  down(...keys) {
    return keys.some((k) => this.keys.has(k));
  }

  // True once per physical press; reading it consumes the press.
  wasPressed(...keys) {
    for (const k of keys) {
      if (this.pressed.has(k)) {
        this.pressed.delete(k);
        return true;
      }
    }
    return false;
  }

  takeClicks() {
    const clicks = this.clicks;
    this.clicks = [];
    return clicks;
  }

  // Combined stick + throttle for one frame, each component -1..1.
  // Keyboard wins when held; otherwise a recently-moved mouse steers.
  sample(dt) {
    this.mouseIdleTime += dt;
    let pitchIn = 0;
    let rollIn = 0;
    let throttleIn = 0;
    if (this.down("arrowup")) pitchIn += 1;
    if (this.down("arrowdown")) pitchIn -= 1;
    if (this.down("arrowright", "d")) rollIn += 1;
    if (this.down("arrowleft", "a")) rollIn -= 1;
    if (this.down("w", "shift")) throttleIn += 1;
    if (this.down("s", "control")) throttleIn -= 1;

    if (pitchIn === 0 && rollIn === 0 && this.mouseActive && this.mouseIdleTime < 6) {
      const dx = (this.mouseX - 0.5) * 2;
      const dy = (0.5 - this.mouseY) * 2;
      const dead = 0.09;
      rollIn = Math.abs(dx) < dead ? 0 : Math.max(-1, Math.min(1, dx * 1.35));
      pitchIn = Math.abs(dy) < dead ? 0 : Math.max(-1, Math.min(1, dy * 1.2));
    }
    return { pitchIn, rollIn, throttleIn };
  }
}
