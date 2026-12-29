// Supply crates that come down by parachute, marked with red smoke.
import * as THREE from 'three';
import { V } from '../shapes.js';
import { terrain } from './town.js';
const FALL = 15;
export class Supply {
  constructor(scene, smoke) {
    this.scene = scene; this.smoke = smoke; this.list = []; const wood = new THREE.MeshStandardMaterial({ color: 0x7b6b46, roughness: .9 }), dark = new THREE.MeshStandardMaterial({ color: 0x3f4a33, roughness: .9 }), cloth = new THREE.MeshStandardMaterial({ color: 0xd8d2c2, roughness: 1, side: THREE.DoubleSide });
    this.make = () => {
      const g = new THREE.Group(), box = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.1, 1.5).translate(0, .55, 0), wood); g.add(box); for (const x of [-.55, .55]) g.add(new THREE.Mesh(new THREE.BoxGeometry(.14, 1.16, 1.56).translate(x, .55, 0), dark)); g.children.forEach(m => { m.castShadow = true; });
      const chute = new THREE.Group(), pts = []; for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; pts.push(0, 1.1, 0, Math.sin(a) * 3.8, 6.6, Math.cos(a) * 3.8); }
      chute.add(new THREE.Mesh(new THREE.SphereGeometry(4, 16, 6, 0, Math.PI * 2, 0, 1.25).scale(1, .75, 1).translate(0, 5.6, 0), cloth), new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)), new THREE.LineBasicMaterial({ color: 0x5a564c }))); g.add(chute); g.userData.chute = chute; return g;
    };
  }
  clear() { for (const c of this.list) this.scene.remove(c.g); this.list = []; }
  drop(x, z) { const g = this.make(); this.scene.add(g); this.list.push({ g, x, z, t: 0 }); }
  update(dt, onLand) {
    for (const c of this.list) {
      const was = c.t; c.t += dt; const k = Math.max(0, 1 - c.t / FALL), y = terrain(c.x, c.z); if (was < FALL && c.t >= FALL) onLand?.(V(c.x, y, c.z));
      const sway = Math.min(1, k * 6); c.g.position.set(c.x + Math.sin(c.t * .9) * 2 * sway, y + k * 80, c.z + Math.cos(c.t * .7) * 2 * sway); c.g.rotation.set(Math.sin(c.t * 1.1) * .1 * sway, c.t * .15 * sway, 0); const ch = c.g.userData.chute; if (c.t > FALL) { ch.scale.y = Math.max(.04, 1 - (c.t - FALL) / 1.5); ch.visible = c.t < FALL + 1.6; }
      if (c.t < 100 && Math.random() < dt * 7) this.smoke.puff(c.g.position.clone().add(V(0, 1.2, 0)), 1, { wide: .5, size: 3.4, life: 6, rise: 2.6, shade: .8, dense: .6, red: true });
    }
  }
}
