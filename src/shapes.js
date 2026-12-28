// Small helpers for building models out of code, shared by the tripod, the probe and the props.
import * as THREE from 'three';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';

export const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const UP = V(0, 1, 0);

// Grid surface from a function (u, v, target) with u and v from 0 to 1
export function surface(nu, nv, fn) {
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
export const lathe = (pts, seg = 18) => new THREE.LatheGeometry(pts.map(([z, r]) => new THREE.Vector2(Math.max(r, .001), z)), seg).rotateX(Math.PI / 2);
export const boxAt = (w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.BoxGeometry(w, h, d).applyMatrix4(
  new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1)));
export const ball = (r, x, y, z, sx = 1, sy = 1, sz = 1, n = 16) => new THREE.SphereGeometry(r, n, Math.ceil(n * .7)).scale(sx, sy, sz).translate(x, y, z);
export const wire = (pts, r, seg = pts.length * 2, sides = 5) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, sides);
export const rodBetween = (a, b, r0, r1 = r0, n = 8) => {
  const d = b.clone().sub(a);
  return new THREE.CylinderGeometry(r1, r0, d.length(), n).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize())).translate(...a.clone().add(b).multiplyScalar(.5).toArray());
};
export function merged(list, mat) {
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
export class BendyTube {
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
  // radius(t) gives the thickness; side keeps the tube from twisting
  update(radius, side) {
    const P = this.geo.attributes.position.array, N = this.geo.attributes.normal.array, T = V(), X = V(), Y = V();
    let k = 0;
    for (let j = 0; j <= this.rings; j++) {
      const a = this.pts[Math.max(0, j - 1)], b = this.pts[Math.min(this.rings, j + 1)], c = this.pts[j];
      T.subVectors(b, a).normalize();
      X.copy(side).addScaledVector(T, -side.dot(T)).normalize(); Y.crossVectors(T, X);
      const t = j / this.rings, r = radius(t), slope = (radius(Math.min(1, t + .004)) - radius(Math.max(0, t - .004))) / (a.distanceTo(b) * this.rings / 2 * .008 + 1e-5), f = 1 / Math.hypot(1, slope);
      for (let i = 0; i <= this.sides; i++) {
        const w = i / this.sides * Math.PI * 2, s = Math.sin(w), q = Math.cos(w);
        const nx = X.x * q + Y.x * s, ny = X.y * q + Y.y * s, nz = X.z * q + Y.z * s;
        P[k] = c.x + nx * r; P[k + 1] = c.y + ny * r; P[k + 2] = c.z + nz * r;
        N[k] = (nx - T.x * slope) * f; N[k + 1] = (ny - T.y * slope) * f; N[k + 2] = (nz - T.z * slope) * f;
        k += 3;
      }
    }
    this.geo.attributes.position.needsUpdate = this.geo.attributes.normal.needsUpdate = true;
  }
}
