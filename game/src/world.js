// The Ember Coast archipelago: a baked heightfield + colour map, plus the
// scattered detail (pines, harbour houses, turbines, lighthouse, boats,
// clouds) that makes the terrain read as a place from the air.
import { WORLD } from './config.js';
import { makeRng, hash2, clamp, lerp, smoothstep } from './random.js';

const N = WORLD.cells;
const HALF = WORLD.size / 2;
const CELL = WORLD.size / N;

// Island blobs: [x, z, radiusX, radiusZ, peakHeight]
const ISLANDS = [
  [-1200, 200, 4700, 3900, 560],     // Ember Isle (main)
  [4300, -4200, 3500, 3100, 830],    // High island, north-east
  [3200, 5600, 2900, 2500, 440],     // South island
  [-6800, -2600, 1600, 1400, 270],   // Lighthouse islet
  [-8300, 1900, 1250, 1100, 185],    // West islet
  [800, -7000, 1750, 1450, 310],     // North islet
  [7700, 900, 1550, 1350, 250],      // East islet
  [-2600, -5600, 1300, 1100, 220],   // North-west islet
];

// Harbour towns: [x, z, radius]
export const TOWNS = [
  [-4300, 1500, 950],   // West harbour
  [-80, 3350, 800],     // Airfield town
  [2950, 4950, 700],    // South fishing village
  [4750, -2350, 650],   // High-island port
];

// The north valley the Canyon Post course threads.
const VALLEY = [[-2800, -2700], [-1300, -1950], [250, -2400], [1700, -1550], [3200, -950]];

function noiseGrid(rng, size) {
  const g = new Float32Array((size + 1) * (size + 1));
  for (let i = 0; i < g.length; i++) g[i] = rng();
  return { g, size };
}
function sampleGrid({ g, size }, u, v) {
  const x = clamp(u, 0, 0.99999) * size;
  const y = clamp(v, 0, 0.99999) * size;
  const xi = x | 0, yi = y | 0, xf = x - xi, yf = y - yi;
  const s = size + 1;
  const a = g[yi * s + xi], b = g[yi * s + xi + 1];
  const c = g[(yi + 1) * s + xi], d = g[(yi + 1) * s + xi + 1];
  const sx = xf * xf * (3 - 2 * xf), sy = yf * yf * (3 - 2 * yf);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
}

function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz), 0, 1);
  const ex = ax + dx * t - px, ez = az + dz * t - pz;
  return Math.hypot(ex, ez);
}

export class World {
  constructor(seed) {
    this.rng = makeRng(seed * 7919 + 13);
    this.height = new Float32Array(N * N);
    this.color = new Uint8ClampedArray(N * N * 3);
    this.bakeTerrain();
    this.bakeColors();
    this.scatter();
    this.bakeMinimap();
  }

  bakeTerrain() {
    const rng = this.rng;
    const octaves = [noiseGrid(rng, 24), noiseGrid(rng, 48), noiseGrid(rng, 96), noiseGrid(rng, 192), noiseGrid(rng, 384)];
    const rw = WORLD.runway;
    for (let j = 0; j < N; j++) {
      const z = -HALF + (j + 0.5) * CELL;
      for (let i = 0; i < N; i++) {
        const x = -HALF + (i + 0.5) * CELL;
        // Island mask from gaussian blobs.
        let blob = 0;
        for (const [cx, cz, rx, rz, peak] of ISLANDS) {
          const dx = (x - cx) / rx, dz = (z - cz) / rz;
          const d2 = dx * dx + dz * dz;
          if (d2 < 4) blob += peak * Math.exp(-d2 * 1.55);
        }
        const u = (x + HALF) / WORLD.size, v = (z + HALF) / WORLD.size;
        // Ridged fbm for mountain character.
        let ridge = 0, amp = 0.55, tot = 0;
        for (const oct of octaves) {
          const n = sampleGrid(oct, u, v);
          ridge += amp * (1 - Math.abs(2 * n - 1));
          tot += amp; amp *= 0.55;
        }
        ridge /= tot;
        const mask = smoothstep(6, 190, blob);
        let h = blob * (0.42 + 0.85 * ridge * ridge) - 26 * (1 - mask);
        // Gentle coastal shelf so beaches shelve into the sea.
        h = h < 0 ? h * 0.55 : h;
        // Carve the north valley.
        if (z < -400 && z > -3600 && x > -3600 && x < 4200) {
          let d = 1e9;
          for (let s = 0; s < VALLEY.length - 1; s++) {
            d = Math.min(d, distToSegment(x, z, VALLEY[s][0], VALLEY[s][1], VALLEY[s + 1][0], VALLEY[s + 1][1]));
          }
          const carve = smoothstep(720, 180, d);
          h = lerp(h, Math.min(h, 150 + 60 * ridge), carve * 0.88);
        }
        // Runway plateau + clear approach corridor over the sea to the south.
        const inStripX = Math.abs(x - rw.x);
        if (inStripX < 700 && z > rw.zFar - 900 && z < rw.zNear + 2600) {
          const strip = smoothstep(430, 120, inStripX) *
            smoothstep(rw.zFar - 900, rw.zFar - 250, z) * smoothstep(rw.zNear + 500, rw.zNear + 60, z);
          h = lerp(h, rw.elev, strip);
          if (z >= rw.zNear) { // approach: sink anything tall into the sea
            const clear = smoothstep(400, 150, inStripX) * smoothstep(rw.zNear + 2400, rw.zNear + 300, z);
            h = lerp(h, -14, clear * 0.96);
          }
        }
        // Flatten town pads a little so houses sit sensibly.
        for (const [tx, tz, tr] of TOWNS) {
          const d = Math.hypot(x - tx, z - tz);
          if (d < tr && h > 2) h = lerp(h, Math.min(h, 42), smoothstep(tr, tr * 0.35, d) * 0.55);
        }
        this.height[j * N + i] = h;
      }
    }
  }

  bakeColors() {
    const rng = makeRng(4242);
    const moist = noiseGrid(rng, 64);
    const rw = WORLD.runway;
    for (let j = 0; j < N; j++) {
      const z = -HALF + (j + 0.5) * CELL;
      for (let i = 0; i < N; i++) {
        const x = -HALF + (i + 0.5) * CELL;
        const idx = j * N + i;
        const h = this.height[idx];
        const hx = this.height[j * N + Math.min(N - 1, i + 1)] - this.height[j * N + Math.max(0, i - 1)];
        const hz = this.height[Math.min(N - 1, j + 1) * N + i] - this.height[Math.max(0, j - 1) * N + i];
        const slope = Math.hypot(hx, hz) / (2 * CELL);
        const m = sampleGrid(moist, (x + HALF) / WORLD.size, (z + HALF) / WORLD.size);
        const jitter = 0.92 + hash2(i, j) * 0.16;
        let r, g, b;
        if (h < 1.5) {           // sea floor tint (mostly hidden by water)
          r = 30; g = 84; b = 104;
        } else if (h < 7) {      // wet sand / beach
          r = 216; g = 188; b = 140;
        } else if (slope > 0.62) { // bare rock
          const t = clamp((slope - 0.62) * 1.6, 0, 1);
          r = lerp(122, 96, t); g = lerp(104, 88, t); b = lerp(92, 86, t);
        } else if (h > 520) {    // snow cap
          const t = smoothstep(520, 700, h);
          r = lerp(150, 238, t); g = lerp(148, 240, t); b = lerp(150, 246, t);
        } else if (h > 330) {    // high moor / scree
          r = 138; g = 126; b = 96;
        } else if (m > 0.52 && h > 26) { // pine forest
          const t = smoothstep(0.52, 0.78, m);
          r = lerp(96, 44, t); g = lerp(128, 84, t); b = lerp(70, 52, t);
        } else {                 // meadow
          const t = clamp(h / 300, 0, 1);
          r = lerp(128, 112, t); g = lerp(158, 132, t); b = lerp(84, 76, t);
        }
        // Warm speckle in towns: distant windows baked into the ground.
        if (h > 3 && h < 80 && slope < 0.5) {
          for (const [tx, tz, tr] of TOWNS) {
            const d = Math.hypot(x - tx, z - tz);
            if (d < tr) {
              const glow = smoothstep(tr, tr * 0.3, d);
              const lit = hash2(i * 3 + 7, j * 3 + 1);
              if (lit > 0.72) {
                const k = glow * (lit - 0.72) * 2.6;
                r = lerp(r, 255, k * 0.92); g = lerp(g, 198, k * 0.92); b = lerp(b, 118, k * 0.92);
              } else {
                r = lerp(r, 148, glow * 0.35); g = lerp(g, 128, glow * 0.35); b = lerp(b, 108, glow * 0.35);
              }
            }
          }
        }
        // Runway asphalt + centreline painted into the ground.
        if (Math.abs(x - rw.x) < rw.halfWidth + 6 && z > rw.zFar - 30 && z < rw.zNear + 30) {
          if (Math.abs(x - rw.x) < 3.2 && ((z / 90) % 1) < 0.55) { r = 235; g = 232; b = 220; }
          else { r = 52; g = 54; b = 60; }
        }
        const o = idx * 3;
        this.color[o] = r * jitter;
        this.color[o + 1] = g * jitter;
        this.color[o + 2] = b * jitter;
      }
    }
  }

  heightAt(x, z) {
    const fx = clamp((x + HALF) / CELL - 0.5, 0, N - 1.001);
    const fz = clamp((z + HALF) / CELL - 0.5, 0, N - 1.001);
    const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j;
    const a = this.height[j * N + i], b = this.height[j * N + i + 1];
    const c = this.height[(j + 1) * N + i], d = this.height[(j + 1) * N + i + 1];
    return lerp(lerp(a, b, tx), lerp(c, d, tx), tz);
  }

  slopeAt(x, z) {
    const e = 30;
    const dx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const dz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    return Math.hypot(dx, dz) / (2 * e);
  }

  scatter() {
    const rng = this.rng;
    const rw = WORLD.runway;
    this.trees = [];
    for (let tries = 0; tries < 26000 && this.trees.length < 3400; tries++) {
      const x = (rng() * 2 - 1) * 10800;
      const z = (rng() * 2 - 1) * 10800;
      const h = this.heightAt(x, z);
      if (h < 14 || h > 400) continue;
      if (Math.abs(x - rw.x) < 320 && z > rw.zFar - 700 && z < rw.zNear + 900) continue;
      if (this.slopeAt(x, z) > 0.55) continue;
      let inTown = false;
      for (const [tx, tz, tr] of TOWNS) if (Math.hypot(x - tx, z - tz) < tr * 0.8) inTown = true;
      if (inTown && rng() < 0.85) continue;
      this.trees.push({ x, z, y: h, s: 0.75 + rng() * 0.9, tone: rng() });
    }
    this.houses = [];
    for (const [tx, tz, tr] of TOWNS) {
      for (let tries = 0; tries < 900; tries++) {
        const a = rng() * Math.PI * 2;
        const d = Math.pow(rng(), 0.6) * tr * 0.92;
        const x = tx + Math.cos(a) * d, z = tz + Math.sin(a) * d;
        const h = this.heightAt(x, z);
        if (h < 3.5 || h > 85 || this.slopeAt(x, z) > 0.42) continue;
        if (Math.abs(x - rw.x) < 220 && z > rw.zFar - 400 && z < rw.zNear + 500) continue;
        this.houses.push({
          x, z, y: h, rot: rng() * Math.PI, s: 0.8 + rng() * 0.7,
          wall: rng(), lit: rng() < 0.82,
        });
        if (this.houses.length > 520) break;
      }
    }
    // Wind turbines on the east ridge of Ember Isle.
    this.turbines = [[1250, -1150], [1650, -820], [980, -720], [2050, -1250]].map(([x, z], k) => ({
      x, z, y: this.heightAt(x, z), phase: k * 1.7,
    }));
    // Lighthouse on the point of its islet.
    this.lighthouse = { x: -6180, z: -1980, y: 0 };
    this.lighthouse.y = Math.max(6, this.heightAt(this.lighthouse.x, this.lighthouse.z));
    // Fishing boats drifting the channels.
    this.boats = [];
    for (let k = 0; k < 7; k++) {
      this.boats.push({
        x: -5600 + rng() * 9000, z: 2400 + rng() * 4200,
        heading: rng() * Math.PI * 2, speed: 3.5 + rng() * 3, tone: rng(),
      });
    }
    // Clouds: soft billboards, some below cruise altitude.
    this.clouds = [];
    for (let k = 0; k < 110; k++) {
      this.clouds.push({
        x: (rng() * 2 - 1) * 11500, z: (rng() * 2 - 1) * 11500,
        y: 620 + rng() * 620, s: 260 + rng() * 620, seed: rng() * 100,
        drift: 2 + rng() * 4,
      });
    }
    // Stars (unit directions, drawn when the palette asks).
    this.stars = [];
    for (let k = 0; k < 420; k++) {
      this.stars.push({ az: rng() * Math.PI * 2, el: Math.asin(rng() * 0.96), tw: rng() * 6.28, mag: 0.4 + rng() * 0.6 });
    }
  }

  bakeMinimap() {
    const S = 240;
    const cv = document.createElement('canvas');
    cv.width = S; cv.height = S;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(S, S);
    for (let j = 0; j < S; j++) {
      for (let i = 0; i < S; i++) {
        const ci = Math.min(N - 1, (i / S * N) | 0);
        const cj = Math.min(N - 1, (j / S * N) | 0);
        const idx = cj * N + ci;
        const h = this.height[idx];
        const o = (j * S + i) * 4;
        if (h < 1.5) {
          img.data[o] = 24; img.data[o + 1] = 66; img.data[o + 2] = 96;
        } else {
          img.data[o] = this.color[idx * 3];
          img.data[o + 1] = this.color[idx * 3 + 1];
          img.data[o + 2] = this.color[idx * 3 + 2];
        }
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    this.minimap = cv;
  }
}
