// A flat mirror. The reflection is drawn from behind the glass, once per eye in VR, through a
// window that exactly fits the pane. That keeps the full picture sharp and needs no clipping tricks.
import * as THREE from 'three';
import { MIRROR } from './world.js';

const RANGE = 45; // metres; further away it is just a pale sheet, to save work

export class Mirror {
  constructor(scene) {
    this.w = MIRROR.w - .8; this.h = MIRROR.h - 1;
    this.targets = [0, 1].map(() => new THREE.WebGLRenderTarget(1024, 1024 * this.h / this.w | 0, { type: THREE.HalfFloatType, samples: 4 }));
    this.live = new THREE.MeshBasicMaterial({ map: this.targets[0].texture, color: 0xe6eef2, fog: false });
    this.idle = new THREE.MeshStandardMaterial({ color: 0xaab4ba, metalness: 1, roughness: .12 });
    const g = new THREE.PlaneGeometry(this.w, this.h), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    this.pane = new THREE.Mesh(g, this.idle);
    const out = MIRROR.d / 2 + .03;
    this.pane.position.set(MIRROR.x + Math.sin(MIRROR.rot) * out, MIRROR.h / 2, MIRROR.z + Math.cos(MIRROR.rot) * out);
    this.pane.rotation.y = MIRROR.rot; this.pane.updateMatrixWorld(true);
    this.inverse = this.pane.matrixWorld.clone().invert();
    this.cam = new THREE.PerspectiveCamera(); this.cam.matrixAutoUpdate = false; this.cam.matrixWorldAutoUpdate = false;
    this.eyes = [];
    this.pane.onBeforeRender = (r, s, cam) => { if (this.pane.material === this.live) this.live.map = this.targets[cam === this.eyes[1] ? 1 : 0].texture; };
    scene.add(this.pane);
  }

  // Call right before the main render. dress(true) shows what only the mirror should see.
  update(renderer, scene, camera, allowed, dress) {
    const vr = renderer.xr.isPresenting;
    this.eyes = vr ? renderer.xr.getCamera().cameras : [camera];
    const at = new THREE.Vector3(), use = allowed && this.eyes.length > 0
      && at.setFromMatrixPosition(this.eyes[0].matrixWorld).applyMatrix4(this.inverse).z > .05 && at.length() < RANGE;
    this.pane.material = use ? this.live : this.idle;
    if (!use) return;
    const old = renderer.getRenderTarget(), xr = renderer.xr.enabled, shadows = renderer.shadowMap.autoUpdate;
    renderer.xr.enabled = false; renderer.shadowMap.autoUpdate = false;
    this.pane.visible = false; dress(true);
    this.eyes.forEach((eye, i) => {
      if (i > 1) return;
      const e = at.setFromMatrixPosition(eye.matrixWorld).applyMatrix4(this.inverse);
      const z = Math.max(e.z, .02), n = Math.max(.03, z * .98), k = n / z, c = this.cam;
      // The same eye, as far behind the glass as it is in front, looking straight out of it
      c.matrixWorld.makeRotationY(Math.PI).setPosition(e.x, e.y, -z).premultiply(this.pane.matrixWorld);
      c.matrixWorldInverse.copy(c.matrixWorld).invert();
      c.projectionMatrix.makePerspective((e.x - this.w / 2) * k, (e.x + this.w / 2) * k, (this.h / 2 - e.y) * k, (-this.h / 2 - e.y) * k, n, 2500);
      c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
      renderer.setRenderTarget(this.targets[i]); renderer.clear(); renderer.render(scene, c);
    });
    dress(false); this.pane.visible = true;
    renderer.xr.enabled = xr; renderer.shadowMap.autoUpdate = shadows;
    renderer.setRenderTarget(old);
  }
}
