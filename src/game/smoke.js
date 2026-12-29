// Soft smoke and dust: flat puffs that always face the viewer.
import * as THREE from 'three';
const N = 260;
export class Smoke {
  constructor(scene) {
    const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1); g.index = q.index; g.setAttribute('position', q.attributes.position); g.instanceCount = N;
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage); this.b = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('at', this.a); g.setAttribute('look', this.b);
    this.light = { value: 1 };
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), light: this.light }, fog: true,
      vertexShader: 'attribute vec4 at, look; varying vec2 u; varying vec4 c;\n#include <fog_pars_vertex>\nvoid main(){ u = position.xy * 2.; c = look; vec4 mvPosition = viewMatrix * vec4(at.xyz, 1.); float k = length(viewMatrix[0].xyz); mvPosition.xy += position.xy * at.w * k; gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}',
      fragmentShader: 'uniform float light; varying vec2 u; varying vec4 c;\n#include <fog_pars_fragment>\nvoid main(){ float r = length(u); if (r > 1. || c.a <= 0.) discard; float n = .75 + .25 * sin(u.x * 5. + c.r * 40.) * cos(u.y * 4. + c.a * 9.); gl_FragColor = vec4(c.rgb * light * (.8 + .25 * u.y), c.a * pow(1. - r, 1.3) * n);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n#include <fog_fragment>\n}' });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 6; scene.add(this.mesh); this.p = Array.from({ length: N }, () => ({ life: 0 })); this.next = 0;
  }
  // o: { wide, tall, size, life, rise, speed, shade: 0 black to 1 white, dense }
  puff(pos, n, o = {}) {
    for (let i = 0; i < n; i++) { const p = this.p[this.next = (this.next + 1) % N], a = Math.random() * 6.28, s = (o.speed ?? 1) * Math.random(), w = o.wide ?? 1; Object.assign(p, { x: pos.x + (Math.random() - .5) * w, y: pos.y + (Math.random() - .5) * (o.tall ?? w * .5), z: pos.z + (Math.random() - .5) * w, vx: Math.sin(a) * s, vz: Math.cos(a) * s, vy: (o.rise ?? 1) * (.5 + Math.random()), size: (o.size ?? 2) * (.6 + Math.random() * .7), shade: (o.shade ?? .3) * (.8 + Math.random() * .4), dense: o.dense ?? .5, red: !!o.red }); p.life = p.max = (o.life ?? 3) * (.6 + Math.random() * .7); }
  }
  clear() { for (const p of this.p) p.life = 0; }
  update(dt) {
    this.p.forEach((p, i) => { if (p.life <= 0) { this.b.array[i * 4 + 3] = 0; return; } p.life -= dt; const k = 1 - Math.max(0, p.life) / p.max, d = Math.exp(-.9 * dt); p.vx *= d; p.vz *= d; p.vy *= Math.exp(-.35 * dt); p.x += (p.vx + .5) * dt; p.y += p.vy * dt; p.z += p.vz * dt; this.a.array.set([p.x, p.y, p.z, p.size * (.45 + 1.4 * Math.sqrt(k))], i * 4); this.b.array.set([p.shade, p.shade * (p.red ? .16 : .95), p.shade * (p.red ? .12 : .88), p.dense * Math.min(1, k * 8) * (1 - k)], i * 4); });
    this.a.needsUpdate = this.b.needsUpdate = true;
  }
}
