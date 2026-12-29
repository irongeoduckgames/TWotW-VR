// Things survivors find and use.
import * as THREE from 'three';
import { mergeGeometries } from '../../lib/BufferGeometryUtils.js';

export const ITEMS = {
  food: { name: 'Canned food', max: 3, use: 'Eat' }, water: { name: 'Water', max: 3, use: 'Drink' }, med: { name: 'Medkit', max: 2, use: 'Heal' },
  grenade: { name: 'Grenade', max: 3, use: 'Throw' }, flare: { name: 'Flare', max: 3, use: 'Throw' }, axe: { name: 'Axe', max: 1, use: 'Swing' }, rocket: { name: 'Rocket', max: 2, use: 'Fire' },
};
export const KINDS = Object.keys(ITEMS);
const part = (g, hex, x = 0, y = 0, z = 0, rx = 0, rz = 0) => { const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g.rotateX(rx).rotateZ(rz).translate(x, y, z); };
const cyl = (r, h, n = 14, t = r) => new THREE.CylinderGeometry(t, r, h, n), box = (...a) => new THREE.BoxGeometry(...a);
// Sized to be held: the origin is where the hand is
export const SHAPES = {
  food: () => [part(cyl(.055, .13), 0xb23b2a), part(cyl(.057, .012), 0xb9bcbe, 0, .065), part(cyl(.057, .012), 0xb9bcbe, 0, -.065), part(cyl(.0565, .05), 0xe9dfc2)],
  water: () => [part(cyl(.045, .19), 0x6fa6c4), part(cyl(.045, .05, 14, .02), 0x6fa6c4, 0, .12), part(cyl(.021, .03), 0xf2f2ee, 0, .155), part(cyl(.0465, .07), 0x2c5f92)],
  med: () => [part(box(.24, .17, .09), 0xe9e6de), part(box(.1, .032, .095), 0xc22a22), part(box(.032, .1, .095), 0xc22a22), part(box(.08, .02, .03), 0x55585a, 0, .1)],
  grenade: () => [part(new THREE.SphereGeometry(.048, 12, 10).scale(1, 1.25, 1), 0x4c5a35), part(cyl(.018, .04), 0x8d8f86, 0, .07), part(box(.014, .08, .02), 0xa9aba2, .03, .045, 0, 0, .3)],
  flare: () => [part(cyl(.021, .26), 0xc23325), part(cyl(.023, .05), 0xeadfca, 0, .11), part(cyl(.023, .03), 0x222222, 0, -.12)],
  rocket: () => [part(cyl(.055, 1.05, 12), 0x4d5a3a, 0, .12), part(cyl(.072, .1, 12, .06), 0x3a4230, 0, -.42), part(cyl(.03, .2, 10, .001), 0xb3482f, 0, .74), part(box(.03, .13, .05), 0x2c2f2a, 0, -.02, -.09), part(box(.05, .09, .1), 0x2c2f2a, .08, .2, 0)],
  axe: () => [part(cyl(.017, .72, 9), 0x9b7446, 0, .22), part(box(.03, .1, .2), 0x9ea3a6, 0, .53, .05), part(box(.012, .15, .05), 0xd3d8da, 0, .53, .165)],
};
export const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .1 });
const geo = {}; export const shape = k => geo[k] ??= mergeGeometries(SHAPES[k]());

const COUNT = 60;
export class Loot {
  constructor(scene, town) {
    this.town = town; this.list = new Map(); this.time = 0;
    this.mesh = Object.fromEntries(KINDS.map(k => { const m = new THREE.InstancedMesh(shape(k), mat, COUNT); m.frustumCulled = false; m.castShadow = false; m.count = 0; scene.add(m); return [k, m]; }));
  }
  // items: [id, kind, x, y, z]
  set(items) { this.list.clear(); this.add(items); }
  add(items) { for (const [id, kind, x, y, z] of items) this.list.set(id, { id, kind, pos: new THREE.Vector3(x, y, z) }); this.redraw(); }
  take(id) { const i = this.list.get(id); if (i) { this.list.delete(id); this.redraw(); } return i; }
  redraw() {
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), e = new THREE.Euler(), n = Object.fromEntries(KINDS.map(k => [k, 0]));
    for (const i of this.list.values()) { if (n[i.kind] >= COUNT) continue; q.setFromEuler(e.set(['axe', 'flare', 'rocket'].includes(i.kind) ? Math.PI / 2 : 0, i.id * 1.7, 0, 'YXZ')); this.mesh[i.kind].setMatrixAt(n[i.kind]++, M.compose(i.pos, q, s.setScalar(1.35))); }
    for (const k of KINDS) { this.mesh[k].count = n[k]; this.mesh[k].instanceMatrix.needsUpdate = true; }
  }
  // Best thing to pick up: near the player and roughly where they look
  near(from, dir, reach = 2.4) {
    let best = null, score = 1e9; const d = new THREE.Vector3();
    for (const i of this.list.values()) { d.subVectors(i.pos, from); const l = d.length(); if (l > reach) continue; const s = l + (1 - (l > .01 ? d.dot(dir) / l : 1)) * 1.6; if (s < score && this.town.sees(from, i.pos.clone().setY(i.pos.y + .12))) { score = s; best = i; } }
    return best;
  }
}
