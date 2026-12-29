// Light, sky and weather over the course of a day.
import * as THREE from 'three';
import { BendyTube, V } from '../shapes.js';
const { lerp, smoothstep, clamp } = THREE.MathUtils;
const C = h => new THREE.Color(h), SUN = V(.62, .85, .45).normalize();
// time of day (0 = dawn), low sky, high sky, sun colour, sun, reflections, fog start and end
const LOOKS = [[0, C(0xc9a184), C(0x6d7688), C(0xffc79a), 1.7, .8, 70, 430], [.1, C(0xb9b3a6), C(0x5f6b78), C(0xfff0d8), 2.9, 1.15, 110, 560], [.5, C(0xb4ab98), C(0x5c6672), C(0xffecca), 2.7, 1.1, 110, 540], [.62, C(0xb0714c), C(0x4a4c5e), C(0xff9a5c), 1.8, .7, 80, 440], [.72, C(0x1b212e), C(0x090c15), C(0x8fa8dc), .55, .2, 25, 270], [.93, C(0x1b212e), C(0x090c15), C(0x8fa8dc), .55, .2, 25, 270], [1, C(0xc9a184), C(0x6d7688), C(0xffc79a), 1.7, .8, 70, 430]];

export class Sky {
  constructor(renderer, scene) {
    this.scene = scene; this.low = C(0); this.high = C(0); this.flash = 0; this.bolts = [];
    scene.fog = new THREE.Fog(0xb9b3a6, 110, 560);
    this.uniforms = { a: { value: this.low }, b: { value: this.high }, f: { value: 0 } };
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1700, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.uniforms,
      vertexShader: 'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'uniform vec3 a, b; uniform float f; varying vec3 p; float h(vec2 q){ return fract(sin(dot(q, vec2(12.99, 78.23))) * 43758.5); } float n(vec2 q){ vec2 i = floor(q), k = fract(q); k = k * k * (3. - 2. * k); return mix(mix(h(i), h(i + vec2(1, 0)), k.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), k.x), k.y); } void main(){ vec3 d = normalize(p); float y = d.y; vec2 q = d.xz / (abs(y) + .18) * 1.6; float c = n(q) * .55 + n(q * 2.3) * .3 + n(q * 5.) * .15; vec3 s = mix(a, b, smoothstep(.02, .7, y)); s *= mix(1., .74 + .5 * c, smoothstep(.03, .3, y)); gl_FragColor = vec4(s + f * vec3(.55, .62, .8) * (.4 + c), 1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' }));
    this.dome.renderOrder = -1; scene.add(this.dome);
    this.sun = new THREE.DirectionalLight(0xffffff, 3); this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); Object.assign(this.sun.shadow.camera, { near: 10, far: 420 }); this.sun.shadow.bias = -.0006; this.sun.shadow.normalBias = .06; scene.add(this.sun, this.sun.target);
    // Reflections are taken once, in daylight, and dimmed at night
    this.set(.3); const env = new THREE.Scene(); env.add(this.dome.clone()); const g = new THREE.Mesh(new THREE.SphereGeometry(260, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 8.4, 7.4) })); g.position.set(700, 900, 500); env.add(g);
    scene.environment = new THREE.PMREMGenerator(renderer).fromScene(env, .02, 1, 3000).texture;
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 4.6, 6), fog: false }); for (let i = 0; i < 2; i++) { const t = new BendyTube(26, 5, mat); t.mesh.visible = false; t.mesh.castShadow = t.mesh.receiveShadow = false; scene.add(t.mesh); this.bolts.push(t); }
    this.strikes = [];
  }
  shadows(half) { const c = this.sun.shadow.camera; if (c.right === half) return; c.left = c.bottom = -half; c.right = c.top = half; c.updateProjectionMatrix(); }
  set(t) {
    let i = 0; while (i < LOOKS.length - 2 && LOOKS[i + 1][0] <= t) i++; const a = LOOKS[i], b = LOOKS[i + 1], k = clamp((t - a[0]) / (b[0] - a[0]), 0, 1), v = n => lerp(a[n], b[n], k);
    this.low.lerpColors(a[1], b[1], k); this.high.lerpColors(a[2], b[2], k); this.scene.fog.color.copy(this.low); this.sun.color.lerpColors(a[3], b[3], k); this.sun.intensity = v(4) + this.flash * 4; this.scene.environmentIntensity = v(5) + this.flash; this.near = v(6); this.far = v(7); this.uniforms.f.value = this.flash;
  }
  // The storm before a tripod comes up
  storm(x, z) { this.strikes = [.1, .5, .75, 1.5, 2.3, 2.45].map((t, i) => ({ t, x: x + (i ? (Math.random() - .5) * 5 : 0), z: z + (i ? (Math.random() - .5) * 5 : 0) })); this.clock = 0; }
  update(dt, t, focus, eye, onStrike) {
    this.flash = Math.max(0, this.flash - dt * 5);
    if (this.strikes.length) { this.clock += dt; while (this.strikes.length && this.strikes[0].t <= this.clock) { const s = this.strikes.shift(), b = this.bolts[this.strikes.length % 2]; this.flash = 1; b.life = .16; b.pts.forEach((p, i) => { const k = 1 - i / 26, j = k * 26; p.set(s.x + (Math.random() - .5) * j, k * 260, s.z + (Math.random() - .5) * j); }); b.update(q => lerp(1.1, .35, q), V(1, 0, 0)); onStrike(); } }
    for (const b of this.bolts) { b.life = (b.life ?? 0) - dt; b.mesh.visible = b.life > 0; }
    this.set(t); this.sun.target.position.copy(focus); this.sun.position.copy(focus).addScaledVector(SUN, 200); this.dome.position.copy(eye);
  }
}
