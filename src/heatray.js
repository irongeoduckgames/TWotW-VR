// The heat rays: one beam from each arm, burning whatever they touch.
import * as THREE from 'three';
import { V, UP } from './shapes.js';

const { clamp, damp, lerp } = THREE.MathUtils;
const BITS = 320, MARKS = 160, FAR = 420, WIDTH = .42;
const Z = V(0, 0, 1);

// First solid point along a line, or a point far away if it only meets sky
export function trace(heightAt, from, dir, out, far = FAR) {
  for (let t = 0; t < far;) {
    out.copy(from).addScaledVector(dir, t);
    const gap = out.y - heightAt(out.x, out.z);
    if (gap <= .05) return true;
    t += clamp(gap * .4, .25, 6);
  }
  out.copy(from).addScaledVector(dir, far); return false;
}

export class HeatRay {
  constructor(scene, heightAt, props, tripod) {
    this.h = heightAt; this.props = props; this.tripod = tripod; this.time = 0;
    this.aim = V(0, 0, 60); this.armed = 0; this.wide = 2; this.hulls = null; // hulls: () => [{ at, r, m }], other tripods the rays can hit
    const beam = (color, opacity, blending = THREE.NormalBlending) => new THREE.MeshBasicMaterial({ color: new THREE.Color(...color), transparent: true, opacity, blending, depthWrite: false, fog: false });
    const tube = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true).translate(0, .5, 0).rotateX(Math.PI / 2), flare = new THREE.SphereGeometry(1, 16, 12);
    const core = beam([2.4, 3.1, 3.6], .96), halo = beam([.08, .42, 1.5], .42), burst = beam([1.9, .55, .08], .5);
    this.rays = [0, 1].map(() => {
      const r = { on: 0, hit: V(), from: V(), solid: false, mark: 0, last: V(1e9, 0, 0), parts: [new THREE.Mesh(tube, core), new THREE.Mesh(tube, halo), new THREE.Mesh(flare, halo), new THREE.Mesh(flare, core), new THREE.Mesh(flare, burst)] };
      for (const m of r.parts) { m.frustumCulled = false; m.visible = false; m.renderOrder = 5; scene.add(m); }
      return r;
    });

    // Sparks, dust and ash
    this.bits = []; this.next = 0;
    this.mesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial(), BITS); this.mesh.frustumCulled = false; scene.add(this.mesh);
    for (let i = 0; i < BITS; i++) { this.bits.push({ life: 0, max: 1, pos: V(), vel: V(), size: 0, hot: false, float: 0 }); this.mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0)); this.mesh.setColorAt(i, new THREE.Color(1, 1, 1)); }

    // Scorch marks
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), f = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    f.addColorStop(0, 'rgba(12,10,9,.95)'); f.addColorStop(.5, 'rgba(22,18,15,.75)'); f.addColorStop(1, 'rgba(30,25,20,0)'); g.fillStyle = f; g.fillRect(0, 0, 128, 128);
    this.marks = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), MARKS);
    this.marks.frustumCulled = false; this.marks.renderOrder = 1; scene.add(this.marks); this.markAt = 0;

    // Shows where the rays will land
    this.ring = new THREE.Mesh(new THREE.RingGeometry(2.3, 3, 40), new THREE.MeshBasicMaterial({ color: 0xe0481c, transparent: true, opacity: .8, depthWrite: false, fog: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
    this.ring.renderOrder = 2; scene.add(this.ring);
    this.clear();
  }

  clear() {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MARKS; i++) this.marks.setMatrixAt(i, zero);
    this.marks.instanceMatrix.needsUpdate = true; for (const b of this.bits) b.life = 0;
  }

  // Where a line first meets another tripod's hull. Returns { t, m } or null.
  meet(from, dir, far) {
    let best = null; for (const h of this.hulls?.() ?? []) { const d = V().subVectors(h.at, from), k = d.dot(dir), off = d.lengthSq() - k * k; if (k < 0 || off > h.r * h.r) continue; const t = k - Math.sqrt(h.r * h.r - off); if (t > 0 && t < (best?.t ?? far)) best = { t, m: h.m }; }
    return best;
  }
  shoot(r, dir) { r.solid = trace(this.h, r.from, dir, r.hit, 700); const f = this.meet(r.from, dir, r.from.distanceTo(r.hit)); r.foe = f?.m ?? null; if (f) { r.hit.copy(r.from).addScaledVector(dir, f.t); r.solid = true; } }

  normal(p, out) { const e = .4, h = this.h; return out.set(h(p.x - e, p.z) - h(p.x + e, p.z), 2 * e, h(p.x, p.z - e) - h(p.x, p.z + e)).normalize(); }

  // Just look at something, without aiming the rays there
  watch(p, loco) {
    const d = p.clone().sub(loco.hub).add(V(0, -6, 0)), r = Math.atan2(d.x, d.z) - loco.yaw;
    this.yaw = Math.atan2(Math.sin(r), Math.cos(r)); this.down = Math.atan2(-d.y, Math.hypot(d.x, d.z));
  }

  // from, dir: the line the player points along. Finds the spot the rays go to, within what the head can reach.
  setAim(from, dir, loco) {
    const p = V(), eye = loco.hub.clone().add(V(0, 6, 0)); trace(this.h, from, dir, p, 700); const f = this.meet(from, dir, from.distanceTo(p)); if (f) p.copy(from).addScaledVector(dir, f.t + 8);
    const d = p.sub(eye), flat = Math.hypot(d.x, d.z), down = Math.atan2(-d.y, flat);
    let rel = Math.atan2(d.x, d.z) - loco.yaw; rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    const ok = Math.abs(rel) <= 1.3 && down <= 1.15 && down >= -.3;
    if (ok) this.aim.copy(d).add(eye);
    else {
      const yaw = loco.yaw + clamp(rel, -1.3, 1.3), dn = clamp(down, -.3, 1.15);
      trace(this.h, eye, V(Math.sin(yaw) * Math.cos(dn), -Math.sin(dn), Math.cos(yaw) * Math.cos(dn)), this.aim);
    }
    this.yaw = clamp(rel, -1.3, 1.3); this.down = clamp(down, -.3, 1.15);
  }

  spray(pos, n, o) {
    for (let i = 0; i < n; i++) {
      const b = this.bits[this.next = (this.next + 1) % BITS], a = Math.random() * 6.28, s = Math.random();
      b.pos.copy(pos).add(V((Math.random() - .5) * o.wide, (Math.random() - .5) * (o.tall ?? o.wide), (Math.random() - .5) * o.wide));
      b.vel.set(Math.sin(a) * s * o.speed, (.35 + Math.random()) * o.speed * (o.up ?? 1), Math.cos(a) * s * o.speed);
      b.life = b.max = o.life * (.5 + Math.random() * .7); b.size = o.size * (.5 + Math.random()); b.hot = o.hot; b.float = o.float ?? 0; b.tint = o.tint;
    }
  }

  // firing: [left, right]. Returns which arms are burning right now.
  update(dt, firing, ready) {
    this.time += dt;
    this.armed = damp(this.armed, ready && (firing[0] || firing[1]) ? 1 : 0, 6, dt);
    this.rays.forEach((r, i) => {
      r.on = clamp(r.on + (ready && firing[i] ? dt / .16 : -dt / .12), 0, 1);
      if (r.on < .6 || !ready || !firing[i]) return;
      const dir = V().subVectors(this.aim, r.from).normalize(); this.shoot(r, dir);
      // Burn everything the beam passes through
      for (const b of this.props.along(r.from, r.hit, this.wide)) {
        const what = this.props.burn(b, dir);
        if (what === 'ash') this.spray(b.pos, 26, { wide: .5, tall: 1.6, speed: 1.3, up: .8, size: .07, life: 2.6, hot: false, float: .9 });
        if (what === 'blast') { this.spray(b.pos, 34, { wide: 1, speed: 11, size: .2, life: .9, hot: true }); this.spray(b.pos, 14, { wide: 1.4, speed: 3, size: .42, life: 2, hot: false, float: .8 }); }
      }
      if (!r.solid) return;
      if (r.foe) { r.last.set(1e9, 0, 0); if (Math.random() < dt * 30) this.spray(r.hit, 2, { wide: 1, speed: 15, size: .3, life: .6, hot: true }); return; }
      r.mark -= dt;
      if (r.mark <= 0) {
        r.mark = .05;
        this.spray(r.hit, 2, { wide: 1, speed: 13, size: .24, life: .7, hot: true }); this.spray(r.hit, 1, { wide: 1.6, speed: 2.5, size: .7, life: 1.7, hot: false, float: .7 });
        // Join the marks up into a burnt line when the beam sweeps
        const gap = r.hit.distanceTo(r.last), n = gap > 14 ? 1 : Math.floor(gap / 1.5), a = r.last.clone();
        for (let j = 1; j <= n; j++) this.scorch(a.clone().lerp(r.hit, j / n));
        if (n) r.last.copy(r.hit);
      }
    });
    // Particles
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = V(), c = new THREE.Color();
    this.bits.forEach((b, i) => {
      if (b.life <= 0 && b.dead) return;
      b.life -= dt; b.dead = b.life <= 0; const k = Math.max(0, b.life / b.max);
      b.vel.y -= (b.float ? 14 * (1 - b.float) * .1 : 14) * dt; b.vel.multiplyScalar(Math.exp(-(b.float ? 1.6 : .4) * dt)); b.pos.addScaledVector(b.vel, dt);
      const g = this.h(b.pos.x, b.pos.z) + .04; if (b.pos.y < g) { b.pos.y = g; b.vel.y *= -.3; b.vel.x *= .6; b.vel.z *= .6; }
      const z = b.size * (b.float ? Math.sin(Math.PI * Math.min(1, k * .8 + .12)) : k);
      q.setFromAxisAngle(UP, i + this.time * 3); this.mesh.setMatrixAt(i, m.compose(b.pos, q, s.setScalar(b.dead ? 0 : z)));
      this.mesh.setColorAt(i, b.tint ? c.set(b.tint) : b.hot ? c.setRGB(2.6 * k + .2, 1.5 * k * k + .06, .7 * k * k * k + .03) : c.setScalar(.2 + .16 * ((i * 7) % 5) / 5));
    });
    this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor.needsUpdate = true;
  }

  scorch(p) {
    // Leave out edges, where a flat mark would stick out into the air
    const y = this.h(p.x, p.z); for (let i = 0; i < 6; i++) if (Math.abs(this.h(p.x + Math.sin(i * 1.047) * 1.5, p.z + Math.cos(i * 1.047) * 1.5) - y) > .8) return;
    const n = this.normal(p, V()), s = 4 + Math.random() * 1.6;
    this.marks.setMatrixAt(this.markAt = (this.markAt + 1) % MARKS, new THREE.Matrix4().compose(V(p.x, y, p.z).addScaledVector(n, .05), new THREE.Quaternion().setFromUnitVectors(Z, n), V(s, s, s)));
    this.marks.instanceMatrix.needsUpdate = true;
  }

  // Swing the arms to the target and stretch the beams between them and the ground
  pose(show) {
    this.tripod.aimArms(this.aim, this.armed);
    this.rays.forEach((r, i) => {
      this.tripod.muzzle(i, r.from);
      const on = show && r.on > .01; for (const m of r.parts) m.visible = on; if (!on) return;
      const dir = V().subVectors(this.aim, r.from).normalize(); this.shoot(r, dir);
      const len = r.from.distanceTo(r.hit), w = WIDTH * r.on * (1 + .1 * Math.sin(this.time * 31 + i)), [core, halo, muzzle, heart, burst] = r.parts;
      for (const [m, k] of [[core, .42], [halo, 1.5]]) { m.position.copy(r.from); m.quaternion.setFromUnitVectors(Z, dir); m.scale.set(w * k, w * k, len); }
      muzzle.position.copy(r.from); muzzle.scale.setScalar(w * 2.4);
      heart.position.copy(r.hit); heart.scale.setScalar(r.solid ? w * 2.4 : 0); burst.position.copy(r.hit); burst.scale.setScalar(r.solid ? w * lerp(6, 7.2, .5 + .5 * Math.sin(this.time * 9 + i * 2)) : 0);
    });
    this.ring.visible = show; if (!show) return;
    const n = this.normal(this.aim, V()); if (n.y < .5) n.copy(UP);
    this.ring.position.copy(this.aim).addScaledVector(n, .15); this.ring.quaternion.setFromUnitVectors(Z, n);
  }
}
