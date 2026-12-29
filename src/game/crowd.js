// Everyone and everything that moves on the ground: players, townspeople, crates, barrels and cars.
// The host works out townspeople and objects. Each player works out their own body and sends it.
import * as THREE from 'three';
import { V, UP } from '../shapes.js';
import { Human } from '../human.js';
import { buildCar } from '../car.js';
import { Track, round } from './net.js';
import { shape, mat as itemMat, KINDS } from './items.js';
import { LIMIT } from './town.js';

const { damp, clamp, lerp } = THREE.MathUtils;
const GRAVITY = 14; export const FOLK = 12, SEATS = 8;
const CARS = [[3, -52, .1, 0x6d2f2a], [-2.6, -6, 3.3, 0x3d5566], [30, 16.5, 1.7, 0x8c8a80], [-44, 20, -1.4, 0x2f3f35], [3, 66, .3, 0x7b6a3a], [-90, 60, 2.9, 0x55606a], [60, -76.5, 1.2, 0xa39c8c], [97, 88, -.2, 0x4b2a28], [-60, 102, 1.8, 0x31404e], [120, 19, 1.5, 0x6a6e70]];
export const STATES = ['walk', 'fall', 'down', 'ko', 'held', 'caged', 'gone'];

export class Crowd {
  constructor(scene, town) {
    this.scene = scene; this.town = town; this.h = town.heightAt; this.bodies = []; this.byId = new Map(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler();
    this.authority = true; this.onBurn = () => ''; this.now = 0;
    for (let i = 0; i < SEATS; i++) this.person(i, i * 5 + 2);
    for (let i = 0; i < FOLK; i++) this.person(20 + i, i, true);
    this.charred = new THREE.MeshStandardMaterial({ color: 0x17140f, roughness: 1 });
    const gloss = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .35, metalness: .25 });
    CARS.forEach(([x, z, yaw, hex], i) => {
      const mesh = new THREE.Mesh(buildCar(hex, i % 2 === 1), gloss); mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh);
      this.add({ id: 100 + i, kind: 'object', mesh, paint: gloss, half: .73, r: 1.7, ext: [.9, 2.2], start: [x, z, yaw] });
    });
    this.reset();
  }
  add(b) { Object.assign(b, { pos: V(0, 0, 0), quat: new THREE.Quaternion(), vel: V(0, 0, 0), spin: V(0, 0, 0), awake: false, track: new Track([8]) }); this.bodies.push(b); this.byId.set(b.id, b); return b; }
  person(id, look, folk = false) {
    const b = this.add({ id, i: id, kind: 'person', folk, half: .9, r: .75, man: new Human(this.scene, look), stride: id });
    Object.assign(b, { speed: 0, crouch: 0, look: 0, nod: 0, up: 0, dir: 0, item: '', hands: null, sink: 0 });
    if (!folk) { b.prop = new THREE.Mesh(new THREE.BufferGeometry(), itemMat); b.prop.visible = false; this.scene.add(b.prop); b.tag = nameTag(); this.scene.add(b.tag.sprite); }
    // Light from a torch, drawn as a pale cone. Your own is a real light.
    if (!folk) { b.cone = new THREE.Mesh(new THREE.ConeGeometry(2.4, 11, 20, 1, true).translate(0, -5.5, 0).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xfff0c8, transparent: true, opacity: .07, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })); b.cone.visible = false; this.scene.add(b.cone); }
    return b;
  }
  get players() { return this.bodies.filter(b => b.kind === 'person' && !b.folk && b.used); }
  get folk() { return this.bodies.filter(b => b.folk); }

  reset() {
    let s = 5; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
    for (const b of this.bodies) {
      Object.assign(b, { state: 'walk', held: false, caged: false, by: null, shrink: 1, awake: false, cool: 0, burnt: false, speed: 0, crouch: 0, up: 0, sink: 0, timer: 0 }); b.vel.set(0, 0, 0); b.spin.set(0, 0, 0); b.track.clear();
      if (b.mesh) { b.gone = false; const [x, z, yaw] = b.start; b.pos.set(x, this.town.floorAt(x, z, 1) + b.half, z); b.quat.setFromAxisAngle(UP, yaw); b.mesh.material = b.paint; b.mesh.visible = true; }
      else { b.gone = !b.folk; if (b.folk) this.place(b, rnd); }
    }
  }
  place(b, rnd = Math.random) { let x, z; do { x = (rnd() - .5) * 200; z = (rnd() - .5) * 220; } while (this.town.houseAt(x, z, 1)); b.pos.set(x, this.town.floorAt(x, z) + .9, z); b.home = V(x, 0, z); b.dir = rnd() * 6.28; b.gone = false; b.state = 'walk'; b.shrink = 1; b.track.clear(); }

  // ---------- used by the heat rays and the probe ----------
  along(a, b, wide) {
    if (!this.authority) return []; const d = V().subVectors(b, a), len = d.lengthSq() || 1, p = V();
    return this.bodies.filter(o => !o.gone && !o.held && !o.caged && p.copy(a).addScaledVector(d, clamp(V().subVectors(o.pos, a).dot(d) / len, 0, 1)).distanceTo(o.pos) < wide + o.r * .6);
  }
  burn(b, dir) { return this.authority ? this.onBurn(b, dir) : ''; }
  find(from, dir, reach) {
    let best = null, score = 1e9; const d = V();
    for (const b of this.bodies) { if (b.gone || b.caged || b.held) continue; d.subVectors(b.pos, from); const l = d.length(); if (l - b.r > reach) continue; const off = Math.acos(clamp(d.dot(dir) / (l || 1), -1, 1)) - Math.atan(b.r / Math.max(l, .1)); if (off > .42) continue; const s = l + Math.max(0, off) * 14; if (s < score && this.town.sees(from, b.pos)) { score = s; best = b; } }
    return best;
  }
  release() {}

  set(b, state) { b.state = state; b.held = state === 'held' || state === 'pilot'; b.caged = state === 'caged'; b.gone = state === 'gone'; if (state !== 'held' && state !== 'caged') b.by = null; b.track.clear(); }
  throw(b, x, y, z) { b.awake = true; b.vel.set(x, y, z); b.spin.set(z * .7, 0, -x * .7); if (b.kind === 'person' && b.state !== 'ko') b.state = 'fall'; }

  // ---------- movement ----------
  // feet: tripod feet and other threats. mine: the body this browser's player controls, if any.
  update(dt, feet, threats, mine) {
    this.now += dt;
    for (const b of this.bodies) {
      if (b.cool > 0) b.cool -= dt;
      if (b.gone || b.held || b.caged) continue;
      const own = b === mine || (this.authority && (b.folk || b.mesh));
      if (!own) { this.follow(b, dt); continue; }
      if (b.awake) this.fall(b, dt); else if (b === mine) this.control(b, dt); else if (b.folk) this.wander(b, dt, threats);
    }
  }
  follow(b, dt) {
    const a = b.track.get(this.now); if (!a) return;
    b.pos.set(a[0], a[1], a[2]); b.quat.set(a[3], a[4], a[5], a[6]).normalize(); b.speed = a[7]; b.dir = a[8]; b.stride += b.speed * dt * lerp(2.9, 2.1, clamp(b.speed / 6, 0, 1));
    if (b.kind === 'person') { b.sink = a[9]; b.nod = a[10]; b.hands = a[11] ? [a.slice(12, 15), a.slice(15, 18)] : null; }
  }
  fall(b, dt) {
    b.vel.y -= GRAVITY * dt; const man = b.kind === 'person';
    b.pos.x += b.vel.x * dt; b.pos.z += b.vel.z * dt; const x = b.pos.x, z = b.pos.z;
    if (this.town.push(b.pos, man ? .35 : 1, b.pos.y - b.half + .4, b.pos.y + b.half)) { const k = .6; b.vel.x = lerp(b.vel.x, (b.pos.x - x) / dt, .1) * k; b.vel.z = lerp(b.vel.z, (b.pos.z - z) / dt, .1) * k; b.vel.clampLength(0, 40); }
    b.pos.y += b.vel.y * dt; const w = b.spin.length(); if (w > .01) b.quat.premultiply(this.q.setFromAxisAngle(V().copy(b.spin).divideScalar(w), w * dt));
    const floor = this.town.floorAt(b.pos.x, b.pos.z, b.pos.y) + (man ? .22 : b.half); if (b.pos.y > floor) return;
    if (b.vel.y < -11 && man) b.onLand?.(-b.vel.y);
    b.pos.y = floor; b.vel.y = b.vel.y < -3 ? -b.vel.y * .28 : 0; const drag = Math.exp(-5 * dt); b.vel.x *= drag; b.vel.z *= drag; b.spin.multiplyScalar(drag);
    const yaw = this.e.setFromQuaternion(b.quat, 'YXZ').y; b.quat.slerp(this.q.setFromEuler(this.e.set(man ? -Math.PI / 2 : 0, yaw, 0, 'YXZ')), 1 - Math.exp(-7 * dt));
    if (b.vel.lengthSq() < .05) { b.vel.set(0, 0, 0); b.awake = false; if (man) { if (b.state !== 'ko') { b.state = 'down'; b.timer = 1.1; } } else b.quat.copy(this.q); }
  }
  wander(p, dt, threats) {
    p.timer -= dt; if (p.state === 'down') { if (p.timer > 0) return; p.state = 'walk'; p.timer = 0; }
    let near = 34, away = null; for (const t of threats) { const d = Math.hypot(p.pos.x - t.x, p.pos.z - t.z); if (d < near) { near = d; away = t; } }
    if (away) { if (!p.scared) { p.scared = true; p.veer = 0; } p.dir = Math.atan2(p.pos.x - away.x, p.pos.z - away.z) + Math.sin(p.i * 2.4) * .5 + (p.veer ?? 0); p.pace = 5; p.timer = 1.6; }
    else if (p.timer <= 0) { p.scared = false; p.timer = 2 + Math.random() * 5; p.pace = Math.random() < .35 ? 0 : 1.2; p.veer = 0; p.dir = p.pos.distanceTo(p.home) > 30 ? Math.atan2(p.home.x - p.pos.x, p.home.z - p.pos.z) : p.dir + (Math.random() - .5) * 2.4; }
    p.speed = damp(p.speed, p.pace ?? 0, 5, dt); p.stride += p.speed * dt * 2.6;
    p.pos.x = clamp(p.pos.x + Math.sin(p.dir) * p.speed * dt, -LIMIT, LIMIT); p.pos.z = clamp(p.pos.z + Math.cos(p.dir) * p.speed * dt, -LIMIT, LIMIT);
    if (this.town.push(p.pos, .35, p.pos.y - .5, p.pos.y + .8) | this.cars(p.pos, p)) { p.veer = (p.veer ?? 0) + 2.6 * dt * (p.i % 2 ? 1 : -1); if (!away) p.dir += 2.6 * dt; }
    p.pos.y = damp(p.pos.y, this.town.floorAt(p.pos.x, p.pos.z, p.pos.y - .9) + .9, 9, dt); p.quat.slerp(this.q.setFromAxisAngle(UP, p.dir), 1 - Math.exp(-8 * dt));
  }
  cars(pos, me) {
    let hit = false; const l = V();
    for (const o of this.bodies) {
      if (!o.ext || o.gone || o.held || o === me || Math.abs(o.pos.y - pos.y) > o.half + .85) continue; l.subVectors(pos, o.pos); if (Math.hypot(l.x, l.z) > 3) continue;
      const yaw = this.e.setFromQuaternion(o.quat, 'YXZ').y; l.applyAxisAngle(UP, -yaw); const ox = o.ext[0] + .28 - Math.abs(l.x), oz = o.ext[1] + .28 - Math.abs(l.z); if (ox <= 0 || oz <= 0) continue;
      if (ox < oz) l.set(Math.sign(l.x) * ox, 0, 0); else l.set(0, 0, Math.sign(l.z) * oz); l.y = 0; pos.add(l.applyAxisAngle(UP, yaw)); hit = true;
    }
    return hit;
  }
  // want: { move, run, jump, crouch, face }
  control(p, dt) {
    if (p.state === 'ko') return; if (p.state === 'down') { p.timer -= dt; if (p.timer > 0) return; p.state = 'walk'; p.up = 0; }
    const w = p.want; if (!w) return; const top = lerp(w.run ? 6.2 : 2.9, 1.5, p.crouch) * (w.slow ?? 1), x = p.pos.x, z = p.pos.z;
    p.vel.x = damp(p.vel.x, w.move.x * top, 9, dt); p.vel.z = damp(p.vel.z, w.move.z * top, 9, dt); p.crouch = damp(p.crouch, w.crouch ? 1 : 0, 8, dt);
    p.pos.x = clamp(p.pos.x + p.vel.x * dt, -LIMIT, LIMIT); p.pos.z = clamp(p.pos.z + p.vel.z * dt, -LIMIT, LIMIT);
    this.town.push(p.pos, .3, p.pos.y - .45, p.pos.y + .85 - p.crouch * .45); this.cars(p.pos, p);
    const floor = this.town.floorAt(p.pos.x, p.pos.z, p.pos.y - .9) + .9, ground = p.pos.y <= floor + .03;
    if (ground && w.jump) p.up = 5.2; else if (!ground) p.up -= GRAVITY * dt; w.jump = false; if (p.up < -11) p.drop = -p.up;
    p.pos.y += p.up * dt; if (p.pos.y <= floor) { if (p.drop) { p.onLand?.(p.drop); p.drop = 0; } p.pos.y = floor - p.pos.y > .06 ? damp(p.pos.y, floor, 18, dt) : floor; p.up = Math.max(0, p.up); } else if (ground && p.up <= 0 && p.pos.y - floor < .35) p.pos.y = floor;
    p.air = p.pos.y > floor + .12; p.speed = Math.min(8, Math.hypot(p.pos.x - x, p.pos.z - z) / Math.max(dt, .001)); p.stride += p.speed * dt * lerp(2.9, 2.1, clamp(p.speed / 6, 0, 1));
    if (w.face !== undefined) p.dir = w.face; else if (w.move.lengthSq() > .02) p.dir = Math.atan2(w.move.x, w.move.z);
    p.quat.slerp(this.q.setFromAxisAngle(UP, p.dir), 1 - Math.exp(-14 * dt));
  }

  // ---------- network ----------
  pack(b) {
    const p = b.pos, q = b.quat, a = [round(p.x), round(p.y), round(p.z), round(q.x, 1000), round(q.y, 1000), round(q.z, 1000), round(q.w, 1000), round(b.speed ?? 0, 10), round(b.dir ?? 0)];
    if (b.kind === 'person') { a.push(round((b.crouch ?? 0) * .42 + (b === this.mine ? b.sink : 0)), round(b.nod ?? 0)); if (b.hands) a.push(1, ...b.hands[0].map(v => round(v)), ...b.hands[1].map(v => round(v))); else a.push(0); }
    return a;
  }
  // Values that jump rather than glide travel beside the track
  receive(b, a, state, jump) {
    if (b.held || b.caged || b.gone) return; if (!a.every(Number.isFinite)) return;
    if (a.length === 12) a.push(0, 0, 0, 0, 0, 0); const last = b.track.list.at(-1)?.a; b.track.push(this.now, a, jump || (last && Math.hypot(last[0] - a[0], last[2] - a[2]) > 9)); if (state && state !== b.state && ['walk', 'fall', 'down', 'ko'].includes(state)) b.state = state;
  }

  // ---------- drawing ----------
  draw(dt, eye, mine, firstPerson) {
    for (const b of this.bodies) {
      if (b.mesh) { b.mesh.visible = !b.gone; b.mesh.position.copy(b.pos); b.mesh.quaternion.copy(b.quat); continue; }
      const m = b.man; m.root.visible = !b.gone && b.state !== 'pilot'; if (b.tag) { b.tag.sprite.visible = false; b.prop.visible = b.cone.visible = false; } if (b.gone || b.state === 'pilot') continue;
      const far = b.pos.distanceTo(eye); if (far > 260) { m.root.visible = false; continue; }
      if (b.held || b.state === 'fall') b.stride += dt * 9; if (b.caged) b.stride += dt * (1.6 + b.i % 3 * .5);
      // People far away do not need a fresh pose every frame
      b.skip = ((b.skip ?? b.i) + 1) % 4; if (far < 70 || b.skip === 0) {
        const run = clamp((b.speed - 1.9) / 3, 0, 1), walk = clamp(b.speed / 1.1, 0, 1);
        if (b.caged) m.pose({ drop: .5, reach: .35 + .25 * Math.sin(b.stride), look: Math.sin(b.stride * .7) * .6, stride: b.stride });
        else if (b.held || b.state === 'fall') m.pose({ stride: b.stride, flail: 1 });
        else if (b.state === 'down' || b.state === 'ko') m.pose({ lie: 1 });
        else m.pose({ stride: b.stride, walk: b.air ? .7 : walk, run: b.air ? 1 : run, drop: (b === mine ? b.crouch * .42 : 0) + (b.sink ?? 0), nod: b.nod ?? 0 });
      }
      const k = b.shrink ?? 1; m.root.scale.setScalar(k); m.root.quaternion.copy(b.quat); m.root.position.set(0, -.9 * k, 0).applyQuaternion(b.quat).add(b.pos);
      if (b.folk || (far > 90 && b !== mine)) continue;
      const free = b.state === 'walk';
      // Hands held up, holding things, or following a headset player's controllers
      if (free && b !== mine && b.hands) ['left', 'right'].forEach((s, i) => m.reachFor(s, V(...b.hands[i]).add(b.pos)));
      else if (free && (b.item || b.torch) && !(b === mine && firstPerson)) { const f = V(Math.sin(b.dir), 0, Math.cos(b.dir)), side = V(f.z, 0, -f.x), sw = b.swing > 0 ? Math.sin((1 - b.swing / .35) * Math.PI) : 0; if (b.swing > 0) b.swing -= dt; const base = b.pos.clone().setY(b.pos.y + .32 - (b.crouch * .42 + (b === mine ? 0 : b.sink))); if (b.item) m.reachFor('right', base.clone().addScaledVector(f, .42 + sw * .1).addScaledVector(side, -.2).setY(base.y + sw * .45)); if (b.torch) m.reachFor('left', base.addScaledVector(f, .4).addScaledVector(side, .16)); }
      if (b.item && !b.caged && KINDS.includes(b.item) && !(b === mine && firstPerson && !free)) {
        const g = shape(b.item); if (b.prop.geometry !== g) b.prop.geometry = g; b.prop.visible = b.state !== 'fall';
        m.bone.rightHand.getWorldPosition(b.prop.position); const f = V(Math.sin(b.dir), 0, Math.cos(b.dir)); b.prop.position.addScaledVector(f, .07);
        if (b.grip) b.prop.quaternion.copy(b.grip); else b.prop.quaternion.setFromEuler(this.e.set(b.swing > 0 ? 1.7 * Math.sin((1 - b.swing / .35) * Math.PI) : .2, b.dir, 0, 'YXZ'));
      }
      if (b.torch && b !== mine && free) { b.cone.visible = true; b.cone.position.copy(b.pos).setY(b.pos.y + .3); b.cone.rotation.set(b.nod ?? 0, b.dir, 0, 'YXZ'); }
      if (b !== mine && b.name && far < 60) { const s = b.tag.sprite; b.tag.set(b.name + (b.state === 'ko' ? '  (help!)' : '')); s.visible = true; s.position.copy(b.pos).setY(b.pos.y + (b.state === 'ko' ? .9 : 1.25)); const z = clamp(far * .035, .32, 1.6); s.scale.set(z * 4, z, 1); }
    }
  }
}

function nameTag() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d'), t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; let was = '';
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, fog: false, depthWrite: false, toneMapped: false })); sprite.visible = false; sprite.renderOrder = 20;
  return { sprite, set(s) { if (s === was) return; was = s; g.clearRect(0, 0, 512, 128); g.font = '600 52px system-ui, sans-serif'; g.textAlign = 'center'; g.lineWidth = 9; g.strokeStyle = '#000b'; g.strokeText(s, 256, 80, 500); g.fillStyle = '#fff'; g.fillText(s, 256, 80, 500); t.needsUpdate = true; } };
}
