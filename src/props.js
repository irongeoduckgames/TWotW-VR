// Things the probe can grab: people, crates, barrels and cars, with very simple physics.
import * as THREE from 'three';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';
import { V, UP } from './shapes.js';
import { Human } from './human.js';
import { buildCar } from './car.js';

const { damp, clamp, lerp } = THREE.MathUtils;
const GRAVITY = 14;
let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647; // same layout every time

const tint = (g, hex) => {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
};
const block = (w, h, d, x, y, z, hex) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);

function crate(s) {
  const p = [block(s * .94, s * .94, s * .94, 0, 0, 0, 0x8a6a42)], e = s * .1, o = s / 2 - e / 2;
  for (const a of [-o, o]) for (const b of [-o, o]) p.push(block(s, e, e, 0, a, b, 0x6b4f2f), block(e, s, e, a, 0, b, 0x6b4f2f), block(e, e, s, a, b, 0, 0x6b4f2f));
  return mergeGeometries(p);
}
function barrel() {
  const p = [tint(new THREE.CylinderGeometry(.36, .36, 1.1, 16), 0x7d3b2c)];
  for (const y of [-.52, -.18, .18, .52]) p.push(tint(new THREE.CylinderGeometry(.385, .385, .05, 16).translate(0, y, 0), 0x5c2a20));
  return mergeGeometries(p);
}
const PEOPLE = 14;

export class Props {
  constructor(scene, heightAt) {
    this.h = heightAt; this.bodies = [];
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .75, metalness: .1 });
    const gloss = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .3, metalness: .25 });
    const add = (geo, half, r, x, z, yaw = 0, ext = [half, half], paint = mat) => {
      const mesh = new THREE.Mesh(geo, paint); mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh);
      this.bodies.push(this.body({ kind: 'object', mesh, paint, half, r, ext }, x, z, yaw));
    };
    const c1 = crate(1.3), c2 = crate(.9), b = barrel();
    [[4, 34, 1], [5.6, 35, 0], [-6, 38, 1], [22, 30, 0], [23.4, 31, 1], [-14, 26, 0], [30, 48, 1], [-24, 44, 0]].forEach(([x, z, big]) => add(big ? c1 : c2, big ? .65 : .45, big ? .9 : .65, x, z, rnd() * 3));
    [[2, 36.5], [-7.4, 36.6], [24, 28.4], [-15, 28]].forEach(([x, z]) => add(b, .55, .65, x, z));
    [[-12, 46, .5, 0x6d2f2a], [28, 38, -.9, 0x3d5566], [-30, 34, 2.2, 0x8c8a80], [36, 24, 1.3, 0x2f3f35]].forEach(([x, z, a, hex], i) => add(buildCar(hex, i % 2 === 1), .73, 1.7, x, z, a, [.9, 2.2], gloss));

    for (let i = 0; i < PEOPLE; i++) {
      let x, z; do { x = (rnd() - .4) * 56; z = 26 + rnd() * 34; } while (this.h(x, z) > .5);
      const p = this.body({ kind: 'person', i, half: .9, r: .75 }, x, z, rnd() * 6);
      p.man = new Human(scene, i);
      Object.assign(p, { state: 'walk', home: V(x, 0, z), dir: rnd() * 6.28, timer: rnd() * 4, speed: 0, stride: rnd() * 6 });
      this.bodies.push(p);
    }
    // The one you can play. Kept out of the world until then.
    const me = this.me = this.body({ kind: 'person', i: PEOPLE, half: .9, r: .75, me: true, gone: true, timer: Infinity }, 7, 33, .6);
    Object.assign(me, { man: new Human(scene, 9), home: V(7, 0, 33), state: 'walk', dir: .6, speed: 0, stride: 0, up: 0, crouch: 0 }); this.bodies.push(me);
    this.charred = new THREE.MeshStandardMaterial({ color: 0x17140f, roughness: 1 });
    this.start = this.bodies.map(b => [b.pos.clone(), b.quat.clone()]);
    this.e = new THREE.Euler(); this.q = new THREE.Quaternion();
    this.update(1 / 60, [], null); this.draw(0);
  }

  body(o, x, z, yaw) {
    return Object.assign(o, { pos: V(x, this.h(x, z) + o.half, z), quat: new THREE.Quaternion().setFromAxisAngle(UP, yaw), vel: V(0, 0, 0), spin: V(0, 0, 0), awake: false, held: false });
  }

  reset() {
    this.bodies.forEach((b, i) => { b.pos.copy(this.start[i][0]); b.quat.copy(this.start[i][1]); b.vel.set(0, 0, 0); b.spin.set(0, 0, 0); b.awake = b.held = false; this.restore(b); b.caged = false; b.shrink = 1; if (b.me) { b.gone = !this.playing; b.timer = b.gone ? Infinity : 0; } if (b.state) b.state = 'walk'; });
  }

  // Closest thing in front of the probe
  find(from, dir, reach) {
    let best = null, score = Infinity; const d = V();
    for (const b of this.bodies) {
      if (b.gone || b.caged) continue;
      d.subVectors(b.pos, from); const len = d.length(); if (len - b.r > reach) continue;
      const off = Math.acos(clamp(d.dot(dir) / (len || 1), -1, 1)) - Math.atan(b.r / Math.max(len, .1));
      if (off > .42) continue;
      const s = len + Math.max(0, off) * 14; if (s < score && this.clear(from, b.pos)) { score = s; best = b; }
    }
    return best;
  }

  // Everything within a beam from a to b
  along(a, b, wide) {
    const d = V().subVectors(b, a), len = d.lengthSq() || 1, p = V();
    return this.bodies.filter(o => !o.gone && !o.held && !o.caged && p.copy(a).addScaledVector(d, clamp(V().subVectors(o.pos, a).dot(d) / len, 0, 1)).distanceTo(o.pos) < wide + o.r * .8);
  }

  // People turn to ash and wooden or oily things burst. Cars burn out and get thrown about.
  burn(b, dir) {
    if (b.kind === 'person') { b.gone = true; b.timer = 9; return 'ash'; }
    if (b.r > 1.2) {
      if (b.cool > 0) return ''; b.cool = .9; b.mesh.material = this.charred; b.awake = true;
      b.vel.set(dir.x * 5, 8, dir.z * 5); b.spin.set(1.5 + Math.random() * 2, Math.random() * 2, 1.5); this.shove(b, 7); return 'blast';
    }
    b.gone = true; b.mesh.visible = false; this.shove(b, 5); return 'blast';
  }

  shove(from, reach) {
    for (const b of this.bodies) {
      const d = V().subVectors(b.pos, from.pos), l = d.length(); if (b === from || b.gone || b.held || b.caged || l > reach) continue;
      const k = 9 * (1 - l / reach) + 2; b.awake = true; b.vel.set(d.x / (l || 1) * k, k * .8, d.z / (l || 1) * k); b.spin.set(d.z, 0, -d.x).multiplyScalar(.6); if (b.state) b.state = 'fall';
    }
  }

  restore(b) { b.gone = false; b.cool = 0; if (b.mesh) { b.mesh.visible = true; b.mesh.material = b.paint; } }

  // Nothing solid in between
  clear(a, b) {
    for (let i = 1; i < 16; i++) { const t = i / 17; if (this.h(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) > a.y + (b.y - a.y) * t) return false; }
    return true;
  }

  release(b, vel) {
    b.held = false; b.awake = true; b.vel.copy(vel).clampLength(0, 22); b.spin.set(vel.z * .15, 0, -vel.x * .15);
    if (b.kind === 'person') b.state = 'fall';
  }

  update(dt, feet, probe) {
    for (const b of this.bodies) {
      if (b.cool > 0) b.cool -= dt;
      if (b.gone) {
        // Somebody new turns up after a while; destroyed objects stay gone until a reset
        if (b.kind === 'person' && (b.timer -= dt) <= 0) { this.restore(b); b.pos.copy(b.home).setY(this.h(b.home.x, b.home.z) + .9); b.vel.set(0, 0, 0); b.awake = false; b.state = 'walk'; b.timer = 0; b.shrink = 1; b.quat.identity(); }
        else continue;
      }
      if (b.caged) continue;
      // A landing or swinging foot knocks things aside
      if (!b.held) for (const f of feet) {
        const dx = b.pos.x - f.x, dz = b.pos.z - f.z, d = Math.hypot(dx, dz);
        if (d < 2.4 + b.r * .5 && Math.abs(b.pos.y - b.half - f.y) < 2) {
          b.awake = true; if (b.state) b.state = 'fall';
          b.vel.set(dx / (d || 1) * 7, 5, dz / (d || 1) * 7); b.spin.set(dz * .8, 0, -dx * .8);
        }
      }
      if (b.held) continue;
      if (b.awake) this.fall(b, dt);
      else if (b.me) this.control(b, dt);
      else if (b.kind === 'person') this.walk(b, dt, feet, probe);
    }
  }

  fall(b, dt) {
    b.vel.y -= GRAVITY * dt;
    // Walls stop sideways motion
    for (const a of ['x', 'z']) {
      const was = b.pos[a]; b.pos[a] += b.vel[a] * dt;
      if (this.h(b.pos.x, b.pos.z) > b.pos.y + .3) { b.pos[a] = was; b.vel[a] *= -.3; }
    }
    b.pos.y += b.vel.y * dt;
    const w = b.spin.length();
    if (w > .01) b.quat.premultiply(this.q.setFromAxisAngle(V().copy(b.spin).divideScalar(w), w * dt));
    const lying = b.kind === 'person', floor = this.h(b.pos.x, b.pos.z) + (lying ? .22 : b.half);
    if (b.pos.y > floor) return;
    b.pos.y = floor;
    b.vel.y = b.vel.y < -3 ? -b.vel.y * .28 : 0;
    const drag = Math.exp(-5 * dt); b.vel.x *= drag; b.vel.z *= drag; b.spin.multiplyScalar(drag);
    // Settle: objects end upright, people end flat on the ground
    const yaw = this.e.setFromQuaternion(b.quat, 'YXZ').y;
    b.quat.slerp(this.q.setFromEuler(this.e.set(lying ? -Math.PI / 2 : 0, yaw, 0, 'YXZ')), 1 - Math.exp(-7 * dt));
    if (b.vel.lengthSq() < .05) { b.vel.set(0, 0, 0); b.awake = false; if (lying) { b.state = 'down'; b.timer = 1.6; } else b.quat.copy(this.q); }
  }

  walk(p, dt, feet, probe) {
    p.timer -= dt;
    if (p.state === 'down') { if (p.timer > 0) return; p.state = 'walk'; p.timer = 0; }
    // Run from the nearest threat
    let near = 15, away = null;
    for (const t of probe ? [...feet, probe] : feet) { const d = Math.hypot(p.pos.x - t.x, p.pos.z - t.z); if (d < near) { near = d; away = t; } }
    if (away) { p.dir = Math.atan2(p.pos.x - away.x, p.pos.z - away.z) + Math.sin(p.i * 2.4) * .5; p.pace = 4.2; p.timer = 1.2; }
    else if (p.timer <= 0) {
      p.timer = 2 + rnd() * 4; p.pace = rnd() < .3 ? 0 : 1.2;
      p.dir = p.pos.distanceTo(p.home) > 22 ? Math.atan2(p.home.x - p.pos.x, p.home.z - p.pos.z) : p.dir + (rnd() - .5) * 2.4;
    }
    p.speed = damp(p.speed, p.pace ?? 0, 5, dt); p.stride += p.speed * dt * 2.6;
    const x = p.pos.x + Math.sin(p.dir) * p.speed * dt, z = p.pos.z + Math.cos(p.dir) * p.speed * dt, floor = p.pos.y - .9;
    if (Math.abs(this.h(x + Math.sin(p.dir) * .5, z + Math.cos(p.dir) * .5) - floor) > .7 && p.state === 'walk' && Math.abs(this.h(p.pos.x, p.pos.z) - floor) < .7) p.dir += 2.2 * dt * 8;
    else { p.pos.x = x; p.pos.z = z; }
    p.pos.y = damp(p.pos.y, this.h(p.pos.x, p.pos.z) + .9, 9, dt);
    p.quat.slerp(this.q.setFromAxisAngle(UP, p.dir), 1 - Math.exp(-8 * dt));
  }

  // Step in or out of the playable person
  play(on) {
    const b = this.me; if (!on) b.home.copy(b.pos).setY(0); this.playing = on; b.gone = !on; b.timer = on ? 0 : Infinity; b.awake = false; b.state = 'walk'; b.want = null; b.vel.set(0, 0, 0); b.up = 0; b.speed = 0;
    if (on) { b.pos.copy(b.home).setY(this.h(b.home.x, b.home.z) + .9); b.dir = .62; b.quat.setFromAxisAngle(UP, b.dir); }
  }

  // The player's own walking. want: { move, run, jump, crouch }, set by main.js
  control(p, dt) {
    if (p.state === 'down') { p.timer -= dt; if (p.timer > 0) return; p.state = 'walk'; }
    const w = p.want; if (!w) return;
    const top = lerp(w.run ? 6.4 : 2.4, 1.2, p.crouch), was = p.pos.clone();
    p.vel.x = damp(p.vel.x, w.move.x * top, 9, dt); p.vel.z = damp(p.vel.z, w.move.z * top, 9, dt);
    p.crouch = damp(p.crouch, w.crouch ? 1 : 0, 8, dt);
    const feet = p.pos.y - .9;
    for (const a of ['x', 'z']) {
      const old = p.pos[a]; p.pos[a] += p.vel[a] * dt; const ahead = Math.sign(p.vel[a]) * .3, q = a === 'x' ? this.h(p.pos.x + ahead, p.pos.z) : this.h(p.pos.x, p.pos.z + ahead);
      if (q > feet + .55) { p.pos[a] = old; p.vel[a] = 0; }
    }
    // Solid things push you back
    const q = this.q, l = V();
    for (const o of this.bodies) {
      if (!o.ext || o.gone || Math.abs(o.pos.y - p.pos.y) > o.half + .85) continue;
      l.subVectors(p.pos, o.pos); if (Math.hypot(l.x, l.z) > 3) continue;
      const yaw = this.e.setFromQuaternion(o.quat, 'YXZ').y; l.applyAxisAngle(UP, -yaw); const ox = o.ext[0] + .28 - Math.abs(l.x), oz = o.ext[1] + .28 - Math.abs(l.z);
      if (ox <= 0 || oz <= 0) continue;
      if (ox < oz) l.set(Math.sign(l.x) * ox, 0, 0); else l.set(0, 0, Math.sign(l.z) * oz);
      p.pos.add(l.applyAxisAngle(UP, yaw));
    }
    const floor = this.h(p.pos.x, p.pos.z) + .9, grounded = p.pos.y <= floor + .02;
    if (grounded && w.jump) p.up = 5.2; else if (!grounded) p.up -= GRAVITY * dt; w.jump = false;
    p.pos.y += p.up * dt; if (p.pos.y <= floor) { p.pos.y = floor - p.pos.y > .06 ? damp(p.pos.y, floor, 16, dt) : floor; p.up = Math.max(0, p.up); }
    else if (p.up <= 0 && p.pos.y - floor < .35 && grounded) p.pos.y = floor;
    p.air = p.pos.y > floor + .08; p.speed = Math.hypot(p.pos.x - was.x, p.pos.z - was.z) / dt; p.stride += p.speed * dt * lerp(2.9, 2.1, clamp(p.speed / 6, 0, 1));
    if (w.face !== undefined) p.dir = w.face; else if (w.move.lengthSq() > .02) p.dir = Math.atan2(w.move.x, w.move.z);
    p.quat.slerp(q.setFromAxisAngle(UP, p.dir), 1 - Math.exp(-12 * dt));
  }

  draw(dt) {
    for (const b of this.bodies) {
      if (b.mesh) { b.mesh.position.copy(b.pos); b.mesh.quaternion.copy(b.quat); continue; }
      const m = b.man; m.root.visible = !b.gone; if (b.gone) continue;
      const panic = b.held || b.state === 'fall'; if (panic) b.stride += dt * 9; if (b.caged) b.stride += dt * (1.6 + b.i % 3 * .5);
      const run = clamp((b.speed - 1.6) / 3, 0, 1), walk = clamp(b.speed / 1.1, 0, 1);
      if (b.caged) m.pose({ drop: .5, reach: .35 + .25 * Math.sin(b.stride), look: Math.sin(b.stride * .7) * .6, stride: b.stride });
      else if (panic) m.pose({ stride: b.stride, flail: 1 });
      else if (b.state === 'down') m.pose({ lie: 1 });
      else m.pose({ stride: b.stride, walk: b.air ? .7 : walk, run: b.air ? 1 : run, drop: (b.crouch ?? 0) * .42 + (b.sink ?? 0), look: b.look ?? 0, nod: b.nod ?? 0 });
      const k = b.shrink ?? 1; m.root.scale.setScalar(k); m.root.quaternion.copy(b.quat);
      m.root.position.set(0, -.9 * k, 0).applyQuaternion(b.quat).add(b.pos);
    }
  }
}
