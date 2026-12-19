// Renderer: voxel-space terrain over a baked heightfield (the classic
// column-raycast, with a per-pixel depth buffer so rings, houses, pines
// and the runway occlude correctly), projected billboards for detail, and
// a hand-drawn vector aircraft. Everything is drawn in code — no assets.
import { WORLD, PLANE } from './config.js';
import { clamp, lerp, wrapAngle, hash2, TAU } from './random.js';

export const W = 1280;
export const H = 720;
const N = WORLD.cells;
const HALF = WORLD.size / 2;
const CELL = WORLD.size / N;

export class Renderer {
  constructor(canvas, world) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.world = world;
    this.terrainCanvas = document.createElement('canvas');
    this.terrainCanvas.width = W;
    this.terrainCanvas.height = H;
    this.terrainCtx = this.terrainCanvas.getContext('2d');
    this.terrainImg = this.terrainCtx.createImageData(W, H);
    this.depth = new Float32Array(W * H);
    this.cam = { x: 0, y: 300, z: 0, heading: 0, pitch: 0, roll: 0, focal: 850 };
    this.palette = null;
    this.cloudSprite = null;
  }

  setPalette(palette) {
    this.palette = palette;
    this.cloudSprite = makeCloudSprite(palette);
  }

  snapCamera(flight, mode = 'chase') {
    const c = this.cam;
    c.heading = flight.heading;
    c.pitch = flight.pitch;
    c.roll = flight.roll;
    if (mode === 'cockpit') {
      c.x = flight.x; c.z = flight.z; c.y = flight.y + 2.1;
      c.fx = Math.sin(c.heading); c.fz = -Math.cos(c.heading);
      c.rx = Math.cos(c.heading); c.rz = Math.sin(c.heading);
    } else {
      this.placeCamera(flight, 1);
    }
    this.rollCam = mode === 'cockpit' ? c.roll * 0.92 : c.roll * 0.5;
    this.pitchCam = mode === 'cockpit' ? c.pitch : c.pitch * 0.62;
  }

  placeCamera(flight, snap = 0) {
    const c = this.cam;
    const back = 31, up = 8.6;
    const fx = Math.sin(c.heading), fz = -Math.cos(c.heading);
    const tx = flight.x - fx * back;
    const tz = flight.z - fz * back;
    const ty = flight.y + up - Math.sin(flight.pitch) * 10;
    if (snap) { c.x = tx; c.y = ty; c.z = tz; }
    else {
      const k = 0.16;
      c.x = lerp(c.x, tx, k); c.z = lerp(c.z, tz, k); c.y = lerp(c.y, ty, 0.1);
    }
    c.fx = fx; c.fz = fz;
    c.rx = Math.cos(c.heading); c.rz = Math.sin(c.heading); // right vector
  }

  updateCamera(flight, dt, mode) {
    const c = this.cam;
    const k = 1 - Math.exp(-dt * 5.2);
    c.heading += wrapAngle(flight.heading - c.heading) * k;
    c.pitch = lerp(c.pitch, flight.pitch, 1 - Math.exp(-dt * 4));
    c.roll = lerp(c.roll, flight.roll, 1 - Math.exp(-dt * 4.6));
    c.focal = lerp(c.focal, 850 - clamp((flight.speed - 55) / 70, 0, 1) * 70, dt * 2);
    if (mode === 'cockpit') {
      c.x = flight.x; c.z = flight.z; c.y = flight.y + 2.1;
      c.fx = Math.sin(c.heading); c.fz = -Math.cos(c.heading);
      c.rx = Math.cos(c.heading); c.rz = Math.sin(c.heading);
    } else {
      this.placeCamera(flight);
    }
    this.rollCam = mode === 'cockpit' ? c.roll * 0.92 : c.roll * 0.5;
    this.pitchCam = mode === 'cockpit' ? c.pitch : c.pitch * 0.62;
  }

  // Project a world point. Returns {x, y, d} screen px + forward distance,
  // or null when behind the camera.
  project(x, y, z) {
    const c = this.cam;
    const dx = x - c.x, dz = z - c.z;
    const d = dx * c.fx + dz * c.fz;
    if (d < 3) return null;
    const r = dx * c.rx + dz * c.rz;
    let sx = W / 2 + (r / d) * c.focal;
    let sy = H / 2 + Math.tan(this.pitchCam) * c.focal - ((y - c.y) / d) * c.focal;
    // Roll the frame around the principal point.
    const cos = Math.cos(-this.rollCam), sin = Math.sin(-this.rollCam);
    const ox = sx - W / 2, oy = sy - H / 2;
    sx = W / 2 + ox * cos - oy * sin;
    sy = H / 2 + ox * sin + oy * cos;
    return { x: sx, y: sy, d };
  }

  depthAt(sx, sy) {
    const x = clamp(sx | 0, 0, W - 1), y = clamp(sy | 0, 0, H - 1);
    return this.depth[y * W + x];
  }

  draw(state) {
    const { flight, time, mode, particles, shake } = state;
    const ctx = this.ctx;
    this.time = time;
    this.drawSky(flight);
    this.drawTerrain(flight);
    ctx.drawImage(this.terrainCanvas, 0, 0);
    this.drawObjects(state);
    this.drawParticles(particles);
    if (mode === 'cockpit') this.drawCockpit(flight, time);
    else this.drawAircraft(flight, time, shake);
    // Vignette for depth.
    const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
    vg.addColorStop(0, 'rgba(10,8,24,0)');
    vg.addColorStop(1, 'rgba(10,8,24,0.34)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  }

  drawSky(flight) {
    const ctx = this.ctx, p = this.palette, c = this.cam;
    const horizonY = H / 2 + Math.tan(this.pitchCam) * c.focal;
    const grad = ctx.createLinearGradient(0, 0, 0, Math.max(60, horizonY + 130));
    grad.addColorStop(0, p.skyTop);
    grad.addColorStop(0.45, p.skyMid);
    grad.addColorStop(0.78, p.skyLow);
    grad.addColorStop(1, p.horizon);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Stars fade in with the palette.
    if (p.stars > 0.02) {
      ctx.fillStyle = '#ffffff';
      for (const s of this.world.stars) {
        const rel = wrapAngle(s.az - c.heading);
        if (Math.abs(rel) > 1.15) continue;
        const sx = W / 2 + Math.tan(rel) * c.focal;
        const sy = horizonY - Math.tan(s.el - this.pitchCam) * c.focal;
        if (sy < -4 || sy > horizonY) continue;
        const tw = 0.55 + 0.45 * Math.sin(this.time * 2.2 + s.tw);
        ctx.globalAlpha = p.stars * s.mag * tw * clamp(1 - sy / Math.max(1, horizonY), 0, 1);
        const r = s.mag > 0.82 ? 1.7 : 1.05;
        ctx.fillRect(sx, sy, r, r);
      }
      ctx.globalAlpha = 1;
    }

    // Sun (or moon) with a wide glow.
    const sunAz = p.sunAz * Math.PI / 180;
    const rel = wrapAngle(sunAz - c.heading);
    if (Math.abs(rel) < 1.5) {
      const sx = W / 2 + Math.tan(rel) * c.focal;
      const sy = horizonY - Math.tan(p.sunEl - this.pitchCam) * c.focal;
      const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, 560);
      glow.addColorStop(0, p.sunGlow + '0.85)');
      glow.addColorStop(0.25, p.sunGlow + '0.38)');
      glow.addColorStop(1, p.sunGlow + '0)');
      ctx.fillStyle = glow;
      ctx.fillRect(sx - 560, sy - 560, 1120, 1120);
      if (p.stars < 0.5) { // horizontal flare streak
        const flare = ctx.createLinearGradient(sx - 340, sy, sx + 340, sy);
        flare.addColorStop(0, p.sunGlow + '0)');
        flare.addColorStop(0.5, p.sunGlow + '0.4)');
        flare.addColorStop(1, p.sunGlow + '0)');
        ctx.fillStyle = flare;
        ctx.fillRect(sx - 340, sy - 3, 680, 6);
      }
      ctx.beginPath();
      ctx.arc(sx, sy, p.stars > 0.5 ? 26 : 34, 0, TAU);
      ctx.fillStyle = p.sun;
      ctx.fill();
      if (p.stars > 0.5) { // moon shading
        ctx.beginPath();
        ctx.arc(sx + 11, sy - 6, 22, 0, TAU);
        ctx.fillStyle = p.skyMid;
        ctx.globalAlpha = 0.55;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      this.sunScreen = { x: sx, y: sy };
    } else {
      this.sunScreen = null;
    }
  }

  drawTerrain(flight) {
    const p = this.palette, c = this.cam;
    const img = this.terrainImg;
    const data = img.data;
    data.fill(0);
    this.depth.fill(1e9);
    const heights = this.world.height;
    const colors = this.world.color;
    const horizonBase = H / 2 + Math.tan(this.pitchCam) * c.focal;
    const rollSlope = Math.tan(this.rollCam);
    const sunAz = p.sunAz * Math.PI / 180;
    const [tr, tg, tb] = p.tint;
    const [fr, fg, fb] = p.fog;
    const timeBucket = (this.time * 2.4) | 0;

    for (let sx = 0; sx < W; sx++) {
      const ang = c.heading + Math.atan((sx - W / 2) / c.focal);
      const sinA = Math.sin(ang), cosA = -Math.cos(ang);
      const horizonY = horizonBase - (sx - W / 2) * rollSlope;
      // Sun glitter path: strongest looking toward the sun azimuth.
      const sunAlign = Math.pow(Math.max(0, Math.cos(wrapAngle(ang - sunAz))), 18);
      let hiddenY = H;
      let d = 9, dz = 5;
      let prevH = -1e9;
      while (d < 11500 && hiddenY > 0) {
        const wx = c.x + sinA * d;
        const wz = c.z + cosA * d;
        const fx = clamp((wx + HALF) / CELL - 0.5, 0, N - 1.001);
        const fz = clamp((wz + HALF) / CELL - 0.5, 0, N - 1.001);
        const ci = fx | 0, cj = fz | 0, tx = fx - ci, tz = fz - cj;
        const idx = cj * N + ci;
        // Bilinear height + colour: smooth silhouettes, no voxel steps.
        let h = lerp(lerp(heights[idx], heights[idx + 1], tx),
                     lerp(heights[idx + N], heights[idx + N + 1], tx), tz);
        const rawH = h;
        const isSea = h < 0.4;
        if (isSea) h = 0;
        const yTop = horizonY - ((h - c.y) / d) * c.focal;
        if (yTop < hiddenY) {
          const y0 = Math.max(0, Math.ceil(yTop));
          const y1 = Math.min(H, hiddenY);
          if (y1 > y0) {
            const fogK = clamp((d - p.fogNear) / (p.fogFar - p.fogNear), 0, 1);
            const fogMix = fogK * fogK * (3 - 2 * fogK) * 0.92;
            let r, g, b;
            if (isSea) {
              const depthK = clamp(-rawH / 55, 0, 1);
              r = lerp(p.seaShallow[0], p.seaDeep[0], depthK);
              g = lerp(p.seaShallow[1], p.seaDeep[1], depthK);
              b = lerp(p.seaShallow[2], p.seaDeep[2], depthK);
              if (rawH > -1.7) { // foam fringe at the shore
                r = lerp(r, 226, 0.5); g = lerp(g, 232, 0.5); b = lerp(b, 224, 0.5);
              }
              const sparkle = hash2(ci * 2 + timeBucket, cj * 2);
              const glint = sunAlign * (sparkle > 0.72 ? (sparkle - 0.72) * 3.4 : 0) *
                clamp(1 - d / 9000, 0, 1);
              r += glint * 255; g += glint * 196; b += glint * 120;
            } else {
              const o = idx * 3;
              // Cliff shading: faces rising toward the camera catch light.
              const shade = clamp(0.84 + (h - prevH) * 0.005, 0.64, 1.13);
              const w00 = (1 - tx) * (1 - tz), w10 = tx * (1 - tz);
              const w01 = (1 - tx) * tz, w11 = tx * tz;
              r = (colors[o] * w00 + colors[o + 3] * w10 + colors[o + N * 3] * w01 + colors[o + N * 3 + 3] * w11) * tr * shade;
              g = (colors[o + 1] * w00 + colors[o + 4] * w10 + colors[o + N * 3 + 1] * w01 + colors[o + N * 3 + 4] * w11) * tg * shade;
              b = (colors[o + 2] * w00 + colors[o + 5] * w10 + colors[o + N * 3 + 2] * w01 + colors[o + N * 3 + 5] * w11) * tb * shade;
            }
            r = lerp(r, fr, fogMix); g = lerp(g, fg, fogMix); b = lerp(b, fb, fogMix);
            const ri = clamp(r, 0, 255), gi = clamp(g, 0, 255), bi = clamp(b, 0, 255);
            let ptr = (y0 * W + sx) * 4;
            for (let y = y0; y < y1; y++) {
              data[ptr] = ri; data[ptr + 1] = gi; data[ptr + 2] = bi; data[ptr + 3] = 255;
              this.depth[y * W + sx] = d;
              ptr += W * 4;
            }
          }
          hiddenY = Math.max(0, Math.ceil(yTop));
        }
        prevH = h;
        d += dz;
        dz *= 1.038;
      }
    }
    this.terrainCtx.putImageData(img, 0, 0);
  }

  // ---- world objects, painter-sorted far to near -------------------------
  drawObjects(state) {
    const { flight, time } = state;
    const items = [];
    const push = (x, y, z, fn) => {
      const dx = x - this.cam.x, dz = z - this.cam.z;
      const d = dx * this.cam.fx + dz * this.cam.fz;
      if (d > 4 && d < 12000) items.push({ d, fn });
    };
    // Clouds (far ones first via sort).
    for (const cl of this.world.clouds) {
      const dx = cl.x - flight.x, dz = cl.z - flight.z;
      if (dx * dx + dz * dz > 11000 * 11000) continue;
      push(cl.x, cl.y, cl.z, () => this.drawCloud(cl));
    }
    // Boats.
    for (const b of this.world.boats) push(b.x, 0, b.z, () => this.drawBoat(b, time));
    // Pines within range.
    for (const t of this.world.trees) {
      const dx = t.x - flight.x, dz = t.z - flight.z;
      if (dx * dx + dz * dz > 3200 * 3200) continue;
      push(t.x, t.y, t.z, () => this.drawTree(t));
    }
    // Houses.
    for (const hs of this.world.houses) {
      const dx = hs.x - flight.x, dz = hs.z - flight.z;
      if (dx * dx + dz * dz > 5200 * 5200) continue;
      push(hs.x, hs.y, hs.z, () => this.drawHouse(hs));
    }
    for (const tb of this.world.turbines) push(tb.x, tb.y, tb.z, () => this.drawTurbine(tb, time));
    const lh = this.world.lighthouse;
    push(lh.x, lh.y, lh.z, () => this.drawLighthouse(time));
    // Runway complex + rings drawn in depth order with everything else.
    const rw = WORLD.runway;
    push(rw.x, rw.elev, (rw.zNear + rw.zFar) / 2, () => this.drawRunway(flight, time));
    flight.rings.forEach((ring, i) => {
      push(ring.x, ring.y, ring.z, () => this.drawRing(ring, i, flight, time));
    });
    items.sort((a, b) => b.d - a.d);
    for (const item of items) item.fn();
  }

  billboard(x, y, z) {
    const p = this.project(x, y, z);
    if (!p || p.x < -260 || p.x > W + 260 || p.y < -320 || p.y > H + 200) return null;
    if (this.depthAt(p.x, Math.min(H - 1, p.y)) < p.d - 26) return null; // behind terrain
    return p;
  }

  drawCloud(cl) {
    const p = this.project(cl.x, cl.y, cl.z);
    if (!p) return;
    const size = Math.min(640, (cl.s / p.d) * this.cam.focal);
    if (size < 26 || p.d < 430 || p.x < -size || p.x > W + size) return;
    if (this.depthAt(p.x, clamp(p.y, 0, H - 1)) < p.d * 0.92) return; // behind terrain
    const ctx = this.ctx;
    ctx.globalAlpha = clamp(1.05 - p.d / 10500, 0.14, 0.82) * clamp((p.d - 430) / 700, 0, 1);
    ctx.drawImage(this.cloudSprite, p.x - size / 2, p.y - size * 0.21, size, size * 0.42);
    ctx.globalAlpha = 1;
  }

  drawTree(t) {
    const p = this.billboard(t.x, t.y, t.z);
    if (!p) return;
    const hgt = (17 * t.s / p.d) * this.cam.focal;
    if (hgt < 3) return;
    const ctx = this.ctx;
    const wdt = hgt * 0.34;
    const tone = 0.75 + t.tone * 0.5;
    const amb = this.palette.ambient;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(-this.rollCam);
    ctx.fillStyle = `rgb(${(38 * tone * amb) | 0},${(74 * tone * amb) | 0},${(46 * tone * amb) | 0})`;
    for (let tier = 0; tier < 3; tier++) {
      const ty = -hgt * (0.28 + tier * 0.26);
      const tw = wdt * (1 - tier * 0.26);
      ctx.beginPath();
      ctx.moveTo(-tw, ty);
      ctx.lineTo(0, ty - hgt * 0.42);
      ctx.lineTo(tw, ty);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = `rgb(${(74 * amb) | 0},${(52 * amb) | 0},${(36 * amb) | 0})`;
    ctx.fillRect(-hgt * 0.02, -hgt * 0.3, hgt * 0.04, hgt * 0.3);
    ctx.restore();
  }

  drawHouse(hs) {
    const p = this.billboard(hs.x, hs.y, hs.z);
    if (!p) return;
    const wdt = (12.5 * hs.s / p.d) * this.cam.focal;
    if (wdt < 2.5) return;
    const hgt = wdt * 0.62;
    const ctx = this.ctx, amb = this.palette.ambient;
    const walls = [[232, 220, 196], [214, 186, 158], [196, 168, 150], [226, 206, 178]][(hs.wall * 4) | 0];
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(-this.rollCam);
    ctx.fillStyle = `rgb(${(walls[0] * amb) | 0},${(walls[1] * amb) | 0},${(walls[2] * amb) | 0})`;
    ctx.fillRect(-wdt / 2, -hgt, wdt, hgt);
    ctx.fillStyle = `rgb(${(150 * amb) | 0},${(74 * amb) | 0},${(58 * amb) | 0})`;
    ctx.beginPath();
    ctx.moveTo(-wdt * 0.58, -hgt);
    ctx.lineTo(0, -hgt - wdt * 0.34);
    ctx.lineTo(wdt * 0.58, -hgt);
    ctx.closePath();
    ctx.fill();
    if (hs.lit && wdt > 7) {
      const glow = this.palette.townLight;
      ctx.fillStyle = `rgba(255,196,110,${0.55 + glow * 0.45})`;
      const ww = Math.max(1.4, wdt * 0.13);
      ctx.fillRect(-wdt * 0.3, -hgt * 0.68, ww, ww * 1.25);
      ctx.fillRect(wdt * 0.16, -hgt * 0.68, ww, ww * 1.25);
      if (glow > 0.6) {
        ctx.fillStyle = `rgba(255,180,90,${(glow - 0.55) * 0.5})`;
        ctx.beginPath();
        ctx.arc(0, -hgt * 0.5, wdt * 0.55, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  drawBoat(b, time) {
    const p = this.billboard(b.x, 0, b.z);
    if (!p) return;
    const len = (26 / p.d) * this.cam.focal;
    if (len < 4) return;
    const ctx = this.ctx, amb = this.palette.ambient;
    const rel = wrapAngle(b.heading - this.cam.heading);
    ctx.save();
    ctx.translate(p.x, p.y + Math.sin(time * 1.3 + b.tone * 9) * len * 0.02);
    ctx.rotate(-this.rollCam);
    ctx.scale(Math.cos(rel) >= 0 ? 1 : -1, 1);
    const squash = 0.35 + Math.abs(Math.sin(rel)) * 0.65;
    // Wake.
    ctx.strokeStyle = 'rgba(235,245,248,0.4)';
    ctx.lineWidth = Math.max(1, len * 0.03);
    ctx.beginPath();
    ctx.moveTo(-len * 0.5 * squash, 0);
    ctx.lineTo(-len * 1.7 * squash, len * 0.16);
    ctx.moveTo(-len * 0.5 * squash, 0);
    ctx.lineTo(-len * 1.7 * squash, -len * 0.16);
    ctx.stroke();
    ctx.fillStyle = `rgb(${(168 * amb) | 0},${(72 * amb) | 0},${(56 * amb) | 0})`;
    ctx.beginPath();
    ctx.moveTo(-len * 0.5 * squash, 0);
    ctx.lineTo(len * 0.55 * squash, -len * 0.05);
    ctx.lineTo(len * 0.38 * squash, -len * 0.17);
    ctx.lineTo(-len * 0.42 * squash, -len * 0.17);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = `rgb(${(238 * amb) | 0},${(232 * amb) | 0},${(218 * amb) | 0})`;
    ctx.fillRect(-len * 0.16 * squash, -len * 0.34, len * 0.34 * squash, len * 0.18);
    ctx.restore();
  }

  drawTurbine(tb, time) {
    const p = this.billboard(tb.x, tb.y, tb.z);
    if (!p) return;
    const hgt = (74 / p.d) * this.cam.focal;
    if (hgt < 6) return;
    const ctx = this.ctx, amb = this.palette.ambient;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(-this.rollCam);
    ctx.strokeStyle = `rgba(${(232 * amb) | 0},${(236 * amb) | 0},${(240 * amb) | 0},0.95)`;
    ctx.lineWidth = Math.max(1.2, hgt * 0.028);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -hgt); ctx.stroke();
    const ang = time * 1.15 + tb.phase;
    ctx.lineWidth = Math.max(1, hgt * 0.02);
    for (let k = 0; k < 3; k++) {
      const a = ang + k * TAU / 3;
      ctx.beginPath();
      ctx.moveTo(0, -hgt);
      ctx.lineTo(Math.sin(a) * hgt * 0.42, -hgt - Math.cos(a) * hgt * 0.42);
      ctx.stroke();
    }
    if (this.palette.townLight > 0.5 && (time * 0.7 + tb.phase) % 1.6 < 0.14) {
      ctx.fillStyle = 'rgba(255,70,60,0.95)';
      ctx.beginPath(); ctx.arc(0, -hgt, Math.max(1.6, hgt * 0.035), 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  drawLighthouse(time) {
    const lh = this.world.lighthouse;
    const p = this.billboard(lh.x, lh.y, lh.z);
    if (!p) return;
    const hgt = (42 / p.d) * this.cam.focal;
    if (hgt < 5) return;
    const ctx = this.ctx, amb = this.palette.ambient;
    const lampY = p.y - hgt;
    // Rotating beams.
    const beamA = time * 0.55;
    const beamLen = hgt * 7.5;
    for (const dir of [0, Math.PI]) {
      const a = beamA + dir;
      const ex = p.x + Math.cos(a) * beamLen;
      const ey = lampY + Math.sin(a) * beamLen * 0.16;
      const grad = ctx.createLinearGradient(p.x, lampY, ex, ey);
      const strength = 0.16 + this.palette.townLight * 0.3;
      grad.addColorStop(0, `rgba(255,240,190,${strength})`);
      grad.addColorStop(1, 'rgba(255,240,190,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(p.x, lampY);
      ctx.lineTo(ex, ey - hgt * 0.5);
      ctx.lineTo(ex, ey + hgt * 0.5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(-this.rollCam);
    const wdt = hgt * 0.2;
    for (let band = 0; band < 4; band++) {
      const y0 = -hgt * (band / 4), y1 = -hgt * ((band + 1) / 4);
      const w0 = wdt * (1 - band * 0.09), w1 = wdt * (1 - (band + 1) * 0.09);
      ctx.fillStyle = band % 2
        ? `rgb(${(196 * amb) | 0},${(62 * amb) | 0},${(52 * amb) | 0})`
        : `rgb(${(240 * amb) | 0},${(236 * amb) | 0},${(226 * amb) | 0})`;
      ctx.beginPath();
      ctx.moveTo(-w0 / 2, y0); ctx.lineTo(w0 / 2, y0);
      ctx.lineTo(w1 / 2, y1); ctx.lineTo(-w1 / 2, y1);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#2c2f38';
    ctx.fillRect(-wdt * 0.34, -hgt - hgt * 0.1, wdt * 0.68, hgt * 0.12);
    ctx.fillStyle = 'rgba(255,244,196,0.98)';
    ctx.beginPath(); ctx.arc(0, -hgt - hgt * 0.04, Math.max(1.8, hgt * 0.05), 0, TAU); ctx.fill();
    ctx.restore();
  }

  drawRunway(flight, time) {
    const ctx = this.ctx, rw = WORLD.runway, amb = this.palette.ambient;
    const corner = (dx, z) => this.project(rw.x + dx, rw.elev, z);
    const nearL = corner(-rw.halfWidth, rw.zNear), nearR = corner(rw.halfWidth, rw.zNear);
    const farL = corner(-rw.halfWidth, rw.zFar), farR = corner(rw.halfWidth, rw.zFar);
    if (!nearL || !farL) return;
    const poly = (pts, fill) => {
      if (pts.some((pt) => !pt)) return;
      ctx.beginPath();
      pts.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };
    // Apron + strip.
    poly([corner(-rw.halfWidth - 26, rw.zNear + 30), corner(rw.halfWidth + 26, rw.zNear + 30),
      corner(rw.halfWidth + 26, rw.zFar - 30), corner(-rw.halfWidth - 26, rw.zFar - 30)],
      `rgb(${(96 * amb) | 0},${(104 * amb) | 0},${(84 * amb) | 0})`);
    poly([nearL, nearR, farR, farL], `rgb(${(58 * amb) | 0},${(60 * amb) | 0},${(68 * amb) | 0})`);
    // Edge lines + threshold piano keys + centreline dashes.
    ctx.strokeStyle = `rgba(240,238,228,${0.55 + amb * 0.4})`;
    for (const dx of [-rw.halfWidth + 3, rw.halfWidth - 3]) {
      const a = corner(dx, rw.zNear - 6), b = corner(dx, rw.zFar + 6);
      if (a && b) {
        ctx.lineWidth = clamp(220 / a.d, 0.7, 4);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
    ctx.fillStyle = `rgba(242,240,230,${0.6 + amb * 0.4})`;
    for (let k = 0; k < 6; k++) {
      const dx = -rw.halfWidth + 8 + k * ((rw.halfWidth * 2 - 16) / 5);
      const a = corner(dx - 2.4, rw.zNear - 46), b = corner(dx + 2.4, rw.zNear - 46);
      const c2 = corner(dx + 2.4, rw.zNear - 6), d2 = corner(dx - 2.4, rw.zNear - 6);
      if (a && b && c2 && d2) poly([a, b, c2, d2], ctx.fillStyle);
    }
    for (let z = rw.zNear - 110; z > rw.zFar + 60; z -= 120) {
      const a = corner(-1.8, z), b = corner(1.8, z), c2 = corner(1.8, z - 58), d2 = corner(-1.8, z - 58);
      if (a && b && c2 && d2) poly([a, b, c2, d2], ctx.fillStyle);
    }
    // Touchdown zone bars.
    for (const dz of [300, 380]) {
      for (const dx of [-16, 16]) {
        const a = corner(dx - 3, rw.zNear - dz), b = corner(dx + 3, rw.zNear - dz);
        const c2 = corner(dx + 3, rw.zNear - dz - 42), d2 = corner(dx - 3, rw.zNear - dz - 42);
        if (a && b && c2 && d2) poly([a, b, c2, d2], ctx.fillStyle);
      }
    }
    // Edge lights + approach rabbit over the sea.
    const lightK = 0.35 + this.palette.townLight * 0.85;
    for (let z = rw.zNear + 40; z >= rw.zFar - 40; z -= 125) {
      for (const dx of [-rw.halfWidth - 5, rw.halfWidth + 5]) {
        const p = this.project(rw.x + dx, rw.elev + 1, z);
        if (!p) continue;
        const r = clamp(900 / p.d, 1.1, 5);
        ctx.fillStyle = `rgba(255,214,140,${lightK})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
        ctx.fillStyle = `rgba(255,190,100,${lightK * 0.28})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.6, 0, TAU); ctx.fill();
      }
    }
    for (let k = 0; k < 9; k++) {
      const z = rw.zNear + 130 + k * 105;
      const p = this.project(rw.x, 2.5, z);
      if (!p) continue;
      const seq = ((time * 1.6 + k / 9) % 1) < 0.13 ? 1 : 0.24; // the rabbit runs to the threshold
      const r = clamp(1100 / p.d, 1.2, 6) * (0.7 + seq * 0.7);
      ctx.fillStyle = `rgba(255,246,220,${lightK * seq + 0.12})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
    }
    // PAPI: four lamps left of the touchdown zone, red/white by glidepath.
    const papiZ = rw.zNear - 330;
    const distToPapi = Math.max(1, flight.z - papiZ);
    const glide = Math.atan2(flight.y - rw.elev, distToPapi) * 180 / Math.PI;
    const whites = glide > 3.6 ? 4 : glide > 3.1 ? 3 : glide > 2.6 ? 2 : glide > 2.1 ? 1 : 0;
    for (let k = 0; k < 4; k++) {
      const p = this.project(rw.x - rw.halfWidth - 16 - k * 7, rw.elev + 1.2, papiZ);
      if (!p) continue;
      const r = clamp(1300 / p.d, 1.4, 6.5);
      ctx.fillStyle = k < whites ? 'rgba(255,250,238,0.98)' : 'rgba(255,64,52,0.98)';
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
    }
    // Tower + hangars east of the strip.
    this.drawAirfieldBuildings(time);
  }

  drawAirfieldBuildings(time) {
    const ctx = this.ctx, amb = this.palette.ambient, rw = WORLD.runway;
    const tower = this.billboard(rw.x + 240, rw.elev, rw.zNear - 620);
    if (tower) {
      const hgt = (34 / tower.d) * this.cam.focal;
      const wdt = hgt * 0.34;
      ctx.save(); ctx.translate(tower.x, tower.y); ctx.rotate(-this.rollCam);
      ctx.fillStyle = `rgb(${(206 * amb) | 0},${(198 * amb) | 0},${(182 * amb) | 0})`;
      ctx.fillRect(-wdt / 2, -hgt, wdt, hgt);
      ctx.fillStyle = `rgba(140,220,235,${0.35 + this.palette.townLight * 0.6})`;
      ctx.fillRect(-wdt * 0.62, -hgt - hgt * 0.16, wdt * 1.24, hgt * 0.17);
      ctx.fillStyle = `rgb(${(70 * amb) | 0},${(66 * amb) | 0},${(72 * amb) | 0})`;
      ctx.fillRect(-wdt * 0.7, -hgt - hgt * 0.22, wdt * 1.4, hgt * 0.07);
      if ((time * 0.8) % 2 < 1) {
        ctx.fillStyle = 'rgba(120,255,170,0.95)';
        ctx.beginPath(); ctx.arc(0, -hgt - hgt * 0.26, Math.max(1.5, hgt * 0.03), 0, TAU); ctx.fill();
      }
      ctx.restore();
    }
    for (const [dx, dz, s] of [[330, -260, 1], [345, -470, 0.8]]) {
      const p = this.billboard(rw.x + dx, rw.elev, rw.zNear + dz);
      if (!p) continue;
      const wdt = (64 * s / p.d) * this.cam.focal;
      const hgt = wdt * 0.3;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(-this.rollCam);
      ctx.fillStyle = `rgb(${(116 * amb) | 0},${(128 * amb) | 0},${(132 * amb) | 0})`;
      ctx.beginPath();
      ctx.moveTo(-wdt / 2, 0); ctx.lineTo(-wdt / 2, -hgt * 0.55);
      ctx.quadraticCurveTo(0, -hgt * 1.25, wdt / 2, -hgt * 0.55);
      ctx.lineTo(wdt / 2, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = `rgba(255,205,130,${0.25 + this.palette.townLight * 0.65})`;
      ctx.fillRect(-wdt * 0.32, -hgt * 0.62, wdt * 0.64, hgt * 0.62);
      ctx.restore();
    }
  }

  drawRing(ring, index, flight, time) {
    const ctx = this.ctx;
    const isTarget = index === flight.ringIndex;
    const done = ring.hit;
    const center = this.project(ring.x, ring.y, ring.z);
    if (!center) return;
    // Ellipse axes from projected points on the ring circle.
    const rx = -ring.nz, rz = ring.nx; // ring-plane right vector
    const right = this.project(ring.x + rx * PLANE.ringRadius, ring.y, ring.z + rz * PLANE.ringRadius);
    const top = this.project(ring.x, ring.y + PLANE.ringRadius, ring.z);
    if (!right || !top) return;
    const ax = right.x - center.x, ay = right.y - center.y;
    const bx = top.x - center.x, by = top.y - center.y;
    const radiusX = Math.max(2, Math.hypot(ax, ay));
    const radiusY = Math.max(2, Math.hypot(bx, by));
    const rotation = Math.atan2(ay, ax);
    if (radiusX < 3) return;
    const fade = clamp(1.25 - center.d / 9000, 0.12, 1);
    // Beacon pillar for the target ring: a shaft of light to the ground.
    if (isTarget) {
      const groundY = Math.max(0, this.world.heightAt(ring.x, ring.z));
      const base = this.project(ring.x, groundY, ring.z);
      if (base) {
        const grad = ctx.createLinearGradient(center.x, center.y, base.x, base.y);
        grad.addColorStop(0, `rgba(255,190,92,${0.34 * fade})`);
        grad.addColorStop(1, 'rgba(255,190,92,0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = Math.max(2, radiusX * 0.16);
        ctx.beginPath(); ctx.moveTo(center.x, center.y); ctx.lineTo(base.x, base.y); ctx.stroke();
      }
    }
    const pulse = 1 + Math.sin(time * 3.2 + index) * 0.02 + ring.pulse * 0.22;
    ctx.save();
    ctx.translate(center.x, center.y);
    ctx.rotate(rotation);
    ctx.scale(1, radiusY / radiusX);
    const R = radiusX * pulse;
    const band = Math.max(2.6, R * 0.095);
    if (done) {
      ctx.strokeStyle = `rgba(110,230,160,${0.26 * fade})`;
      ctx.lineWidth = band;
      ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.stroke();
    } else if (isTarget) {
      // Layered glow + bright band + rotating chase dashes.
      ctx.strokeStyle = `rgba(255,150,60,${0.3 * fade})`;
      ctx.lineWidth = band * 3.4;
      ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.stroke();
      ctx.strokeStyle = `rgba(255,176,72,${0.95 * fade})`;
      ctx.lineWidth = band;
      ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.stroke();
      ctx.strokeStyle = `rgba(255,246,220,${0.95 * fade})`;
      ctx.lineWidth = band * 0.52;
      ctx.setLineDash([R * 0.34, R * 0.34]);
      ctx.lineDashOffset = -time * R * 1.5;
      ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(255,200,110,${0.07 * fade})`;
      ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
    } else {
      ctx.strokeStyle = `rgba(140,220,235,${0.5 * fade})`;
      ctx.lineWidth = Math.max(1.4, band * 0.7);
      ctx.setLineDash([R * 0.22, R * 0.16]);
      ctx.lineDashOffset = time * R * 0.4;
      ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
    // Number flag on the target ring.
    if (isTarget && center.d < 5200) {
      ctx.save();
      ctx.font = `700 ${clamp(radiusX * 0.3, 11, 30)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(20,16,30,0.55)';
      const label = `${index + 1}`;
      const ly = center.y - radiusY - 12;
      const tw = ctx.measureText(label).width + 16;
      ctx.beginPath();
      ctx.roundRect(center.x - tw / 2, ly - clamp(radiusX * 0.3, 11, 30) * 0.72, tw, clamp(radiusX * 0.3, 11, 30) * 1.25, 7);
      ctx.fill();
      ctx.fillStyle = '#ffd9a0';
      ctx.fillText(label, center.x, ly + clamp(radiusX * 0.3, 11, 30) * 0.34);
      ctx.restore();
    }
  }

  drawParticles(particles) {
    const ctx = this.ctx;
    for (const pt of particles) {
      const p = this.project(pt.x, pt.y, pt.z);
      if (!p || p.d < 17) continue;
      const lifeK = pt.life / pt.maxLife;
      const size = clamp((pt.size / p.d) * this.cam.focal, 0.6, 30) * (pt.grow ? (1.6 - lifeK) : 1);
      ctx.globalAlpha = clamp(lifeK, 0, 1) * pt.alpha;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, size, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ---- the aircraft -------------------------------------------------------
  drawAircraft(flight, time, shake = 0) {
    const ctx = this.ctx;
    // Ground shadow: a soft blob that sharpens as you descend.
    const groundY = Math.max(0, this.world.heightAt(flight.x, flight.z));
    const agl = flight.y - groundY;
    if (agl < 420) {
      const sp = this.project(flight.x + agl * 0.22, groundY + 0.5, flight.z + agl * 0.1);
      if (sp) {
        const sr = clamp((15 / sp.d) * this.cam.focal, 4, 130);
        ctx.save();
        ctx.translate(sp.x, sp.y);
        ctx.rotate(-this.rollCam);
        ctx.scale(1, 0.36);
        ctx.fillStyle = `rgba(12,14,26,${clamp(0.42 - agl / 1100, 0.05, 0.4)})`;
        ctx.beginPath(); ctx.arc(0, 0, sr, 0, TAU); ctx.fill();
        ctx.restore();
      }
    }

    const amb = 0.72 + this.palette.ambient * 0.38;
    const cx = W / 2 + (flight.slip || 0) * 60 + (shake ? (Math.random() - 0.5) * shake : 0);
    const cy = H * 0.565 - flight.pitch * 120 + (shake ? (Math.random() - 0.5) * shake : 0);
    const scale = 1 + clamp((flight.speed - 60) / 300, -0.05, 0.1);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(flight.roll - this.rollCam + flight.roll * 0.22);
    ctx.scale(scale, scale * (1 - Math.abs(flight.pitch) * 0.14));

    const cream = `rgb(${(244 * amb) | 0},${(236 * amb) | 0},${(218 * amb) | 0})`;
    const creamShade = `rgb(${(206 * amb) | 0},${(196 * amb) | 0},${(178 * amb) | 0})`;
    const ember = `rgb(${(232 * amb) | 0},${(106 * amb) | 0},${(52 * amb) | 0})`;
    const teal = `rgb(${(38 * amb) | 0},${(122 * amb) | 0},${(128 * amb) | 0})`;
    const dark = `rgb(${(44 * amb) | 0},${(46 * amb) | 0},${(56 * amb) | 0})`;

    // Tailplane (nearest the camera).
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 6, 66);
      ctx.lineTo(side * 72, 84);
      ctx.lineTo(side * 74, 96);
      ctx.lineTo(side * 8, 88);
      ctx.closePath();
      ctx.fillStyle = creamShade;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(side * 52, 79);
      ctx.lineTo(side * 72, 84);
      ctx.lineTo(side * 74, 96);
      ctx.lineTo(side * 54, 91);
      ctx.closePath();
      ctx.fillStyle = ember;
      ctx.fill();
    }
    // Wings with dihedral, ailerons and livery bands.
    for (const side of [-1, 1]) {
      const tipY = 14 - Math.abs(flight.roll) * 4;
      ctx.beginPath();
      ctx.moveTo(side * 14, -26);
      ctx.quadraticCurveTo(side * 110, -16, side * 188, tipY - 12);
      ctx.lineTo(side * 192, tipY + 4);
      ctx.quadraticCurveTo(side * 110, 22, side * 16, 26);
      ctx.closePath();
      const wg = ctx.createLinearGradient(0, -26, 0, 28);
      wg.addColorStop(0, cream);
      wg.addColorStop(1, creamShade);
      ctx.fillStyle = wg;
      ctx.fill();
      ctx.strokeStyle = 'rgba(60,54,48,0.35)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      // Ember tip band + teal cheatline.
      ctx.save();
      ctx.clip();
      ctx.fillStyle = ember;
      ctx.fillRect(side > 0 ? 152 : -196, -34, 44, 76);
      ctx.fillStyle = teal;
      ctx.fillRect(side > 0 ? 140 : -152, -34, 9, 76);
      // Aileron hinge + deflection shading.
      const deflect = clamp(flight.rollInput || 0, -1, 1) * side;
      ctx.fillStyle = `rgba(70,60,52,${0.16 + Math.max(0, deflect) * 0.22})`;
      ctx.beginPath();
      ctx.moveTo(side * 96, 12 + deflect * 5);
      ctx.lineTo(side * 186, tipY + 1 + deflect * 7);
      ctx.lineTo(side * 188, tipY + 5);
      ctx.lineTo(side * 98, 20);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      // Nav light.
      const navColor = side < 0 ? '255,64,52' : '64,255,140';
      const navGlow = ctx.createRadialGradient(side * 190, tipY - 4, 0, side * 190, tipY - 4, 26);
      navGlow.addColorStop(0, `rgba(${navColor},0.85)`);
      navGlow.addColorStop(1, `rgba(${navColor},0)`);
      ctx.fillStyle = navGlow;
      ctx.fillRect(side * 190 - 26, tipY - 30, 52, 52);
      ctx.fillStyle = `rgb(${navColor})`;
      ctx.beginPath(); ctx.arc(side * 190, tipY - 4, 3.2, 0, TAU); ctx.fill();
    }
    // Registration on the right wing.
    ctx.save();
    ctx.translate(96, 6);
    ctx.rotate(0.045);
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(52,64,72,0.75)';
    ctx.fillText('DK-07', 0, 0);
    ctx.restore();

    // Gear legs + wheels when down.
    if (flight.gear) {
      ctx.strokeStyle = dark;
      ctx.lineWidth = 5;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * 44, 22);
        ctx.lineTo(side * 56, 52);
        ctx.stroke();
        ctx.fillStyle = '#1d1f26';
        ctx.beginPath();
        ctx.ellipse(side * 57, 58, 7, 11, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#c9ccd4';
        ctx.beginPath();
        ctx.ellipse(side * 57, 58, 3, 5, 0, 0, TAU);
        ctx.fill();
      }
      ctx.beginPath(); ctx.moveTo(0, -52); ctx.lineTo(0, -34); ctx.stroke();
      ctx.fillStyle = '#1d1f26';
      ctx.beginPath(); ctx.ellipse(0, -30, 5, 8, 0, 0, TAU); ctx.fill();
      // Landing light glow.
      const lg = ctx.createRadialGradient(0, -60, 0, 0, -60, 90);
      lg.addColorStop(0, 'rgba(255,244,200,0.5)');
      lg.addColorStop(1, 'rgba(255,244,200,0)');
      ctx.fillStyle = lg;
      ctx.fillRect(-90, -150, 180, 180);
    }

    // Fuselage: teardrop from spinner to tail.
    ctx.beginPath();
    ctx.moveTo(0, -98);
    ctx.bezierCurveTo(20, -92, 27, -58, 26, -18);
    ctx.bezierCurveTo(25, 22, 16, 58, 7, 84);
    ctx.lineTo(-7, 84);
    ctx.bezierCurveTo(-16, 58, -25, 22, -26, -18);
    ctx.bezierCurveTo(-27, -58, -20, -92, 0, -98);
    ctx.closePath();
    const fg = ctx.createLinearGradient(-27, 0, 27, 0);
    fg.addColorStop(0, creamShade);
    fg.addColorStop(0.42, cream);
    fg.addColorStop(0.58, cream);
    fg.addColorStop(1, creamShade);
    ctx.fillStyle = fg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(60,54,48,0.3)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // Ember spine stripe.
    ctx.beginPath();
    ctx.moveTo(0, -96);
    ctx.bezierCurveTo(7, -60, 8, -10, 4, 80);
    ctx.lineTo(-4, 80);
    ctx.bezierCurveTo(-8, -10, -7, -60, 0, -96);
    ctx.closePath();
    ctx.fillStyle = ember;
    ctx.globalAlpha = 0.9;
    ctx.fill();
    ctx.globalAlpha = 1;
    // Cowling intakes + exhausts.
    for (const side of [-1, 1]) {
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.ellipse(side * 15, -80, 6, 9, side * 0.2, 0, TAU);
      ctx.fill();
      const flicker = 0.35 + Math.random() * 0.4 * flight.throttle;
      ctx.fillStyle = `rgba(255,150,70,${flicker})`;
      ctx.beginPath();
      ctx.ellipse(side * 24, -62, 3.4, 6, side * 0.3, 0, TAU);
      ctx.fill();
    }
    // Canopy glass + pilot.
    ctx.beginPath();
    ctx.ellipse(0, -26, 17, 34, 0, 0, TAU);
    const cg = ctx.createLinearGradient(-17, -58, 17, 6);
    cg.addColorStop(0, 'rgba(190,235,245,0.95)');
    cg.addColorStop(0.35, 'rgba(74,140,165,0.95)');
    cg.addColorStop(1, 'rgba(26,52,76,0.97)');
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(40,44,54,0.8)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = 'rgba(24,28,38,0.9)';
    ctx.beginPath(); ctx.arc(0, -30, 8.5, 0, TAU); ctx.fill(); // helmet
    ctx.fillStyle = ember;
    ctx.beginPath(); ctx.arc(0, -33, 8.5, Math.PI, TAU); ctx.fill(); // helmet stripe
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-11, -52);
    ctx.quadraticCurveTo(-14, -28, -9, -8);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(40,44,54,0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-17, -26); ctx.lineTo(17, -26); ctx.stroke();
    // Antenna wire to the fin.
    ctx.strokeStyle = 'rgba(30,30,38,0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, -2); ctx.lineTo(0, 58); ctx.stroke();

    // Vertical fin (blade above the spine, rudder deflects with yaw).
    const rudder = clamp(flight.yawInput || 0, -1, 1) * 7;
    ctx.beginPath();
    ctx.moveTo(-2.5, 34);
    ctx.quadraticCurveTo(-3, 62, -2 + rudder * 0.4, 86);
    ctx.lineTo(5 + rudder, 88);
    ctx.quadraticCurveTo(7, 60, 4, 40);
    ctx.quadraticCurveTo(1, 32, -2.5, 34);
    ctx.closePath();
    ctx.fillStyle = ember;
    ctx.fill();
    ctx.strokeStyle = 'rgba(60,40,32,0.4)';
    ctx.stroke();
    // Tail strobe: double flash.
    const strobePhase = (time % 1.4);
    if (strobePhase < 0.05 || (strobePhase > 0.14 && strobePhase < 0.19)) {
      const sg = ctx.createRadialGradient(2, 88, 0, 2, 88, 34);
      sg.addColorStop(0, 'rgba(255,255,255,0.95)');
      sg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sg;
      ctx.fillRect(-32, 54, 68, 68);
    }
    // Anti-collision beacon on the spine.
    if ((time % 1.1) < 0.55) {
      ctx.fillStyle = 'rgba(255,60,48,0.9)';
      ctx.beginPath(); ctx.arc(0, 18, 3, 0, TAU); ctx.fill();
    }

    // Propeller: blurred disc + blades + spinner.
    const propSpeed = 6 + flight.throttle * 46 + flight.speed * 0.12;
    ctx.save();
    ctx.translate(0, -99);
    ctx.scale(1, 0.24);
    ctx.fillStyle = 'rgba(28,30,40,0.13)';
    ctx.beginPath(); ctx.arc(0, 0, 66, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(28,30,40,0.3)';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(0, 0, 64, 0, TAU); ctx.stroke();
    for (let k = 0; k < 3; k++) {
      const a = time * propSpeed + k * TAU / 3;
      ctx.save();
      ctx.rotate(a);
      ctx.fillStyle = 'rgba(34,36,46,0.5)';
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(62, -3.4);
      ctx.lineTo(64, 3.4);
      ctx.lineTo(0, 7);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(250,205,70,0.85)';
      ctx.fillRect(54, -3.4, 10, 6.8);
      ctx.restore();
    }
    ctx.restore();
    ctx.beginPath();
    ctx.ellipse(0, -99, 9, 13, 0, 0, TAU);
    const sg2 = ctx.createLinearGradient(-9, 0, 9, 0);
    sg2.addColorStop(0, ember);
    sg2.addColorStop(0.5, '#ffb27a');
    sg2.addColorStop(1, ember);
    ctx.fillStyle = sg2;
    ctx.fill();

    ctx.restore();
  }

  drawCockpit(flight, time) {
    const ctx = this.ctx;
    // Nose cowling + prop arc.
    ctx.save();
    ctx.translate(W / 2, H);
    ctx.rotate(flight.roll * 0.06);
    const ng = ctx.createLinearGradient(0, -210, 0, 0);
    ng.addColorStop(0, '#e8dfca');
    ng.addColorStop(1, '#8d8474');
    ctx.fillStyle = ng;
    ctx.beginPath();
    ctx.moveTo(-150, 0);
    ctx.quadraticCurveTo(-120, -150, -46, -196);
    ctx.lineTo(46, -196);
    ctx.quadraticCurveTo(120, -150, 150, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#d96a34';
    ctx.fillRect(-13, -200, 26, 200);
    ctx.restore();
    // Prop blur.
    ctx.save();
    ctx.translate(W / 2, H - 196);
    ctx.fillStyle = 'rgba(26,28,38,0.1)';
    ctx.beginPath(); ctx.arc(0, 0, 190, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(26,28,38,0.24)';
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(0, 0, 186, 0, TAU); ctx.stroke();
    ctx.restore();
    // Canopy frame.
    ctx.strokeStyle = 'rgba(24,26,34,0.92)';
    ctx.lineWidth = 26;
    ctx.beginPath();
    ctx.moveTo(-30, H + 20);
    ctx.quadraticCurveTo(60, H * 0.3, W * 0.3, -30);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(W + 30, H + 20);
    ctx.quadraticCurveTo(W - 60, H * 0.3, W * 0.7, -30);
    ctx.stroke();
    ctx.lineWidth = 20;
    ctx.beginPath();
    ctx.moveTo(W * 0.3, -16);
    ctx.quadraticCurveTo(W / 2, 44, W * 0.7, -16);
    ctx.stroke();
    // Rear-view mirror.
    ctx.fillStyle = '#20222c';
    ctx.beginPath(); ctx.roundRect(W / 2 - 62, 52, 124, 40, 9); ctx.fill();
    const mg = ctx.createLinearGradient(0, 56, 0, 88);
    mg.addColorStop(0, this.palette.skyLow);
    mg.addColorStop(1, this.palette.horizon);
    ctx.fillStyle = mg;
    ctx.beginPath(); ctx.roundRect(W / 2 - 56, 57, 112, 30, 6); ctx.fill();
    ctx.fillStyle = 'rgba(40,44,56,0.9)';
    ctx.beginPath();
    ctx.moveTo(W / 2 - 9, 87); ctx.lineTo(W / 2, 64); ctx.lineTo(W / 2 + 9, 87);
    ctx.closePath(); ctx.fill();
  }
}

function makeCloudSprite(palette) {
  const cv = document.createElement('canvas');
  cv.width = 340; cv.height = 170;
  const ctx = cv.getContext('2d');
  const puffs = [
    [170, 96, 92], [104, 108, 62], [238, 106, 68], [140, 78, 58],
    [206, 74, 64], [72, 120, 42], [276, 120, 46], [170, 118, 78],
  ];
  for (const [x, y, r] of puffs) {
    const g = ctx.createRadialGradient(x, y - r * 0.32, r * 0.1, x, y, r);
    g.addColorStop(0, palette.cloud + '0.88)');
    g.addColorStop(0.55, palette.cloud + '0.5)');
    g.addColorStop(1, palette.cloud + '0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }
  // Shaded bellies.
  ctx.globalCompositeOperation = 'source-atop';
  const shade = ctx.createLinearGradient(0, 60, 0, 170);
  shade.addColorStop(0, palette.cloudShade + '0)');
  shade.addColorStop(1, palette.cloudShade + '0.55)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 340, 170);
  return cv;
}
