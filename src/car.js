// Car models: a saloon and an estate, built from side outlines with real wheel arches.
import * as THREE from 'three';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';

const paint = (g, hex) => {
  if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
};
const GLASS = 0x141b22, BLACK = 0x141414, STEEL = 0xa9adb0;

// The car is 4.4 m long with its nose towards +z. Heights are measured from the road, then centred.
export function buildCar(hex, estate = false) {
  const parts = [], put = (g, hex) => parts.push(paint(g, hex)), box = (w, h, d, x, y, z, hex, rx = 0) => put(new THREE.BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z), hex);
  // Outline in (z, y), pushed out sideways to the full width
  const side = (shape, width, bevel, hex, shapeIt) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 14 });
    g.translate(0, 0, -(width - bevel * 2) / 2).rotateY(-Math.PI / 2); shapeIt?.(g.attributes.position); g.computeVertexNormals(); put(g, hex);
  };
  const front = 1.36, rear = -1.32, R = .39, b = new THREE.Shape();
  b.moveTo(-2.1, .34); b.lineTo(rear - R, .27); b.absarc(rear, .31, R, Math.PI, 0, true); b.lineTo(front - R, .24); b.absarc(front, .31, R, Math.PI, 0, true);
  b.lineTo(2.06, .28); b.quadraticCurveTo(2.16, .34, 2.15, .52); b.quadraticCurveTo(2.13, .7, 1.95, .76); b.quadraticCurveTo(1.5, .88, .88, .93);
  b.lineTo(-1.3, .97); b.lineTo(-1.98, .95); b.quadraticCurveTo(-2.14, .93, -2.15, .72); b.lineTo(-2.14, .42); b.closePath();
  side(b, 1.78, .09, hex, p => { for (let i = 0; i < p.count; i++) { // narrower at the nose and tail, tucked in below
    const z = p.getZ(i), y = p.getY(i); p.setX(i, p.getX(i) * (1 - .1 * Math.max(0, Math.abs(z) - 1.3) ** 1.5) * (y < .4 ? .97 : 1)); } });
  // Cabin: dark glass with a painted roof and pillars
  const back = estate ? -2.02 : -1.32, top = estate ? -1.72 : -.82, taper = p => { for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 - .3 * Math.max(0, p.getY(i) - .9))); };
  const c = new THREE.Shape(); c.moveTo(.98, .88); c.lineTo(.2, 1.4); c.quadraticCurveTo(-.3, 1.46, top, 1.41); c.lineTo(back, .92); c.closePath(); side(c, 1.56, .05, GLASS, taper);
  const r = new THREE.Shape(); r.moveTo(.27, 1.375); r.quadraticCurveTo(-.3, 1.475, top - .06, 1.4); r.lineTo(top - .02, 1.455); r.quadraticCurveTo(-.3, 1.53, .2, 1.45); r.closePath(); side(r, 1.45, .03, hex);
  const pillar = (z0, y0, z1, y1, w) => { const l = Math.hypot(z1 - z0, y1 - y0); for (const s of [-1, 1]) {
    const g = new THREE.BoxGeometry(.05, l, w).rotateX(Math.atan2(z1 - z0, y1 - y0)), q = g.attributes.position; g.translate(0, (y0 + y1) / 2, (z0 + z1) / 2);
    for (let i = 0; i < q.count; i++) q.setX(i, q.getX(i) + s * .785 * (1 - .3 * Math.max(0, q.getY(i) - .9))); put(g, hex); } };
  pillar(1.0, .9, .24, 1.42, .07); pillar(-.32, .92, -.36, 1.45, .09); pillar(back + .03, .92, top, 1.43, .13); if (estate) pillar(-1.2, .92, -1.22, 1.44, .08);
  // Lights, grille, bumpers, number plates
  for (const s of [-1, 1]) {
    box(.4, .13, .1, s * .59, .67, 2.09, 0xf4f0dc); box(.44, .17, .08, s * .59, .67, 2.075, BLACK); box(.16, .05, .06, s * .62, .4, 2.15, 0xe08a28);
    box(.34, .16, .07, s * .62, .77, -2.14, 0x9c1712); box(.12, .15, .075, s * .4, .77, -2.139, 0xd9d2c0);
    box(.2, .13, .1, s * .97, 1.0, .74, hex); box(.17, .1, .02, s * .97, 1.0, .685, STEEL); box(.12, .04, .05, s * .87, .97, .74, BLACK);
    // Door gaps, handles and sill
    for (const z of [.82, -.33, -1.28]) box(.012, .5, .014, s * .889, .67, z, BLACK);
    for (const z of [-.18, -1.1]) box(.03, .035, .17, s * .9, .81, z, STEEL);
    box(.03, .05, 1.9, s * .87, .3, .02, BLACK); box(.012, .03, 3.2, s * .893, .56, 0, BLACK);
  }
  box(.72, .13, .05, 0, .66, 2.12, BLACK); for (let i = 0; i < 3; i++) box(.7, .012, .06, 0, .62 + i * .04, 2.125, STEEL);
  box(1.5, .13, .1, 0, .43, 2.12, 0x26282a); box(1.5, .14, .1, 0, .47, -2.13, 0x26282a); box(.5, .11, .02, 0, .45, 2.18, 0xe8e6dd); box(.5, .11, .02, 0, .62, -2.165, 0xd9b53a);
  box(1.35, .012, .014, 0, .925, .93, BLACK); for (const x of [-.35, .3]) box(.55, .015, .02, x, .935, .97, BLACK); // bonnet gap and wipers
  put(new THREE.CylinderGeometry(.035, .035, .16, 8).rotateX(Math.PI / 2).translate(.5, .3, -2.17), STEEL);
  box(1.5, .1, 3.9, 0, .3, 0, BLACK);
  // Wheels
  for (const x of [-.79, .79]) for (const z of [front, rear]) {
    const s = Math.sign(x), cyl = (r, w, dx, hex, n = 20) => put(new THREE.CylinderGeometry(r, r, w, n).rotateZ(Math.PI / 2).translate(x + s * dx, .31, z), hex);
    cyl(.31, .2, 0, 0x1a1a1a, 22); cyl(.2, .02, .1, STEEL); cyl(.06, .03, .108, 0x44474a, 10);
    for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2 + .3; put(new THREE.BoxGeometry(.012, .1, .05).translate(0, .125, 0).rotateX(a).translate(x + s * .113, .31, z), 0x2a2c2e); }
  }
  for (const p of parts) { p.deleteAttribute('uv'); }
  return mergeGeometries(parts).translate(0, -.73, 0);
}
