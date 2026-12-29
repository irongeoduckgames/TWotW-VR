// What the tripods do when no player is driving. Runs on the host only.
// They patrol, look and listen. Seen survivors are chased with the heat ray, or the probe is sent in after them.
import * as THREE from 'three';
import { V } from '../shapes.js';
import { LIMIT } from './town.js';

const { clamp } = THREE.MathUtils, flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), pick = l => l[Math.random() * l.length | 0];

export class Brain {
  // rules: the host's game rules, which carry out what the machine decides
  constructor(m, rules) { this.m = m; this.r = rules; this.alert = new Map(); this.mode = 'patrol'; this.t = 0; this.cool = 6; this.probeCool = 0; this.goal = null; this.move = V(0, 0, 0); this.crouch = false; this.last = null; this.scan = Math.random() * 9; this.keep = 30; }

  // How quickly a person is being noticed, 0 when unseen
  notice(b, night) {
    const m = this.m, eye = m.eye, d = flat(b.pos, eye); if (d > 150 || b.gone || b.caged || b.held) return 0;
    const yaw = Math.atan2(b.pos.x - eye.x, b.pos.z - eye.z) - m.loco.yaw - m.head[0], off = Math.abs(Math.atan2(Math.sin(yaw), Math.cos(yaw)));
    const lit = flat(b.pos, m.heat.look ?? m.heat.aim) < 13, still = b.speed < .4 ? .6 : b.speed > 4 ? 1.5 : 1, low = (b.crouch > .5 || b.sink > .25) ? .5 : 1;
    let reach = (night ? 46 : 95) * still * low * this.town.cover(b.pos, b.crouch > .5 || b.sink > .25 ? 1 : 0); if (lit) reach = Math.max(reach, 120 * low * this.town.cover(b.pos, low < 1 ? 1 : 0)); if (b.torch && night) reach = Math.max(reach, 115);
    if (d > reach || (off > 1.05 && d > 26)) return 0; if (!this.town.sees(eye, V(b.pos.x, b.pos.y + .3, b.pos.z))) return 0;
    return clamp(1.5 - d / reach, .25, 1.3) * (lit ? 1.5 : 1);
  }
  get town() { return this.m.town; }
  hear(p, loud) { if (this.mode === 'patrol' && !this.m.busy && flat(p, this.m.loco.pos) < loud) { this.goal = p.clone(); this.mode = 'hunt'; this.t = 16; this.last = p.clone(); } }

  update(dt) {
    const m = this.m, l = m.loco, R = this.r; this.move.set(0, 0, 0); this.crouch = false; m.fire = [false, false];
    if (m.sink > .5 || m.dead) return; if (m.stun > 0) { if (m.probe.held) R.drop(m); this.mode = 'patrol'; if (m.probe.state === 'flying') m.probe.goBack(); if (m.probe.state !== 'docked') m.probe.fly(dt, this.move, 0, l); return; }
    this.cool -= dt; this.probeCool -= dt; this.t -= dt; this.scan += dt; const night = R.night;
    // Eyes
    let best = null, top = 0;
    for (const b of R.prey()) {
      const n = this.notice(b, night), was = this.alert.get(b.id) ?? 0, a = clamp(was + (n ? n * dt * (b.folk ? .35 : .62) * R.skill : -dt * .13), 0, 1.2); this.alert.set(b.id, a); if (n) b.lastSeen = R.time;
      if (n && a > top && (!b.folk || a > .9)) { top = a; best = b; }
    }
    if (best && top >= 1 && (this.mode === 'patrol' || this.mode === 'hunt')) {
      const player = !best.folk; this.last = best.pos.clone();
      if (this.mode === 'patrol' && player && R.time - (this.horned ?? -99) > 14) { this.horned = R.time; R.emit({ k: 'horn', m: m.id }); }
      const d = flat(best.pos, l.pos), hidden = this.town.indoors(best.pos), room = !m.chamber.full && this.probeCool <= 0 && d < 95;
      if (this.cool <= 0 && d < 125) {
        if (room && (hidden || Math.random() < (best.folk ? .5 : .42))) this.sendProbe(best);
        else { this.mode = 'attack'; this.t = 5.4; this.target = best; this.hot = 0; const a = Math.atan2(best.pos.x - l.pos.x, best.pos.z - l.pos.z) + (Math.random() - .5) * 1.4; this.aim = best.pos.clone().add(V(-Math.sin(a) * 15, 0, -Math.cos(a) * 15)); }
      } else { this.mode = 'hunt'; this.goal = best.pos.clone(); this.t = 14; }
    }
    // A tripod that survivors have taken over comes before everything else
    this.foe = R.foe(m); if (this.foe && this.mode !== 'probe') { if (this.mode !== 'duel') { this.mode = 'duel'; this.t = 2; R.emit({ k: 'horn', m: m.id }); } } else if (this.mode === 'duel') { this.mode = 'patrol'; this.goal = null; }
    this[this.mode](dt);
    // Harvest what is in the baskets, one at a time
    if (m.chamber.count && !m.chamber.job) { this.keep -= dt; if (this.keep <= 0 && this.mode !== 'probe') { this.keep = 26; R.emit({ k: 'harvest', m: m.id }); } } else if (!m.chamber.count) this.keep = 32;
    // Look around: sweep the searchlight, or stare at what it is after
    const look = m.heat.look ??= V(0, 0, 0);
    if (this.mode === 'patrol' || (this.mode === 'hunt' && !best)) { const c = this.mode === 'hunt' && this.last && flat(this.last, l.pos) < 80 ? this.last : null, a = l.yaw + Math.sin(this.scan * .55) * .95, r = 46 + 20 * Math.sin(this.scan * .37); if (c) look.set(c.x + Math.sin(this.scan * .9) * 11, 0, c.z + Math.cos(this.scan * .7) * 11); else look.set(l.pos.x + Math.sin(a) * r, 0, l.pos.z + Math.cos(a) * r); }
    else if (this.mode === 'duel') look.copy(this.foe.loco.hub); else if (this.mode === 'attack') look.copy(this.aim); else if (this.mode === 'probe') look.copy(m.probe.pos).setY(0); else if (best) look.copy(best.pos);
    m.lookAt(look); if (this.mode !== 'attack' && this.mode !== 'duel') m.heat.aim.lerp(look, 1 - Math.exp(-2 * dt));
  }

  walkTo(p, stop, pace) {
    const l = this.m.loco, dx = p.x - l.pos.x, dz = p.z - l.pos.z, d = Math.hypot(dx, dz); if (d < stop) return true; this.move.set(dx / d, 0, dz / d).multiplyScalar(pace);
    for (const o of this.r.machines) if (o !== this.m && o.active) { const x = l.pos.x - o.loco.pos.x, z = l.pos.z - o.loco.pos.z, k = Math.hypot(x, z); if (k < 46) this.move.add(V(x / (k || 1), 0, z / (k || 1)).multiplyScalar((46 - k) / 30)); } return false;
  }
  patrol() {
    const flare = this.r.flare(this.m.loco.pos); if (flare) { this.goal = flare.clone(); this.mode = 'hunt'; this.t = 15; this.last = flare.clone(); return; }
    if (!this.goal || this.t < -25 || this.walkTo(this.goal, 14, this.r.night ? .55 : .68)) {
      // Wander from place to place, drifting towards where the survivors are
      const p = this.r.prey().filter(b => !b.folk), near = p.length && Math.random() < .55 ? pick(p).pos : null, a = Math.random() * 6.28, r = near ? 25 + Math.random() * 45 : Math.random() * 140; this.t = 0;
      this.goal = V(clamp((near?.x ?? 0) + Math.sin(a) * r, -LIMIT + 12, LIMIT - 12), 0, clamp((near?.z ?? 0) + Math.cos(a) * r, -LIMIT + 12, LIMIT - 12));
    }
  }
  hunt() {
    if (this.t < 0) { this.mode = 'patrol'; this.goal = null; return; } if (this.last) this.goal = this.last; this.walkTo(this.goal, 34, .85);
    // Lost sight of someone next to a house: have a look inside
    const o = this.last && this.probeCool <= 0 && this.cool <= 0 && this.t < 10 && flat(this.last, this.m.loco.pos) < 70 && this.town.houseAt(this.last.x, this.last.z, 3); if (o && !o.gone && !this.m.chamber.full) this.sendProbe(null, o);
  }
  attack(dt) {
    const m = this.m, b = this.target; this.hot += dt; if (this.t < 0 || m.busy) { this.mode = 'hunt'; this.t = 12; this.cool = 4.5 / this.r.skill; return; }
    // The beam lands short and chases, a little slower than someone at a full run
    if (!b.gone && !b.caged && !b.held && this.town.sees(m.eye, V(b.pos.x, b.pos.y + .3, b.pos.z))) this.last = b.pos.clone();
    if (this.hot > 1.3) { const d = V().subVectors(this.last, this.aim).setY(0), s = 5.1 * this.r.skill * dt; this.aim.add(d.clampLength(0, s)); this.aim.y = this.town.heightAt(this.aim.x, this.aim.z); m.fire = [true, true]; }
    m.heat.aim.copy(this.aim); if (flat(this.last, m.loco.pos) > 75) this.walkTo(this.last, 60, .5);
  }
  // Fight another tripod: keep a distance, fire in bursts, sway off target
  duel(dt) {
    const m = this.m, f = this.foe, d = flat(f.loco.hub, m.loco.pos), s = this.scan; this.walkTo(f.loco.pos, 62, .8); if (this.t < -3.6) this.t = 2.6 / this.r.skill;
    const off = 11 / this.r.skill; m.heat.aim.lerp(V(f.loco.hub.x + Math.sin(s * 1.3) * off, f.loco.hub.y + 3 + Math.sin(s * 1.9) * off, f.loco.hub.z + Math.cos(s * 1.1) * off), 1 - Math.exp(-5 * dt)); if (this.t < 0 && d < 140) m.fire = [true, true];
  }
  sendProbe(b, house = null) {
    const m = this.m, l = m.loco, p = m.probe; this.mode = 'probe'; this.t = 30; this.target = b; this.house = house ?? (b && this.town.indoors(b.pos)); this.stage = 0; this.lost = 0; this.checked = 0;
    p.state = 'flying'; p.pos.copy(l.hub).add(V(0, -3, 0)); p.vel.set(0, -4, 0); p.dir.set(Math.sin(l.yaw), -.4, Math.cos(l.yaw)).normalize(); p.setLights(true); this.r.emit({ k: 'probe', m: m.id }); this.hp = 3;
  }
  // Someone hit it with an axe
  hurt() { if (this.mode !== 'probe' || --this.hp > 0) return false; this.r.drop(this.m); this.stage = 9; this.probeCool = 35; return true; }
  probe(dt) {
    const m = this.m, p = m.probe, l = m.loco, R = this.r; this.crouch = true;
    if (p.state === 'docked') { this.mode = 'hunt'; this.t = 8; this.cool = 3; this.probeCool = Math.max(this.probeCool, 9); return; }
    if (p.state === 'returning') { if (p.fly(dt, this.move, 0, l)) R.docked(m); return; }
    const home = () => { const o = this.town.indoors(p.pos); if (o) { const at = flat(p.pos, o.step) > 1.1 && !this.leaving ? o.step : o.out; if (p.seek(dt, at, 6, l) < 1) this.leaving = true; } else { this.leaving = false; p.goBack(); } };
    if (this.stage === 9 || this.t < 0 || p.held) return home(); this.leaving = false;
    // Look for the nearest person it can see
    let seen = null, near = 11; for (const b of R.prey()) { const d = b.pos.distanceTo(p.pos); if (d > near) continue; const f = V().subVectors(b.pos, p.pos).normalize(); if (d > 3 && f.dot(p.dir) < .35) continue; if (this.town.cover(b.pos, b.crouch > .5 || b.sink > .25 ? 1 : 0) < .2 && d > 2.6) continue; if (!this.town.sees(p.pos, b.pos)) continue; near = d; seen = b; }
    if (seen) { this.target = seen; this.last = seen.pos.clone(); this.lost = 0; p.grabbing = near < 4.2; const at = this.town.indoors(seen.pos), here = this.town.indoors(p.pos); if (!at || at === here) { p.seek(dt, V(seen.pos.x, seen.pos.y + .5, seen.pos.z), 7.4, l); if (near < 2.1 && R.grab(m, seen)) this.t = 20; return; } this.house = at; }
    else p.grabbing = false;
    this.lost += dt; const o = this.house;
    if (o && !o.gone) {
      if (this.stage === 0) { const high = V(o.out.x, Math.max(1.6, Math.min(26, flat(p.pos, o.out) * .8)), o.out.z); if (p.seek(dt, high, 11, l, o.step) < 1.2) this.stage = 1; }
      else if (this.stage === 1) { if (p.seek(dt, o.step, 5, l) < .8) { this.stage = 2; this.checked = 0; } }
      else { const at = o.rooms[this.checked % o.rooms.length], a = R.time * 1.1; if (p.seek(dt, at, 3, l, V(p.pos.x + Math.sin(a) * 3, p.pos.y - .5, p.pos.z + Math.cos(a) * 3)) < .9) { this.dwell = (this.dwell ?? 0) + dt; if (this.dwell > 2.2) { this.dwell = 0; this.checked++; } } if (this.checked >= o.rooms.length) this.stage = 9; }
      return;
    }
    const to = this.last ?? this.target?.pos ?? l.pos, d = p.seek(dt, V(to.x, Math.max(1.7, Math.min(24, flat(p.pos, to) * .7)), to.z), 10.5, l, V(to.x, 1, to.z)); if (d < 2 && this.lost > 5) { this.stage = 9; } else if (d < 2) p.dir.applyAxisAngle(V(0, 1, 0), dt * 1.5);
  }
}
