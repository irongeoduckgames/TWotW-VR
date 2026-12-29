// The chamber: two baskets under the tripod's tail. The probe brings people here, and harvesting
// draws one up into the hull. Red weed spreads on the ground below.
import * as THREE from 'three';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';
import { V, UP, wire, BendyTube } from './shapes.js';
import { curvePoint } from './locomotion.js';
import { BASKET, INTAKE } from './tripod.js';

const { lerp, smoothstep } = THREE.MathUtils;
const WEEDS = 180, PER = 22;
export const ROOM = 8;

export class Chamber {
  constructor(scene, heightAt, props, tripod, heat) {
    this.h = heightAt; this.props = props; this.head = tripod.head; this.heat = heat;
    this.slots = Array(ROOM).fill(null); this.job = null; this.harvested = 0;
    this.arm = new BendyTube(22, 7, tripod.mats.dark); this.arm.mesh.visible = false; scene.add(this.arm.mesh);
    // A clump of red weed: a few curling stems
    const stems = [];
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * 6.28, l = .7 + (i * 37 % 10) / 14, p = [];
      for (let j = 0; j <= 5; j++) { const t = j / 5, r = l * t * 1.2; p.push(V(Math.sin(a + t * 1.4) * r, Math.sin(t * Math.PI * .8) * l * .8, Math.cos(a + t * 1.4) * r)); }
      stems.push(wire(p, .045, 9, 4));
      const e = p[5], k = p[3]; stems.push(new THREE.SphereGeometry(.09, 6, 4).translate(e.x, e.y, e.z), new THREE.SphereGeometry(.06, 5, 4).translate(k.x, k.y, k.z));
    }
    this.weed = new THREE.InstancedMesh(mergeGeometries(stems), new THREE.MeshStandardMaterial({ color: 0x9c1210, roughness: .45, emissive: 0x2a0202 }), WEEDS);
    this.weed.frustumCulled = false; this.weed.castShadow = true; scene.add(this.weed);
    this.plants = Array.from({ length: WEEDS }, () => ({ age: -1, size: 0, at: V(), q: new THREE.Quaternion() })); this.nextPlant = 0;
    this.clear();
  }

  get count() { return this.slots.filter(Boolean).length; }
  get full() { return this.count >= ROOM; }

  clear() {
    this.slots.fill(null); this.job = null; this.harvested = 0; this.arm.mesh.visible = false;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0); this.plants.forEach((p, i) => { p.age = -1; p.live = false; this.weed.setMatrixAt(i, zero); }); this.weed.count = 0; // only planted ones are drawn
    this.weed.instanceMatrix.needsUpdate = true;
  }

  add(b) { const i = this.slots.indexOf(null); if (i < 0) return false; this.slots[i] = b; b.held = false; b.awake = false; b.caged = true; b.state = 'caged'; return true; }

  // Take the next captive. Returns false if there is nobody, or one is already on the way.
  harvest() {
    if (this.job) return false; const i = this.slots.findIndex(Boolean); if (i < 0) return false;
    this.job = { b: this.slots[i], i, t: 0, done: false }; return true;
  }

  // Seat of each captive, in the coordinates of the tripod's head
  seat(i, out) { const s = i % 2 ? -1 : 1, k = i >> 1; return out.set(s * (BASKET.x + (k % 2 ? .75 : -.75)), BASKET.y - BASKET.ry * .84, BASKET.z + (k < 2 ? 1.05 : -1.05)); }

  update(dt, loco) {
    const j = this.job;
    if (j) {
      j.t += dt;
      if (j.t > 1.9 && !j.done) {
        j.done = true; this.slots[j.i] = null; this.harvested++; Object.assign(j.b, { caged: false, gone: true, timer: 14, shrink: 1 });
        for (let n = 0; n < PER; n++) {
          const a = Math.random() * 6.28, r = 3 + Math.sqrt(Math.random()) * 13, x = loco.pos.x + Math.sin(a) * r, z = loco.pos.z + Math.cos(a) * r, p = this.plants[this.nextPlant = (this.nextPlant + 1) % WEEDS];
          this.weed.count = Math.max(this.weed.count, this.nextPlant + 1); p.at.set(x, this.h(x, z) - .03, z); p.size = .8 + Math.random() * 1.5; p.age = -3 - Math.random() * 2.5; p.live = true; p.q.setFromAxisAngle(UP, Math.random() * 6.28);
        }
      }
      if (j.t > 2 && j.t < 3.6) this.heat.spray(this.head.localToWorld(V(0, INTAKE.y - 1.6, INTAKE.z)), 3, { wide: 1.6, speed: 3.2, up: -.4, size: .3, life: 3.4, tint: 0x8c0f0c });
      if (j.t > 3.8) this.job = null;
    }
    const m = new THREE.Matrix4(), s = V(); let changed = false;
    this.plants.forEach((p, i) => { if (!p.live) return; p.age += dt; changed = true; const k = smoothstep(p.age, 0, 5); this.weed.setMatrixAt(i, m.compose(p.at, p.q, s.set(p.size * k, p.size * k * lerp(.4, 1, k), p.size * k))); if (k >= 1) p.live = false; });
    if (changed) this.weed.instanceMatrix.needsUpdate = true;
  }

  // Carry captives along with the tripod's head
  pose() {
    const q = this.head.getWorldQuaternion(new THREE.Quaternion()), up = V(0, 1, 0).applyQuaternion(q);
    this.slots.forEach((b, i) => {
      if (!b) return;
      // pos is the middle of the body, .9 above the soles
      this.head.localToWorld(this.seat(i, b.pos)).addScaledVector(up, .9);
      b.quat.setFromAxisAngle(UP, i * 2.1).premultiply(q); b.shrink = 1;
    });
    const j = this.job; this.arm.mesh.visible = !!j && j.t < 2.3; if (!j || j.t >= 2.3) return;
    const mouth = this.head.localToWorld(V(0, INTAKE.y, INTAKE.z)), k = smoothstep(j.t, .55, 1.85);
    if (!j.done) { j.b.pos.lerp(mouth, k); j.b.shrink = 1 - smoothstep(j.t, 1.6, 1.9) * .95; }
    const tip = j.done ? mouth.clone() : mouth.clone().lerp(j.b.pos, smoothstep(j.t, 0, .5)), bow = tip.clone().addScaledVector(up, 1.1);
    const c = { knee: mouth, p1: mouth.clone().addScaledVector(up, -1.2), p2: bow, ankle: tip };
    this.arm.pts.forEach((p, n) => curvePoint(c, n / this.arm.rings, p));
    this.arm.update(t => lerp(.2, .1, t) + .012 * Math.sin(t * 60), V(1, 0, .01).applyQuaternion(q));
  }
}
