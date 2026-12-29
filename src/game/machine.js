// One tripod with everything it carries: legs, heat rays, probe and chamber.
// It is moved by the AI (on the host), by the player who drives it, or by what arrives over the network.
import * as THREE from 'three';
import { Locomotion, curvePoint } from '../locomotion.js';
import { Tripod } from '../tripod.js';
import { HeatRay } from '../heatray.js';
import { Probe, PROBE } from '../probe.js';
import { Chamber } from '../chamber.js';
import { V } from '../shapes.js';
import { Track, round } from './net.js';
import { LIMIT, terrain } from './town.js';

const { clamp, damp, lerp, smoothstep } = THREE.MathUtils;
const DEEP = 74, WAKE = 5; export const WRECK = 45; // seconds it takes to get up, and that a wreck can be entered
const  wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

// The probe, able to go through doorways
class TownProbe extends Probe {
  constructor(scene, town, crowd) { super(scene, (x, z) => terrain(x, z), crowd); this.town = town; scene.remove(this.beam, this.beam.target); this.inside = null; }
  fly(dt, move, lift, loco) {
    if (this.state !== 'flying') return super.fly(dt, move, lift, loco);
    this.time += dt; this.cover = damp(this.cover, 0, 3.2, dt);
    this.vel.x = damp(this.vel.x, move.x * PROBE.speed, 2.6, dt); this.vel.z = damp(this.vel.z, move.z * PROBE.speed, 2.6, dt); this.vel.y = damp(this.vel.y, lift * PROBE.lift, 3.2, dt);
    this.go(dt, loco); return false;
  }
  go(dt, loco) {
    const p = this.pos, t = this.town; p.x += this.vel.x * dt; p.z += this.vel.z * dt; if (t.push(p, .5, p.y - .35, p.y + .35)) { this.vel.x *= .9; this.vel.z *= .9; }
    const dx = p.x - loco.pos.x, dz = p.z - loco.pos.z, d = Math.hypot(dx, dz); if (d > PROBE.range) { p.x = loco.pos.x + dx / d * PROBE.range; p.z = loco.pos.z + dz / d * PROBE.range; }
    const o = t.houseAt(p.x, p.z), under = o && !o.gone && p.y < t.roof(o, p.x, p.z) - .4, low = (o ? under ? terrain(p.x, p.z) : t.roof(o, p.x, p.z) : terrain(p.x, p.z)) + .85, high = under ? t.roof(o, p.x, p.z) - .9 : low + PROBE.ceiling;
    p.y += this.vel.y * dt; if (p.y < low) { p.y = damp(p.y, low, 14, dt); this.vel.y = Math.max(0, this.vel.y); } if (p.y > high) { p.y = damp(p.y, high, 14, dt); this.vel.y = Math.min(0, this.vel.y); }
  }
  // Moves and looks towards a point. For the AI.
  seek(dt, to, speed, loco, look = to) {
    this.time += dt; const d = V().subVectors(to, this.pos), l = d.length(); d.multiplyScalar(Math.min(speed, l * 2.5) / (l || 1));
    this.vel.lerp(d, 1 - Math.exp(-3.5 * dt)); this.go(dt, loco); const f = V().subVectors(look, this.pos); if (f.lengthSq() > .04) this.dir.lerp(f.normalize(), 1 - Math.exp(-3 * dt)).normalize(); return l;
  }
  goBack() { if (this.state !== 'flying') return; this.state = 'returning'; this.t = 0; this.from = this.pos.clone(); this.grabbing = false; }
  // Whoever is held stays held until the host says where they go
  dock() { this.grabbing = false; this.state = 'docked'; this.setLights(false); this.reach = 0; this.target = null; this.show(false); }
  // Carry whatever has been caught. Catching itself is decided by the host.
  carry(dt) {
    this.reach = damp(this.reach, this.grabbing || this.held ? 1 : 0, 11, dt); const b = this.held; if (!b) return; this.time += dt * .001;
    const want = this.pos.clone().addScaledVector(this.dir, PROBE.hold + b.r - 1.2).add(V(0, -.35, 0)); want.y = Math.max(want.y, terrain(want.x, want.z) + b.half); b.pos.lerp(want, 1 - Math.exp(-14 * dt));
    b.quat.slerp(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(this.time * 1.7) * .12, Math.atan2(-this.dir.x, -this.dir.z), Math.sin(this.time * 1.3) * .14, 'YXZ')), 1 - Math.exp(-3 * dt));
  }
  // Inside a house the tentacle comes in through the front door
  lay(c, t, out) {
    const o = this.inside; if (!o) return curvePoint(c, t, out); const k = .84; if (t > k) return out.lerpVectors(o.step, c.ankle, (t - k) / (1 - k));
    if (t > k - .03) return out.lerpVectors(o.out, o.step, (t - k + .03) / .03);
    return curvePoint({ knee: c.knee, p1: c.p1, p2: o.out.clone().addScaledVector(V().subVectors(o.out, o.step).normalize(), 9).setY(5), ankle: o.out }, t / (k - .03), out);
  }
  under(p) { return this.inside && Math.hypot(p.x - this.inside.x, p.z - this.inside.z) < this.inside.r + 4 ? terrain(p.x, p.z) : this.town.heightAt(p.x, p.z); }
}

export class Machine {
  constructor(scene, town, crowd, id, smoke) {
    this.id = id; this.smoke = smoke; this.town = town; this.crowd = crowd; this.loco = new Locomotion(town.heightAt, LIMIT); this.tripod = new Tripod(scene, town.heightAt);
    this.tripod.head.remove(this.tripod.spot, this.tripod.spot.target); // lamps are shared, see main.js
    this.heat = new HeatRay(scene, town.heightAt, { along: (a, b, w) => crowd.along(a, b, w).filter(o => !(this.tame && o.kind === 'person')), burn: (b, d) => crowd.burn(b, d) }, this.tripod); this.heat.wide = 1.3; this.probe = new TownProbe(scene, town, crowd); this.chamber = new Chamber(scene, town.heightAt, crowd, this.tripod, this.heat);
    this.chamber.weed.castShadow = false; this.meshes = [this.tripod.root, ...this.tripod.legs.flatMap(g => [g.s, g.tube.mesh, ...g.toes.flatMap(t => [t.t.mesh, t.p])])]; this.track = new Track([3]);
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(15, 32, 20), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { a: { value: 0 }, time: { value: 0 } },
      vertexShader: 'varying vec3 n, v, p; void main(){ p = position; n = normalMatrix * normal; vec4 q = modelViewMatrix * vec4(position, 1.); v = -q.xyz; gl_Position = projectionMatrix * q; }',
      fragmentShader: 'uniform float a, time; varying vec3 n, v, p; void main(){ float r = pow(1. - abs(dot(normalize(n), normalize(v))), 2.); float w = .5 + .5 * sin(p.y * 2.4 - time * 14.); gl_FragColor = vec4(vec3(.25, .62, 1.) * (r * .55 + w * .06) * a, 1.); }' }));
    this.shield.visible = false; scene.add(this.shield);
    // The searchlight as seen from the side
    this.glow = new THREE.Mesh(new THREE.ConeGeometry(17, 74, 28, 1, true).translate(0, -37, 0).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { a: { value: .1 } }, vertexShader: 'varying float d; void main(){ d = position.z / 74.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'uniform float a; varying float d; void main(){ gl_FragColor = vec4(vec3(.8, .9, 1.) * a * pow(1. - d, 1.6), 1.); }' }));
    this.glow.position.set(0, 5.75, 8.2); this.glow.rotation.x = Math.atan2(27.75, 53.8); this.tripod.head.add(this.glow);
    this.eye = V(0, 0, 0); this.off();
  }

  off() { this.active = false; this.driver = null; this.tame = false; this.hp = 100; this.guard = 100; this.quiet = 9; this.wake = 0; this.why = ''; this.crashed = false; this.dead = 0; this.sink = 0; this.stun = 0; this.fire = [false, false]; this.head = [0, .1]; this.shieldOn = 0; this.probe.held = null; if (this.probe.state !== 'docked') this.probe.dock(); this.probe.inside = null; this.track.clear(); this.heat.clear(); this.show(false); }
  show(on) { for (const m of this.meshes) m.visible = on; if (!on) { this.heat.pose(false); this.chamber.arm.mesh.visible = false; this.shield.visible = false; } this.shown = on; }

  // Comes up out of the ground
  emerge(x, z, yaw, driver) {
    this.off(); const l = this.loco; l.reset(); l.pos.set(x, 0, z); l.yaw = yaw; for (const g of l.legs) { l.home(g, g.foot); g.foot.y = this.town.heightAt(g.foot.x, g.foot.z); } l.pos.y = 52 + terrain(x, z); l.solve();
    this.active = true; this.driver = driver; this.sink = DEEP; this.rise = 0; this.chamber.slots.fill(null); this.chamber.job = null; this.show(true); this.heat.aim.set(x + Math.sin(yaw) * 60, 0, z + Math.cos(yaw) * 60);
  }
  get busy() { return this.sink > .5 || this.dead > 0 || this.stun > 0 || this.wake > 0; }
  get open() { return this.active && this.dead > 3 && this.dead < WRECK && this.why !== 'sick'; } // a wreck someone can climb into
  // A survivor takes over a wreck: it gets back up and fights for them
  board(id) { this.sink = 0; this.dead = 0; this.crashed = false; this.driver = id; this.tame = true; this.hp = 70; this.guard = 40; this.quiet = 0; this.stun = 0; this.wake = .001; this.track.clear(); const l = this.loco; this.low = l.pos.y; this.tip = [l.pitch, l.roll]; l.vel.set(0, 0, 0); l.hubVel = 0; l.crouch = 0; for (const g of l.legs) { g.swing = -1; g.planted = true; } }
  kill(why = '') { if (this.dead) return; this.why = why; this.driver = null; this.tame = false; this.wake = 0; this.dead = .001; this.fire = [false, false]; if (this.probe.state !== 'docked') this.probe.dock(); this.from = this.loco.pos.y; }

  // Turn the arms and head to a point
  aimAt(p) { this.heat.aim.copy(p); this.lookAt(p); }
  lookAt(p) { const h = this.loco.hub, d = V().copy(p).sub(h).add(V(0, -6, 0)); this.head[0] = clamp(wrap(Math.atan2(d.x, d.z) - this.loco.yaw), -1.05, 1.05); this.head[1] = clamp(Math.atan2(-d.y, Math.hypot(d.x, d.z)), -.3, 1.15); }

  // mine: this browser decides where it goes. move, run, crouch: what it is told to do.
  update(dt, mine, move, run, crouch) {
    if (!this.active) return; const l = this.loco;
    if (this.stun > 0) this.stun -= dt;
    if (this.dead) {
      this.dead += dt; const k = smoothstep(this.dead, 0, 2.6); l.pos.y = lerp(this.from, terrain(l.pos.x, l.pos.z) + 9, k * k); l.pitch = lerp(0, .42, k); l.roll = lerp(0, .5, k); l.sway.set(0, 0, 0); for (const g of l.legs) { g.planted = true; g.foot.y = this.town.heightAt(g.foot.x, g.foot.z); } l.solve();
      if (this.dead < 26 && Math.random() < dt * (this.dead < 7 ? 12 : 4)) { const p = l.hub.clone().add(V(Math.random() * 8 - 4, 3, Math.random() * 8 - 4)); this.smoke.puff(p, 1, { wide: 3, size: 6, life: 5, rise: 3.4, shade: .08, dense: .7 }); if (this.dead < 7) this.heat.spray(p, 3, { wide: 3, speed: 7, size: .22, life: 1, hot: true }); }
      if (this.open) this.shieldOn = .22 + .12 * Math.sin(this.dead * 3);
    } else if (this.wake > 0 && mine) {
      this.wake += dt; const k = smoothstep(this.wake, 0, WAKE); l.pos.y = lerp(this.low, terrain(l.pos.x, l.pos.z) + 52, k); l.pitch = lerp(this.tip[0], 0, k); l.roll = lerp(this.tip[1], 0, k); l.sway.set(0, 0, 0); l.solve(); if (this.wake >= WAKE) this.wake = 0;
    } else if (mine) {
      if (this.sink > 0) { this.rise += dt; this.sink = DEEP * (1 - smoothstep(this.rise, 1.5, 9.5)); if (this.sink < .05) this.sink = 0; l.update(dt, V(0, 0, 0), false, false); }
      else l.update(dt, this.stun > 0 ? V(0, 0, 0) : move, run, crouch || this.stun > 0);
      // When what a foot stood on breaks, the foot drops
      if (!this.sink) for (const g of l.legs) if (g.planted) { const y = this.town.heightAt(g.foot.x, g.foot.z); if (g.foot.y > y + .1) g.foot.y = Math.max(y, g.foot.y - 22 * dt); }
    } else { this.follow(dt); if (this.wake > 0 && (this.wake += dt) > WAKE) this.wake = 0; }
    if (this.sink > 0) { if (mine) this.shift(-this.sink); if (Math.random() < dt * 14) { const a = Math.random() * 6.28, r = 4 + Math.random() * 7, p = V(l.pos.x + Math.sin(a) * r, terrain(l.pos.x, l.pos.z) + .5, l.pos.z + Math.cos(a) * r); this.smoke.puff(p, 1, { wide: 3, size: 6, life: 4, rise: 2.6, speed: 4, shade: .42, dense: .75 }); this.heat.spray(p, 3, { wide: 3, speed: 9, size: .3, life: 1.6 }); } }
    if (!this.dead && this.hp < 45 && Math.random() < dt * 5) this.smoke.puff(l.hub, 1, { wide: 5, size: 5, life: 4, rise: 3, shade: .1, dense: .55 });
    this.heat.update(dt, this.fire, !this.busy); for (const r of this.heat.rays) if (r.foe && r.on > .6 && r.foe.guard > 0) r.foe.shieldOn = Math.max(r.foe.shieldOn, .8); this.chamber.update(dt, l); this.probe.carry(dt);
    this.probe.inside = this.probe.active ? this.town.indoors(this.probe.pos) : null; this.shieldOn = Math.max(0, this.shieldOn - dt * 1.2);
    this.eye.copy(l.hub).add(V(Math.sin(l.yaw) * 7, 5.5, Math.cos(l.yaw) * 7));
  }
  shift(y) { const l = this.loco; l.hub.y += y; for (const g of l.legs) for (const p of [g.joint, g.knee, g.ankle, g.p1, g.p2]) p.y += y; this.dropFeet = y; }
  follow(dt) {
    const a = this.track.get(this.crowd.now); if (!a) return; const l = this.loco; l.pos.set(a[0], a[1], a[2]); l.sway.set(0, 0, 0); l.yaw = a[3]; l.pitch = a[4]; l.roll = a[5]; l.crouch = a[6];
    l.legs.forEach((g, i) => { g.foot.set(a[7 + i * 3], a[8 + i * 3], a[9 + i * 3]); g.swing = a[16 + i]; const was = g.planted; g.planted = g.swing < 0; if (!was && g.planted) l.impact = 1; }); l.impact = damp(l.impact, 0, 5, dt);
    this.head[0] = a[19]; this.head[1] = a[20]; this.heat.aim.set(a[21], a[22], a[23]); this.sink = a[24]; l.solve(); if (this.sink > .05) this.shift(-this.sink);
    const p = this.probe; if (p.state !== 'docked') { p.time += dt; p.pos.set(a[25], a[26], a[27]); p.dir.set(a[28], a[29], a[30]).normalize(); }
  }

  pose(dt, camera, show, own) {
    if (!this.active) return; const l = this.loco, far = l.hub.distanceTo(camera), p = this.probe; this.skip = !this.skip;
    if (far < 130 || own || this.skip) {
      const feet = l.legs.map(g => g.foot.y); if (this.sink > .05) for (const g of l.legs) g.foot.y -= this.sink; // under ground the feet are too
      this.tripod.update(far < 130 || own ? dt : dt * 2, l, this.head[0], this.head[1] - .476); l.legs.forEach((g, i) => { g.foot.y = feet[i]; });
    }
    this.heat.pose(!this.busy); this.heat.ring.visible = !!show && !this.busy; this.chamber.pose();
    this.glow.visible = !this.dead && !show;
    this.shield.visible = this.shieldOn > .01; if (this.shield.visible) { this.shield.position.copy(l.hub).setY(l.hub.y + 3); this.shield.material.uniforms.a.value = this.shieldOn; this.shield.material.uniforms.time.value += dt; }
  }
  // cam: where the probe's eye is; seen: whether this player sees its body from outside
  poseProbe(dt, eye, dir, camera, inside) {
    const p = this.probe; if (!this.active) { p.static.visible = false; return; }
    if (p.active !== p.wasOn) { p.show(p.active); p.wasOn = p.active; }
    p.pose(dt, inside ? eye : p.pos, inside ? dir : p.dir, camera, this.loco); if (!inside) { p.static.visible = false; p.ring.visible = false; p.body.visible = p.active; }
  }

  // ---------- network ----------
  pack() {
    const l = this.loco, p = this.probe, r = round, y = this.sink; return [l.hub.x, l.hub.y + y, l.hub.z, l.yaw, l.pitch, l.roll, l.crouch, ...l.legs.flatMap(g => [g.foot.x, g.foot.y, g.foot.z]), ...l.legs.map(g => g.swing), ...this.head, ...this.heat.aim.toArray(), y, ...p.pos.toArray(), ...p.dir.toArray()].map((v, i) => r(v, i > 2 && i < 7 || i > 27 ? 1000 : 100));
  }
  flags() { return [this.fire[0] ? 1 : 0, this.fire[1] ? 1 : 0, ['docked', 'flying', 'returning'].indexOf(this.probe.state), this.probe.lights ? 1 : 0, this.probe.grabbing ? 1 : 0]; }
  receive(a, f) {
    if (!this.active || this.dead || a?.length !== 31 || !a.every(Number.isFinite)) return; this.track.push(this.crowd.now, a); if (!f) return;
    this.fire = [!!f[0], !!f[1]]; const p = this.probe, st = ['docked', 'flying', 'returning'][f[2]] ?? 'docked'; if (st !== p.state) { if (st === 'docked') p.dock(); else p.state = st; } if (!!f[3] !== p.lights) p.setLights(!!f[3]); p.grabbing = !!f[4];
  }
}
