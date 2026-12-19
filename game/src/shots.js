// Deterministic screenshot staging (?shot=cover|landing|night|title).
// Each shot puts the real game into a representative state — same code,
// same renderer — with a frozen clock so the frame is reproducible.
import { makeRng } from './random.js';

const DEG = Math.PI / 180;

function placeRingAhead(flight, index, dist, dy = 12, lateral = 0) {
  const ring = flight.rings[index];
  ring.x = flight.x + Math.sin(flight.heading) * dist + Math.cos(flight.heading) * lateral;
  ring.z = flight.z - Math.cos(flight.heading) * dist + Math.sin(flight.heading) * lateral;
  ring.y = flight.y + dy;
  ring.nx = Math.sin(flight.heading);
  ring.nz = -Math.cos(flight.heading);
  return ring;
}

function seedContrails(game, flight, count = 46) {
  const rng = makeRng(99);
  const backX = -Math.sin(flight.heading), backZ = Math.cos(flight.heading);
  const rightX = Math.cos(flight.heading), rightZ = Math.sin(flight.heading);
  for (let i = 0; i < count; i++) {
    const t = i / count;
    for (const side of [-1, 1]) {
      game.particles.push({
        x: flight.x + backX * t * 340 + rightX * side * (11 + t * 7) + (rng() - 0.5) * 3,
        y: flight.y - 1 - t * 16 + Math.sin(t * 9 + side) * 2.2,
        z: flight.z + backZ * t * 340 + rightZ * side * (11 + t * 7) + (rng() - 0.5) * 3,
        vx: 0, vy: -0.6, vz: 0,
        life: 2.6 - t * 1.7, maxLife: 2.6,
        size: 3 + t * 8.5, alpha: 0.42, grow: true,
        color: 'rgba(255,238,224,1)',
      });
    }
  }
}

export function stageShot(name, game) {
  game.shotMode = true;
  game.time = 42.35;
  if (name === 'title') {
    game.toTitle();
    game.titleTime = 9.2;
    return;
  }
  if (name === 'cover') {
    game.startMission(0);
    const f = game.flight;
    Object.assign(f, {
      x: -3150, z: 1250, y: 512, heading: 264 * DEG, pitch: 0.03,
      roll: -0.36, speed: 63, throttle: 0.78, fuel: 82,
      score: 4850, combo: 3, comboTimer: 19, ringIndex: 3, ringsHit: 3,
      centerHits: 1, time: 96, gear: false, flaps: 0, vspeed: 2.2, gForce: 1.12,
    });
    f.rings.forEach((ring, i) => { ring.hit = i < 3; });
    placeRingAhead(f, 3, 470, 46, -86);
    placeRingAhead(f, 4, 1650, -40, -120);
    f.rings[5].x = -5600; f.rings[5].z = -500; f.rings[5].y = 380;
    game.popups.push({ text: '+800  CENTER!', sub: 'combo ×3 — next ring ahead', life: 1.7, maxLife: 2.2, size: 36, color: '#ffd9a0' });
    seedContrails(game, f);
  } else if (name === 'landing') {
    game.startMission(0);
    const f = game.flight;
    Object.assign(f, {
      x: -858, z: 4450, y: 58, heading: 1.2 * DEG, pitch: -0.052,
      roll: 0.04, speed: 39.5, throttle: 0.44, fuel: 47,
      score: 7920, combo: 1, ringIndex: f.rings.length, ringsHit: f.rings.length,
      centerHits: 4, time: 228, gear: true, flaps: 2, vspeed: -2.1, gForce: 1.0,
    });
    f.rings.forEach((ring) => { ring.hit = true; });
    game.popups.push({ text: 'FINAL — RUNWAY 36', sub: 'gear down · PAPI two red, two white', life: 1.9, maxLife: 2.4, size: 32, color: '#bfe9ff' });
    seedContrails(game, f, 16);
  } else if (name === 'night') {
    game.startMission(2);
    const f = game.flight;
    Object.assign(f, {
      x: 4750, z: 6300, y: 465, heading: 322 * DEG, pitch: 0.02,
      roll: -0.55, speed: 66, throttle: 0.82, fuel: 63,
      score: 11240, combo: 5, comboTimer: 22, ringIndex: 9, ringsHit: 9,
      centerHits: 5, time: 264, gear: false, flaps: 0, vspeed: 1.3, gForce: 1.86,
    });
    f.rings.forEach((ring, i) => { ring.hit = i < 9; });
    placeRingAhead(f, 9, 480, 24, -64);
    placeRingAhead(f, 10, 1600, -50, 140);
    game.popups.push({ text: '+4000  CENTER!', sub: 'combo ×5 — night mail on time', life: 1.7, maxLife: 2.2, size: 36, color: '#ffd9a0' });
    seedContrails(game, f);
  }
  game.flight.rollInput = game.flight.roll * 1.4;
  game.flight.yawInput = 0;
  game.flight.slip = 0;
  game.renderer.snapCamera(game.flight, game.cameraMode);
}
