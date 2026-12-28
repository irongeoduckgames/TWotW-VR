// The tripod itself, built from code to match the proportions of the reference model
// (about 60 thousand triangles instead of 1.1 million). Units are metres, the front is +z.
// Solid parts hang off the hub; legs and toes are tubes re-bent every frame from locomotion.js.
import * as THREE from 'three';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';
import { SHELL } from './shell-profile.js';
import { LEG, curvePoint } from './locomotion.js';

const HUB = 54; // height of the hub in the reference, which is the origin here
const { clamp, lerp, damp, smoothstep } = THREE.MathUtils;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

// ---------- shape helpers ----------
// Grid surface from a function (u, v, target) with u and v from 0 to 1
function surface(nu, nv, fn) {
  const pos = [], uv = [], idx = [], p = V();
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { fn(i / nu, j / nv, p); pos.push(p.x, p.y, p.z); uv.push(i / nu, j / nv); }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// Round part along +z from a list of [z, radius]
const lathe = (pts, seg = 18) => new THREE.LatheGeometry(pts.map(([z, r]) => new THREE.Vector2(Math.max(r, .001), z)), seg).rotateX(Math.PI / 2);
const boxAt = (w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.BoxGeometry(w, h, d).applyMatrix4(
  new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1)));
const ball = (r, x, y, z, sx = 1, sy = 1, sz = 1, n = 16) => new THREE.SphereGeometry(r, n, Math.ceil(n * .7)).scale(sx, sy, sz).translate(x, y, z);
const wire = (pts, r, seg = pts.length * 2, sides = 5) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, sides);
const rodBetween = (a, b, r0, r1 = r0, n = 8) => {
  const d = b.clone().sub(a);
  return new THREE.CylinderGeometry(r1, r0, d.length(), n).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize())).translate(...a.clone().add(b).multiplyScalar(.5).toArray());
};
function merged(list, mat) {
  const parts = list.map(g => {
    const q = g.index ? g : g.clone();
    if (!q.index) q.setIndex([...Array(q.attributes.position.count).keys()]);
    return q;
  });
  const m = new THREE.Mesh(mergeGeometries(parts), mat);
  m.castShadow = m.receiveShadow = true;
  return m;
}

// Tube whose centre line can be changed every frame
class BendyTube {
  constructor(rings, sides, mat) {
    this.rings = rings; this.sides = sides;
    const n = (rings + 1) * (sides + 1), idx = [], uv = [];
    for (let j = 0; j <= rings; j++) for (let i = 0; i <= sides; i++) uv.push(i / sides, j / rings);
    for (let j = 0; j < rings; j++) for (let i = 0; i < sides; i++) { const a = j * (sides + 1) + i, b = a + sides + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.pts = Array.from({ length: rings + 1 }, () => V());
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false; this.mesh.castShadow = this.mesh.receiveShadow = true;
  }
  // radius(t, angle) gives the thickness; side keeps the tube from twisting
  update(radius, side) {
    const P = this.geo.attributes.position.array, N = this.geo.attributes.normal.array, T = V(), X = V(), Y = V();
    let k = 0;
    for (let j = 0; j <= this.rings; j++) {
      const a = this.pts[Math.max(0, j - 1)], b = this.pts[Math.min(this.rings, j + 1)], c = this.pts[j];
      T.subVectors(b, a).normalize();
      X.copy(side).addScaledVector(T, -side.dot(T)).normalize(); Y.crossVectors(T, X);
      const t = j / this.rings, slope = (radius(Math.min(1, t + .004)) - radius(Math.max(0, t - .004))) / (a.distanceTo(b) * this.rings / 2 * .008 + 1e-5);
      for (let i = 0; i <= this.sides; i++) {
        const w = i / this.sides * Math.PI * 2, s = Math.sin(w), q = Math.cos(w), r = radius(t);
        const nx = X.x * q + Y.x * s, ny = X.y * q + Y.y * s, nz = X.z * q + Y.z * s, f = 1 / Math.hypot(1, slope);
        P[k] = c.x + nx * r; P[k + 1] = c.y + ny * r; P[k + 2] = c.z + nz * r;
        N[k] = (nx - T.x * slope) * f; N[k + 1] = (ny - T.y * slope) * f; N[k + 2] = (nz - T.z * slope) * f;
        k += 3;
      }
    }
    this.geo.attributes.position.needsUpdate = this.geo.attributes.normal.needsUpdate = true;
  }
}

// ---------- head shell ----------
const COLS = 14, ROWS = SHELL.length - 1;
// Smooth the measured rows a little along the length, mostly towards the rim
for (let pass = 0; pass < 3; pass++) {
  const old = SHELL.map(r => [...r]);
  for (let j = 1; j < ROWS; j++) for (let k = 1; k < SHELL[j].length; k++) {
    const w = .35 * Math.min(1, Math.floor((k - 1) / 2) / 7);
    SHELL[j][k] = old[j][k] * (1 - 2 * w) + (old[j - 1][k] + old[j + 1][k]) * w;
  }
}
// Point on the shell. u: -1 left rim, 0 spine, 1 right rim. v: 0 tail, 1 nose.
function shellPoint(u, v, out, raise = 0) {
  const a = Math.min(COLS - 1e-6, Math.abs(u) * COLS), b = clamp(v, 0, 1) * ROWS - 1e-6, i = Math.floor(a), j = Math.max(0, Math.floor(b)), f = a - i, g = Math.max(0, b - j);
  const at = (r, c, k) => SHELL[r][1 + c * 2 + k];
  const mix = k => lerp(lerp(at(j, i, k), at(j, i + 1, k), f), lerp(at(j + 1, i, k), at(j + 1, i + 1, k), f), g);
  const x = mix(0), y = mix(1), z = lerp(SHELL[j][0], SHELL[j + 1][0], g);
  // Push out from the middle of the head, for trim lines and thickness
  const k = Math.hypot(x, y - 59.5) || 1;
  return out.set((x + x / k * raise) * Math.sign(u || 1), y - HUB + (y - 59.5) / k * raise, z);
}

function buildShell(mat, trim) {
  const g = new THREE.Group(), trims = [];
  const outer = surface(COLS * 2, ROWS, (i, j, p) => shellPoint(i * 2 - 1, j, p));
  const inner = surface(COLS * 2, ROWS, (i, j, p) => shellPoint(1 - i * 2, j, p, -.16));
  g.add(merged([outer, inner], mat));
  const line = (fn, n, r) => { const pts = []; for (let i = 0; i <= n; i++) pts.push(fn(i / n)); trims.push(wire(pts, r, n * 2, 5)); };
  for (const s of [1, -1]) {
    line(t => shellPoint(s, t, V(), -.06), 34, .1);                                       // rim
    line(t => shellPoint(s * lerp(.16, .27, smoothstep(t, 0, .5)), lerp(.04, .83, t), V(), .01), 30, .045); // canopy edge
    // Zigzag plates down the flank
    const zig = []; for (let i = 0; i <= 22; i++) zig.push(shellPoint(s * (i % 2 ? .56 : .66), .05 + i / 22 * .6, V(), .02));
    for (let i = 0; i < 22; i++) trims.push(rodBetween(zig[i], zig[i + 1], .045, .045, 5));
    // Seams from the zigzag to the rim
    for (let i = 0; i <= 11; i++) { const v = .05 + i / 11 * .6; line(t => shellPoint(s * lerp(.66, .985, t), v + t * .035, V(), .015), 5, .025); }
    // Fan of creases over the cheek
    for (let i = 0; i < 5; i++) line(t => shellPoint(s * lerp(.5, .98, t), lerp(.7, .58 + i * .052, t), V(), .015), 7, .03);
    // Raised ridge around the shoulder scoop
    line(t => shellPoint(s * lerp(.47, .5, Math.sin(t * Math.PI)), lerp(.36, .82, t), V(), .06), 22, .1);
  }
  // Curved ribs over the back
  for (let i = 0; i < 11; i++) { const v = .3 + i * .042; line(t => shellPoint((t * 2 - 1) * .26, v - .05 * Math.abs(t * 2 - 1) ** 1.6, V(), .02), 12, .05); }
  // Nose seam
  line(t => shellPoint((t * 2 - 1) * .97, .87 - .05 * Math.abs(t * 2 - 1), V(), .01), 20, .04);
  // Antennae along the tail
  for (let i = 0; i < 11; i++) for (const s of [1, -1]) {
    const p = shellPoint(s * .13, .12 + i * .028, V()); trims.push(rodBetween(p, p.clone().add(V(0, .5 + .35 * ((i * 7) % 5) / 5, -.18)), .025, .008, 4));
  }
  g.add(merged(trims, trim));
  return g;
}

function buildHead(m) {
  const head = new THREE.Group(), dark = [], y = h => h - HUB;
  head.add(buildShell(m.shell, m.trim));
  // Inner hull closing the underside
  dark.push(ball(1, 0, y(60.75), -1.6, 2.5, .85, 6.6, 20), ball(1, 0, y(60.7), 2, 3.6, 1.1, 3.4, 20));
  // Central eye housing
  const eyeY = y(60);
  dark.push(lathe([[0, .2], [.4, 1.5], [2.5, 1.62], [4, 1.5], [4.05, 1.32], [4.9, 1.26], [4.95, 1.42], [5.3, 1.4], [5.35, 1.2], [6.3, 1.0], [6.35, 1.08], [6.6, 1.05], [6.62, .78], [6.45, .76], [6.4, .6], [6.2, .58]], 24).translate(0, eyeY - .25, 1.3));
  for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2; dark.push(boxAt(.14, .22, 1.3, Math.sin(a) * 1.2, eyeY - .25 + Math.cos(a) * 1.2, 6.7, 0, 0, -a)); }
  for (let i = 0; i < 6; i++) for (const s of [1, -1]) dark.push(boxAt(.3, .5, .34, s * 1.55, eyeY - .75 + .1 * (i % 2), 2 + i * .55));
  dark.push(ball(.5, 0, eyeY - 1.75, 4.2, 1, .8, 1.5));
  // Side lamps, with nozzles underneath
  for (const s of [1, -1]) {
    dark.push(lathe([[-1.6, .1], [-1.2, .62], [3.2, .68], [3.8, .55], [3.85, .66], [4.2, .62], [4.25, .48], [5, .42], [5, .3], [4.8, .3]], 16).rotateY(-s * .06).translate(s * 2.75, y(59.45), .8));
    dark.push(new THREE.CylinderGeometry(.42, .36, 1.5, 14).translate(s * 2.75, y(58.4), .7), new THREE.TorusGeometry(.4, .07, 6, 16).rotateX(Math.PI / 2).translate(s * 2.75, y(57.75), .7), new THREE.TorusGeometry(.43, .06, 6, 16).rotateX(Math.PI / 2).translate(s * 2.75, y(58.1), .7));
    // Struts for the baskets
    for (const [a, b] of [[-.7, -.9], [.6, .7]]) dark.push(rodBetween(V(s * 1.45 + a * .6, y(60.7), -4.3 + b), V(s * 1.45, y(59.3), -4.3 + b * .6), .03, .03, 4));
  }
  head.add(merged(dark, m.dark));

  const lamp = (r, x, yy, z) => { const l = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 12).scale(1, 1, .35), m.lamp); l.position.set(x, yy, z); head.add(l); };
  lamp(.62, 0, eyeY - .25, 7.62); lamp(.34, 2.47, y(59.45), 5.72); lamp(.34, -2.47, y(59.45), 5.72);

  // Mesh baskets slung under the tail
  const cages = [];
  for (const s of [1, -1]) {
    const c = V(s * 1.42, y(59), -4.3);
    for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI; cages.push(new THREE.TorusGeometry(1, .02, 4, 28).rotateY(a).scale(1.3, .62, 1.55).translate(c.x, c.y, c.z)); }
    for (const h of [-.7, -.4, 0, .4, .7]) { const r = Math.sqrt(1 - h * h); cages.push(new THREE.TorusGeometry(r, .02, 4, 28).rotateX(Math.PI / 2).translate(0, h, 0).scale(1.3, .62, 1.55).translate(c.x, c.y, c.z)); }
  }
  head.add(merged(cages, m.trim));

  // Heat-ray arms: flat bent blades ending in a fork
  head.userData.arms = [1, -1].map(s => {
    const arm = new THREE.Group(), path = [[-.4, .5, .3], [.6, -.3, .32], [2.2, -2.7, .3], [4.2, -2.65, .3], [6, -2.05, .42], [7.8, -1.2, .7], [9.3, -1.3, .55], [9.9, -1.35, .5]];
    const sh = new THREE.Shape(), top = [], bot = [];
    path.forEach(([z, h, w], i) => {
      const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
      top.push([z + nx * w * .6, h + ny * w * .6]); bot.push([z - nx * w * .6, h - ny * w * .6]);
    });
    [...top, [10.5, -.6], [10.9, .1], [10.75, -1.1], [10.35, -1.5], [10.6, -2.2], [10.75, -3.1], [10.2, -2.3], ...bot.reverse()].forEach((p, i) => i ? sh.lineTo(...p) : sh.moveTo(...p));
    const g = new THREE.ExtrudeGeometry(sh, { depth: .12, bevelEnabled: true, bevelSize: .05, bevelThickness: .05, bevelSegments: 1, curveSegments: 2 }).translate(0, 0, -.06).rotateY(-Math.PI / 2);
    arm.add(merged([g, ball(.42, 0, .2, -.2)], m.dark));
    arm.position.set(s * 4.1, y(59.1), 0); arm.rotation.z = s * .38;
    head.add(arm);
    return arm;
  });
  return head;
}

// ---------- hub, collar, neck, fingers ----------
function buildBody(m) {
  const body = new THREE.Group(), dark = [], ribs = [], y = h => h - HUB;
  // Hub: a squashed bowl
  dark.push(surface(28, 14, (u, v, p) => {
    const a = u * Math.PI * 2, r = [.02, .35, .62, .82, .95, 1, 1, .97, .9, .8, .72, .66, .6, .5, .02][Math.round(v * 14)];
    p.set(-Math.sin(a) * r * 2.35, y(52.6) + v * 3.9 + .35 * Math.max(0, -Math.cos(a)) * v, Math.cos(a) * r * 2.75 - .55);
  }));
  // Rivets around the lower plate
  for (let i = 0; i < 14; i++) { const a = (i / 13 - .5) * 2.6; dark.push(boxAt(.1, .1, .1, Math.sin(a) * 1.9, y(53.6 + .12 * Math.cos(i * 1.6)), Math.cos(a) * 2.2 - .5)); }
  // Collar: a ribbed band on each side, climbing towards the back
  for (const s of [1, -1]) {
    const c = new THREE.CatmullRomCurve3([V(s * 1.5, y(53.1), 2.7), V(s * 2.75, y(54.1), 1.6), V(s * 3.25, y(55), -.4), V(s * 2.85, y(55.8), -2.6), V(s * 1.75, y(56.5), -4.1), V(s * .55, y(56.8), -4.7)]);
    const cross = [[-.3, -.72], [-.05, -.8], [.3, -.05], [.62, .66], [.46, .8], [.1, .1], [-.3, -.72]];
    ribs.push(surface(6, 72, (u, v, p) => {
      const q = c.getPointAt(v), t = c.getTangentAt(v), o = V(t.z, 0, -t.x).normalize(); if (o.x * s < 0 && Math.abs(q.x) > 1) o.negate(); else if (Math.abs(q.x) <= 1) o.set(0, 0, -1);
      const k = Math.sin(Math.min(v, 1 - v) * Math.PI) ** .35 * (Math.round(v * 72) % 4 < 2 ? 1.06 : .9), [a, b] = cross[Math.round(u * 6)];
      p.copy(q).addScaledVector(o, a * k).addScaledVector(UP, b * k);
    }));
    dark.push(rodBetween(V(s * 1.3, y(55.7), -1.6), V(s * 2.7, y(55.6), -1.7), .24), ball(.4, s * 1.7, y(55.9), -1.9));
    dark.push(rodBetween(V(s * 1.4, y(55.3), 1), V(s * 2.6, y(54.9), .6), .16));
  }
  // Fingers hanging at the front
  const fingers = [];
  [-1.2, -.63, -.2, .2, .63, 1.2].forEach((x, i) => {
    const f = new THREE.Group(), outer = i === 0 || i === 5, len = outer ? 4.4 : 3.9;
    f.add(merged([boxAt(.34, 1.5, .42, 0, -.55, .05), boxAt(.1, len, .3, .1, -len / 2 - .4, 0), boxAt(.1, len, .3, -.1, -len / 2 - .4, 0), boxAt(.24, .35, .34, 0, -len * .55, 0), boxAt(.24, .3, .36, 0, -len * .8, 0),
      new THREE.ConeGeometry(.2, .9, 4).rotateX(Math.PI).translate(0, -len - .75, 0), boxAt(.4, .22, .5, 0, .25, .05)], m.dark));
    f.position.set(x, y(55.9 + (outer ? .05 : 0)), 3.15); body.add(f); fingers.push(f);
    dark.push(rodBetween(V(x, y(54.8), 1.6), V(x, y(55.9), 1.9), .1), rodBetween(V(x, y(55.9), 1.9), V(x, y(55.5), 3.1), .09), ball(.17, x, y(55.9), 1.9, 1, 1, 1, 8));
  });
  body.add(merged(dark, m.dark), merged(ribs.map(g => { const f = g.toNonIndexed(); f.computeVertexNormals(); return f; }), m.shell)); // faceted, like cast plates
  body.userData.fingers = fingers;

  // Neck plates, widening towards the head; each follows a share of the head's turn
  body.userData.neck = [0, 1, 2, 3, 4, 5].map(i => {
    const w = 1.27 + i * .2, d = .85 + i * .17, h = .95, g = surface(24, 5, (u, v, p) => {
      const a = u * Math.PI * 2, k = [.86, .95, 1, 1.03, 1.06, .9][Math.round(v * 5)], e = .72;
      const c = Math.cos(a), q = Math.sin(a);
      p.set(-Math.sign(q) * Math.abs(q) ** e * w * k, v * h, Math.sign(c) * Math.abs(c) ** e * d * k + .16 * i * Math.max(0, c));
    });
    const n = merged([g], m.shell); n.position.set(0, y(56.05 + i * .64), -.35 - i * .02); body.add(n); return n;
  });
  // Ribbed column behind the neck
  const col = []; for (let i = 0; i <= 12; i++) col.push([i * .3, i % 2 ? .44 : .28]);
  const rear = merged([lathe(col, 12).rotateX(-Math.PI / 2 - .12).translate(0, y(56.6), -2.4)], m.dark);
  body.add(rear);
  return body;
}

// ---------- legs ----------
function sleeveGeometry() {
  const L = LEG.sleeve, parts = [ball(.95, 0, 0, 0), lathe([[.3, .5], [.9, .52], [1, .86], [2.9, .98], [3.1, .92], [2.9, .8], [1.4, .6]], 20), lathe([[2, .32], [L - 3, .32]], 10)];
  for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2 + .5; parts.push(rodBetween(V(Math.sin(a) * .5, Math.cos(a) * .5, 2), V(Math.sin(a) * .55, Math.cos(a) * .55, 5), .2)); }
  // Wrinkled, slightly spiralled skin over the knee
  parts.push(surface(24, 44, (u, v, p) => {
    const a = u * Math.PI * 2, z = lerp(4, L + .35, v), wr = smoothstep(v, .28, .42) * (1 - smoothstep(v, .86, .94));
    let r = lerp(1.06, .86, v) + wr * .11 * Math.sin(z * 6.4 + 1.1 * Math.sin(a)) - .3 * smoothstep(v, .985, 1) - .16 * (1 - smoothstep(v, 0, .015));
    if (v > .93 && v < .985) r += .12;
    p.set(-Math.sin(a) * r, Math.cos(a) * r, z);
  }));
  parts.push(new THREE.TorusGeometry(1.04, .05, 6, 24).translate(0, 0, 4.7), new THREE.TorusGeometry(1.02, .04, 6, 24).translate(0, 0, 5.4));
  return parts;
}

const TUBE = [[0, .72], [.05, .64], [.5, .6], [.65, .54], [.8, .44], [.815, .46], [.822, .7], [.85, .8], [.9, .84], [.95, .8], [.985, .7], [1, .4]];
function tentacleRadius(t) {
  let i = 1; while (i < TUBE.length - 1 && TUBE[i][0] < t) i++;
  const [a, ra] = TUBE[i - 1], [b, rb] = TUBE[i];
  let r = lerp(ra, rb, clamp((t - a) / (b - a), 0, 1));
  if (t < .8) r += .012 * Math.sin(t * 420);                               // fine banding
  if (t > .87 && t < .96) r += .05 * Math.sin((t - .87) / .09 * Math.PI * 8); // grips on the ankle
  return r;
}
const toeRadius = t => lerp(.3, .2, t) + (Math.sin(t * Math.PI * 24) > 0 ? .035 : -.02);

export class Tripod {
  constructor(scene, heightAt) {
    this.heightAt = heightAt;
    const metal = (c, r, me) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: me, side: THREE.DoubleSide });
    const m = this.mats = { shell: metal(0x7a7976, .4, .55), dark: metal(0x5f5e5b, .48, .5), trim: metal(0x45423d, .5, .5), leg: metal(0x6e6d6a, .42, .5),
      lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 3.1, 3.3), fog: false }) };
    this.root = new THREE.Group(); scene.add(this.root);
    this.body = buildBody(m); this.root.add(this.body);
    this.neckPivot = new THREE.Group(); this.neckPivot.position.set(0, 3.5, -.4); this.body.add(this.neckPivot);
    this.head = buildHead(m); this.head.position.set(0, -3.5, .4); this.neckPivot.add(this.head);
    this.lookYaw = 0; this.lookPitch = 0; this.time = 0;

    // Searchlight from the central eye
    const spot = this.spot = new THREE.SpotLight(0xdfeaff, 9000, 190, .34, .6, 1.7);
    spot.position.set(0, 5.75, 8.2); spot.target.position.set(0, -22, 62); this.head.add(spot, spot.target);

    const sleeve = merged(sleeveGeometry(), m.leg).geometry;
    const pad = lathe([[-.02, .72], [.12, .72], [.2, .55], [.45, .3], [.6, .26]], 14).rotateX(-Math.PI / 2);
    this.legs = [0, 1, 2].map(() => {
      const s = new THREE.Mesh(sleeve, m.leg); s.castShadow = s.receiveShadow = true;
      const tube = new BendyTube(150, 14, m.leg), toes = [0, 1, 2].map(() => {
        const t = new BendyTube(30, 8, m.dark), p = new THREE.Mesh(pad, m.dark); p.castShadow = true; scene.add(t.mesh, p); return { t, p, tip: V() };
      });
      scene.add(s, tube.mesh);
      return { s, tube, toes, curl: 0 };
    });
  }

  update(dt, loco, lookYaw, lookPitch) {
    this.time += dt; const T = this.time;
    this.root.position.copy(loco.hub); this.root.quaternion.copy(loco.quat);
    // The head looks where the camera looks, within what the neck allows
    this.lookYaw = damp(this.lookYaw, clamp(lookYaw, -.7, .7), 1.8, dt);
    this.lookPitch = damp(this.lookPitch, clamp(lookPitch, -.12, .2) - loco.pitch * .6, 1.8, dt);
    this.neckPivot.rotation.set(this.lookPitch + Math.sin(T * .7) * .012, this.lookYaw, -loco.roll * .5 + Math.sin(T * .5) * .01, 'YXZ');
    this.body.userData.neck.forEach((n, i) => { n.rotation.y = this.lookYaw * (i + 1) / 7; });
    this.body.userData.fingers.forEach((f, i) => { f.rotation.x = -.3 + Math.sin(T * 1.1 + i * .9) * .07 - loco.pitch * .5; });
    this.head.userData.arms.forEach((a, i) => { a.rotation.x = Math.sin(T * .6 + i * 1.7) * .06 - loco.pitch * .4; a.rotation.y = Math.sin(T * .45 + i * 2.3) * .05; });

    const side = V(), tmp = V(), dirv = V();
    loco.legs.forEach((l, k) => {
      const g = this.legs[k];
      g.s.position.copy(l.joint); g.s.quaternion.setFromUnitVectors(V(0, 0, 1), l.aim);
      side.set(l.aim.z, 0, -l.aim.x).normalize();

      // Lower leg: walk the curve at an even pace so the banding does not bunch up
      const n = g.tube.rings, S = 60, len = [0]; let prev = V().copy(l.knee);
      for (let i = 1; i <= S; i++) { curvePoint(l, i / S, tmp); len.push(len[i - 1] + tmp.distanceTo(prev)); prev.copy(tmp); }
      for (let j = 0, i = 1; j <= n; j++) {
        const want = len[S] * j / n; while (i < S && len[i] < want) i++;
        curvePoint(l, (i - 1 + (want - len[i - 1]) / (len[i] - len[i - 1])) / S, g.tube.pts[j]);
      }
      g.tube.update(tentacleRadius, side);

      // Toes: spread and settle on whatever is under each one, draw together in the air
      g.curl = damp(g.curl, l.planted || l.swing > .7 ? 0 : 1, 7, dt);
      const base = Math.atan2(l.dir.x, l.dir.z) + loco.yaw;
      g.toes.forEach((toe, i) => {
        const a = base + i * Math.PI * 2 / 3 + Math.PI / 3; dirv.set(Math.sin(a), 0, Math.cos(a));
        const reach = lerp(2.1, .75, g.curl);
        toe.tip.copy(l.foot).addScaledVector(dirv, reach);
        // Conform to the ground when close to it, reaching at most a little up or down
        const ground = clamp(this.heightAt(toe.tip.x, toe.tip.z), l.foot.y - 1.6, l.foot.y + 1.6);
        const settle = l.planted ? 1 : 1 - smoothstep(l.foot.y - ground, 0, 2);
        toe.tip.y = lerp(l.foot.y - g.curl * .8, ground, settle);
        const p0 = tmp.copy(l.ankle).addScaledVector(dirv, .3).setY(l.ankle.y + .5), p3 = toe.tip.clone().setY(toe.tip.y + .4);
        const p1 = p0.clone().addScaledVector(dirv, .9).setY(p0.y - 1.6), p2 = p3.clone().addScaledVector(dirv, .35).setY(p3.y + 2.4);
        for (let j = 0; j <= toe.t.rings; j++) curvePoint({ knee: p0, p1, p2, ankle: p3 }, j / toe.t.rings, toe.t.pts[j]);
        toe.t.update(toeRadius, V(dirv.z, 0, -dirv.x));
        toe.p.position.copy(toe.tip);
      });
    });
  }
}
