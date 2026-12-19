// Flight model and mission logic: a forgiving arcade-sim hybrid. Pitch,
// roll, rudder and throttle drive a real energy model (climbing bleeds
// speed, diving gains it, slow flight stalls), rings score with a combo
// multiplier, and the mission ends with a judged runway landing.
import { PLANE, WORLD } from './config.js';
import { clamp, lerp, wrapAngle, TAU } from './random.js';

const DEG = Math.PI / 180;

export class Flight {
  constructor(world, mission) {
    this.world = world;
    this.mission = mission;
    this.reset();
  }

  reset() {
    const s = this.mission.start;
    this.x = s.x; this.z = s.z; this.y = s.y;
    this.heading = s.heading * DEG;
    this.pitch = 0;            // flight-path angle, radians, + climbs
    this.roll = 0;             // + banks right
    this.speed = s.speed;      // m/s
    this.throttle = PLANE.cruiseThrottle;
    this.fuel = 100;
    this.gear = false;
    this.flaps = 0;            // 0, 1, 2
    this.brake = false;
    this.vspeed = 0;
    this.gForce = 1;
    this.stalled = false;
    this.buffet = 0;
    this.time = 0;
    this.score = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.ringIndex = 0;
    this.ringsHit = 0;
    this.centerHits = 0;
    this.phase = 'flying';     // flying | rollout | landed | crashed
    this.endReason = '';
    this.landing = null;
    this.events = [];          // drained by main for sound / popups
    this.windPhase = Math.random() * 100;
    // Ring frames: normal points along the course.
    this.rings = this.mission.rings.map(([x, z, y], i, arr) => {
      const next = arr[i + 1] ?? [WORLD.runway.x, WORLD.runway.zNear + 700, 120];
      const prev = arr[i - 1] ?? [s.x, s.z, s.y];
      const dx = next[0] - prev[0], dz = next[1] - prev[1];
      const len = Math.hypot(dx, dz) || 1;
      return { x, z, y, nx: dx / len, nz: dz / len, hit: false, pulse: 0 };
    });
  }

  get target() {
    return this.ringIndex < this.rings.length ? this.rings[this.ringIndex] : null;
  }

  // input: {pitch:-1..1 (+climb), roll:-1..1 (+right), yaw, throttleDelta,
  //         brake:bool} — already merged from keyboard + mouse.
  update(dt, input) {
    if (this.phase === 'landed' || this.phase === 'crashed') return;
    this.time += dt;
    const prev = { x: this.x, z: this.z, y: this.y };

    if (this.phase === 'rollout') {
      this.speed = Math.max(0, this.speed - 9 * dt);
      this.x += Math.sin(this.heading) * this.speed * dt;
      this.z -= Math.cos(this.heading) * this.speed * dt;
      this.y = WORLD.runway.elev + 2.2;
      this.pitch = lerp(this.pitch, 0, dt * 3);
      this.roll = lerp(this.roll, 0, dt * 3);
      if (this.speed < 1.2) {
        this.phase = 'landed';
        this.events.push({ type: 'landed', landing: this.landing });
      }
      return;
    }

    // --- controls -------------------------------------------------------
    const authority = clamp(this.speed / 55, 0.35, 1.15);
    const pitchRate = input.pitch * 0.62 * authority;
    this.pitch = clamp(this.pitch + pitchRate * dt, -0.72, 0.62);
    if (Math.abs(input.pitch) < 0.04) this.pitch = lerp(this.pitch, 0.012, dt * 0.55); // trim
    const rollTarget = input.roll * 1.15;
    this.roll = lerp(this.roll, rollTarget, 1 - Math.exp(-dt * 3.4));
    this.throttle = clamp(this.throttle + input.throttleDelta * dt, 0, 1);
    this.brake = !!input.brake;

    // --- energy / speed -------------------------------------------------
    const flapDrag = this.flaps * 0.012;
    const gearDrag = this.gear ? 0.01 : 0;
    const brakeDrag = this.brake ? 0.055 : 0;
    const thrust = this.fuel > 0 ? this.throttle * 15.5 : 0;
    const drag = 0.0016 * this.speed * this.speed * (1 + flapDrag * 22 + gearDrag * 18) +
      brakeDrag * this.speed;
    const gravityAlongPath = 9.81 * Math.sin(this.pitch);
    this.speed = clamp(this.speed + (thrust - drag - gravityAlongPath) * dt, 6, PLANE.maxSpeed);
    this.fuel = Math.max(0, this.fuel - PLANE.fuelBurn * this.throttle * dt);

    // --- stall ----------------------------------------------------------
    const stallSpeed = PLANE.stallSpeed - this.flaps * 3.2;
    this.stalled = this.speed < stallSpeed;
    this.buffet = lerp(this.buffet, this.stalled ? 1 : 0, dt * 5);
    if (this.stalled) {
      this.pitch = lerp(this.pitch, -0.34, dt * 1.6); // nose drops
      if (!this._stallWarned || this.time - this._stallWarned > 1.4) {
        this._stallWarned = this.time;
        this.events.push({ type: 'stall' });
      }
    }

    // --- heading from bank + rudder -------------------------------------
    const turnRate = (9.81 * Math.tan(clamp(this.roll, -1.25, 1.25))) / Math.max(24, this.speed);
    this.heading = wrapAngle(this.heading + (turnRate + input.yaw * 0.22) * dt);
    this.gForce = 1 / Math.max(0.35, Math.cos(this.roll)) + Math.abs(pitchRate) * 1.4;

    // --- wind & gusts -----------------------------------------------------
    const m = this.mission;
    const gust = Math.sin(this.time * 0.9 + this.windPhase) * 0.6 +
      Math.sin(this.time * 2.7 + this.windPhase * 2) * 0.4;
    const windX = (m.wind + m.gust * gust) * 0.82;   // prevailing westerly
    const windZ = (m.wind * 0.35 + m.gust * gust * 0.5);
    this.windNow = Math.hypot(windX, windZ);

    // --- integrate --------------------------------------------------------
    const horiz = this.speed * Math.cos(this.pitch);
    this.vspeed = this.speed * Math.sin(this.pitch) - (this.stalled ? 7.5 : 0);
    this.x += (Math.sin(this.heading) * horiz + windX) * dt;
    this.z += (-Math.cos(this.heading) * horiz + windZ) * dt;
    this.y += this.vspeed * dt;
    this.y = Math.min(this.y, 2400);
    // Soft world edge: nudge back toward the archipelago.
    const edge = 11200;
    if (Math.abs(this.x) > edge || Math.abs(this.z) > edge) {
      this.events.push({ type: 'edge' });
      this.x = clamp(this.x, -edge, edge);
      this.z = clamp(this.z, -edge, edge);
    }

    // --- combo decay ------------------------------------------------------
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 1;
    }
    for (const ring of this.rings) ring.pulse = Math.max(0, ring.pulse - dt * 1.6);

    this.checkRing(prev);
    this.checkGround();
  }

  checkRing(prev) {
    const ring = this.target;
    if (!ring) return;
    // Signed distance to the ring plane, before and after this step.
    const d0 = (prev.x - ring.x) * ring.nx + (prev.z - ring.z) * ring.nz;
    const d1 = (this.x - ring.x) * ring.nx + (this.z - ring.z) * ring.nz;
    if (d0 === 0 || Math.sign(d0) === Math.sign(d1)) return;
    const t = d0 / (d0 - d1);
    const cx = lerp(prev.x, this.x, t);
    const cz = lerp(prev.z, this.z, t);
    const cy = lerp(prev.y, this.y, t);
    const off = Math.hypot(cx - ring.x, cz - ring.z, cy - ring.y);
    if (off <= PLANE.ringRadius) {
      const centered = off < PLANE.ringRadius * 0.34;
      const points = Math.round((centered ? 800 : 500) * this.combo);
      this.score += points;
      this.ringsHit++;
      if (centered) this.centerHits++;
      ring.hit = true;
      ring.pulse = 1;
      this.ringIndex++;
      this.events.push({
        type: 'ring', points, centered, combo: this.combo,
        left: this.rings.length - this.ringIndex,
      });
      this.combo = Math.min(5, this.combo + 1);
      this.comboTimer = 26;
      if (!this.target) this.events.push({ type: 'final' });
    } else if (off < PLANE.ringRadius * 2.6) {
      this.combo = 1;
      this.comboTimer = 0;
      this.events.push({ type: 'miss', off: Math.round(off) });
    }
  }

  checkGround() {
    const ground = Math.max(0, this.world.heightAt(this.x, this.z));
    const clearance = this.y - ground;
    if (clearance > 2.4) return;
    const rw = WORLD.runway;
    const onRunway = Math.abs(this.x - rw.x) < rw.halfWidth &&
      this.z > rw.zFar - 40 && this.z < rw.zNear + 60;
    const headingErr = Math.abs(wrapAngle(this.heading - rw.heading));
    if (onRunway && this.gear && headingErr < 0.36 && Math.abs(this.roll) < 0.45) {
      if (this.speed > 74) return this.crash('Too fast — she porpoised off the far end.');
      if (this.vspeed < -7.5) return this.crash('Hard arrival. The gear folded like a deckchair.');
      // Judged landing.
      const centerOff = Math.abs(this.x - rw.x);
      const sink = Math.abs(this.vspeed);
      const zoneOff = Math.abs(this.z - (rw.zNear - 320));
      let grade, points;
      if (sink < 1.6 && centerOff < 9) { grade = 'BUTTER'; points = 1500; }
      else if (sink < 3.2 && centerOff < 18) { grade = 'SMOOTH'; points = 1100; }
      else if (sink < 5.2) { grade = 'FIRM'; points = 700; }
      else { grade = 'HEAVY'; points = 400; }
      if (zoneOff < 180) points += 250;
      this.landing = { grade, points, sink, centerOff, zoneOff, speed: this.speed };
      this.score += points;
      this.phase = 'rollout';
      this.y = rw.elev + 2.2;
      this.events.push({ type: 'touchdown', landing: this.landing });
      return;
    }
    if (onRunway && !this.gear) return this.crash('Belly landing — the gear was still up.');
    if (ground <= 0.5) return this.crash('Ditched in the Ember Sea. The mail got wet.');
    if (this.speed < 34 && this.gear && this.vspeed > -4.5 && this.world.slopeAt(this.x, this.z) < 0.22) {
      return this.crash('A forced landing in a meadow. Walkable, but not runway 36.');
    }
    return this.crash('Flew into the island. The island won.');
  }

  crash(reason) {
    this.phase = 'crashed';
    this.endReason = reason;
    this.events.push({ type: 'crash', reason });
  }

  // Score ceiling for grading: every ring centred at max combo is fantasy;
  // grade against a strong-but-human line instead.
  parScore() {
    return this.rings.length * 950 + 1750;
  }

  summary() {
    const timeBonus = Math.max(0, Math.round((this.mission.par - this.time) * 6));
    const fuelBonus = Math.round(this.fuel * 4);
    return { timeBonus, fuelBonus, total: this.score + timeBonus + fuelBonus };
  }
}
