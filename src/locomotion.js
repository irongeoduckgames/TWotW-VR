// Procedural walking. There are no animation clips here: each foot stays planted on the
// ground until the body has moved too far from it, then it finds a new foothold and steps.
// The body height and lean come from where the feet are. This file only does maths, no drawing.
import * as THREE from 'three';

const { clamp, lerp, damp, smoothstep } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0);

export const LEG = {
  sleeve: 9,      // rigid upper section
  tentacle: 44.5, // flexible lower section, constant length
  ankle: 5.5,     // height of the ankle above the toes
};

export const TUNE = {
  walk: 13, run: 25, crouchWalk: 8,       // metres per second
  turn: .8,                               // radians per second
  stand: 52, crouch: 23,                  // hub height above the feet
  footStand: 14, footCrouch: 25,          // how far out the feet are placed
  stepWalk: .85, stepRun: .55,            // seconds per step
  lift: 5,                                // foot clearance over the ground it crosses
  maxClimb: 24,                           // tallest thing a foot will step onto
};

// Where each leg joins the hub (relative to the hub centre) and the direction it points.
const MOUNTS = [
  { at: [0, 0, -1.9], dir: [0, -1] },
  { at: [2, 0, .1], dir: [.97, .24] },
  { at: [-2, 0, .1], dir: [-.97, .24] },
];

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export class Locomotion {
  constructor(heightAt, limit = Infinity) {
    this.heightAt = heightAt; this.limit = limit;
    this.pos = new THREE.Vector3();          // hub centre
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.yawRate = 0;
    this.crouch = 0;                         // 0 standing, 1 crouched
    this.hubVel = 0; this.speed = 0;
    this.quat = new THREE.Quaternion();
    this.pitch = 0; this.roll = 0;
    this.sway = new THREE.Vector3();
    this.impact = 0;                         // jolt from the last footfall, for the camera
    this.legs = MOUNTS.map(m => ({
      mount: new THREE.Vector3(...m.at), dir: new THREE.Vector3(m.dir[0], 0, m.dir[1]).normalize(),
      foot: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(),
      swing: -1, dur: 1, apex: 0, planted: true,
      joint: new THREE.Vector3(), knee: new THREE.Vector3(), ankle: new THREE.Vector3(),
      aim: new THREE.Vector3(0, 0, 1), p1: new THREE.Vector3(), p2: new THREE.Vector3(),
    }));
    this.reset();
  }

  reset() {
    this.pos.set(0, 0, 0); this.vel.set(0, 0, 0); this.yaw = 0; this.crouch = 0; this.hubVel = 0;
    this.pitch = this.roll = 0; this.sway.set(0, 0, 0);
    for (const l of this.legs) { l.swing = -1; l.planted = true; this.home(l, l.foot); l.foot.y = this.heightAt(l.foot.x, l.foot.z); }
    this.pos.y = TUNE.stand + this.legs.reduce((s, l) => s + l.foot.y, 0) / 3;
    this.solve();
  }

  // Resting spot for a foot, given where the body is now
  home(l, out) {
    const r = lerp(TUNE.footStand, TUNE.footCrouch, this.crouch);
    return out.copy(l.dir).multiplyScalar(r).applyAxisAngle(UP, this.yaw).add(this.pos).setY(0);
  }

  // Look around the wanted spot for ground that is flat enough and within reach
  foothold(l, x, z) {
    const h = this.heightAt, ref = this.pos.y - lerp(TUNE.stand, TUNE.crouch, this.crouch);
    let best = Infinity, bx = x, bz = z;
    for (let ring = 0; ring < 4; ring++) {
      const r = ring * 2.5, n = ring ? 8 : 1;
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2 + ring * .4, cx = x + Math.sin(a) * r, cz = z + Math.cos(a) * r, y = h(cx, cz);
        let rough = 0, wall = 0;
        for (let k = 0; k < 6; k++) {
          const b = k * Math.PI / 3, s = Math.sin(b), c = Math.cos(b);
          rough = Math.max(rough, Math.abs(h(cx + s * 2.3, cz + c * 2.3) - y));
          wall = Math.max(wall, h(cx + s * 4, cz + c * 4) - y);
        }
        let cost = r + Math.max(0, rough - .6) * 6 + Math.max(0, wall - 3) * .8;
        if (y - ref > TUNE.maxClimb) cost += 200;
        if (cost < best) { best = cost; bx = cx; bz = cz; }
      }
      if (best <= r) break;
    }
    return l.to.set(bx, h(bx, bz), bz);
  }

  startStep(l, dur) {
    l.from.copy(l.foot); l.swing = 0; l.dur = dur; l.planted = false;
    this.aimStep(l);
  }

  aimStep(l) {
    // Aim ahead, so the foot lands in front and the body passes over it
    const lead = l.dur * (1 - l.swing) + l.dur * .95;
    const t = this.home(l, new THREE.Vector3());
    const turn = clamp(this.yawRate * lead, -.6, .6);
    t.sub(this.pos).applyAxisAngle(UP, turn).add(this.pos).addScaledVector(this.vel, lead);
    this.foothold(l, t.x, t.z);
    // Highest ground on the way, so the foot swings over it
    let top = Math.max(l.from.y, l.to.y);
    for (let i = 1; i < 12; i++) top = Math.max(top, this.heightAt(lerp(l.from.x, l.to.x, i / 12), lerp(l.from.z, l.to.z, i / 12)));
    const apex = top + TUNE.lift * lerp(1, .7, this.crouch);
    l.apex = l.swing === 0 ? apex : Math.max(l.apex, apex);
  }

  // move: wanted direction in the world (length 0..1)
  update(dt, move, run, crouching) {
    this.crouch = damp(this.crouch, crouching ? 1 : 0, 1.7, dt);
    this.impact = damp(this.impact, 0, 5, dt);
    const T = TUNE, amount = Math.min(1, move.length());

    // Turn towards the wanted direction, and pick up speed as the body lines up
    let rate = 0, facing = 1;
    if (amount > .05) {
      const diff = wrap(Math.atan2(move.x, move.z) - this.yaw);
      rate = clamp(diff * 1.8, -T.turn, T.turn);
      facing = .25 + .75 * Math.max(0, Math.cos(diff));
    }
    this.yawRate = damp(this.yawRate, rate, 4, dt);
    this.yaw = wrap(this.yaw + this.yawRate * dt);

    // Never outrun the legs: slow down if a planted foot is being left behind
    let strain = 0;
    const home = new THREE.Vector3();
    for (const l of this.legs) if (l.planted) {
      this.home(l, home);
      strain = Math.max(strain, ((home.x - l.foot.x) * this.vel.x + (home.z - l.foot.z) * this.vel.z) / (this.speed || 1));
    }
    const top = lerp(run ? T.run : T.walk, run ? T.crouchWalk * 1.5 : T.crouchWalk, this.crouch);
    const goal = move.clone().setY(0).multiplyScalar(top * facing * (1 - smoothstep(strain, 20, 30)));
    this.vel.x = damp(this.vel.x, goal.x, 1.6, dt);
    this.vel.z = damp(this.vel.z, goal.z, 1.6, dt);
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    for (const a of ['x', 'z']) {
      this.pos[a] += this.vel[a] * dt;
      if (Math.abs(this.pos[a]) > this.limit) { this.pos[a] = clamp(this.pos[a], -this.limit, this.limit); this.vel[a] = 0; }
    }
    this.speed = Math.hypot(this.vel.x, this.vel.z);

    this.stepLegs(dt, amount);
    this.balance(dt);
    this.solve();
  }

  stepLegs(dt, amount) {
    const T = TUNE, pace = clamp((this.speed - T.crouchWalk) / (T.run - T.crouchWalk), 0, 1);
    for (const l of this.legs) {
      if (l.swing < 0) continue;
      l.swing += dt / l.dur;
      if (l.swing < .6) this.aimStep(l);
      if (l.swing >= 1) {
        l.foot.copy(l.to); l.swing = -1; l.planted = true;
        this.impact = Math.min(1, this.impact + .5 + .5 * pace);
        continue;
      }
      // Lift first, travel, then come down onto the spot
      const t = l.swing, go = smoothstep(t, .08, .92);
      l.foot.lerpVectors(l.from, l.to, go);
      const rise = smoothstep(t, 0, .4), fall = smoothstep(t, .55, 1);
      l.foot.y = lerp(lerp(l.from.y, l.apex, rise), l.to.y, fall);
    }
    // Only one leg is in the air at a time, so two always hold the machine up
    if (this.legs.some(l => l.swing >= 0)) return;
    const moving = this.speed > 1.5, home = new THREE.Vector3();
    let pick = null, worst = moving ? 1 : 2.2;
    for (const l of this.legs) {
      this.home(l, home);
      const dx = home.x - l.foot.x, dz = home.z - l.foot.z;
      let err = Math.hypot(dx, dz);
      if (moving) err = Math.max((dx * this.vel.x + dz * this.vel.z) / this.speed, err * .55);
      if (err > worst) { worst = err; pick = l; }
    }
    if (pick) this.startStep(pick, lerp(T.stepWalk, T.stepRun, pace));
  }

  balance(dt) {
    const T = TUNE;
    // Height: ride above the average foothold, but stay within reach of every foot
    let sum = 0, cap = Infinity, wsum = 0;
    const spread = lerp(T.footStand, T.footCrouch, this.crouch);
    for (const l of this.legs) {
      const f = l.planted ? l.foot : l.to;
      sum += f.y; wsum++;
      const flat = Math.max(0, Math.hypot(f.x - this.pos.x, f.z - this.pos.z) - 9);
      cap = Math.min(cap, f.y + LEG.ankle + Math.sqrt(Math.max(0, (LEG.tentacle * .985) ** 2 - flat * flat)) + 5.5);
    }
    let want = sum / wsum + lerp(T.stand, T.crouch, this.crouch) - Math.min(2, this.speed * .08);
    want = Math.min(want, cap);
    // Never let the hull rest on something it is standing over
    let under = -Infinity;
    for (let i = 0; i < 9; i++) { const a = i * Math.PI / 4, r = i < 8 ? 7 : 0; under = Math.max(under, this.heightAt(this.pos.x + Math.sin(a) * r, this.pos.z + Math.cos(a) * r)); }
    want = Math.max(want, under + 11);
    const k = 9, c = 2 * Math.sqrt(k) * .9;
    this.hubVel += ((want - this.pos.y) * k - this.hubVel * c) * dt;
    this.pos.y += this.hubVel * dt;

    // Lean with the ground under the feet, into acceleration, and over the standing legs
    const fwd = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), side = new THREE.Vector3(fwd.z, 0, -fwd.x);
    const y = this.legs.map(l => l.planted ? l.foot.y : l.to.y);
    const slopeF = ((y[1] + y[2]) / 2 - y[0]) / (spread * 1.25), slopeS = (y[1] - y[2]) / (spread * 1.94);
    const air = this.legs.find(l => !l.planted), off = new THREE.Vector3();
    if (air) off.copy(air.dir).applyAxisAngle(UP, this.yaw).multiplyScalar(-1.1 * Math.sin(Math.PI * clamp(air.swing, 0, 1)));
    this.sway.lerp(off, 1 - Math.exp(-3 * dt));
    const drive = this.vel.dot(fwd) / T.run;
    this.pitch = damp(this.pitch, clamp(-slopeF * .4, -.22, .22) + drive * .07, 2.5, dt);
    this.roll = damp(this.roll, clamp(slopeS * .4, -.2, .2) - this.sway.dot(side) * .025, 2.5, dt);
  }

  // Turn body and foot positions into a curve for each leg
  solve() {
    this.quat.setFromEuler(new THREE.Euler(this.pitch, this.yaw, this.roll, 'YXZ'));
    this.hub ??= new THREE.Vector3();
    this.hub.copy(this.pos).add(this.sway);
    for (const l of this.legs) {
      l.joint.copy(l.mount).applyQuaternion(this.quat).add(this.hub);
      const out = l.dir.clone().applyAxisAngle(UP, this.yaw);
      const fx = l.foot.x - l.joint.x, fz = l.foot.z - l.joint.z;
      // The sleeve points mostly along its mount, partly at the foot
      const aim = out.clone().multiplyScalar(16).add(new THREE.Vector3(fx, 0, fz).multiplyScalar(.6)).normalize();
      // and lifts up like a spider's leg as the body gets close to the foot
      const drop = l.joint.y - l.foot.y, el = lerp(.62, -.68, smoothstep(drop, 14, 54));
      l.aim.copy(aim).multiplyScalar(Math.cos(el)).setY(Math.sin(el));
      l.knee.copy(l.joint).addScaledVector(l.aim, LEG.sleeve);
      l.ankle.copy(l.foot).addScaledVector(aim, .4); l.ankle.y += LEG.ankle;
      // Bow the tentacle outwards until its length comes out right
      const tip = aim.clone().multiplyScalar(.25).setY(1).normalize();
      let lo = .5, hi = 70;
      for (let i = 0; i < 16; i++) {
        const b = (lo + hi) / 2;
        l.p1.copy(l.knee).addScaledVector(l.aim, b); l.p2.copy(l.ankle).addScaledVector(tip, b * .8);
        if (curveLength(l) < LEG.tentacle) lo = b; else hi = b;
      }
    }
  }
}

export function curvePoint(l, t, out) {
  const s = 1 - t, a = s * s * s, b = 3 * s * s * t, c = 3 * s * t * t, d = t * t * t, k = l.knee, p = l.p1, q = l.p2, e = l.ankle;
  return out.set(a * k.x + b * p.x + c * q.x + d * e.x, a * k.y + b * p.y + c * q.y + d * e.y, a * k.z + b * p.z + c * q.z + d * e.z);
}

const A = new THREE.Vector3(), B = new THREE.Vector3();
export function curveLength(l, n = 18) {
  let sum = 0; A.copy(l.knee);
  for (let i = 1; i <= n; i++) { curvePoint(l, i / n, B); sum += B.distanceTo(A); A.copy(B); }
  return sum;
}
