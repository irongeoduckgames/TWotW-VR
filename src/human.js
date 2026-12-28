// People. The body is the "Prisma 3D default human rig"; all movement is worked out here in code.
import * as THREE from 'three';
import { GLTFLoader } from '../lib/GLTFLoader.js';
import { clone } from '../lib/SkeletonUtils.js';

const { clamp, lerp } = THREE.MathUtils;
export const EYES = 1.68;            // eye height
const LEG = .82, UPPER = .29, FORE = .25;
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

let template = null;

export async function loadHuman(url = './assets/human.glb') {
  const scene = (await new GLTFLoader().loadAsync(url)).scene;
  scene.updateMatrixWorld(true);
  let mesh; const bones = {};
  scene.traverse(o => { if (o.isSkinnedMesh) mesh = o; if (o.isBone) bones[o.name.replace(/_\d+$/, '')] = o.name; });
  // Decide which part of the body each corner of the mesh belongs to, so it can be dressed
  const g = mesh.geometry, joints = g.attributes.skinIndex, weights = g.attributes.skinWeight, v = new THREE.Vector3(), part = [];
  for (let i = 0; i < g.attributes.position.count; i++) {
    let best = 0; for (let k = 1; k < 4; k++) if (weights.getComponent(i, k) > weights.getComponent(i, best)) best = k;
    const name = mesh.skeleton.bones[joints.getComponent(i, best)].name;
    mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
    part.push(/head|top/.test(name) ? (v.y > 1.725 || (v.z < -.045 && v.y > 1.6) ? 'hair' : 'skin') : /neck|Hand/.test(name) ? 'skin'
      : /Foot/.test(name) ? 'shoes' : /Thigh|Calf|hip/.test(name) ? 'legs' : 'top');
  }
  template = { scene, bones, part, rest: {}, bound: new THREE.Sphere(mesh.worldToLocal(new THREE.Vector3(0, .9, 0)), 1.5 / mesh.getWorldScale(new THREE.Vector3()).x) };
  scene.traverse(o => { if (o.isBone) template.rest[o.name] = { local: o.quaternion.clone(), world: o.getWorldQuaternion(new THREE.Quaternion()), parent: o.parent.getWorldQuaternion(new THREE.Quaternion()), pos: o.position.clone() }; });
  template.scaleUp = 1 / scene.getObjectByName(bones.hip).parent.getWorldScale(v).y;
}

const TOPS = [0x4a5f78, 0x8a4438, 0x65704d, 0xa08a60, 0x3f4654, 0xb0a498, 0x684a64], LEGS = [0x2b3140, 0x4a4338, 0x23252a, 0x5b5f66], SKINS = [0xe3b797, 0xba8463, 0x7a5038, 0xf0cfb8], HAIR = [0x2a1d15, 0x56381f, 0x12100f, 0x9a7a48, 0x7a7672];

export class Human {
  constructor(scene, look) {
    this.root = new THREE.Group(); const body = clone(template.scene); this.root.add(body); scene.add(this.root);
    const col = new THREE.Color(), pick = { top: TOPS[look % 7], legs: LEGS[look % 4], skin: SKINS[(look * 3 + 1) % 4], hair: HAIR[(look * 2) % 5], shoes: 0x1b1816 };
    this.root.traverse(o => {
      if (!o.isSkinnedMesh) return;
      this.mesh = o; const a = new Float32Array(template.part.length * 3); template.part.forEach((p, i) => col.set(pick[p]).toArray(a, i * 3));
      o.geometry = o.geometry.clone(); o.geometry.setAttribute('color', new THREE.BufferAttribute(a, 3));
      o.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85, metalness: 0, side: THREE.DoubleSide });
      o.castShadow = o.receiveShadow = true;
      // A roomy fixed bound lets people out of view be skipped without measuring every pose
      o.boundingSphere = template.bound.clone();
    });
    this.bone = {}; for (const k in template.bones) this.bone[k] = this.root.getObjectByName(template.bones[k]);
    this.q = new THREE.Quaternion(); this.d = new THREE.Quaternion(); this.p = new THREE.Quaternion();
  }

  // Turn a joint. Axes are those of the standing model: x to its left, y up, z forward.
  turn(name, x = 0, y = 0, z = 0) {
    const b = this.bone[name], r = template.rest[b.name], { q, d, p } = this;
    d.setFromAxisAngle(Y, y).multiply(q.setFromAxisAngle(X, x)).multiply(q.setFromAxisAngle(Z, z));
    b.quaternion.copy(p.copy(r.parent).invert()).multiply(d).multiply(r.parent).multiply(r.local);
  }

  // o: { stride, walk 0..1, run 0..1, drop: how far the hips sink in metres, flail 0..1, lie, reach 0..1, lean, look }
  pose(o) {
    const { stride = 0, walk = 0, run = 0, flail = 0, lie = 0, reach = 0, look = 0 } = o, s = Math.sin(stride), c = Math.cos(stride);
    const swing = lerp(.42, .85, run) * walk, drop = clamp((o.drop ?? 0) + run * walk * .03, 0, .62), knee = Math.acos(clamp((LEG - drop) / LEG, -1, 1)), t = stride;
    const hip = this.bone.hip; hip.position.copy(template.rest[hip.name].pos);
    const down = -drop + (walk ? Math.abs(c) * .035 * walk * (1 + run) - .02 * walk : 0); hip.position.y += down * template.scaleUp;
    const lean = (o.lean ?? 0) + run * walk * .2 + drop * .45;
    this.turn('hip', lean * .3, s * .12 * walk, 0);
    this.turn('waist', lean * .4, -s * .1 * walk + flail * Math.sin(t * .7) * .2, flail * Math.sin(t * .9) * .15);
    this.turn('chest', lean * .3, -s * .1 * walk, 0);
    this.turn('head', -lean * .6 + (o.nod ?? 0), look, 0);
    for (const [side, k] of [['left', 1], ['right', -1]]) {
      const f = s * k, lift = Math.max(0, c * k); // f: this leg forward; lift: it is swinging through
      this.turn(side + 'Thigh', -knee - f * swing - lean * .3 + flail * Math.sin(t + k) * .7 - flail * .3, 0, k * (.03 + lie * .1 + drop * .25));
      this.turn(side + 'Calf', knee * 2 + lift * lerp(.7, 1.5, run) * walk + .06 + flail * (.6 + .5 * Math.sin(t * 1.2 + k * 2)));
      this.turn(side + 'Foot', -knee + Math.max(0, -f) * .3 * walk);
      // Arms hang from the T pose, swing against the legs, or wave about
      const hang = lerp(lerp(1.36, .5, lie), -1.0 + .35 * Math.sin(t * 1.3 + k * 2), flail) - reach * 1.7;
      this.turn(side + 'UpperArm', f * swing * 1.05 * (1 - flail) - reach * .5, 0, -k * hang);
      this.turn(side + 'Forearm', 0, -k * (.18 + lerp(.15, 1.25, run) * walk + flail * (.5 + .4 * Math.sin(t * 1.6 + k)) + reach * .5), 0);
    }
  }

  // Bend an arm so that the hand arrives at a point in the world
  reachFor(side, target) {
    const k = side === 'left' ? 1 : -1, up = this.bone[side + 'UpperArm'], fore = this.bone[side + 'Forearm'], hand = this.bone[side + 'Hand'];
    this.root.updateMatrixWorld(true);
    const rootQ = this.root.getWorldQuaternion(new THREE.Quaternion()), a = up.getWorldPosition(new THREE.Vector3()), to = target.clone().sub(a);
    const len = clamp(to.length(), .1, UPPER + FORE - .004); to.normalize();
    // Elbows point down, a bit out and back
    const pole = new THREE.Vector3(k * .45, -1, -.45).applyQuaternion(rootQ); pole.addScaledVector(to, -pole.dot(to)).normalize();
    const cos = clamp((UPPER * UPPER + len * len - FORE * FORE) / (2 * UPPER * len), -1, 1);
    const dir1 = to.clone().multiplyScalar(cos).addScaledVector(pole, Math.sqrt(1 - cos * cos)), elbow = a.clone().addScaledVector(dir1, UPPER);
    const dir2 = a.addScaledVector(to, len).sub(elbow).normalize(), back = rootQ.clone().invert();
    for (const [b, dir, along] of [[up, dir1, fore], [fore, dir2, hand]]) {
      const rest = template.axis?.[b.name] ?? this.axis(b.name, along.name);
      const swing = new THREE.Quaternion().setFromUnitVectors(rest, dir.clone().applyQuaternion(back));
      b.parent.getWorldQuaternion(this.p).invert();
      b.quaternion.copy(this.p).multiply(rootQ).multiply(swing).multiply(template.rest[b.name].world); b.updateMatrixWorld(true);
    }
  }
  axis(from, to) {
    const a = template.scene.getObjectByName(from).getWorldPosition(new THREE.Vector3()), b = template.scene.getObjectByName(to).getWorldPosition(new THREE.Vector3());
    return (template.axis ??= {})[from] = b.sub(a).normalize();
  }

  // In first person your own head would be in the way
  showHead(on) {
    const k = on ? 1 : .001; if (this.bone.head.scale.x === k) return;
    // Update at once: three.js can otherwise reuse the pose of the previous render, such as the other eye's mirror
    this.bone.head.scale.setScalar(k); this.root.updateMatrixWorld(true); this.mesh.skeleton.update();
  }
}
