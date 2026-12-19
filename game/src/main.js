// DUSKLINE — ember-coast courier. Boot, game state machine, particles,
// popups, title / pause / debrief screens, and the frame loop.
import { MISSIONS, PALETTES, GRADES, WORLD } from './config.js';
import { World } from './world.js';
import { Flight } from './flight.js';
import { Renderer, W, H } from './render.js';
import { Hud } from './hud.js';
import { Sound } from './sound.js';
import { Input } from './input.js';
import { stageShot } from './shots.js';
import { clamp, lerp, wrapAngle, TAU } from './random.js';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? 7) || 7;
const shot = params.get('shot');

const canvas = document.getElementById('game');
canvas.width = W;
canvas.height = H;
const statusEl = document.getElementById('status');

const world = new World(seed);
const renderer = new Renderer(canvas, world);
const hud = new Hud(world);
const sound = new Sound();
const input = new Input(canvas);

const game = {
  renderer,
  world,
  screen: 'title', // title | flying | paused | ended
  missionIdx: 0,
  mission: MISSIONS[0],
  flight: null,
  particles: [],
  popups: [],
  buttons: [],
  time: 0,
  titleTime: 0,
  cameraMode: 'chase',
  shake: 0,
  endTimer: -1,
  shotMode: false,
  bests: loadBests(),
  muted: false,
};

function loadBests() {
  try { return JSON.parse(localStorage.getItem('duskline-bests') || '{}'); }
  catch { return {}; }
}
function saveBest(missionId, total) {
  if ((game.bests[missionId] || 0) >= total) return false;
  game.bests[missionId] = total;
  try { localStorage.setItem('duskline-bests', JSON.stringify(game.bests)); } catch { /* private mode */ }
  return true;
}

game.startMission = (idx) => {
  game.missionIdx = idx;
  game.mission = MISSIONS[idx];
  renderer.setPalette(PALETTES[game.mission.palette]);
  game.flight = new Flight(world, game.mission);
  game.flight.rollInput = 0;
  game.flight.yawInput = 0;
  game.flight.slip = 0;
  game.particles = [];
  game.popups = [];
  game.endTimer = -1;
  game.shake = 0;
  game.screen = 'flying';
  renderer.snapCamera(game.flight, game.cameraMode);
  setStatus(`${game.mission.name}. ${game.mission.brief}`);
};

game.toTitle = () => {
  game.screen = 'title';
  game.mission = MISSIONS[0];
  renderer.setPalette(PALETTES.golden);
  game.flight = new Flight(world, game.mission);
  game.particles = [];
  game.popups = [];
  updateTitleFlight(0);
  renderer.snapCamera(game.flight, 'chase');
};

// Scenic autopilot behind the title: a slow banked circuit of the harbour.
function updateTitleFlight(dt) {
  game.titleTime += dt;
  const t = game.titleTime * 0.045;
  const cx = -2700, cz = 500, r = 2500;
  const f = game.flight;
  f.x = cx + Math.cos(t) * r;
  f.z = cz + Math.sin(t) * r;
  f.y = 470 + Math.sin(game.titleTime * 0.24) * 55;
  // Tangent heading for the circuit, nose along travel.
  const vx = -Math.sin(t), vz = Math.cos(t);
  f.heading = Math.atan2(vx, -vz);
  f.pitch = Math.cos(game.titleTime * 0.24) * 0.045;
  f.roll = -0.34;
  f.speed = 57;
  f.throttle = 0.68;
  f.rollInput = -0.5;
  f.yawInput = 0;
  f.slip = 0;
  f.vspeed = 0;
  f.gForce = 1.06;
  f.gear = false;
  f.flaps = 0;
  f.fuel = 88;
  f.score = 0;
  f.combo = 1;
  f.time = game.titleTime;
}

function setStatus(text) {
  if (statusEl) statusEl.textContent = text;
}

function popup(text, sub, color = '#ffd9a0', size = 34) {
  game.popups.push({ text, sub, color, size, life: 2.2, maxLife: 2.2 });
}

function burst(x, y, z, count, color, speed = 16, size = 3.4, alpha = 0.9) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * TAU;
    const e = (Math.random() - 0.5) * 1.6;
    game.particles.push({
      x, y, z,
      vx: Math.cos(a) * speed * Math.random(),
      vy: Math.sin(e) * speed * 0.7 + 3,
      vz: Math.sin(a) * speed * Math.random(),
      life: 0.9 + Math.random() * 0.9, maxLife: 1.8,
      size: size * (0.6 + Math.random() * 0.9), alpha, grow: false, color,
    });
  }
}

function handleEvents() {
  const f = game.flight;
  for (const ev of f.events.splice(0)) {
    if (ev.type === 'ring') {
      sound.ring(ev.combo, ev.centered);
      const ring = f.rings[f.ringIndex - 1];
      burst(ring.x, ring.y, ring.z, ev.centered ? 46 : 30, ev.centered ? 'rgba(255,214,130,1)' : 'rgba(255,176,84,1)');
      popup(`+${ev.points.toLocaleString('en-US')}${ev.centered ? '  CENTER!' : ''}`,
        ev.left > 0 ? `${ev.left} ring${ev.left === 1 ? '' : 's'} to go · combo ×${Math.min(5, ev.combo + 1)}` : 'all rings clear');
    } else if (ev.type === 'miss') {
      sound.miss();
      popup('MISSED THE GATE', `${ev.off} m wide — circle back through it`, '#ff9a7a', 28);
    } else if (ev.type === 'final') {
      popup('DELIVERY COMPLETE', 'bring her home to runway 36 — gear down with G', '#bfe9ff', 30);
    } else if (ev.type === 'stall') {
      sound.stall();
    } else if (ev.type === 'touchdown') {
      sound.touchdown(ev.landing.grade);
      game.shake = ev.landing.grade === 'HEAVY' ? 9 : 4;
      popup(`${ev.landing.grade} TOUCHDOWN`, `+${ev.landing.points} · sink ${ev.landing.sink.toFixed(1)} m/s`,
        ev.landing.grade === 'BUTTER' ? '#9df2bc' : '#ffd9a0', 32);
      burst(f.x, f.y, f.z, 26, 'rgba(240,240,240,1)', 9, 4.4, 0.55);
    } else if (ev.type === 'landed') {
      sound.fanfare();
      const { total } = f.summary();
      game.newBest = saveBest(game.mission.id, total);
      game.endTimer = 0.9;
    } else if (ev.type === 'crash') {
      sound.crash();
      game.shake = 16;
      burst(f.x, f.y + 2, f.z, 70, 'rgba(255,150,70,1)', 22, 5, 0.95);
      burst(f.x, f.y + 2, f.z, 40, 'rgba(70,70,80,1)', 12, 7, 0.6);
      game.endTimer = 1.7;
      setStatus(`Crashed. ${ev.reason}`);
    } else if (ev.type === 'edge') {
      if (!game._edgeAt || game.time - game._edgeAt > 14) {
        game._edgeAt = game.time;
        popup('EDGE OF THE CHART', 'the mail route stays over the archipelago', '#bfe9ff', 26);
      }
    }
  }
}

function emitFlightParticles(dt) {
  const f = game.flight;
  if (f.phase !== 'flying') return;
  const rightX = Math.cos(f.heading), rightZ = Math.sin(f.heading);
  // Wingtip contrails under load or in the damp dusk air.
  const trailK = clamp((f.gForce - 1.35) * 1.6, 0, 1) + (f.y > 620 ? 0.35 : 0);
  if (trailK > 0.12 && Math.random() < trailK) {
    for (const side of [-1, 1]) {
      game.particles.push({
        x: f.x + rightX * side * 11, y: f.y - 0.6, z: f.z + rightZ * side * 11,
        vx: -Math.sin(f.heading) * 4, vy: -0.7, vz: Math.cos(f.heading) * 4,
        life: 2.4, maxLife: 2.4, size: 2.6, alpha: 0.3 * trailK + 0.1, grow: true,
        color: 'rgba(255,240,228,1)',
      });
    }
  }
  // Exhaust shimmer at high throttle.
  if (f.throttle > 0.72 && Math.random() < 0.5) {
    game.particles.push({
      x: f.x - Math.sin(f.heading) * 6, y: f.y - 0.4, z: f.z + Math.cos(f.heading) * 6,
      vx: -Math.sin(f.heading) * 9, vy: 0.4, vz: Math.cos(f.heading) * 9,
      life: 0.55, maxLife: 0.55, size: 1.7, alpha: 0.32, grow: true,
      color: 'rgba(255,190,130,1)',
    });
  }
  // Sea spray when skimming the water.
  const ground = world.heightAt(f.x, f.z);
  if (ground < 0 && f.y < 26 && f.speed > 44 && Math.random() < 0.8) {
    game.particles.push({
      x: f.x + (Math.random() - 0.5) * 14, y: 1.5, z: f.z + (Math.random() - 0.5) * 14,
      vx: 0, vy: 5 + Math.random() * 5, vz: 0,
      life: 0.8, maxLife: 0.8, size: 3.2, alpha: 0.5, grow: true,
      color: 'rgba(235,248,250,1)',
    });
  }
  if (game.particles.length > 900) game.particles.splice(0, game.particles.length - 900);
}

function updateParticles(dt) {
  for (let i = game.particles.length - 1; i >= 0; i--) {
    const p = game.particles[i];
    p.life -= dt;
    if (p.life <= 0) { game.particles.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
  }
  for (let i = game.popups.length - 1; i >= 0; i--) {
    game.popups[i].life -= dt;
    if (game.popups[i].life <= 0) game.popups.splice(i, 1);
  }
}

function updateAmbient(dt) {
  for (const b of world.boats) {
    b.x += Math.sin(b.heading) * b.speed * dt;
    b.z -= Math.cos(b.heading) * b.speed * dt;
    if (Math.abs(b.x) > 9000 || Math.abs(b.z) > 9000 || world.heightAt(b.x, b.z) > -4) {
      b.heading += Math.PI * (0.7 + Math.random() * 0.6);
    }
  }
  for (const cl of world.clouds) {
    cl.x += cl.drift * dt;
    if (cl.x > 12000) cl.x = -12000;
  }
}

// ---- screens ---------------------------------------------------------------
function text(ctx, str, x, y, size, color, align = 'center', weight = 700, spacing = 0) {
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.fillStyle = color;
  if (spacing && 'letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
  ctx.fillText(str, x, y);
  if (spacing && 'letterSpacing' in ctx) ctx.letterSpacing = '0px';
}

function button(ctx, x, y, w, h, labelText, action, primary = false) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 12);
  ctx.fillStyle = primary ? 'rgba(255,150,70,0.92)' : 'rgba(16,24,40,0.72)';
  ctx.fill();
  ctx.strokeStyle = primary ? 'rgba(255,220,180,0.9)' : 'rgba(180,220,240,0.45)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  text(ctx, labelText, x + w / 2, y + h / 2 + 6, 16, primary ? '#2a1608' : '#eaf4fb', 'center', 750);
  game.buttons.push({ x, y, w, h, action });
}

function drawTitle(ctx) {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(10,14,34,0.42)');
  grad.addColorStop(0.45, 'rgba(10,14,34,0.05)');
  grad.addColorStop(1, 'rgba(10,12,28,0.55)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  text(ctx, 'THE EMBER COAST COURIER SERVICE PRESENTS', W / 2, 74, 13, 'rgba(255,217,160,0.9)', 'center', 700, 4);
  ctx.save();
  ctx.shadowColor = 'rgba(255,140,60,0.55)';
  ctx.shadowBlur = 34;
  text(ctx, 'DUSKLINE', W / 2, 162, 104, '#fff4e0', 'center', 850, 14);
  ctx.restore();
  text(ctx, 'Thread the mail rings at last light. Land before the lamps take over.', W / 2, 202, 18,
    'rgba(238,246,252,0.94)', 'center', 550);

  // Mission cards.
  const cardW = 372, cardH = 196, gap = 26;
  const x0 = W / 2 - (cardW * 3 + gap * 2) / 2;
  const y0 = 372;
  MISSIONS.forEach((mission, i) => {
    const x = x0 + i * (cardW + gap);
    const palette = PALETTES[mission.palette];
    ctx.beginPath();
    ctx.roundRect(x, y0, cardW, cardH, 18);
    ctx.fillStyle = 'rgba(12,18,34,0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,205,150,0.4)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // Palette strip.
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y0, cardW, 52, 18);
    ctx.clip();
    const strip = ctx.createLinearGradient(x, y0, x, y0 + 52);
    strip.addColorStop(0, palette.skyTop);
    strip.addColorStop(0.6, palette.skyLow);
    strip.addColorStop(1, palette.horizon);
    ctx.fillStyle = strip;
    ctx.fillRect(x, y0, cardW, 52);
    ctx.beginPath();
    ctx.arc(x + cardW - 52, y0 + 40, 15, 0, TAU);
    ctx.fillStyle = palette.sun;
    ctx.fill();
    ctx.restore();
    text(ctx, `MISSION ${mission.id}`, x + 22, y0 + 32, 12, 'rgba(255,240,220,0.92)', 'left', 750, 2);
    text(ctx, mission.name, x + 22, y0 + 86, 25, '#ffe9c4', 'left', 800);
    // Brief, wrapped by hand into two lines.
    const words = mission.brief.split(' ');
    let line1 = '', line2 = '';
    for (const word of words) {
      if ((line1 + ' ' + word).length < 44) line1 = (line1 + ' ' + word).trim();
      else line2 = (line2 + ' ' + word).trim();
    }
    text(ctx, line1, x + 22, y0 + 112, 13.5, 'rgba(220,236,248,0.92)', 'left', 500);
    text(ctx, line2, x + 22, y0 + 132, 13.5, 'rgba(220,236,248,0.92)', 'left', 500);
    const best = game.bests[mission.id];
    text(ctx, `${mission.rings.length} rings · par ${Math.floor(mission.par / 60)}:${String(mission.par % 60).padStart(2, '0')}` +
      (best ? ` · best ${best.toLocaleString('en-US')}` : ''),
      x + 22, y0 + 160, 13, 'rgba(255,205,150,0.9)', 'left', 650);
    button(ctx, x + 22, y0 + cardH - 2, 150, 0, '', () => {}); // spacer removed below
    game.buttons.pop();
    game.buttons.push({ x, y: y0, w: cardW, h: cardH, action: () => startFromTitle(i) });
    text(ctx, `press ${i + 1} or click to fly  →`, x + cardW - 22, y0 + 160, 13, '#ffb054', 'right', 700);
  });

  text(ctx, '↑ ↓ pitch · ← → / A D bank · mouse steers · W S throttle · Q E rudder · G gear · F flaps · Space brake · C camera',
    W / 2, 622, 15, 'rgba(238,246,252,0.92)', 'center', 600);
  text(ctx, 'Centre a ring for 800 · chain rings to raise the combo · a butter landing is worth 1,500',
    W / 2, 650, 14, 'rgba(255,217,160,0.85)', 'center', 550);
  text(ctx, 'sound on recommended · M mute · P pause', W / 2, 690, 12.5, 'rgba(200,222,238,0.7)', 'center', 500);
}

function drawEnded(ctx) {
  const f = game.flight;
  ctx.fillStyle = 'rgba(8,10,24,0.52)';
  ctx.fillRect(0, 0, W, H);
  const w = 620, h = 470, x = W / 2 - w / 2, y = H / 2 - h / 2;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 22);
  ctx.fillStyle = 'rgba(13,19,34,0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,150,0.5)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  if (f.phase === 'landed') {
    const { timeBonus, fuelBonus, total } = f.summary();
    const ratio = total / f.parScore();
    const grade = GRADES.find((g) => ratio >= g.min);
    text(ctx, 'DELIVERY COMPLETE', W / 2, y + 62, 34, '#ffe9c4', 'center', 850, 3);
    text(ctx, `${game.mission.name} · ${f.landing.grade.toLowerCase()} touchdown on runway 36`,
      W / 2, y + 94, 16, 'rgba(220,236,248,0.92)', 'center', 550);
    // Grade badge.
    ctx.beginPath(); ctx.arc(W / 2, y + 162, 44, 0, TAU);
    ctx.fillStyle = 'rgba(255,150,70,0.16)';
    ctx.fill();
    ctx.strokeStyle = '#ffb054';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    text(ctx, grade.grade, W / 2, y + 180, 52, '#ffd9a0', 'center', 850);
    text(ctx, grade.word, W / 2, y + 228, 15, 'rgba(255,217,160,0.9)', 'center', 650);
    const rows = [
      [`Rings ${f.ringsHit}/${f.rings.length} (${f.centerHits} centred) + landing`, f.score],
      ['Time bonus', timeBonus],
      ['Fuel remaining', fuelBonus],
    ];
    rows.forEach(([labelText, value], i) => {
      text(ctx, labelText, x + 70, y + 272 + i * 30, 15.5, 'rgba(220,236,248,0.92)', 'left', 550);
      text(ctx, value.toLocaleString('en-US'), x + w - 70, y + 272 + i * 30, 15.5, '#ffe9c4', 'right', 700);
    });
    ctx.strokeStyle = 'rgba(255,205,150,0.35)';
    ctx.beginPath(); ctx.moveTo(x + 70, y + 356); ctx.lineTo(x + w - 70, y + 356); ctx.stroke();
    text(ctx, 'TOTAL', x + 70, y + 390, 17, '#ffe9c4', 'left', 800);
    text(ctx, total.toLocaleString('en-US') + (game.newBest ? '  ★ new best' : ''),
      x + w - 70, y + 390, 21, '#ffd9a0', 'right', 850);
  } else {
    text(ctx, 'THE MAIL GOT WET', W / 2, y + 78, 36, '#ff9a7a', 'center', 850, 2);
    text(ctx, f.endReason, W / 2, y + 122, 17, 'rgba(230,240,248,0.94)', 'center', 550);
    text(ctx, `${game.mission.name} · rings ${f.ringsHit}/${f.rings.length} · score ${f.score.toLocaleString('en-US')}`,
      W / 2, y + 162, 16, 'rgba(255,217,160,0.9)', 'center', 600);
    text(ctx, 'The harbourmaster has been informed. He sighed, audibly,',
      W / 2, y + 214, 15, 'rgba(210,228,242,0.85)', 'center', 500);
    text(ctx, 'and ordered another kettle for the rescue launch.',
      W / 2, y + 238, 15, 'rgba(210,228,242,0.85)', 'center', 500);
    text(ctx, 'Tip: slow below 105 kt, gear down (G), flaps (F),',
      W / 2, y + 292, 14.5, 'rgba(190,220,238,0.8)', 'center', 550);
    text(ctx, 'and keep the PAPI at two red, two white.',
      W / 2, y + 316, 14.5, 'rgba(190,220,238,0.8)', 'center', 550);
  }

  const by = y + h - 64;
  if (f.phase === 'landed' && game.missionIdx < MISSIONS.length - 1) {
    button(ctx, x + 56, by, 168, 44, 'Next mission →', () => game.startMission(game.missionIdx + 1), true);
    button(ctx, x + 240, by, 140, 44, 'Fly again (R)', () => game.startMission(game.missionIdx));
    button(ctx, x + w - 196, by, 140, 44, 'Title (T)', () => game.toTitle());
  } else {
    button(ctx, W / 2 - 190, by, 180, 44, f.phase === 'landed' ? 'Fly again (R)' : 'Try again (R)',
      () => game.startMission(game.missionIdx), true);
    button(ctx, W / 2 + 10, by, 180, 44, 'Title (T)', () => game.toTitle());
  }
}

function drawPaused(ctx) {
  ctx.fillStyle = 'rgba(8,10,24,0.55)';
  ctx.fillRect(0, 0, W, H);
  text(ctx, 'PAUSED', W / 2, H / 2 - 70, 46, '#ffe9c4', 'center', 850, 6);
  text(ctx, 'the dusk waits for no one — except you, briefly', W / 2, H / 2 - 32, 16,
    'rgba(220,236,248,0.9)', 'center', 500);
  button(ctx, W / 2 - 270, H / 2 + 6, 160, 46, 'Resume (P)', () => { game.screen = 'flying'; }, true);
  button(ctx, W / 2 - 90, H / 2 + 6, 160, 46, 'Restart (R)', () => game.startMission(game.missionIdx));
  button(ctx, W / 2 + 90, H / 2 + 6, 160, 46, 'Title (T)', () => game.toTitle());
  text(ctx, '↑ ↓ pitch · ← → bank · mouse steers · W S throttle · Q E rudder · G gear · F flaps · Space brake · C camera · M mute',
    W / 2, H / 2 + 104, 14.5, 'rgba(220,236,248,0.85)', 'center', 550);
}

function startFromTitle(idx) {
  sound.ensure();
  sound.click();
  game.startMission(idx);
}

// ---- input handling ---------------------------------------------------------
function handleKeys() {
  if (input.justPressed('KeyM')) {
    game.muted = !game.muted;
    sound.setMuted(game.muted);
    popup(game.muted ? 'SOUND OFF' : 'SOUND ON', '', '#bfe9ff', 24);
  }
  if (game.screen === 'title') {
    if (input.justPressed('Digit1')) startFromTitle(0);
    else if (input.justPressed('Digit2')) startFromTitle(1);
    else if (input.justPressed('Digit3')) startFromTitle(2);
    else if (input.justPressed('Enter')) startFromTitle(0);
  } else if (game.screen === 'flying') {
    const f = game.flight;
    if (input.justPressed('KeyG') && f.phase === 'flying') {
      f.gear = !f.gear;
      sound.ensure(); sound.gear();
      popup(f.gear ? 'GEAR DOWN' : 'GEAR UP', f.gear ? 'three greens' : '', '#bfe9ff', 24);
    }
    if (input.justPressed('KeyF') && f.phase === 'flying') {
      f.flaps = (f.flaps + 1) % 3;
      sound.ensure(); sound.click();
      popup(`FLAPS ${f.flaps}`, f.flaps ? 'slower stall, more drag' : '', '#bfe9ff', 24);
    }
    if (input.justPressed('KeyC')) {
      game.cameraMode = game.cameraMode === 'chase' ? 'cockpit' : 'chase';
      renderer.snapCamera(f, game.cameraMode);
      popup(game.cameraMode === 'cockpit' ? 'COCKPIT VIEW' : 'CHASE VIEW', '', '#bfe9ff', 24);
    }
    if (input.justPressed('KeyP', 'Escape')) game.screen = 'paused';
    if (input.justPressed('KeyR')) game.startMission(game.missionIdx);
  } else if (game.screen === 'paused') {
    if (input.justPressed('KeyP', 'Escape', 'Enter')) game.screen = 'flying';
    else if (input.justPressed('KeyR')) game.startMission(game.missionIdx);
    else if (input.justPressed('KeyT')) game.toTitle();
  } else if (game.screen === 'ended') {
    if (input.justPressed('KeyR')) game.startMission(game.missionIdx);
    else if (input.justPressed('KeyT', 'Escape')) game.toTitle();
    else if (input.justPressed('Enter')) {
      if (game.flight.phase === 'landed' && game.missionIdx < MISSIONS.length - 1) {
        game.startMission(game.missionIdx + 1);
      } else game.startMission(game.missionIdx);
    }
  }
  for (const click of input.clicks) {
    sound.ensure();
    for (const b of game.buttons) {
      if (click.x >= b.x && click.x <= b.x + b.w && click.y >= b.y && click.y <= b.y + b.h) {
        sound.click();
        b.action();
        break;
      }
    }
  }
}

// ---- main loop ---------------------------------------------------------------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (game.shotMode) dt = 0;
  game.time += dt;
  if (!game.shotMode) handleKeys();

  const f = game.flight;
  if (game.screen === 'title') {
    updateTitleFlight(dt);
    renderer.updateCamera(f, Math.max(dt, 0.001), 'chase');
    if (!game.shotMode && Math.random() < dt * 0.14) { sound.ensure(); sound.pad(); }
  } else if (game.screen === 'flying') {
    const controls = game.shotMode
      ? { pitch: 0, roll: 0, yaw: 0, throttleDelta: 0, brake: false }
      : input.controls(now);
    f.rollInput = controls.roll;
    f.yawInput = controls.yaw;
    f.slip = clamp(controls.yaw * 0.5, -0.5, 0.5);
    f.update(dt, controls);
    handleEvents();
    emitFlightParticles(dt);
    renderer.updateCamera(f, Math.max(dt, 0.001), game.cameraMode);
    if (game.endTimer > 0) {
      game.endTimer -= dt;
      if (game.endTimer <= 0) game.screen = 'ended';
    }
  } else if (game.screen === 'ended' || game.screen === 'paused') {
    renderer.updateCamera(f, Math.max(dt, 0.001), game.cameraMode);
  }
  updateParticles(dt);
  if (!game.shotMode) updateAmbient(dt);
  game.shake = Math.max(0, game.shake - dt * 26);
  const buffetShake = f.buffet * 5;
  sound.updateFlight(f, game.screen === 'flying' && f.phase !== 'crashed');

  game.buttons = []; // rebuilt by whichever screen draws this frame
  renderer.draw({
    flight: f,
    time: game.time,
    mode: game.screen === 'title' ? 'chase' : game.cameraMode,
    particles: game.particles,
    shake: game.shake + buffetShake,
  });
  const ctx = renderer.ctx;
  if (game.screen === 'title') {
    drawTitle(ctx);
  } else {
    hud.draw({ flight: f, time: game.time, popups: game.popups, mission: game.mission }, renderer);
    if (game.screen === 'paused') drawPaused(ctx);
    if (game.screen === 'ended') drawEnded(ctx);
  }
  input.drain();
}

game.toTitle();
if (shot) stageShot(shot, game);

// Harness hook for screenshot / play-test tooling.
window.__duskline = {
  snapshot() {
    const f = game.flight;
    return {
      screen: game.screen,
      mission: game.mission.id,
      phase: f.phase,
      ringIndex: f.ringIndex,
      rings: f.rings.length,
      ringsHit: f.ringsHit,
      score: f.score,
      combo: f.combo,
      speedKt: Math.round(f.speed * 1.94384),
      altFt: Math.round(f.y * 3.28084),
      headingDeg: Math.round(((f.heading * 180 / Math.PI) % 360 + 360) % 360),
      gear: f.gear,
      flaps: f.flaps,
      fuel: Math.round(f.fuel),
      x: Math.round(f.x), z: Math.round(f.z), y: Math.round(f.y),
    };
  },
  game,
};

requestAnimationFrame(frame);
