// The probe: a snake-like eye on a long tentacle that you fly in first person like a drone.
// Its own body is hidden from your view (you are inside it) and shows up in the mirror.
import * as THREE from 'three';
import { V, UP, surface, lathe, ball, wire, merged, BendyTube } from './shapes.js';
import { curvePoint } from './locomotion.js';

const { clamp, damp, lerp, smoothstep } = THREE.MathUtils;
export const PROBE = { speed: 12, lift: 7, range: 150, ceiling: 62, reach: 9, hold: 3.4, radius: 1 };

// ---------- model ----------
// Everything on the front is laid out on an almond: W and H are its half width and half height.
const W = 1, H = .6, lens = x => Math.max(0, 1 - (x / W) ** 2);
// Point on the domed front face. d runs from 0 on the centre line to 1 at the rim.
const face = (x, y, raise, out) => {
  const l = lens(x) * H, d = l > 1e-4 ? Math.min(1, Math.abs(y) / l) : 1;
  return out.set(x, y, .1 - .42 * x * x + .2 * lens(x) * (1 - d * d) + raise);
};
// Point on the outside skin. v: 0 at the neck, 1 at the rim.
function skin(u, v, out, raise = 0) {
  const a = u * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), k = smoothstep(v, .18, .95), swell = 1 + .13 * Math.sin(Math.PI * smoothstep(v, .45, 1.12));
  const r = lerp(.36, .4, v), x = lerp(c * r, c * W, k), y = lerp(s * r, Math.sign(s) * lens(c) * H, k) * swell;
  const rim = .1 - .42 * c * c, z = lerp(-2.7, rim, v), n = Math.hypot(x, y) || 1;
  return out.set(x + x / n * raise, y + y / n * raise, z);
}

function chevrons() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 64); g.strokeStyle = '#8a8a8a'; g.lineWidth = 3;
  for (let y = -8; y < 80; y += 16) { g.beginPath(); for (let x = 0; x <= 256; x += 8) g.lineTo(x, y + (x / 8 % 2 ? 9 : 0)); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function buildModel() {
  const g = new THREE.Group(), std = (color, roughness, metalness) => new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide });
  const hull = std(0x4a4d52, .3, .75), black = std(0x0b0c0f, .16, .5), chrome = std(0xb9c0c8, .18, 1), hole = std(0x050506, .9, 0);
  const map = chevrons(), glow = () => new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }), blue = glow(), amber = glow();
  const skinGeo = surface(72, 44, (u, v, p) => skin(-u, v, p));
  const lip = [], seams = [];
  for (let i = 0; i <= 96; i++) lip.push(skin(i / 96, 1, V()));
  seams.push(wire(lip, .022, 160, 6));
  for (const v of [.1, .13, .33, .345]) { const r = []; for (let i = 0; i <= 40; i++) r.push(skin(i / 40, v + .05 * Math.cos(i / 40 * Math.PI * 4), V(), .002)); seams.push(wire(r, .008, 80, 4)); }
  // Swept panel lines and vents behind each corner of the eye
  const vents = [];
  for (const side of [0, .5]) for (const up of [1, -1]) {
    const at = (a, v) => skin(side + (side ? -up : up) * a, v, V(), .004), l = [];
    for (let i = 0; i <= 14; i++) { const t = i / 14; l.push(at(.03 + .19 * t, .52 + .3 * Math.sin(t * 1.5))); }
    seams.push(wire(l, .008, 28, 4));
    for (let i = 0; i < 7; i++) for (let j = 0; j < 3; j++) {
      const p = at(.022 + i * .017, .6 + i * .014 + j * .045), n = V(p.x, p.y, -.25).normalize();
      vents.push(new THREE.CircleGeometry(.019, 8).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), n)).translate(p.x + n.x * .006, p.y + n.y * .006, p.z));
    }
  }
  g.add(merged([skinGeo], hull), merged(seams, black), merged(vents, hole));
  // Glossy front
  g.add(merged([surface(48, 20, (u, v, p) => { const x = (u * 2 - 1) * W; face(x, (v * 2 - 1) * lens(x) * H * .995, 0, p); })], black));

  const strip = (x0, x1, d0, d1, s, raise) => surface(28, 2, (u, v, p) => { const x = lerp(x0, x1, u); face(x, s * lens(x) * H * lerp(d0, d1, v), raise, p); });
  const arc = (r0, r1, s, raise) => surface(28, 2, (u, v, p) => { const a = lerp(.55, Math.PI - .55, u), r = lerp(r0, r1, v); face(Math.cos(a) * r, s * Math.sin(a) * r, raise, p); });
  g.add(merged([1, -1].flatMap(s => [strip(-.5, .5, .8, .95, s, .02), arc(.385, .425, s, .035)]), blue));
  g.add(merged([1, -1].flatMap(s => [strip(-.52, .52, .775, .97, s, .008), arc(.375, .44, s, .02)]), hole));
  // Amber lamps in the corners, wrapped round a small sensor
  const lampAt = (side, s, grow, raise) => surface(20, 6, (u, v, p) => {
    const x = lerp(.55 - grow, .925 + grow * .8, u), n = (x - .5) / .27, inner = n < 1 ? .155 * Math.sqrt(1 - n * n) : 0, y = lerp(Math.max(.014, inner) - grow * .6, Math.max(.016, lens(x) * H * .84 + grow * .6), v);
    face(side * x, s * Math.max(.004, y), raise, p);
  });
  const both = f => [1, -1].flatMap(a => [1, -1].map(b => f(a, b)));
  g.add(merged(both((a, b) => lampAt(a, b, 0, .06)), amber), merged(both((a, b) => lampAt(a, b, .02, .045)), chrome));
  g.add(merged([1, -1].flatMap(s => { const p = face(s * .62, 0, .02, V()); return [lathe([[0, .045], [.1, .045], [.12, .03], [.12, .001]], 12).translate(p.x, p.y, p.z), ball(.022, p.x, p.y, p.z + .115), ball(.03, s * .47, 0, .3, 2, .5, .5, 10)]; }), chrome));
  // The eye itself: a black mirror ball with a faint iris
  const eye = merged([ball(.365, 0, 0, .1, 1, 1, 1, 40)], new THREE.MeshStandardMaterial({ color: 0x15181d, roughness: .04, metalness: 1, envMapIntensity: 1.6 }));
  const iris = merged([new THREE.TorusGeometry(.07, .008, 6, 28).translate(0, 0, .463), new THREE.CircleGeometry(.03, 18).translate(0, 0, .469)], chrome);
  g.add(eye, iris);
  g.scale.setScalar(.8);
  return { group: g, blue, amber, hull };
}

// ---------- blue static over the view ----------
function buildStatic() {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
    uniforms: { time: { value: 0 }, amount: { value: 0 }, cover: { value: 0 } },
    // Work from the viewing direction, so both eyes get the same picture in VR
    vertexShader: 'varying vec3 d; void main(){ vec4 p = inverse(projectionMatrix) * vec4(position.xy, .5, 1.); d = p.xyz / p.w; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `uniform float time, amount, cover; varying vec3 d;
      float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      void main(){
        vec3 n = normalize(d); vec2 a = vec2(atan(n.x, -n.z), asin(n.y)) * 57.3;
        float tick = floor(time * 14.);
        float grain = hash(floor(a * 7.) + mod(tick * vec2(37., 17.), 911.));
        float fine = hash(floor(a * vec2(2.2, 9.)) + mod(tick * vec2(13., 71.), 877.));
        float line = .5 + .5 * sin(a.y * 11.);
        float band = smoothstep(.93, 1., sin(a.y * .07 + time * .9));                 // slow rolling interference
        float edge = smoothstep(18., 52., length(a));
        float s = grain * .55 + fine * .45;
        vec3 col = mix(vec3(0., .06, .46), vec3(.3, .62, 1.), pow(s, 3.) * 1.2 + band * .12);
        float al = .24 + (s - .5) * .2 + line * .04 + band * (.03 + s * .2) + edge * .22;
        gl_FragColor = vec4(col, clamp(mix(al * amount, 1., cover), 0., 1.));
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  m.frustumCulled = false; m.renderOrder = 1000; m.visible = false;
  return m;
}

// ---------- behaviour ----------
export class Probe {
  constructor(scene, heightAt, props) {
    this.h = heightAt; this.props = props;
    this.pos = V(0, 0, 0); this.vel = V(0, 0, 0); this.eye = V(0, 0, 0); this.dir = V(0, 0, 1);
    this.state = 'docked';                 // docked, flying or returning
    this.lights = false; this.cover = 0; this.reach = 0; this.held = null; this.target = null; this.grabbing = false;
    this.time = 0;
    const model = this.model = buildModel(); this.body = model.group; this.body.visible = false; scene.add(this.body);
    // Stand-in that only throws a shadow, since the real body is hidden from the player
    this.shade = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8).scale(.78, .46, .9), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    this.shade.castShadow = true; scene.add(this.shade);
    this.tether = new BendyTube(120, 9, model.hull); scene.add(this.tether.mesh);
    this.arms = [0, 1, 2].map(() => { const t = new BendyTube(16, 6, model.hull); t.mesh.castShadow = false; scene.add(t.mesh); return t; });
    this.beam = new THREE.SpotLight(0xd9ecff, 0, 70, .5, .55, 1.4); scene.add(this.beam, this.beam.target);
    this.static = buildStatic(); scene.add(this.static);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(.93, 1, 40), new THREE.MeshBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: .9, depthTest: false, fog: false, side: THREE.DoubleSide }));
    this.ring.renderOrder = 900; scene.add(this.ring);
    this.setLights(false); this.show(false);
    // Set by main.js: is there room in the chamber, and what to do with whoever is brought back
    this.canKeep = () => false; this.onDeliver = () => {};
  }

  get active() { return this.state !== 'docked'; }

  show(on) { for (const o of [this.shade, this.tether.mesh]) o.visible = on; for (const a of this.arms) a.mesh.visible = false; this.ring.visible = false; }

  setLights(on) {
    this.lights = on;
    this.model.blue.color.setRGB(...(on ? [.3, .95, 1.75] : [.1, .17, .25])); this.model.amber.color.setRGB(...(on ? [1.5, .82, .14] : [.26, .18, .07]));
  }

  // Start in front of the tripod, close to the ground
  launch(loco) {
    const a = loco.yaw; this.pos.set(loco.pos.x + Math.sin(a) * 24, 0, loco.pos.z + Math.cos(a) * 24);
    this.pos.y = this.floor(this.pos.x, this.pos.z) + 2.2; this.eye.copy(this.pos);
    this.vel.set(0, 0, 0); this.state = 'flying'; this.cover = 1; this.show(true);
  }

  goBack() {
    if (this.state !== 'flying') return;
    if (!(this.held?.kind === 'person' && this.canKeep())) this.drop(); // people come along, objects are let go
    this.state = 'returning'; this.t = 0; this.from = this.pos.clone();
  }

  dock() {
    if (this.held) this.onDeliver(this.held); this.held = null; this.grabbing = false;
    this.state = 'docked'; this.setLights(false); this.beam.intensity = 0; this.reach = 0; this.target = null; this.show(false); }

  floor(x, z) {
    let y = this.h(x, z); const r = PROBE.radius;
    for (let i = 0; i < 6; i++) y = Math.max(y, this.h(x + Math.sin(i * 1.047) * r, z + Math.cos(i * 1.047) * r));
    return y + .75;
  }

  // move: wanted direction in the world, lift: -1 down to 1 up. Returns true once back inside the tripod.
  fly(dt, move, lift, loco) {
    this.time += dt; this.cover = damp(this.cover, 0, 3.2, dt);
    if (this.state === 'returning') {
      // Reeled in faster and faster, while the static closes over the view
      this.t += dt / 1.15; const k = Math.min(1, this.t) ** 2.4, a = this.from, b = loco.hub, up = Math.max(a.y, b.y - 2);
      this.pos.set(lerp(a.x, b.x, k), lerp(lerp(a.y, up, k), lerp(up, b.y - 2, k), k), lerp(a.z, b.z, k));
      this.cover = Math.max(this.cover, smoothstep(this.t, .45, .92));
      if (this.t < 1) return false;
      this.dock(); return true;
    }
    this.vel.x = damp(this.vel.x, move.x * PROBE.speed, 2.6, dt); this.vel.z = damp(this.vel.z, move.z * PROBE.speed, 2.6, dt); this.vel.y = damp(this.vel.y, lift * PROBE.lift, 3.2, dt);
    for (const a of ['x', 'z']) {
      const was = this.pos[a]; this.pos[a] += this.vel[a] * dt;
      if (this.floor(this.pos.x, this.pos.z) > this.pos.y + .6) { this.pos[a] = was; this.vel[a] = 0; }
    }
    // The tentacle is only so long
    const dx = this.pos.x - loco.pos.x, dz = this.pos.z - loco.pos.z, d = Math.hypot(dx, dz);
    if (d > PROBE.range) { this.pos.x = loco.pos.x + dx / d * PROBE.range; this.pos.z = loco.pos.z + dz / d * PROBE.range; }
    this.pos.y += this.vel.y * dt;
    const low = this.floor(this.pos.x, this.pos.z), high = low + PROBE.ceiling;
    if (this.pos.y < low) { this.pos.y = damp(this.pos.y, low, 14, dt); this.vel.y = Math.max(0, this.vel.y); }
    if (this.pos.y > high) { this.pos.y = high; this.vel.y = Math.min(0, this.vel.y); }
    return false;
  }

  drop() { if (this.held) this.props.release(this.held, this.vel); this.held = null; this.grabbing = false; }

  // One press grabs, the next lets go
  toggleGrab() { if (this.state !== 'flying') return; if (this.grabbing) this.drop(); else { this.grabbing = true; this.tryFor = 1; } }

  // Returns true at the moment something is caught
  grab(dt) {
    let caught = false;
    if (this.grabbing && !this.held && (this.tryFor -= dt) < 0) this.grabbing = false; // nothing there
    const wanted = this.grabbing;
    if (!this.held && !(this.grabbing && this.target)) this.target = this.state === 'flying' ? this.props.find(this.eye, this.dir, PROBE.reach) : null;
    this.reach = damp(this.reach, wanted ? 1 : 0, 11, dt);
    if (wanted && !this.held && this.target && this.reach > .82) { this.held = this.target; this.held.held = true; this.held.awake = false; this.grip = 0; caught = true; }
    if (this.held) {
      // Carry it in front, easing in from where it was picked up
      const b = this.held, want = this.eye.clone().addScaledVector(this.dir, PROBE.hold + b.r).add(V(0, -.35 - b.r * .25, 0));
      want.y = Math.max(want.y, this.h(want.x, want.z) + b.half);
      this.grip = damp(this.grip, 1, 2, dt); b.pos.lerp(want, 1 - Math.exp(-lerp(4, 14, this.grip) * dt));
      const lean = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(this.time * 1.7) * .12, Math.atan2(-this.dir.x, -this.dir.z), Math.sin(this.time * 1.3) * .14, 'YXZ'));
      b.quat.slerp(lean, 1 - Math.exp(-3 * dt));
    }
    return caught;
  }

  // Place everything for drawing. eye and dir are where the player's view really is.
  pose(dt, eye, dir, camera, loco) {
    this.eye.copy(eye); this.dir.copy(dir);
    const u = this.static.material.uniforms; u.time.value = this.time % 1000; u.amount.value = this.active ? 1 : 0; u.cover.value = this.cover;
    this.static.visible = this.active || this.cover > .01;
    if (!this.active) return;
    const b = this.body, look = V().copy(eye).add(dir);
    b.position.copy(eye); b.up.set(0, 1, 0); b.lookAt(look); b.position.addScaledVector(dir, -.42);
    this.shade.position.copy(b.position); this.shade.quaternion.copy(b.quaternion);
    this.beam.position.copy(eye).addScaledVector(dir, .1); this.beam.target.position.copy(eye).addScaledVector(dir, 10);
    this.beam.intensity = this.lights ? 330 : 0;

    // Tentacle from under the hull to the back of the probe, kept off the ground
    const a = loco.hub.clone().add(V(0, -1.6, 0)), e = b.position.clone().addScaledVector(dir, -2.1), len = a.distanceTo(e);
    const flat = V(dir.x, 0, dir.z).normalize(), c = { knee: a, p1: a.clone().add(V(0, -len * .4, 0)), p2: e.clone().addScaledVector(dir, -Math.min(9, len * .3)).add(V(0, Math.min(4, len * .1), 0)), ankle: e };
    this.tether.pts.forEach((p, i) => {
      const t = i / this.tether.rings; this.lay(c, t, p);
      p.y = Math.max(p.y, this.under(p) + .45) + Math.sin(t * 9 - this.time * 1.6) * .35 * Math.sin(t * Math.PI);
    });
    this.tether.update(t => lerp(.5, .29, t) + .018 * Math.sin(t * 190), V(flat.z, 0, -flat.x));

    // Gripping tendrils, coming from below the eye
    const right = V(-dir.z, 0, dir.x).normalize(), up = V().crossVectors(right, dir), goal = this.held ?? (this.grabbing ? this.target : null);
    this.arms.forEach((arm, i) => {
      arm.mesh.visible = this.reach > .03; if (!arm.mesh.visible) return;
      const s = i - 1, r = goal ? goal.r * (goal.kind === 'person' ? .42 : .72) : .3, from = eye.clone().addScaledVector(right, s * .42).addScaledVector(up, -.5 - (s ? 0 : .12));
      const mid = goal ? goal.pos.clone() : eye.clone().addScaledVector(dir, 4.5).addScaledVector(up, -.5);
      const side = right.clone().multiplyScalar(s || .001).addScaledVector(up, s ? .25 : -1).normalize();
      const tip = mid.clone().addScaledVector(side, r * .75).addScaledVector(dir, r * .5), bow = mid.clone().addScaledVector(side, r * 1.7 + .3).addScaledVector(dir, -r * .4);
      const q = { knee: from, p1: from.clone().addScaledVector(dir, 1).addScaledVector(side, .4), p2: bow, ankle: tip };
      const k = this.reach; arm.pts.forEach((p, j) => { curvePoint(q, j / arm.rings * k, p); p.addScaledVector(up, Math.sin(j * .9 + this.time * 7 + i) * .03); });
      arm.update(t => lerp(.045, .02, t), right);
    });

    const t = this.target; this.ring.visible = !!t && !this.held && this.state === 'flying';
    if (this.ring.visible) { this.ring.position.copy(t.pos); this.ring.scale.setScalar(t.r * 1.15 + .1); this.ring.lookAt(camera.getWorldPosition(V())); }
  }

  // Course of the tentacle, and what it lies on. The survival game changes both around houses.
  lay(c, t, out) { return curvePoint(c, t, out); }
  under(p) { return this.h(p.x, p.z); }

  // The mirror sees the body but not the static or the target ring
  dress(on) {
    this.body.visible = on && this.active;
    if (on) { this.was = [this.static.visible, this.ring.visible]; this.static.visible = this.ring.visible = false; } else [this.static.visible, this.ring.visible] = this.was;
  }
}
