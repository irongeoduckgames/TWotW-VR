// The town: roads, houses you can walk into, trees and hiding places.
// Two views of the same world: heightAt() is the top of everything, which tripods stand on and heat rays hit.
// floorAt() and push() are for people and probes, who can go inside.
import * as THREE from 'three';
import { mergeGeometries } from '../../lib/BufferGeometryUtils.js';

const { smoothstep, clamp } = THREE.MathUtils;
export const LIMIT = 172;
export const random = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

const ROADS = [[0, 0, 9, 372], [0, -78, 330, 8], [0, 18, 330, 8], [0, 104, 330, 8], [-92, 13, 7, 190], [96, 13, 7, 190]]; // x, z, width, depth
const onRoad = (x, z, pad = 0) => ROADS.some(([a, b, w, d]) => Math.abs(x - a) < w / 2 + pad && Math.abs(z - b) < d / 2 + pad);

export const terrain = (x, z) => {
  const r = Math.max(Math.abs(x), Math.abs(z)), k = smoothstep(r, 172, 330);
  return k * (15 + 13 * Math.sin(x * .013 + 1) * Math.cos(z * .011) + 6 * Math.sin(x * .031 + z * .027));
};

// ---------- building blocks ----------
const paint = (g, hex, shade = 1) => {
  const c = new THREE.Color(hex).multiplyScalar(shade), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
};
// Box with texture coordinates in metres, so boards are the same size everywhere
function brick(w, h, d, x, y, z, hex, ry = 0, rx = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d), p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(n.getY(i)) > .5) t.setXY(i, p.getX(i) * .5, p.getZ(i) * .5);
    else if (Math.abs(n.getX(i)) > .5) t.setXY(i, p.getZ(i) * .5, (p.getY(i) + y) * .5); else t.setXY(i, p.getX(i) * .5, (p.getY(i) + y) * .5);
  }
  if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); if (ry) g.rotateY(ry);
  return paint(g.translate(x, y, z), hex);
}
function canvasTexture(size, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
const speckle = (g, s, n, cols, r) => { for (let i = 0; i < n; i++) { g.fillStyle = cols[i % cols.length]; const k = r * (.4 + Math.random()); g.fillRect(Math.random() * s, Math.random() * s, k, k); } };

const KINDS = {
  house: { w: [9, 11.5], d: [8, 9.5], h: 3.1, peak: 2.5, hp: 100, loot: ['food', 'water', 'water', 'food', 'med', 'flare'] },
  shop: { w: [13, 14], d: [10, 11], h: 3.8, peak: 0, hp: 140, loot: ['food', 'food', 'water', 'water', 'food', 'med', 'flare', 'water'] },
  barn: { w: [11, 12], d: [14, 15], h: 4.6, peak: 3.4, hp: 110, loot: ['axe', 'flare', 'water', 'grenade', 'axe'] },
  church: { w: [11, 11], d: [18, 18], h: 6, peak: 4.4, hp: 220, loot: ['med', 'med', 'water', 'food', 'grenade'] },
  post: { w: [10, 10], d: [8, 8], h: 3.2, peak: 0, hp: 130, loot: ['grenade', 'grenade', 'med', 'food', 'axe', 'flare', 'grenade'] },
};
const PAINT = { house: [0xd6cfc0, 0xa9b4ae, 0xc2a88a, 0x98a2ac, 0xb98d7d, 0xcfc3a0], shop: [0xa5674f, 0x8c7a66], barn: [0x8a3d30, 0x7a4a38], church: [0xe0dcd2], post: [0x79806a] };
const TILE = [0x4c4340, 0x5b4a40, 0x3f464c, 0x55504a];

// Everything a building is made of, in its own coordinates with the door on the +z side.
// solid: boxes that people bump into, [x, z, half width, half depth, bottom, top].
// chunks: the pieces it breaks into, in the same order as parts. See Town.smash.
function construct(o, rnd) {
  const { w, d, h, peak, type } = o, T = .22, parts = [], solid = [], chunks = [];
  const piece = (kind, bw, bh, bd, x, y, z, hex, rz = 0, geo = null) => {
    const a = Math.abs(Math.cos(rz)), b = Math.abs(Math.sin(rz)), hx = (bw * a + bh * b) / 2, hy = (bw * b + bh * a) / 2; parts.push(geo ?? brick(bw, bh, bd, x, y, z, hex, 0, 0, rz));
    chunks.push({ kind, c: [x, y, z], s: [bw, bh, bd], rz, hex, box: [x - hx, x + hx, y - hy, y + hy, z - bd / 2, z + bd / 2], solid: ['wall', 'prop'].includes(kind) ? [x, z, bw / 2, bd / 2, y - bh / 2, y + bh / 2] : null });
  };
  const add = (bw, bh, bd, x, y, z, hex, block = true, kind = block ? 'prop' : 'trim') => {
    if (block) solid.push([x, z, bw / 2, bd / 2, y - bh / 2, y + bh / 2]); if (kind !== 'wall') return piece(kind, bw, bh, bd, x, y, z, hex);
    // Walls are made of panels
    const long = Math.max(bw, bd), nl = Math.ceil(long / 2.3), nh = Math.ceil(bh / 1.8); for (let i = 0; i < nl; i++) for (let k = 0; k < nh; k++) { const m = ((i + .5) / nl - .5) * long, py = y - bh / 2 + (k + .5) * bh / nh; if (bw > bd) piece(kind, bw / nl, bh / nh, bd, x + m, py, z, hex); else piece(kind, bw, bh / nh, bd / nl, x, py, z + m, hex); }
  };
  const wall = o.paint, inner = 0xb9b0a0, trim = 0xe6e2d8;
  // A wall with holes in it. holes: [centre, width, bottom, top]
  const run = (len, at, along, holes, hex, thick = T, top = h) => {
    const put = (a, b, y0, y1, c = hex, extra = 0, block = true) => { if (b - a < .02 || y1 - y0 < .02) return; const m = (a + b) / 2, l = b - a; along === 'x' ? add(l, y1 - y0, thick + extra, m, (y0 + y1) / 2, at, c, block, block ? 'wall' : 'trim') : add(thick + extra, y1 - y0, l, at, (y0 + y1) / 2, m, c, block, block ? 'wall' : 'trim'); };
    let from = -len / 2; for (const [c, ww, y0, y1] of [...holes].sort((a, b) => a[0] - b[0])) {
      put(from, c - ww / 2, 0, top); put(c - ww / 2, c + ww / 2, 0, y0); put(c - ww / 2, c + ww / 2, y1, top); from = c + ww / 2;
      for (const s of [-1, 1]) put(c + s * ww / 2 - .05, c + s * ww / 2 + .05, y0, y1, trim, .08, false);
      put(c - ww / 2 - .1, c + ww / 2 + .1, y1 - .04, y1 + .09, trim, .1, false); if (y0 > .1) put(c - ww / 2 - .1, c + ww / 2 + .1, y0 - .08, y0 + .03, trim, .16, false);
    }
    put(from, len / 2, 0, top);
  };
  const big = type === 'barn' || type === 'church', dw = type === 'barn' ? 3 : type === 'shop' ? 1.9 : 1.5, win = (c, ww = 1.3) => type === 'church' ? [c, 1.1, 1.4, 4.2] : [c, ww, .95, 2.15], door = [0, dw, 0, type === 'barn' ? 3.1 : 2.3];
  run(w, d / 2, 'x', type === 'shop' ? [[-3.7, 3, .8, 2.6], door, [3.7, 3, .8, 2.6]] : big ? [door] : [win(-w * .32), door, win(w * .32)], wall);
  run(w, -d / 2, 'x', type === 'barn' ? [[0, 1.6, 0, 2.4]] : big ? [] : [win(-w * .28), [w * .22, 1.3, 0, 2.2]], wall);
  for (const s of [-1, 1]) run(d - T * 2, s * (w / 2 - T / 2), 'z', type === 'barn' ? [] : type === 'church' ? [win(-5), win(-1), win(3)] : type === 'shop' ? [win(-2.6)] : [win(-d * .24), win(d * .22)], wall);
  add(w - .1, .12, d - .1, 0, .04, 0, type === 'barn' ? 0x6b5a45 : 0x7d6248, false, 'floor');
  // Rooms and furniture: also what you hide behind
  const wood = 0x6d4c33, low = (bw, bh, bd, x, z, c = wood) => add(bw, bh, bd, x, .1 + bh / 2, z, c);
  if (type === 'house') {
    run(w - T * 2, -d * .06, 'x', [[w * .2, 1.4, 0, 2.2]], inner, .12);
    const len = d * .44 - T, zc = -d / 2 + T + len / 2; add(.12, h, len, -w * .08, h / 2, zc, inner, true, 'wall');
    low(1.8, .5, 2, -w * .5 + 1.3, -d * .5 + 1.5, 0x8d8f9a); low(2.1, .75, .9, w * .5 - 1.7, d * .17, 0x596470); low(1.4, .78, .9, -w * .26, d * .2); low(.5, 1.9, 1.5, w * .5 - .6, -d * .3);
    o.stash = [[-w * .26, .9, d * .2], [w * .5 - 1.7, .87, d * .17], [-w * .5 + 1.3, .62, -d * .5 + 1.5], [w * .3, .12, -d * .36], [w * .06, .12, -d * .3]];
  } else if (type === 'shop') {
    for (const x of [-3.4, 0, 3.4]) low(.7, 1.5, 4.2, x, -1.6, 0x77746c); low(3, 1.05, .8, -3.9, 2.9);
    o.stash = [[-3.4, 1.62, -.4], [0, 1.62, -2.6], [3.4, 1.62, -1], [-3.4, 1.62, -3], [3.4, 1.62, -3], [-3.9, 1.17, 2.9], [5.4, .12, -3.8], [-1.7, .12, -4]];
  } else if (type === 'barn') {
    for (const [x, z] of [[-3.6, -3], [-3.5, 1.5], [3.6, -4.4], [3.4, 2.4]]) low(2.2, 1.15, 1.5, x, z, 0xb59a55); low(2, .85, .9, 3.8, -1);
    o.stash = [[3.8, .97, -1], [-3.6, 1.27, -3], [3.4, 1.27, 2.4], [-1, .12, -5], [-3.5, 1.27, 1.5]];
  } else if (type === 'church') {
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) low(3.4, .85, .5, s * 2.7, 4.6 - i * 2.1); low(2.4, 1, .9, 0, -7.2, 0x8d7a5c);
    o.stash = [[0, 1.12, -7.2], [-3, .97, 4.6], [3, .97, .4], [-4.4, .12, -7.6], [4.4, .12, -7.6]];
  } else {
    low(2.4, .8, 1, -2.4, -1.6, 0x5d6450); low(1, 1.2, 1, 3.6, -2.6, 0x6b5a45); low(1.4, .7, 1, 3.3, 1.4, 0x5d6450);
    o.stash = [[-2.4, .92, -1.6], [3.6, 1.32, -2.6], [3.3, .82, 1.4], [-3.8, .12, 2], [.6, .12, -2.8], [-3, .92, -1.5], [1.5, .12, 1]];
  }
  // Roof
  if (peak) {
    const s = w / 2 + .5, slope = Math.hypot(s, peak), a = Math.atan2(peak, s), e = d + .9, tile = o.tile;
    const nu = Math.ceil(slope / 2.4), nz = Math.ceil(e / 2.7); for (const k of [-1, 1]) for (let i = 0; i < nu; i++) for (let j = 0; j < nz; j++) { const u = ((i + .5) / nu - .5) * slope; piece('roof', slope / nu, .14, e / nz, -k * s / 2 + u * Math.cos(k * a), h + peak / 2 + .02 + u * Math.sin(k * a), ((j + .5) / nz - .5) * e, tile, k * a); }
    for (const z of [-1, 1]) { const f = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, peak * w / 2 / s)]), g = new THREE.ShapeGeometry(f); g.attributes.uv.array.forEach((v, i, u) => { u[i] = v * .5; }); if (z < 0) g.rotateY(Math.PI); piece('gable', w * .55, peak * .8, .12, 0, h + peak * .42, z * (d / 2 - .02), wall, 0, paint(g.translate(0, h, z * (d / 2 - .02)), wall)); chunks.at(-1).box = [-w / 2, w / 2, h - .1, h + peak, z * d / 2 - .15, z * d / 2 + .15]; }
    if (type === 'house') piece('trim', .7, 2, .7, w * .28, h + peak * .75, -d * .2, 0x7a4b3c);
  } else { const nx = Math.ceil((w + .3) / 2.7), nz = Math.ceil((d + .3) / 2.7); for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) piece('roof', (w + .3) / nx, .25, (d + .3) / nz, ((i + .5) / nx - .5) * (w + .3), h + .1, ((j + .5) / nz - .5) * (d + .3), 0x55524c); piece('trim', w * .8, .7, .15, 0, h + .55, d / 2 + .02, type === 'shop' ? 0xd2b04a : 0x4d5540); }
  if (type === 'church') { for (let i = 0; i < 4; i++) piece('tower', 3.6, 3.25, 3.6, 0, 3.825 + i * 3.25, d / 2 - 1.9, wall); const c = new THREE.ConeGeometry(2.7, 6.5, 4, 1).rotateY(Math.PI / 4).toNonIndexed(); c.setIndex([...Array(c.attributes.position.count).keys()]); piece('tower', 2.6, 6.5, 2.6, 0, 18.4, d / 2 - 1.9, o.tile, 0, paint(c.translate(0, 18.4, d / 2 - 1.9), o.tile)); }
  let v = 0; chunks.forEach((c, i) => { c.i = i; c.v = v; c.n = parts[i].attributes.position.count; v += c.n; });
  return { parts, solid, chunks };
}
// What is left after the heat ray: stumps of wall and debris
function ruin(o, rnd) {
  const { w, d } = o, parts = [], solid = [], CHAR = [0x2a2622, 0x1f1c19, 0x3a332c, 0x4a4037];
  const stump = (bw, bh, bd, x, z) => { parts.push(brick(bw, bh, bd, x, bh / 2, z, CHAR[rnd() * 4 | 0])); solid.push([x, z, bw / 2, bd / 2, 0, bh]); };
  for (const s of [-1, 1]) for (let i = -2; i <= 2; i++) { if (s > 0 && i === 0) continue; stump(w / 5 - .1, .35 + rnd() * 1.7, .25, i * w / 5, s * d / 2); if (i > -2 && i < 2) stump(.25, .35 + rnd() * 1.9, d / 5 - .1, s * w / 2, i * d / 5); }
  for (let i = 0; i < 26; i++) { const l = .6 + rnd() * 2.6; parts.push(brick(l, .12 + rnd() * .2, .2 + rnd() * .5, (rnd() - .5) * w, .1 + rnd() * .35, (rnd() - .5) * d, CHAR[i % 4], rnd() * 6, 0, (rnd() - .5) * .5)); }
  parts.push(brick(w, .06, d, 0, .03, 0, 0x1c1a18)); if (o.peak && o.type === 'house') parts.push(brick(.8, 3.6, .8, w * .28, 1.8, -d * .2, 0x4c352d)), solid.push([w * .28, -d * .2, .4, .4, 0, 3.6]);
  return { parts, solid };
}

export class Town {
  constructor(scene) {
    this.scene = scene; this.houses = []; this.posts = []; // posts: round things to bump into, [x, z, radius]
    this.heightAt = this.heightAt.bind(this); this.layout(); this.ground(); this.plants(); this.reset();
  }

  layout() {
    const rnd = random(4211), put = (type, x, z, rot) => {
      const k = KINDS[type], w = k.w[0] + rnd() * (k.w[1] - k.w[0]), d = k.d[0] + rnd() * (k.d[1] - k.d[0]), list = PAINT[type];
      this.houses.push({ id: this.houses.length, type, x, z, rot, w, d, h: k.h, peak: k.peak, hp0: k.hp, paint: list[rnd() * list.length | 0], tile: TILE[rnd() * 4 | 0], c: Math.cos(rot), s: Math.sin(rot), r: Math.hypot(w, d) / 2 + 1 });
    };
    // Special places first, then houses along the streets
    put('church', 24, 36.5, Math.PI); put('shop', -19, 32, Math.PI); put('shop', 20, 4, 0); put('post', -17, 5, 0); put('barn', -140, 60, Math.PI / 2); put('barn', 142, -36, -Math.PI / 2); put('post', 128, 90.5, 0); put('barn', -36, 146, 0);
    for (const rz of [-78, 18, 104]) for (const side of [-1, 1]) for (const x of [-148, -122, -74, -54, -34, -14, 14, 34, 54, 74, 116, 142]) {
      const z = rz + side * (12.6 + rnd() * 2), px = x + (rnd() - .5) * 4; if (rnd() < .4 || this.houses.some(o => Math.hypot(o.x - px, o.z - z) < 17) || onRoad(px, z, 6.4)) continue;
      put('house', px, z, side > 0 ? Math.PI : 0);
    }
    const mat = this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92, side: THREE.DoubleSide, map: canvasTexture(128, (g, s) => { g.fillStyle = '#fff'; g.fillRect(0, 0, s, s); for (let y = 0; y < s; y += 16) { const f = g.createLinearGradient(0, y, 0, y + 16); f.addColorStop(0, '#c9c9c9'); f.addColorStop(.12, '#fff'); f.addColorStop(1, '#e9e9e9'); g.fillStyle = f; g.fillRect(0, y, s, 16); } }) });
    for (const o of this.houses) {
      const rs = random(900 + o.id * 77), a = construct(o, rs), b = ruin(o, rs);
      o.chunks = a.chunks; o.walls = a.chunks.filter(c => c.kind === 'wall' && c.box[2] < .2 && c.hex === o.paint).length;
      o.states = [a, b].map(({ parts, solid }) => {
        const m = new THREE.Mesh(mergeGeometries(parts), mat); m.position.set(o.x, 0, o.z); m.rotation.y = o.rot; m.castShadow = m.receiveShadow = true; m.updateMatrixWorld(); m.matrixAutoUpdate = false; this.scene.add(m);
        return { m, solid };
      });
      o.at = (x, y, z) => V(o.x + x * o.c + z * o.s, y, o.z - x * o.s + z * o.c);
      o.out = o.at(0, 1.4, o.d / 2 + 2.6); o.step = o.at(0, 1.4, o.d / 2 - 1.2); o.rooms = o.type === 'house' ? [o.at(0, 1.5, o.d * .2), o.at(o.w * .2, 1.5, -o.d * .06), o.at(o.w * .2, 1.4, -o.d * .3)] : [o.at(0, 1.5, o.d * .2), o.at(1.7, 1.5, -o.d * .3), o.at(-1.7, 1.5, -o.d * .3)];
      o.spots = o.stash.map(p => o.at(...p));
    }
  }

  reset() {
    for (const o of this.houses) { o.hp = o.hp0; o.fire = 0; if (o.broken) { const p = o.states[0].m.geometry.attributes.position; p.array.set(o.whole); p.needsUpdate = true; for (const c of o.chunks) c.off = false; o.broken = 0; } this.look(o); }
    this.falling = []; this.felled = []; this.posts.forEach((t, i) => { if (t.down) this.tilt(i, 0, 0); t.down = false; }); for (const t of this.trees) t.down = false; if (this.burnt) { const c = new THREE.Color(1, 1, 1); this.trees.forEach((_, i) => this.leaves.setColorAt(i, c)); this.leaves.instanceColor.needsUpdate = true; this.burnt = false; }
  }

  // ---------- breaking things ----------
  // Pieces of a building within r of a point
  touched(o, p, r) {
    if (o.gone) return []; const [a, b] = this.into(o, p.x, p.z), out = []; if (Math.abs(a) > o.w / 2 + r + 1 || Math.abs(b) > o.d / 2 + r + 1) return out;
    for (const c of o.chunks) { if (c.off || c.kind === 'floor') continue; const [x0, x1, y0, y1, z0, z1] = c.box, dx = a - clamp(a, x0, x1), dy = p.y - clamp(p.y, y0, y1), dz = b - clamp(b, z0, z1); if (dx * dx + dy * dy + dz * dz < r * r) out.push(c.i); }
    return out;
  }
  // Take these pieces away, and every piece that nothing holds up any more. Returns all of them.
  smash(o, ids) {
    if (o.gone) return []; const p = o.states[0].m.geometry.attributes.position, out = []; o.whole ??= p.array.slice(); o.broken = (o.broken ?? 0);
    const drop = c => { if (!c || c.off || c.kind === 'floor') return; c.off = true; o.broken++; out.push(c); p.array.fill(0, c.v * 3, (c.v + c.n) * 3); };
    for (const i of ids) drop(o.chunks[i]); const held = this.held(o); for (const c of o.chunks) if (!c.off && c.kind !== 'floor' && c.kind !== 'prop' && !held.has(c)) { drop(c); c.fell = true; }
    if (out.length) { p.needsUpdate = true; this.look(o); } return out;
  }
  // Pieces that rest on the ground through others. Holding something out sideways only works for a few pieces.
  held(o) {
    if (!o.links) { o.links = o.chunks.map(() => []); const G = .13; o.chunks.forEach((a, i) => { if (a.kind === 'floor' || a.kind === 'prop') return; for (let k = i + 1; k < o.chunks.length; k++) { const b = o.chunks[k]; if (b.kind === 'floor' || b.kind === 'prop') continue; const A = a.box, B = b.box; if (A[0] < B[1] + G && B[0] < A[1] + G && A[2] < B[3] + G && B[2] < A[3] + G && A[4] < B[5] + G && B[4] < A[5] + G) { o.links[i].push(k); o.links[k].push(i); } } }); }
    const cost = new Map(), layers = [o.chunks.filter(c => !c.off && c.kind === 'wall' && c.box[2] < .2)]; for (const c of layers[0]) cost.set(c, 0);
    for (let n = 0; n < 6; n++) for (let i = 0; i < (layers[n]?.length ?? 0); i++) { const c = layers[n][i]; if (cost.get(c) < n) continue; for (const k of o.links[c.i]) { const d = o.chunks[k]; if (d.off) continue; const w = n + (d.c[1] > c.c[1] + .3 ? 0 : 1); if (w > 5 || (cost.get(d) ?? 99) <= w) continue; cost.set(d, w); (layers[w] ??= []).push(d); } }
    return new Set(cost.keys());
  }
  // Too little wall left to stand
  weak(o) { return !o.gone && o.chunks.filter(c => !c.off && c.kind === 'wall' && c.box[2] < .2 && c.hex === o.paint).length < o.walls * .45; }
  // Which pieces are missing, as short text for someone who joins later
  damageText(o) { let s = ''; for (let i = 0; i < o.chunks.length; i += 4) { let n = 0; for (let k = 0; k < 4; k++) if (o.chunks[i + k]?.off) n |= 1 << k; s += n.toString(16); } return s; }
  fromText(s) { const out = []; [...s].forEach((h, i) => { const n = parseInt(h, 16); for (let k = 0; k < 4; k++) if (n & 1 << k) out.push(i * 4 + k); }); return out; }

  // Trees and poles near a point
  standing(p, r) { const out = []; this.posts.forEach((t, i) => { if (!t.down && Math.hypot(t[0] - p.x, t[1] - p.z) < r) out.push(i); }); return out; }
  fell(i, angle, burnt, now = false) {
    const t = this.posts[i]; if (!t || t.down) return; t.down = true; if (this.trees[i]) this.trees[i].down = true; this.felled.push([i, Math.round(angle * 100) / 100, burnt ? 1 : 0]);
    if (burnt && this.trees[i]) { this.leaves.setColorAt(i, new THREE.Color(.09, .07, .06)); this.leaves.instanceColor.needsUpdate = true; this.burnt = true; }
    if (now) this.tilt(i, angle, 1.47); else this.falling.push({ i, angle, a: .02, v: .15 });
  }
  tilt(i, angle, a) {
    const t = this.posts[i], q = new THREE.Quaternion().setFromAxisAngle(V(Math.cos(angle), 0, -Math.sin(angle)), a), M = new THREE.Matrix4(), tree = this.trees[i];
    if (tree) { const [x, z, s, r] = tree; q.multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), r)); M.compose(V(x, terrain(x, z) - .1, z), q, V(s, s, s)); for (const m of [this.trunks, this.leaves]) { m.setMatrixAt(i, M); m.instanceMatrix.needsUpdate = true; } }
    else { this.poles.setMatrixAt(i - this.trees.length, M.compose(V(t[0], 0, t[1]), q, V(1, 1, 1))); this.poles.instanceMatrix.needsUpdate = true; }
  }
  update(dt, onLand) { for (let k = this.falling.length - 1; k >= 0; k--) { const f = this.falling[k]; f.v += Math.sin(f.a) * 2.6 * dt; f.a += f.v * dt; if (f.a >= 1.47) { f.a = 1.47; this.falling.splice(k, 1); const t = this.posts[f.i]; onLand?.(V(t[0] + Math.sin(f.angle) * 5, 0, t[1] + Math.cos(f.angle) * 5)); } this.tilt(f.i, f.angle, f.a); } }

  look(o) { o.gone = o.hp <= 0; o.states[0].m.visible = !o.gone; o.states[1].m.visible = o.gone; o.solid = o.gone ? o.states[1].solid : o.broken ? o.chunks.filter(c => !c.off && c.solid).map(c => c.solid) : o.states[0].solid; }
  // Returns true when this is the blow that brings it down
  damage(o, n) { if (o.hp <= 0) return false; o.hp -= n; if (o.hp > 0) return false; o.fire = 45; this.look(o); return true; }

  // Position inside a building's own coordinates
  into(o, x, z) { const dx = x - o.x, dz = z - o.z; return [dx * o.c - dz * o.s, dx * o.s + dz * o.c]; }
  houseAt(x, z, pad = 0) {
    for (const o of this.houses) { const dx = x - o.x, dz = z - o.z; if (dx * dx + dz * dz > o.r * o.r) continue; const [a, b] = this.into(o, x, z); if (Math.abs(a) < o.w / 2 + pad && Math.abs(b) < o.d / 2 + pad) return o; }
    return null;
  }
  roof(o, x, z) {
    const [a, b] = this.into(o, x, z); if (o.gone) return .5;
    if (o.type === 'church' && Math.abs(a) < 1.8 && Math.abs(b - o.d / 2 + 1.9) < 1.8 && !o.chunks.some(c => c.kind === 'tower' && c.off)) return 16;
    if (o.broken && this.hole(o, a, b)) return .1;
    return o.h + .2 + o.peak * (1 - Math.min(1, Math.abs(a) / (o.w / 2 + .5)));
  }
  hole(o, a, b) { return !o.chunks.some(c => c.kind === 'roof' && !c.off && a >= c.box[0] - .05 && a <= c.box[1] + .05 && b >= c.box[4] - .05 && b <= c.box[5] + .05); }
  heightAt(x, z) { const o = this.houseAt(x, z), y = terrain(x, z); return o ? Math.max(y, this.roof(o, x, z)) : y; }
  // What a person at height y stands on
  floorAt(x, z, y = 1) { const o = this.houseAt(x, z), g = terrain(x, z); if (!o) return g; const r = this.roof(o, x, z); return !o.gone && y > r - .7 ? r : g + .1; }
  indoors(p) { const o = this.houseAt(p.x, p.z); return o && !o.gone && p.y < this.roof(o, p.x, p.z) - .3 ? o : null; }

  // Keep a round body out of walls between two heights. Returns true if it touched something.
  push(p, r, y0, y1) {
    let hit = false;
    for (const o of this.houses) {
      const dx = p.x - o.x, dz = p.z - o.z; if (dx * dx + dz * dz > (o.r + r) ** 2) continue;
      let [a, b] = this.into(o, p.x, p.z), moved = false;
      for (const [x, z, hw, hd, b0, b1] of o.solid) {
        if (y1 < b0 || y0 > b1) continue; const ex = a - x, ez = b - z, cx = clamp(ex, -hw, hw), cz = clamp(ez, -hd, hd), nx = ex - cx, nz = ez - cz, l = nx * nx + nz * nz;
        if (l >= r * r) continue; moved = true;
        if (l > 1e-8) { const k = r / Math.sqrt(l); a = x + cx + nx * k; b = z + cz + nz * k; }
        else if (hw - Math.abs(ex) < hd - Math.abs(ez)) a = x + Math.sign(ex || 1) * (hw + r); else b = z + Math.sign(ez || 1) * (hd + r);
      }
      if (moved) { hit = true; p.x = o.x + a * o.c + b * o.s; p.z = o.z - a * o.s + b * o.c; }
    }
    if (y0 < 5) for (const t of this.near(p.x, p.z)) { if (t.down) continue; const [x, z, q] = t, dx = p.x - x, dz = p.z - z, l = Math.hypot(dx, dz), m = q + r; if (l < m && l > 1e-4) { hit = true; p.x = x + dx / l * m; p.z = z + dz / l * m; } }
    return hit;
  }
  near(x, z) { return this.cells.get((Math.floor(x / 16)) * 1000 + Math.floor(z / 16)) ?? []; }

  // Is there a wall or roof at this point?
  solidAt(p, r = 0) {
    const o = this.houseAt(p.x, p.z, .6); if (p.y < terrain(p.x, p.z) + r) return true; if (!o) return false;
    const [a, b] = this.into(o, p.x, p.z); if (!o.gone && !(o.broken && this.hole(o, a, b)) && Math.abs(a) < o.w / 2 + .4 && Math.abs(p.y - this.roof(o, p.x, p.z) + .1) < .25 + r) return true;
    return o.solid.some(([x, z, hw, hd, b0, b1]) => p.y > b0 - r && p.y < b1 + r && Math.abs(a - x) < hw + r && Math.abs(b - z) < hd + r);
  }
  // Clear view from a to b
  sees(a, b) {
    const d = a.distanceTo(b), p = V(), n = Math.min(260, Math.ceil(d / .3));
    // High up there is nothing in the way, so start where the line comes down to roof height
    const from = a.y > 22 ? Math.floor(n * (a.y - 22) / Math.max(.01, a.y - Math.min(b.y, 21.9))) : 1;
    for (let i = Math.max(1, from); i < n; i++) { p.lerpVectors(a, b, i / n); if (this.solidAt(p)) return false; if (a.y > 20 && p.y < this.roofOver(p)) return false; }
    return true;
  }
  roofOver(p) { const o = this.houseAt(p.x, p.z); return o && !o.gone ? this.roof(o, p.x, p.z) : -1; }

  // How hard you are to see here: 1 in the open, less among trees and least when crouched in a bush
  cover(p, crouch) {
    let k = 1; for (const t of this.trees) { if (t.down) continue; const [x, z, r] = t; if (Math.abs(p.x - x) < 4 && Math.hypot(p.x - x, p.z - z) < 3.1 * r) { k = .5; break; } }
    if (crouch > .5) for (const [x, z, r] of this.bushes) if (Math.abs(p.x - x) < 3 && Math.hypot(p.x - x, p.z - z) < 1.5 * r) return .12;
    return k;
  }

  ground() {
    const geo = new THREE.PlaneGeometry(900, 900, 150, 150).rotateX(-Math.PI / 2), p = geo.attributes.position, uv = geo.attributes.uv, col = new Float32Array(p.count * 3), c = new THREE.Color(), a = new THREE.Color(0x6f7350), b = new THREE.Color(0x857a58);
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, terrain(x, z)); uv.setXY(i, x / 5, z / 5); c.lerpColors(a, b, .5 + .5 * Math.sin(x * .05 + Math.sin(z * .043) * 2)).toArray(col, i * 3); }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals();
    const grass = canvasTexture(256, (g, s) => { g.fillStyle = '#cfcfc4'; g.fillRect(0, 0, s, s); speckle(g, s, 9000, ['#ffffff40', '#00000018', '#efe9c840', '#3b442a22'], 3); });
    const land = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: grass, vertexColors: true, roughness: 1 })); land.receiveShadow = true; this.scene.add(land);
    const tar = canvasTexture(256, (g, s) => { g.fillStyle = '#5a5955'; g.fillRect(0, 0, s, s); speckle(g, s, 3800, ['#fff1', '#0002', '#7772'], 4); g.strokeStyle = '#0003'; g.lineWidth = 2; g.beginPath(); g.moveTo(20, 0); g.lineTo(60, 90); g.lineTo(40, 170); g.lineTo(90, 256); g.stroke(); });
    const parts = [], lines = [], flat = (w, d, x, z, y) => { const g = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * w / 7, u.getY(i) * d / 7); return g.translate(x, y, z); };
    ROADS.forEach(([x, z, w, d], i) => { parts.push(flat(w, d, x, z, .02 + i * .004)); const along = d > w, l = Math.max(w, d); for (let t = -l / 2 + 4; t < l / 2 - 4; t += 7) { const px = along ? x : x + t, pz = along ? z + t : z; if (ROADS.some((r, j) => j !== i && Math.abs(px - r[0]) < r[2] / 2 + 1 && Math.abs(pz - r[1]) < r[3] / 2 + 1)) continue; lines.push(flat(along ? .16 : 3, along ? 3 : .16, px, pz, .06)); } });
    for (const o of this.houses) { const q = o.at(0, 0, o.d / 2 + 4), g = flat(1.6, 8, 0, 0, .05).rotateY(o.rot).translate(q.x, 0, q.z); parts.push(g); }
    const road = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ map: tar, roughness: .95 })), mark = new THREE.Mesh(mergeGeometries(lines), new THREE.MeshStandardMaterial({ color: 0xc9b25a, roughness: 1 }));
    road.receiveShadow = mark.receiveShadow = true; this.scene.add(road, mark);
  }

  plants() {
    const rnd = random(77), inst = (geo, mat, list, f) => { const m = new THREE.InstancedMesh(geo, mat, list.length), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(); list.forEach((t, i) => { const [x, y, z, sx, sy, r] = f(t); m.setMatrixAt(i, M.compose(V(x, y, z), q.setFromEuler(e.set(0, r, 0)), V(sx, sy, sx))); }); m.castShadow = m.receiveShadow = true; m.computeBoundingSphere(); this.scene.add(m); return m; };
    const free = (n, pad, reach, near) => { const out = []; for (let i = 0; i < n * 40 && out.length < n; i++) { const x = (rnd() - .5) * 2 * reach, z = (rnd() - .5) * 2 * reach; if (onRoad(x, z, pad) || this.houseAt(x, z, pad) || this.houses.some(o => Math.hypot(o.out.x - x, o.out.z - z) < 4) || out.some(t => Math.hypot(t[0] - x, t[1] - z) < near)) continue; out.push([x, z, .8 + rnd() * .6, rnd() * 6]); } return out; };
    this.trees = free(120, 2.4, 230, 6); this.bushes = free(120, 1.2, 165, 5);
    const blob = (list, seed) => { const r = random(seed), g = mergeGeometries(list.map(([x, y, z, s]) => { const b = new THREE.IcosahedronGeometry(s, 1), p = b.attributes.position; const bump = (a, b, c) => 1 + .13 * Math.sin(a * 5 + seed) * Math.cos(b * 6) + .09 * Math.sin(c * 9); for (let i = 0; i < p.count; i++) { const k = bump(p.getX(i), p.getY(i), p.getZ(i)); p.setXYZ(i, p.getX(i) * k + x, p.getY(i) * k + y, p.getZ(i) * k + z); } b.computeVertexNormals(); return b; })), p = g.attributes.position, a = new Float32Array(p.count * 3); let lo = 1e9, hi = -1e9; for (let i = 0; i < p.count; i++) { lo = Math.min(lo, p.getY(i)); hi = Math.max(hi, p.getY(i)); } for (let i = 0; i < p.count; i++) { const v = .5 + .5 * (p.getY(i) - lo) / (hi - lo); a.set([v, v, v], i * 3); } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
    const bark = new THREE.MeshStandardMaterial({ color: 0x4d4034, roughness: 1 }), leaf = new THREE.MeshStandardMaterial({ color: 0x77804a, vertexColors: true, roughness: 1 }), hedge = new THREE.MeshStandardMaterial({ color: 0x5c6e40, vertexColors: true, roughness: 1 });
    this.trunks = inst(new THREE.CylinderGeometry(.16, .3, 4, 7).translate(0, 2, 0), bark, this.trees, ([x, z, s, r]) => [x, terrain(x, z) - .1, z, s, s, r]);
    this.leaves = inst(blob([[0, 5, 0, 1.9], [1.3, 4.3, .5, 1.3], [-1.1, 4.4, -.7, 1.4], [.1, 6.3, -.2, 1.25]], 3), leaf, this.trees, ([x, z, s, r]) => [x, terrain(x, z) - .1, z, s, s, r]); { const c = new THREE.Color(1, 1, 1); this.trees.forEach((_, i) => this.leaves.setColorAt(i, c)); }
    const low = inst(blob([[0, .55, 0, .85], [.75, .45, .2, .65], [-.7, .5, -.15, .7], [.1, .45, .7, .6]], 8), hedge, this.bushes, ([x, z, s, r]) => [x, terrain(x, z), z, s, s, r]); low.castShadow = false;
    const poles = []; for (let z = -160; z <= 160; z += 32) if (!onRoad(6.6, z, .5)) poles.push([6.6, z]); for (let x = -150; x <= 150; x += 34) for (const z of [-83, 109]) if (!onRoad(x, z, .5)) poles.push([x, z]);
    this.poles = inst(mergeGeometries([new THREE.CylinderGeometry(.11, .15, 8, 7).translate(0, 4, 0).toNonIndexed(), new THREE.BoxGeometry(1.8, .12, .12).translate(0, 7.3, 0).toNonIndexed()]), bark, poles, ([x, z]) => [x, 0, z, 1, 1, 0]);
    this.posts = [...this.trees.map(([x, z, s]) => [x, z, .32 * s]), ...poles.map(([x, z]) => [x, z, .16])]; this.cells = new Map();
    for (const t of this.posts) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const k = (Math.floor(t[0] / 16) + i) * 1000 + Math.floor(t[1] / 16) + j; if (!this.cells.has(k)) this.cells.set(k, []); this.cells.get(k).push(t); }
  }

  // Somewhere open to start from
  spawn(i = 0) { const a = i * 1.3; return V(4 + Math.sin(a) * 2.4, .9, -34 + Math.cos(a) * 2.4); }
}
