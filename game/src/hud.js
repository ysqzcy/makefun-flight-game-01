// Instrument HUD: heading tape, attitude ball, airspeed / altimeter /
// vertical-speed dials, throttle and fuel, gear lights, a moving-map,
// target bracket and warnings. Drawn over the 3D view in glass panels.
import { W, H } from './render.js';
import { WORLD } from './config.js';
import { clamp, wrapAngle, TAU } from './random.js';

const KT = 1.94384;   // m/s -> knots
const FT = 3.28084;   // m -> feet
const PANEL_Y = H - 122;

function panel(ctx, x, y, w, h, r = 14) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = 'rgba(13,18,30,0.62)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(180,220,240,0.28)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
}

function label(ctx, text, x, y, size = 11, color = 'rgba(190,220,238,0.85)', align = 'center', weight = 600) {
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

export class Hud {
  constructor(world) {
    this.world = world;
  }

  draw(state, renderer) {
    const { flight, time, popups, mission } = state;
    const ctx = renderer.ctx;
    this.drawHeadingTape(ctx, flight);
    this.drawObjective(ctx, flight, mission, time);
    this.drawScore(ctx, flight, time);
    this.drawTargetMarker(ctx, flight, renderer, time);
    this.drawFlightPathMarker(ctx, flight, renderer);
    this.drawPanel(ctx, flight, time);
    this.drawWarnings(ctx, flight, time);
    this.drawPopups(ctx, popups);
  }

  bearingTo(flight, x, z) {
    return Math.atan2(x - flight.x, -(z - flight.z));
  }

  drawHeadingTape(ctx, flight) {
    const w = 470, x0 = W / 2 - w / 2, y0 = 14, h = 46;
    panel(ctx, x0, y0, w, h, 12);
    const hdgDeg = ((flight.heading * 180 / Math.PI) % 360 + 360) % 360;
    const pxPerDeg = w / 110;
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x0 + 4, y0 + 4, w - 8, h - 8, 9); ctx.clip();
    for (let d = -60; d <= 60; d += 5) {
      const deg = Math.round((hdgDeg + d) / 5) * 5;
      const off = wrapAngle((deg - hdgDeg) * Math.PI / 180) * 180 / Math.PI;
      const x = W / 2 + off * pxPerDeg;
      const norm = ((deg % 360) + 360) % 360;
      const major = norm % 30 === 0;
      ctx.strokeStyle = 'rgba(220,238,250,0.85)';
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(x, y0 + h - 8);
      ctx.lineTo(x, y0 + h - (major ? 20 : 14));
      ctx.stroke();
      if (major) {
        const names = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
        label(ctx, names[norm] ?? String(norm / 10).padStart(2, '0'), x, y0 + 19, norm % 90 === 0 ? 16 : 12,
          norm % 90 === 0 ? '#ffd9a0' : 'rgba(220,238,250,0.9)', 'center', 700);
      }
    }
    // Target bug.
    const target = flight.target ?? { x: WORLD.runway.x, z: WORLD.runway.zNear };
    const bugOff = wrapAngle(this.bearingTo(flight, target.x, target.z) - flight.heading) * 180 / Math.PI;
    if (Math.abs(bugOff) < 56) {
      const bx = W / 2 + bugOff * pxPerDeg;
      ctx.fillStyle = '#ffb054';
      ctx.beginPath();
      ctx.moveTo(bx, y0 + h - 4);
      ctx.lineTo(bx - 7, y0 + h - 15);
      ctx.lineTo(bx + 7, y0 + h - 15);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // Centre caret + digital heading.
    ctx.fillStyle = '#ffd9a0';
    ctx.beginPath();
    ctx.moveTo(W / 2, y0 + h + 2);
    ctx.lineTo(W / 2 - 8, y0 + h - 9);
    ctx.lineTo(W / 2 + 8, y0 + h - 9);
    ctx.closePath();
    ctx.fill();
    panel(ctx, W / 2 - 52, y0 + h + 6, 104, 30, 9);
    label(ctx, `HDG ${String(Math.round(hdgDeg)).padStart(3, '0')}°`, W / 2, y0 + h + 27, 16, '#ffe9c4', 'center', 750);
  }

  drawObjective(ctx, flight, mission, time) {
    panel(ctx, 16, 14, 300, 86, 12);
    label(ctx, mission.name.toUpperCase(), 32, 40, 15, '#ffe9c4', 'left', 750);
    const target = flight.target;
    const text = target
      ? `Ring ${flight.ringIndex + 1} of ${flight.rings.length} — thread the amber gate`
      : 'All rings clear — land on runway 36, gear down';
    label(ctx, text, 32, 62, 12.5, 'rgba(214,234,248,0.92)', 'left', 550);
    // Ring pips.
    const pipGap = Math.min(19, 238 / flight.rings.length);
    flight.rings.forEach((ring, i) => {
      const x = 38 + i * pipGap, y = 84;
      ctx.beginPath(); ctx.arc(x, y, 6, 0, TAU);
      if (ring.hit) { ctx.fillStyle = '#69e6a0'; ctx.fill(); }
      else if (i === flight.ringIndex) {
        ctx.strokeStyle = `rgba(255,176,84,${0.65 + Math.sin(time * 5) * 0.35})`;
        ctx.lineWidth = 2.6; ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(150,210,230,0.55)';
        ctx.lineWidth = 1.6; ctx.stroke();
      }
    });
    const rx = 38 + flight.rings.length * pipGap + 6;
    label(ctx, '36', rx, 89, 12, flight.target ? 'rgba(190,220,238,0.7)' : '#ffd9a0', 'left', 750);
  }

  drawScore(ctx, flight, time) {
    panel(ctx, W - 316, 14, 300, 86, 12);
    label(ctx, 'SCORE', W - 296, 38, 11, 'rgba(190,220,238,0.8)', 'left', 700);
    label(ctx, flight.score.toLocaleString('en-US'), W - 296, 66, 27, '#ffe9c4', 'left', 800);
    if (flight.combo > 1) {
      const pulse = 1 + Math.max(0, flight.comboTimer - 25) * 0.4;
      ctx.save();
      ctx.translate(W - 150, 52);
      ctx.scale(pulse, pulse);
      label(ctx, `COMBO ×${flight.combo}`, 0, 6, 17, '#ffb054', 'center', 800);
      ctx.restore();
      // Combo timer bar.
      ctx.fillStyle = 'rgba(255,176,84,0.25)';
      ctx.fillRect(W - 205, 70, 110, 5);
      ctx.fillStyle = '#ffb054';
      ctx.fillRect(W - 205, 70, 110 * clamp(flight.comboTimer / 26, 0, 1), 5);
    }
    const mins = Math.floor(flight.time / 60);
    const secs = Math.floor(flight.time % 60);
    label(ctx, `${mins}:${String(secs).padStart(2, '0')}`, W - 36, 44, 17, 'rgba(230,244,252,0.95)', 'right', 700);
    label(ctx, `par ${Math.floor(flight.mission.par / 60)}:${String(flight.mission.par % 60).padStart(2, '0')}`,
      W - 36, 64, 11.5, 'rgba(190,220,238,0.75)', 'right', 550);
    label(ctx, `wind ${Math.round((flight.windNow || 0) * KT)} kt W`, W - 36, 84, 11.5,
      'rgba(190,220,238,0.75)', 'right', 550);
  }

  drawTargetMarker(ctx, flight, renderer, time) {
    const target = flight.target ?? { x: WORLD.runway.x, z: WORLD.runway.zNear - 320, y: WORLD.runway.elev };
    const p = renderer.project(target.x, target.y, target.z);
    const dist = Math.hypot(target.x - flight.x, target.z - flight.z, target.y - flight.y);
    const distText = dist > 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`;
    const onScreen = p && p.x > 70 && p.x < W - 70 && p.y > 90 && p.y < PANEL_Y - 30;
    ctx.save();
    if (onScreen) {
      const r = 30 + Math.sin(time * 4) * 3;
      ctx.strokeStyle = 'rgba(255,190,100,0.95)';
      ctx.lineWidth = 2.4;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        ctx.beginPath();
        ctx.moveTo(p.x + sx * r, p.y + sy * r * 0.55);
        ctx.lineTo(p.x + sx * r, p.y + sy * r);
        ctx.lineTo(p.x + sx * r * 0.55, p.y + sy * r);
        ctx.stroke();
      }
      label(ctx, flight.target ? `RING ${flight.ringIndex + 1} · ${distText}` : `RUNWAY 36 · ${distText}`,
        p.x, p.y - r - 14, 13, '#ffd9a0', 'center', 750);
    } else {
      // Edge arrow pointing at the objective.
      const rel = wrapAngle(this.bearingTo(flight, target.x, target.z) - flight.heading);
      const ang = rel - Math.PI / 2;
      const ex = W / 2 + Math.cos(ang) * (W * 0.4);
      const ey = H * 0.42 + Math.sin(ang) * (H * 0.3);
      ctx.translate(clamp(ex, 56, W - 56), clamp(ey, 110, PANEL_Y - 46));
      ctx.rotate(ang + Math.PI / 2);
      ctx.fillStyle = 'rgba(255,176,84,0.95)';
      ctx.beginPath();
      ctx.moveTo(0, -17); ctx.lineTo(11, 10); ctx.lineTo(0, 3); ctx.lineTo(-11, 10);
      ctx.closePath(); ctx.fill();
      ctx.rotate(-(ang + Math.PI / 2));
      label(ctx, distText, 0, 30, 13, '#ffd9a0', 'center', 750);
    }
    ctx.restore();
  }

  drawFlightPathMarker(ctx, flight, renderer) {
    // Pitch ladder + velocity vector, faint, centred on the horizon line.
    const cy = H / 2 + Math.tan(renderer.pitchCam) * renderer.cam.focal;
    ctx.save();
    ctx.translate(W / 2, cy);
    ctx.rotate(-renderer.rollCam);
    ctx.strokeStyle = 'rgba(190,235,210,0.26)';
    ctx.lineWidth = 1.6;
    for (const deg of [-20, -10, 10, 20]) {
      const y = -Math.tan(deg * Math.PI / 180) * renderer.cam.focal * 0.62;
      const wdt = deg % 20 === 0 ? 96 : 68;
      ctx.beginPath();
      ctx.moveTo(-wdt, y); ctx.lineTo(-34, y);
      ctx.moveTo(34, y); ctx.lineTo(wdt, y);
      ctx.stroke();
      label(ctx, String(Math.abs(deg)), -wdt - 16, y + 4, 10.5, 'rgba(190,235,210,0.55)');
      label(ctx, String(Math.abs(deg)), wdt + 16, y + 4, 10.5, 'rgba(190,235,210,0.55)');
    }
    ctx.restore();
    // Velocity vector.
    const vy = H / 2 - Math.tan(flight.pitch - renderer.pitchCam) * renderer.cam.focal * 0.8;
    ctx.strokeStyle = 'rgba(140,255,190,0.9)';
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(W / 2, vy, 11, 0, TAU); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(W / 2 - 24, vy); ctx.lineTo(W / 2 - 11, vy);
    ctx.moveTo(W / 2 + 11, vy); ctx.lineTo(W / 2 + 24, vy);
    ctx.moveTo(W / 2, vy - 11); ctx.lineTo(W / 2, vy - 19);
    ctx.stroke();
  }

  dial(ctx, x, y, r, title) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = 'rgba(10,16,28,0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(190,225,245,0.5)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    label(ctx, title, x, y + r - 4, 9.5, 'rgba(190,220,238,0.8)', 'center', 700);
  }

  needle(ctx, x, y, r, angle, color = '#ffd9a0', width = 3) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - Math.sin(angle) * r * 0.18, y + Math.cos(angle) * r * 0.18);
    ctx.lineTo(x + Math.sin(angle) * r * 0.82, y - Math.cos(angle) * r * 0.82);
    ctx.stroke();
    ctx.fillStyle = '#e8eef4';
    ctx.beginPath(); ctx.arc(x, y, 4, 0, TAU); ctx.fill();
  }

  drawPanel(ctx, flight, time) {
    panel(ctx, 10, PANEL_Y, W - 20, 112, 16);
    const cy = PANEL_Y + 54;

    // Airspeed dial (knots) with stall / flap arcs.
    const asiX = 78;
    this.dial(ctx, asiX, cy, 47, 'AIRSPEED KT');
    const spdKt = flight.speed * KT;
    const spdAngle = (v) => (-135 + clamp(v, 0, 240) / 240 * 270) * Math.PI / 180;
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(255,84,64,0.9)';
    ctx.beginPath(); ctx.arc(asiX, cy, 40, spdAngle(0) - Math.PI / 2, spdAngle(52) - Math.PI / 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.arc(asiX, cy, 40, spdAngle(52) - Math.PI / 2, spdAngle(105) - Math.PI / 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(110,230,160,0.85)';
    ctx.beginPath(); ctx.arc(asiX, cy, 40, spdAngle(105) - Math.PI / 2, spdAngle(190) - Math.PI / 2); ctx.stroke();
    for (let v = 0; v <= 240; v += 20) {
      const a = spdAngle(v);
      const x1 = asiX + Math.sin(a) * 34, y1 = cy - Math.cos(a) * 34;
      const x2 = asiX + Math.sin(a) * 39, y2 = cy - Math.cos(a) * 39;
      ctx.strokeStyle = 'rgba(230,244,252,0.85)';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      if (v % 40 === 0) label(ctx, String(v), asiX + Math.sin(a) * 26, cy - Math.cos(a) * 26 + 4, 10.5,
        'rgba(230,244,252,0.92)', 'center', 650);
    }
    this.needle(ctx, asiX, cy, 40, spdAngle(spdKt), flight.stalled ? '#ff6a55' : '#ffd9a0');

    // Attitude ball.
    const attX = 196;
    ctx.save();
    ctx.beginPath(); ctx.arc(attX, cy, 47, 0, TAU); ctx.clip();
    ctx.translate(attX, cy);
    ctx.rotate(-flight.roll);
    const pitchPx = clamp(flight.pitch * 130, -58, 58);
    ctx.fillStyle = '#3d74b8';
    ctx.fillRect(-70, -90 + pitchPx, 140, 90);
    ctx.fillStyle = '#8a6a44';
    ctx.fillRect(-70, pitchPx, 140, 90);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-70, pitchPx); ctx.lineTo(70, pitchPx); ctx.stroke();
    ctx.lineWidth = 1.4;
    for (const deg of [-20, -10, 10, 20]) {
      const y = pitchPx - deg * 2.3;
      const wdt = deg % 20 === 0 ? 26 : 16;
      ctx.beginPath(); ctx.moveTo(-wdt, y); ctx.lineTo(wdt, y); ctx.stroke();
    }
    ctx.restore();
    ctx.beginPath(); ctx.arc(attX, cy, 47, 0, TAU);
    ctx.strokeStyle = 'rgba(190,225,245,0.55)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // Fixed aircraft symbol + roll pointer.
    ctx.strokeStyle = '#ffd34d';
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(attX - 30, cy); ctx.lineTo(attX - 11, cy); ctx.lineTo(attX - 11, cy + 7);
    ctx.moveTo(attX + 30, cy); ctx.lineTo(attX + 11, cy); ctx.lineTo(attX + 11, cy + 7);
    ctx.stroke();
    ctx.fillStyle = '#ffd34d';
    ctx.beginPath(); ctx.arc(attX, cy, 3.4, 0, TAU); ctx.fill();
    label(ctx, 'ATTITUDE', attX, cy + 38, 10, 'rgba(190,220,238,0.85)', 'center', 700);

    // Altimeter (feet, 100 ft needle + 1000 ft drum).
    const altX = 314;
    this.dial(ctx, altX, cy, 47, 'ALTITUDE FT');
    const altFt = flight.y * FT;
    for (let v = 0; v < 10; v++) {
      const a = v / 10 * TAU;
      label(ctx, String(v), altX + Math.sin(a) * 31, cy - Math.cos(a) * 31 + 4, 11,
        'rgba(230,244,252,0.92)', 'center', 650);
    }
    this.needle(ctx, altX, cy, 40, (altFt % 1000) / 1000 * TAU);
    this.needle(ctx, altX, cy, 26, (altFt % 10000) / 10000 * TAU, '#9fd8f2', 4.4);

    // Vertical speed.
    const vsiX = 424;
    this.dial(ctx, vsiX, cy, 40, 'VERT FPM');
    const fpm = flight.vspeed * FT * 60;
    const vsiAngle = clamp(fpm, -2000, 2000) / 2000 * 2.25;
    for (const v of [-2000, -1000, 0, 1000, 2000]) {
      const a = v / 2000 * 2.25;
      label(ctx, v === 0 ? '0' : String(Math.abs(v) / 100), vsiX + Math.sin(a) * 28,
        cy - Math.cos(a) * 28 + 4, 9.5, 'rgba(230,244,252,0.85)', 'center', 600);
    }
    this.needle(ctx, vsiX, cy, 33, vsiAngle, fpm < -900 ? '#ff9a7a' : '#ffd9a0', 2.6);

    // Throttle + fuel bars.
    const barX = 492;
    label(ctx, 'THROTTLE', barX + 26, PANEL_Y + 24, 10, 'rgba(190,220,238,0.85)', 'center', 700);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath(); ctx.roundRect(barX, PANEL_Y + 32, 52, 58, 7); ctx.fill();
    const thrH = 58 * flight.throttle;
    const thrGrad = ctx.createLinearGradient(0, PANEL_Y + 90, 0, PANEL_Y + 32);
    thrGrad.addColorStop(0, '#ffb054');
    thrGrad.addColorStop(1, '#ff7847');
    ctx.save();
    ctx.beginPath(); ctx.roundRect(barX, PANEL_Y + 32, 52, 58, 7); ctx.clip();
    ctx.fillStyle = thrGrad;
    ctx.fillRect(barX, PANEL_Y + 90 - thrH, 52, thrH);
    ctx.restore();
    label(ctx, `${Math.round(flight.throttle * 100)}%`, barX + 26, PANEL_Y + 104, 12, '#ffe9c4', 'center', 750);

    const fuelX = 566;
    label(ctx, 'FUEL', fuelX + 26, PANEL_Y + 24, 10, 'rgba(190,220,238,0.85)', 'center', 700);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath(); ctx.roundRect(fuelX, PANEL_Y + 32, 52, 58, 7); ctx.fill();
    const fuelH = 58 * clamp(flight.fuel / 100, 0, 1);
    ctx.save();
    ctx.beginPath(); ctx.roundRect(fuelX, PANEL_Y + 32, 52, 58, 7); ctx.clip();
    ctx.fillStyle = flight.fuel < 18 ? '#ff6a55' : '#5ec8d8';
    ctx.fillRect(fuelX, PANEL_Y + 90 - fuelH, 52, fuelH);
    ctx.restore();
    label(ctx, `${Math.round(flight.fuel)}`, fuelX + 26, PANEL_Y + 104, 12, '#d8f4fa', 'center', 750);

    // Gear / flaps / brake annunciators + G.
    const annX = 648;
    const lamp = (x, y, text, on, color) => {
      ctx.beginPath(); ctx.roundRect(x, y, 62, 24, 6);
      ctx.fillStyle = on ? color : 'rgba(255,255,255,0.08)';
      ctx.fill();
      label(ctx, text, x + 31, y + 16, 11, on ? '#14202e' : 'rgba(190,220,238,0.55)', 'center', 800);
    };
    lamp(annX, PANEL_Y + 18, flight.gear ? 'GEAR ▼' : 'GEAR ▲', flight.gear, '#69e6a0');
    lamp(annX + 70, PANEL_Y + 18, `FLAP ${flight.flaps}`, flight.flaps > 0, '#ffd34d');
    lamp(annX, PANEL_Y + 50, 'BRAKE', flight.brake, '#ff9a7a');
    lamp(annX + 70, PANEL_Y + 50, `${flight.gForce.toFixed(1)} G`, flight.gForce > 2.6, '#ffb054');
    label(ctx, 'G gear · F flaps · Space brake', annX + 66, PANEL_Y + 96, 10.5,
      'rgba(190,220,238,0.6)', 'center', 550);

    // Big digital readouts.
    const digX = 812;
    const digital = (x, title, value, unit) => {
      label(ctx, title, x, PANEL_Y + 30, 10.5, 'rgba(190,220,238,0.8)', 'left', 700);
      label(ctx, value, x, PANEL_Y + 58, 25, '#ffe9c4', 'left', 800);
      label(ctx, unit, x, PANEL_Y + 76, 10.5, 'rgba(190,220,238,0.75)', 'left', 600);
    };
    digital(digX, 'SPD', String(Math.round(spdKt)), 'knots');
    digital(digX + 92, 'ALT', Math.round(altFt).toLocaleString('en-US'), 'feet');
    digital(digX + 196, 'AGL', String(Math.max(0, Math.round((flight.y - Math.max(0, this.world.heightAt(flight.x, flight.z))) * FT))), 'feet');
    label(ctx, 'C camera · P pause · M mute', digX + 108, PANEL_Y + 100, 10.5,
      'rgba(190,220,238,0.6)', 'center', 550);

    this.drawMinimap(ctx, flight, time);
  }

  drawMinimap(ctx, flight, time) {
    const size = 100;
    const x0 = W - size - 22, y0 = PANEL_Y + 6;
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x0, y0, size, size, 10); ctx.clip();
    ctx.drawImage(this.world.minimap, x0, y0, size, size);
    const mx = (x) => x0 + (x + 12000) / 24000 * size;
    const mz = (z) => y0 + (z + 12000) / 24000 * size;
    // Course line + rings.
    ctx.strokeStyle = 'rgba(255,190,100,0.75)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    flight.rings.forEach((ring, i) => {
      if (i === 0) ctx.moveTo(mx(ring.x), mz(ring.z));
      else ctx.lineTo(mx(ring.x), mz(ring.z));
    });
    ctx.lineTo(mx(WORLD.runway.x), mz(WORLD.runway.zNear));
    ctx.stroke();
    flight.rings.forEach((ring, i) => {
      ctx.beginPath(); ctx.arc(mx(ring.x), mz(ring.z), i === flight.ringIndex ? 4 : 2.6, 0, TAU);
      ctx.fillStyle = ring.hit ? '#69e6a0' : i === flight.ringIndex
        ? `rgba(255,176,84,${0.7 + Math.sin(time * 5) * 0.3})` : 'rgba(160,220,240,0.9)';
      ctx.fill();
    });
    // Runway.
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(mx(WORLD.runway.x), mz(WORLD.runway.zNear));
    ctx.lineTo(mx(WORLD.runway.x), mz(WORLD.runway.zFar));
    ctx.stroke();
    // Plane arrow.
    ctx.translate(mx(flight.x), mz(flight.z));
    ctx.rotate(flight.heading);
    ctx.fillStyle = '#ffe9c4';
    ctx.strokeStyle = 'rgba(20,24,36,0.8)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, -7); ctx.lineTo(4.6, 5); ctx.lineTo(0, 2.4); ctx.lineTo(-4.6, 5);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.beginPath(); ctx.roundRect(x0, y0, size, size, 10);
    ctx.strokeStyle = 'rgba(180,220,240,0.4)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    label(ctx, 'N', x0 + size - 10, y0 + 14, 11, '#ffe9c4', 'center', 800);
  }

  drawWarnings(ctx, flight, time) {
    const warnings = [];
    const ground = Math.max(0, this.world.heightAt(flight.x, flight.z));
    const agl = flight.y - ground;
    if (flight.stalled && flight.phase === 'flying') warnings.push(['STALL', '#ff5a48']);
    else if (agl < 130 && flight.vspeed < -9 && flight.phase === 'flying') warnings.push(['PULL UP', '#ff5a48']);
    else if (agl < 170 && flight.speed * KT < 105 && !flight.gear && flight.phase === 'flying') {
      warnings.push(['GEAR', '#ffb054']);
    } else if (flight.fuel < 14 && flight.phase === 'flying') warnings.push(['FUEL LOW', '#ffb054']);
    if (!warnings.length) return;
    const [text, color] = warnings[0];
    if ((time * 2.4) % 1 > 0.72) return; // flash
    panel(ctx, W / 2 - 92, 118, 184, 42, 10);
    label(ctx, `⚠ ${text}`, W / 2, 147, 21, color, 'center', 850);
  }

  drawPopups(ctx, popups) {
    for (const pop of popups) {
      const k = pop.life / pop.maxLife;
      ctx.save();
      ctx.globalAlpha = clamp(k * 1.6, 0, 1);
      const scale = 1 + (1 - k) * 0.12 + (k > 0.92 ? (k - 0.92) * 3 : 0);
      ctx.translate(W / 2, H * 0.295 - (1 - k) * 46);
      ctx.scale(scale, scale);
      label(ctx, pop.text, 0, 0, pop.size || 34, pop.color || '#ffd9a0', 'center', 850);
      if (pop.sub) label(ctx, pop.sub, 0, 28, 16, 'rgba(230,244,252,0.95)', 'center', 650);
      ctx.restore();
    }
  }
}
