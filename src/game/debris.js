// Pieces of broken buildings. Each is a solid box that is thrown, tumbles, slides and comes to rest on the pile.
// Only for show: every browser works out its own, from the same events.
import * as THREE from 'three';
import { V } from '../shapes.js';
import { terrain } from './town.js';

const MAX = 260, GRAVITY = 15, LAST = 70, BOUNCE = .18, GRIP = .55;
const r = V(), u = V(), t = V(), n = V(), j = V(), q = new THREE.Quaternion(), qi = new THREE.Quaternion(), M = new THREE.Matrix4(), s = V();

export class Debris {
  constructor(scene) {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: .95 }), MAX);
    this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; scene.add(this.mesh); this.next = 0; this.pile = new Map();
    this.list = Array.from({ length: MAX }, () => ({ on: false, pos: V(), q: new THREE.Quaternion(), v: V(), w: V(), h: V(), inv: V(), still: 0, age: 0, rest: false, bed: 0 }));
    const c = new THREE.Color(1, 1, 1); for (let i = 0; i < MAX; i++) { this.mesh.setMatrixAt(i, M.makeScale(0, 0, 0)); this.mesh.setColorAt(i, c); } this.mesh.count = 0;
  }
  clear() { this.pile.clear(); this.list.forEach((b, i) => { b.on = false; this.mesh.setMatrixAt(i, M.makeScale(0, 0, 0)); }); this.mesh.instanceMatrix.needsUpdate = true; this.mesh.count = 0; this.next = 0; }
  add(pos, quat, size, hex, v, w) {
    const i = this.next = (this.next + 1) % MAX, b = this.list[i]; if (b.on) this.lift(b); this.mesh.count = Math.max(this.mesh.count, i + 1);
    b.pos.copy(pos); b.q.copy(quat); b.v.copy(v); b.w.copy(w); b.h.set(...size).multiplyScalar(.5); b.age = 0; b.still = 0; b.rest = false; b.on = true; b.hit = false; b.bed = 0;
    const [x, y, z] = [b.h.x ** 2, b.h.y ** 2, b.h.z ** 2]; b.inv.set(3 / (y + z), 3 / (x + z), 3 / (x + y)); // for one unit of mass
    this.mesh.setColorAt(i, new THREE.Color(hex).multiplyScalar(.75 + Math.random() * .3)); this.mesh.instanceColor.needsUpdate = true; return b;
  }
  // How high the rubble already lies here, in cells of a metre
  cell(b) { return Math.floor(b.pos.x) * 4096 + Math.floor(b.pos.z); }
  settle(b) { b.rest = true; b.at = this.cell(b); b.bed = Math.min(b.h.x, b.h.y, b.h.z) * 1.5; this.pile.set(b.at, Math.min(2.4, (this.pile.get(b.at) ?? 0) + b.bed)); }
  lift(b) { if (b.rest) { this.pile.set(b.at, Math.max(0, (this.pile.get(b.at) ?? 0) - b.bed)); b.rest = false; } b.still = 0; }
  // Something heavy lands or explodes here
  kick(p, reach, force) {
    for (const b of this.list) { if (!b.on) continue; const d = b.pos.distanceTo(p); if (d > reach) continue; this.lift(b); const k = force * (1 - d / reach) / (1 + b.h.x * b.h.y * b.h.z * 4); u.subVectors(b.pos, p).setY(0).normalize(); b.v.addScaledVector(u, k).y += k * .9; b.w.set((Math.random() - .5) * k, (Math.random() - .5) * k, (Math.random() - .5) * k); }
  }

  update(dt, onHit) {
    let moved = false;
    for (let i = 0; i < this.mesh.count; i++) {
      const b = this.list[i]; if (!b.on) continue; b.age += dt;
      if (b.rest) { if (b.age < LAST) continue; b.pos.y -= dt * .25; if (b.age > LAST + 5) { this.lift(b); b.on = false; } this.draw(i, b); moved = true; continue; }
      moved = true; b.v.y -= GRAVITY * dt; b.pos.addScaledVector(b.v, dt); const w = b.w.length(); if (w > .001) b.q.premultiply(q.setFromAxisAngle(n.copy(b.w).divideScalar(w), w * dt)).normalize();
      const size = Math.hypot(b.h.x, b.h.y, b.h.z), floor = terrain(b.pos.x, b.pos.z) + (this.pile.get(this.cell(b)) ?? 0);
      if (b.pos.y - size < floor) {
        qi.copy(b.q).invert(); let deep = 0, fast = b.v.y;
        for (let c = 0; c < 8; c++) {
          r.set(c & 1 ? b.h.x : -b.h.x, c & 2 ? b.h.y : -b.h.y, c & 4 ? b.h.z : -b.h.z).applyQuaternion(b.q); const pen = floor - b.pos.y - r.y; if (pen <= 0) continue; deep = Math.max(deep, pen);
          u.crossVectors(b.w, r).add(b.v); if (u.y >= 0) continue; // speed of this corner
          const push = -(1 + (u.y < -2 ? BOUNCE : 0)) * u.y / (1 + this.turn(b, n.set(0, 1, 0))); this.hit(b, j.set(0, push, 0));
          t.set(u.x, 0, u.z); const l = t.length(); if (l > .01) { t.divideScalar(l); const k = Math.min(GRIP * push, l / (1 + this.turn(b, t))); this.hit(b, j.copy(t).multiplyScalar(-k)); }
        }
        if (deep) { b.pos.y += deep * .7; b.w.multiplyScalar(Math.exp(-3 * dt)); if (!b.hit && fast < -4) { b.hit = true; onHit?.(b, -fast); } }
        b.still = b.v.lengthSq() < .6 && b.w.lengthSq() < 1.6 ? b.still + dt : 0; if (b.still > .35 || b.age > 14) this.settle(b);
      }
      this.draw(i, b);
    }
    if (moved) this.mesh.instanceMatrix.needsUpdate = true;
  }
  // How easily a push along this direction, at corner r, turns the piece
  turn(b, dir) { s.crossVectors(r, dir).applyQuaternion(qi).multiply(b.inv).applyQuaternion(b.q).cross(r); return s.dot(dir); }
  hit(b, push) { b.v.add(push); s.crossVectors(r, push).applyQuaternion(qi).multiply(b.inv).applyQuaternion(b.q); b.w.add(s); if (b.w.lengthSq() > 150) b.w.setLength(12); }
  draw(i, b) { s.copy(b.h).multiplyScalar(2 * (b.on ? 1 : 0)); this.mesh.setMatrixAt(i, M.compose(b.pos, b.q, s)); }
}
