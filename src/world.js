// The blank test map: open ground, a few soft hills, and solid shapes to walk over.
// Everything walkable is described by heightAt(x, z), which the legs use to find footholds.
import * as THREE from 'three';

export const LIMIT = 370; // the player stays within +/- this many metres

// Soft hills: [x, z, height, radius]
const HILLS = [[-190, -150, 22, 70], [-90, -245, 14, 60], [170, -210, 26, 85], [265, 60, 16, 70], [-280, 130, 20, 75]];

// Solid shapes: x, z = centre, w = width, d = depth, h = height, rot = turn.
// A ramp climbs from h0 to h along its local +z.
const SHAPES = [];
const box = (x, z, w, d, h, rot = 0) => SHAPES.push({ x, z, w, d, h, h0: h, rot });
const ramp = (x, z, w, d, h, rot = 0) => SHAPES.push({ x, z, w, d, h, h0: 0, rot });

// Giant staircase straight ahead, with a ramp down the far side
for (let i = 0; i < 5; i++) box(0, 90 + i * 16, 60, 16, 3 * (i + 1));
box(0, 186, 60, 48, 15);
ramp(0, 240, 60, 60, 15, Math.PI);
// Ramp up to a platform on the right
ramp(-110, 60, 44, 60, 12);
box(-110, 110, 44, 40, 12);
// Field of loose blocks on the left
[[70, 10, 14, 14, 3, .2], [92, 34, 18, 12, 6, .5], [66, 48, 12, 16, 4.5, -.3], [104, 2, 16, 20, 8, .1], [122, 40, 22, 18, 11, -.25],
 [88, -26, 20, 14, 5, .7], [118, -34, 14, 14, 9, 0], [146, 8, 18, 26, 6, .35], [60, -20, 9, 9, 2, .9], [150, 62, 26, 20, 14, .1]]
  .forEach(b => box(...b));
// The mirror stands on this block, facing where the probe starts
export const MIRROR = { x: 14, z: 43, w: 11, h: 7, d: 1.6, rot: Math.atan2(-14, -19) };
box(MIRROR.x, MIRROR.z, MIRROR.w, MIRROR.d, MIRROR.h, MIRROR.rot);
// Low walls behind
[0, 1, 2, 3].forEach(i => box(-20, -80 - i * 32, 90, 5, 2.5 + i * 2.5, .06 * i));

for (const s of SHAPES) { s.c = Math.cos(s.rot); s.s = Math.sin(s.rot); }

export function terrainAt(x, z) {
  let y = 0;
  for (const [hx, hz, h, r] of HILLS) y += h * Math.exp(-((x - hx) ** 2 + (z - hz) ** 2) / (r * r * .5));
  return y;
}

export function heightAt(x, z) {
  let y = terrainAt(x, z);
  for (const o of SHAPES) {
    const dx = x - o.x, dz = z - o.z;
    const lx = dx * o.c - dz * o.s, lz = dx * o.s + dz * o.c;
    if (Math.abs(lx) <= o.w / 2 && Math.abs(lz) <= o.d / 2) y = Math.max(y, o.h0 + (o.h - o.h0) * (lz / o.d + .5));
  }
  return y;
}

function gridTexture(base, line, faint) {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 512, 512);
  g.strokeStyle = faint; g.lineWidth = 2;
  for (let i = 1; i < 5; i++) { const p = i * 102.4; g.beginPath(); g.moveTo(p, 0); g.lineTo(p, 512); g.moveTo(0, p); g.lineTo(512, p); g.stroke(); }
  g.strokeStyle = line; g.lineWidth = 6; g.strokeRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export function buildWorld(scene) {
  // Ground. The fine square is 5 m, the bold square 25 m.
  const size = 1600, seg = 200;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2);
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    p.setY(i, terrainAt(p.getX(i), p.getZ(i)));
    uv.setXY(i, p.getX(i) / 25, p.getZ(i) / 25);
  }
  geo.computeVertexNormals();
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: gridTexture('#8d8a82', '#6f6c66', '#837f78'), roughness: 1 }));
  ground.receiveShadow = true;
  scene.add(ground);

  const mat = new THREE.MeshStandardMaterial({ map: gridTexture('#b3aca0', '#8f887d', '#a8a195'), roughness: .95 });
  for (const o of SHAPES) {
    const g = new THREE.BoxGeometry(o.w, 1, o.d).toNonIndexed(), q = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv;
    for (let i = 0; i < q.count; i++) {
      const top = q.getY(i) > 0;
      q.setY(i, top ? o.h0 + (o.h - o.h0) * (q.getZ(i) / o.d + .5) : -4);
      const x = q.getX(i), y = q.getY(i), z = q.getZ(i);
      if (Math.abs(n.getY(i)) > .5) t.setXY(i, x / 25, z / 25);
      else if (Math.abs(n.getX(i)) > .5) t.setXY(i, z / 25, y / 25);
      else t.setXY(i, x / 25, y / 25);
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.position.set(o.x, 0, o.z); m.rotation.y = o.rot;
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  }
}
