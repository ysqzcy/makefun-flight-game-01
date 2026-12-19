// Keyboard + mouse-stick input. Arrows / A,D fly, W,S throttle, Q,E rudder,
// mouse position steers when it has moved recently, wheel trims throttle.
import { clamp } from './random.js';

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.pressed = new Set(); // edge-triggered, drained each frame
    this.mouse = { x: 0, y: 0, active: false, lastMove: -1e9 };
    this.wheelDelta = 0;
    this.clicks = [];

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('mousemove', (e) => {
      const rect = canvas.getBoundingClientRect();
      this.mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.mouse.y = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      this.mouse.active = true;
      this.mouse.lastMove = performance.now();
    });
    canvas.addEventListener('mousedown', (e) => {
      const rect = canvas.getBoundingClientRect();
      this.clicks.push({
        x: (e.clientX - rect.left) / rect.width * 1280,
        y: (e.clientY - rect.top) / rect.height * 720,
      });
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.wheelDelta += e.deltaY < 0 ? 0.045 : -0.045;
    }, { passive: false });
  }

  down(...codes) { return codes.some((c) => this.keys.has(c)); }
  justPressed(...codes) { return codes.some((c) => this.pressed.has(c)); }
  drain() { this.pressed.clear(); this.clicks.length = 0; this.wheelDelta = 0; }

  // Merged flight controls for this frame.
  controls(now) {
    let pitch = 0, roll = 0, yaw = 0, throttleDelta = 0;
    if (this.down('ArrowUp')) pitch += 1;
    if (this.down('ArrowDown')) pitch -= 1;
    if (this.down('ArrowRight', 'KeyD')) roll += 1;
    if (this.down('ArrowLeft', 'KeyA')) roll -= 1;
    if (this.down('KeyE')) yaw += 1;
    if (this.down('KeyQ')) yaw -= 1;
    if (this.down('KeyW', 'ShiftLeft', 'ShiftRight')) throttleDelta += 0.55;
    if (this.down('KeyS', 'ControlLeft', 'ControlRight')) throttleDelta -= 0.55;
    throttleDelta += this.wheelDelta * 8;

    // Mouse stick: offset from centre, with a dead zone. Keyboard wins
    // while held; the mouse takes over again once keys are released.
    const mouseFresh = this.mouse.active && now - this.mouse.lastMove < 9000;
    if (mouseFresh && pitch === 0 && roll === 0) {
      const dead = (v) => (Math.abs(v) < 0.07 ? 0 : clamp((v - Math.sign(v) * 0.07) * 1.5, -1, 1));
      roll = dead(this.mouse.x);
      pitch = -dead(this.mouse.y);
    }
    return { pitch, roll, yaw, throttleDelta, brake: this.down('Space', 'KeyB') };
  }
}
