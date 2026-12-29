// The host's side of the game: time, tripod arrivals, loot, damage, and who wins.
// Everything that happens is announced with emit(), and every browser (the host's included) then carries it out in the same way.
import * as THREE from 'three';
import { V } from '../shapes.js';
import { Brain } from './brain.js';
import { round } from './net.js';
import { random } from './town.js';
import { WRECK } from './machine.js';

export const DAY = 270, DUSK = .62, NIGHT = .7; // seconds per day, and when it gets dark
export const LEVELS = { easy: { skill: .78, most: 2 }, normal: { skill: 1, most: 3 }, hard: { skill: 1.22, most: 3 } };
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), LOOT = { house: 3, shop: 7, barn: 3, church: 4, post: 6 };
const KIND = { house: ['food', 'water', 'water', 'food', 'med', 'flare', 'food', 'water', 'axe'], shop: ['food', 'food', 'water', 'water', 'med', 'flare'], barn: ['axe', 'flare', 'grenade', 'water', 'rocket'], church: ['med', 'water', 'food', 'grenade'], post: ['grenade', 'med', 'grenade', 'rocket', 'axe', 'rocket'] };
const CRATE = ['rocket', 'rocket', 'grenade', 'med', 'food', 'water'];

export class Rules {
  constructor({ town, crowd, machines, loot, emit }) { Object.assign(this, { town, crowd, machines, loot, emit }); this.thrown = []; this.flares = []; this.brains = new Map(); }

  // drivers: map of player id → true for those who drive a tripod
  begin({ days = 3, level = 'normal' }, driver, demo = false) {
    this.days = days; this.demo = demo; const l = LEVELS[level] ?? LEVELS.normal; this.skill = l.skill; this.most = l.most; this.time = 0; this.day = 0; this.over = false; this.ending = 0; this.driver = driver; this.nextLoot = 1; this.nextThrow = 1;
    this.thrown = []; this.flares = []; this.brains.clear(); this.waits = [driver !== null ? 2 : demo ? .1 : 40, 0, 0]; this.crowd.onBurn = (b, dir) => this.burn(b, dir); this.stomped = new Map(); this.kills = 0; for (const b of this.crowd.bodies) b.struck = b.chopped = undefined; this.nextDrop = DAY * .3; this.crates = []; this.folk0 = this.crowd.folk.length;
  }
  get night() { const t = this.time / DAY % 1; return t > NIGHT - .03 && t < .97; }
  prey() { return this.crowd.bodies.filter(b => b.kind === 'person' && !b.gone && !b.held && !b.caged && (b.folk || b.used)); }
  survivors() { return this.crowd.players; }

  makeLoot(rnd = Math.random, share = 1) {
    const out = [], taken = new Set([...this.loot.list.values()].map(i => `${round(i.pos.x)},${round(i.pos.z)}`));
    for (const o of this.town.houses) { if (o.gone) continue; let n = LOOT[o.type]; for (const p of o.spots) { if (n <= 0) break; if (taken.has(`${round(p.x)},${round(p.z)}`) || rnd() > share * .8) continue; n--; const l = KIND[o.type]; out.push([this.nextLoot++, l[rnd() * l.length | 0], round(p.x), round(p.y + .09), round(p.z)]); } }
    return out;
  }

  update(dt) {
    if (this.over) return; this.time += dt; const day = Math.floor(this.time / DAY);
    if (this.demo) this.time = Math.min(this.time, DAY * .3);
    if (day > this.day && !this.ending) {
      this.day = day; if (day >= this.days) { this.ending = .001; for (const m of this.machines) if (m.active && !m.dead) { if (m.tame) this.out(m); this.emit({ k: 'kill', m: m.id, why: 'sick' }); } this.emit({ k: 'cured' }); }
      else { this.emit({ k: 'dawn', day }); this.emit({ k: 'stock', l: this.makeLoot(Math.random, .55) }); for (const b of this.crowd.folk) if (b.gone && this.survivors().length) { this.crowd.place(b); this.emit({ k: 'folk', b: b.id }); } }
    }
    if (this.ending) { this.ending += dt; if (this.ending > 8) this.finish(true); return; }
    this.arrivals(dt); if (!this.demo) this.supplies(dt);
    for (const m of this.machines) {
      if (!m.active) continue; this.brains.get(m.id)?.update(dt); this.harm(m, dt); if ((m.quiet += dt) > 6 && !m.dead && m.stun <= 0) m.guard = Math.min(100, m.guard + 8 * dt);
      if (m.dead > 2.3 && !m.crashed) { m.crashed = true; const p = V(m.loco.pos.x, 2, m.loco.pos.z); this.shove(p, 7, 40); this.crush(p, 9, 9); }
    }
    this.fly(dt); this.check(dt);
  }

  // The tripod this player is driving, whether it was theirs from the start or taken
  piloted(id) { return this.machines.find(m => m.active && !m.dead && m.driver === id && id !== null); }
  foe(m) { let best = null, near = 190; for (const o of this.machines) { if (o === m || !o.active || o.dead || o.sink > 1 || o.tame === m.tame) continue; const d = flat(o.loco.pos, m.loco.pos); if (d < near) { near = d; best = o; } } return best; }
  arrivals(dt) {
    const mine = this.machines.filter(m => m.active && m.tame).length, want = this.demo ? 1 : Math.min(this.machines.length, Math.min(this.most, this.day + 1) + mine), villain = this.driver !== null && !this.piloted(this.driver); let placed = false;
    for (const m of this.machines) {
      if (m.id >= want) continue; if (m.active && (!m.dead || m.dead < WRECK)) { this.waits[m.id] = Math.max(this.waits[m.id], villain ? 1 : 30); continue; }
      if ((this.waits[m.id] -= dt) > 0) continue;
      const p = this.prey().filter(b => !b.folk); let best = null, score = -1e9;
      for (let i = 0; i < 30; i++) { const x = (Math.random() - .5) * 270, z = (Math.random() - .5) * 270, d = Math.min(...p.map(b => Math.hypot(b.pos.x - x, b.pos.z - z)), 200), c = Math.min(...this.machines.filter(o => o.active).map(o => Math.hypot(o.loco.pos.x - x, o.loco.pos.z - z)), 200); const o = this.town.houseAt(x, z, 9); const s = -Math.abs(d - 105) + Math.min(c, 90) - (o ? 80 : 0); if (s > score) { score = s; best = [x, z]; } }
      if (this.demo) best = [30, -8]; const driver = villain && !placed ? this.driver : null; placed ||= driver !== null; this.waits[m.id] = 1e9; this.emit({ k: 'emerge', m: m.id, x: round(best[0]), z: round(best[1]), yaw: round(p.length ? Math.atan2(p[0].pos.x - best[0], p[0].pos.z - best[1]) : 0), d: driver });
      this.waits[m.id] = 0; if (driver === null) this.brains.set(m.id, new Brain(m, this)); else this.brains.delete(m.id);
    }
  }
  // The driver left: the AI takes over
  orphan() { const m = this.piloted(this.driver); this.driver = null; if (m) { m.driver = null; this.brains.set(m.id, new Brain(m, this)); } }
  // Nobody is at the controls of a taken tripod any more
  abandon(id) { const m = this.piloted(id); if (m?.tame) { this.emit({ k: 'kill', m: m.id, why: 'empty' }); } }
  // The pilot climbs down
  out(m) { const p = V(m.loco.pos.x + Math.sin(m.loco.yaw) * 9, 1, m.loco.pos.z + Math.cos(m.loco.yaw) * 9); this.town.push(p, .5, .3, 1.8); this.emit({ k: 'leave', m: m.id, b: m.driver, p: [round(p.x), round(this.town.floorAt(p.x, p.z, 1) + .9), round(p.z)] }); }
  // Wear down a tripod: first the shield, then the hull
  strike(m, n, why, by) {
    if (m.dead || m.sink > 5) return; m.quiet = 0; if (m.guard > 0 && m.stun <= 0) { m.guard = Math.max(0, m.guard - n); return; }
    m.hp -= n; if (m.hp <= 0) this.bring(m, why, by);
  }
  bring(m, why, by) { if (m.dead) return; const b = m.tame ? this.crowd.byId.get(m.driver) : null; if (!m.tame) this.kills++; this.drop(m); this.emit({ k: 'kill', m: m.id, why, by }); this.brains.delete(m.id); if (b) this.free(b, true); }

  // ---------- destruction ----------
  // Break what is within r of p: pieces of buildings, trees and poles. f: how hard the pieces fly.
  crush(p, r, f, burnt = false) {
    for (const o of this.town.houses) { if (o.gone || flat(o, p) > o.r + r) continue; this.tear(o, this.town.touched(o, p, r), p, f); }
    for (const i of this.town.standing(p, Math.max(1.6, r * .7))) { const [x, z] = this.town.posts[i]; this.emit({ k: 'tree', i, a: round(Math.atan2(x - p.x, z - p.z)), c: burnt ? 1 : 0 }); }
  }
  tear(o, c, p, f) { if (!c.length) return; this.emit({ k: 'break', h: o.id, c, p: p.toArray().map(v => round(v)), f }); if (this.town.weak(o)) this.fall(o); }
  // Rubble landing on people
  rubble(p, v, size) { for (const b of this.survivors()) { if (b.gone || b.held || b.caged || b.state === 'ko' || b.pos.distanceTo(p) > 1 + size * .5 || this.time - (b.struck ?? -9) < 1.2 || this.time - (b.chopped ?? -9) < 4) continue; b.struck = this.time; this.emit({ k: 'hurt', b: b.id, n: Math.min(30, Math.round(v * size * 1.6)), why: 'rubble' }); } }

  supplies(dt) {
    if (this.time > this.nextDrop) {
      this.nextDrop += DAY * .75; const p = this.survivors().filter(b => !b.gone), at = p.length ? p[Math.random() * p.length | 0].pos : V(0, 0, 0); let x = 0, z = 0;
      for (let i = 0; i < 40; i++) { const a = Math.random() * 6.28, r = 45 + Math.random() * 55; x = at.x + Math.sin(a) * r; z = at.z + Math.cos(a) * r; if (Math.abs(x) < 150 && Math.abs(z) < 150 && !this.town.houseAt(x, z, 4) && !this.town.standing({ x, z }, 4).length) break; }
      x = round(Math.max(-150, Math.min(150, x))); z = round(Math.max(-150, Math.min(150, z))); this.emit({ k: 'supply', x, z }); this.crates.push({ x, z, left: 15 });
    }
    for (const c of this.crates) if ((c.left -= dt) <= 0) { c.done = true; this.emit({ k: 'stock', l: CRATE.map((k, i) => [this.nextLoot++, k, round(c.x + Math.sin(i * 1.047) * 1.5), .12, round(c.z + Math.cos(i * 1.047) * 1.5)]) }); for (const n of this.brains.values()) n.hear(V(c.x, 0, c.z), 110); }
    this.crates = this.crates.filter(c => !c.done);
  }


  // Feet and heat rays
  harm(m, dt) {
    if (m.dead) return; const l = m.loco;
    if (m.sink < 1) for (const g of l.legs) {
      const slam = g.planted && g.wasUp; g.wasUp = !g.planted;
      if (slam) { const o = this.town.houseAt(g.foot.x, g.foot.z); if (o || this.town.standing(g.foot, 2.2).length) this.crush(V(g.foot.x, g.foot.y + 1, g.foot.z), 2.9, 5); }
      for (const b of this.crowd.bodies) {
        if (b.gone || b.held || b.caged || (b.kind === 'person' && !b.folk && !b.used)) continue; const dx = b.pos.x - g.foot.x, dz = b.pos.z - g.foot.z, d = Math.hypot(dx, dz); if (m.tame && b.kind === 'person') continue; if (d > 2.4 + b.r * .5 || Math.abs(b.pos.y - b.half - g.foot.y) > 2.2 || (g.planted && !slam)) continue;
        if (this.time - (this.stomped.get(b.id) ?? -9) < 1.5) continue; this.stomped.set(b.id, this.time); const k = 7 / (d || 1); this.knock(b, dx * k, 5, dz * k, slam ? 45 : 20, 'stomp');
      }
    }
    m.fire.forEach((f, i) => { const r = m.heat.rays[i]; if (!f || r.on < .6 || !r.solid || m.busy) return; if (r.foe) { this.strike(r.foe, 7 * dt, 'shot', m.driver ?? undefined); return; }
      if ((r.cut = (r.cut ?? 0) - dt) <= 0) { r.cut = .16; this.crush(r.hit, 1.7, 4, true); } if (m.tame) return;
      // Heat close to the beam hurts as well
      r.tick = (r.tick ?? 0) - dt; if (r.tick > 0) return; r.tick = .3; for (const b of this.survivors()) { if (b.gone || b.held || b.caged) continue; const d = Math.hypot(b.pos.x - r.hit.x, b.pos.z - r.hit.z); if (d < 4.6 && Math.abs(b.pos.y - r.hit.y) < 5) this.emit({ k: 'hurt', b: b.id, n: Math.round(11 - d * 1.6), why: 'burn' }); } });
  }
  knock(b, x, y, z, n, why) { if (b.kind === 'person' && !b.folk) this.emit({ k: 'hurt', b: b.id, n, v: [round(x), round(y), round(z)], why }); else this.crowd.throw(b, x, y, z); }
  // The whole building comes down
  fall(o) { if (!o.gone) { this.emit({ k: 'house', h: o.id, n: 0 }); for (const b of this.prey()) if (flat(b.pos, o) < o.r && this.town.houseAt(b.pos.x, b.pos.z)) this.knock(b, 0, 2, 0, 30, 'rubble'); for (const i of [...this.loot.list.values()]) if (this.town.houseAt(i.pos.x, i.pos.z) === o) this.emit({ k: 'loot', i: i.id, by: -1 }); } }
  wreck(o) { this.fall(o); }

  burn(b, dir) {
    if (b.kind === 'person') { if (b.folk || b.used) { this.emit({ k: 'ash', b: b.id }); if (!b.folk) this.emit({ k: 'dead', b: b.id, why: 'ash' }); } return ''; }
    if (b.cool > 0) return ''; b.cool = 1.4; this.emit({ k: 'char', b: b.id }); this.crowd.throw(b, dir.x * 5, 8, dir.z * 5); this.shove(b.pos, 7, 28, b); return '';
  }
  shove(p, reach, hurt, skip) { for (const b of this.crowd.bodies) { if (b === skip || b.gone || b.held || b.caged || (!b.mesh && !b.folk && !b.used)) continue; const d = V().subVectors(b.pos, p), l = d.length(); if (l > reach) continue; const k = 1 - l / reach; d.multiplyScalar((8 * k + 2) / (l || 1)); this.knock(b, d.x, 3 + 4 * k, d.z, Math.round(hurt * k + 4), 'blast'); } }

  // ---------- probe and chamber ----------
  grab(m, b) { if (m.probe.held || b.gone || b.held || b.caged || m.probe.state !== 'flying') return false; this.emit({ k: 'grab', m: m.id, b: b.id }); return true; }
  drop(m) { if (m.probe.held) this.emit({ k: 'drop', m: m.id }); }
  docked(m) { const b = m.probe.held ?? m.carried; if (b && b.kind === 'person' && !m.chamber.full) this.emit({ k: 'cage', m: m.id, b: b.id }); else if (b) this.emit({ k: 'drop', m: m.id, b: b.id }); }
  flare(p) { let best = null, near = 130; for (const f of this.flares) { const d = flat(f.p, p); if (d < near && !f.seen?.has(p)) { near = d; best = f; } } if (!best || near < 24) return null; return best.p; }

  // ---------- what players ask for ----------
  ask(id, q) {
    const b = this.crowd.byId.get(id), m = this.piloted(id), drives = !!m; if (!b || this.over) return;
    if (q.a === 'pick') { const i = this.loot.list.get(q.i); if (i && !b.gone && b.used && i.pos.distanceTo(b.pos) < 5) this.emit({ k: 'loot', i: i.id, by: id }); }
    else if (q.a === 'throw' && ['grenade', 'flare', 'rocket'].includes(q.kind) && [...(q.p ?? []), ...(q.v ?? [])].length === 6 && [...q.p, ...q.v].every(Number.isFinite)) { if (b.caged) { if (q.kind === 'grenade') this.emit({ k: 'stuff', m: b.by, b: id }); return; } const v = V(...q.v).clampLength(0, q.kind === 'rocket' ? 80 : 26); this.emit({ k: 'throw', n: this.nextThrow++, kind: q.kind, p: q.p, v: v.toArray().map(x => round(x)), b: id }); }
    else if (q.a === 'board') { const o = this.machines.find(o => o.id === q.m); if (o?.open && b.used && b.state === 'walk' && flat(o.loco.hub, b.pos) < 17 && !m) { this.brains.delete(o.id); this.emit({ k: 'board', m: o.id, b: id }); } }
    else if (q.a === 'leave' && m?.tame) { this.out(m); this.emit({ k: 'kill', m: m.id, why: 'empty' }); }
    else if (q.a === 'hit') { let met = false; for (const o of this.machines) if (o.active && o.probe.active && o.probe.pos.distanceTo(b.pos) < 3.4) { met = true; this.emit({ k: 'clang', m: o.id }); const brain = this.brains.get(o.id); if (brain) { if (brain.hurt()) this.emit({ k: 'saved', m: o.id, b: id }); } else { o.hits = (o.hits ?? 0) + 1; if (o.hits >= 3) { o.hits = 0; this.drop(o); this.emit({ k: 'saved', m: o.id, b: id }); } } break; }
      // Otherwise chop at the wall in front
      if (!met) { const p = b.pos.clone().add(V(Math.sin(b.dir) * .9, .48, Math.cos(b.dir) * .9)), o = this.town.houseAt(p.x, p.z, 1); const c = o ? this.town.touched(o, p, .4).filter(i => o.chunks[i].kind !== 'roof').slice(0, 3) : []; if (c.length) { b.chops = b.chop === c[0] ? b.chops + 1 : 1; b.chop = c[0]; this.emit({ k: 'chop', p: p.toArray().map(v => round(v)) }); if (b.chops >= 3) { b.chops = 0; b.chopped = this.time; this.tear(o, c, b.pos, 2.5); } } } }
    else if (q.a === 'revive') { const o = this.crowd.byId.get(q.b); if (o?.state === 'ko' && flat(o.pos, b.pos) < 4) this.emit({ k: 'revive', b: q.b, by: id }); }
    else if (q.a === 'pry' && b.caged) this.free(b, true);
    else if (q.a === 'die' && b.used && !b.gone) { this.abandon(id); this.emit({ k: 'dead', b: id, why: String(q.why).slice(0, 12) }); }
    else if (q.a === 'noise') { for (const n of this.brains.values()) n.hear(b.pos, 40); }
    else if (drives && q.a === 'grab') { const o = this.crowd.byId.get(q.b); if (o && !(m.tame && o.kind === 'person') && o.pos.distanceTo(m.probe.pos) < 14) this.grab(m, o); }
    else if (drives && q.a === 'drop') this.drop(m); else if (drives && q.a === 'dock') this.docked(m); else if (drives && q.a === 'harvest' && m.chamber.count && !m.chamber.job) this.emit({ k: 'harvest', m: m.id });
  }
  free(b, high) { const p = b.pos; this.emit({ k: 'free', b: b.id, p: [round(p.x + (high ? 3 : 0)), round(p.y - (high ? 2 : 0)), round(p.z)], high }); }

  fly(dt) {
    for (const t of this.thrown) { if (t.done) continue; t.left -= dt; if (t.left > 0) continue; t.done = true; if (t.kind === 'grenade') this.explode(t.pos.clone(), t.by); }
    // Rockets fly straight until they meet something
    for (const t of this.thrown) if (t.kind === 'rocket' && !t.done) { let hull = null; for (let k = 0; k < 3 && !t.done; k++) { const p = t.pos.clone().addScaledVector(t.vel, dt * k / 3); hull = this.machines.find(m => m.active && !m.dead && !m.tame && m.sink < 10 && p.distanceTo(V(m.loco.hub.x, m.loco.hub.y + 3, m.loco.hub.z)) < 11.5); if (hull || this.town.solidAt(p, .1)) { t.done = true; this.emit({ k: 'gone', n: t.n }); this.explode(p, t.by, hull); } } }
    this.thrown = this.thrown.filter(t => !t.done);
    for (const f of this.flares) f.left -= dt; this.flares = this.flares.filter(f => f.left > 0);
    for (const m of this.machines) if (m.fuse > 0 && (m.fuse -= dt) <= 0) { m.fuse = 0; if (m.active && !m.dead) this.bring(m, 'grenade', m.bomber); }
    // Captives of a fallen tripod climb out once it is on the ground
    for (const m of this.machines) if (m.dead > 2.5 && m.chamber.count) for (const b of m.chamber.slots.filter(Boolean)) this.free(b, false);
  }
  explode(p, by, hull = null) {
    this.emit({ k: 'boom', p: p.toArray().map(v => round(v)) }); this.shove(p, 8, 70); this.crush(p, hull ? 1 : 3.6, 11); if (hull) this.strike(hull, 55, 'rocket', by);
    for (const m of this.machines) { if (!m.active || m.dead || m.sink > 1 || m.tame || m === hull) continue; const near = m.loco.legs.some(g => flat(g.foot, p) < 11), probe = m.probe.active && m.probe.pos.distanceTo(p) < 7; if (near || probe) { this.drop(m); m.guard = 0; m.quiet = 0; this.emit({ k: 'stun', m: m.id, t: 7 }); } }
    for (const n of this.brains.values()) n.hear(p, 90);
  }

  check(dt) {
    // Harvested players
    for (const b of this.crowd.players) if (b.gone && b.state === 'caged') { b.state = 'gone'; this.emit({ k: 'dead', b: b.id, why: 'harvest' }); }
    for (const b of this.crowd.folk) if (b.gone && b.state === 'caged') b.state = 'gone';
    if (this.demo) { for (const b of this.crowd.folk) if (b.gone && Math.random() < dt * .1) this.crowd.place(b); return; }
    const all = this.crowd.players; if (all.length) { if (all.every(b => b.gone || b.state === 'ko')) { this.wipe = (this.wipe ?? 0) + dt; if (this.wipe > 3.5) { this.wipe = 0; this.finish(false); } } else this.wipe = 0; }
    else if (this.crowd.folk.every(b => b.gone)) this.finish(false);
  }
  finish(won) { this.over = true; this.emit({ k: 'end', won, day: Math.min(this.day + 1, this.days), days: this.days, kills: this.kills, time: Math.round(this.time), folk: this.crowd.folk.filter(b => !b.gone).length }); }
}
