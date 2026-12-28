import * as THREE from 'three';
import { buildWorld, heightAt, LIMIT } from './world.js';
import { Locomotion } from './locomotion.js';
import { Tripod } from './tripod.js';
import { setupVR } from './vr.js';
import { Probe } from './probe.js';
import { Props } from './props.js';
import { Mirror } from './mirror.js';
import { HeatRay } from './heatray.js';
import { Chamber, ROOM } from './chamber.js';
import { loadHuman, EYES } from './human.js';

const { clamp, damp, lerp } = THREE.MathUtils;
const $ = id => document.getElementById(id);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
$('view').append(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, .5, 2500);

// Overcast sky, also used for reflections on the metal
const HAZE = new THREE.Color(0xb9b3a6);
scene.fog = new THREE.Fog(HAZE, 220, 780);
const sky = new THREE.Mesh(new THREE.SphereGeometry(1800, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { a: { value: HAZE }, b: { value: new THREE.Color(0x5f6b78) } },
  vertexShader: 'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: 'uniform vec3 a, b; varying vec3 p; void main(){ float h = normalize(p).y; gl_FragColor = vec4(mix(a, b, smoothstep(.02, .7, h)) * (h < 0. ? mix(1., .35, smoothstep(0., -.3, h)) : 1.), 1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
}));
const envScene = new THREE.Scene(); envScene.add(sky.clone());
const glow = new THREE.Mesh(new THREE.SphereGeometry(260, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 8.4, 7.4) })); glow.position.set(700, 900, 500); envScene.add(glow);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(envScene, .02, 1, 3000).texture;
scene.environmentIntensity = 1.25;
scene.add(sky);

const sun = new THREE.DirectionalLight(0xfff0d8, 3);
const SUN = new THREE.Vector3(.62, .85, .45).normalize();
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -85, right: 85, top: 85, bottom: -85, near: 10, far: 420 });
sun.shadow.bias = -.0006; sun.shadow.normalBias = .12;
scene.add(sun, sun.target);

buildWorld(scene);
const loco = new Locomotion(heightAt, LIMIT);
const tripod = new Tripod(scene, heightAt);
await loadHuman().catch(e => { $('loading').textContent = 'The people could not be loaded. Reload the page to try again.'; throw e; });
const props = new Props(scene, heightAt), probe = new Probe(scene, heightAt, props), mirror = new Mirror(scene), heat = new HeatRay(scene, heightAt, props, tripod);
const chamber = new Chamber(scene, heightAt, props, tripod, heat), me = props.me;
probe.canKeep = () => !chamber.full; probe.onDeliver = b => { chamber.add(b); showCount(); };
// Searchlight strength depends on how large the world is drawn, see vr.js
const spots = [tripod.spot, probe.beam], EYE_LIGHT = tripod.spot.intensity;

// ---------- modes: tripod, probe, human ----------
const FOV = { probe: 68, human: 62 };
let mode = 'tripod';
function setMode(next) {
  mode = document.body.dataset.mode = next; vr.setMode(next); keys.clear(); stick.set(0, 0); rightDown = false;
  // Tighter shadows close to the ground
  const c = sun.shadow.camera, s = next === 'tripod' ? 85 : 42; c.left = c.bottom = -s; c.right = c.top = s; c.updateProjectionMatrix();
  resize();
}
function showCount() { $('count').textContent = `Chamber: ${chamber.count} of ${ROOM}`; $('harvest').disabled = !chamber.count; vr.setCount(chamber.count); }
const harvest = () => { if (mode === 'tripod' && chamber.harvest()) vr.buzz(.5, 200); };
// Swap between the tripod and a person on the ground
function swap() {
  if (mode === 'probe') return;
  const on = mode === 'tripod'; props.play(on);
  if (on) { view.crouch && setCrouch(false); view.yaw = me.dir; view.look = .12; roam.wait = 2; roam.to = null; } else Object.assign(view, { yaw: loco.yaw + .45 });
  setMode(on ? 'human' : 'tripod');
}
// While you are a person, the tripod wanders around you on its own
const roam = { to: null, wait: 0 }, roamMove = new THREE.Vector3();
function wander(dt) {
  roamMove.set(0, 0, 0);
  if (!roam.to) {
    if ((roam.wait -= dt) > 0) return roamMove;
    const a = Math.random() * 6.28, r = 40 + Math.random() * 45; roam.to = new THREE.Vector3(clamp(me.pos.x + Math.sin(a) * r, -LIMIT, LIMIT), 0, clamp(me.pos.z + Math.cos(a) * r, -LIMIT, LIMIT)); roam.time = 14;
  }
  roamMove.set(roam.to.x - loco.pos.x, 0, roam.to.z - loco.pos.z);
  if (roamMove.length() < 8 || (roam.time -= dt) < 0) { roam.to = null; roam.wait = 3 + Math.random() * 5; return roamMove.set(0, 0, 0); }
  return roamMove.normalize().multiplyScalar(.7);
}
function launchProbe() { if (probe.active) return; probe.launch(loco); view.look = 0; setMode('probe'); vr.buzz(.6, 120); }
const pressF = () => { if (mode === 'human') return; if (probe.state === 'flying') probe.goBack(); else launchProbe(); };
const toggleLights = () => { if (probe.state !== 'flying') return; probe.setLights(!probe.lights); $('lights').setAttribute('aria-pressed', probe.lights); };

let jumping = false; const jump = () => { jumping = true; };

// ---------- input ----------
const keys = new Set(), stick = new THREE.Vector2();
// How far above the tripod the camera sits, in radians: 0 is level, 1.57 is straight overhead
const HIGH = .55;
// The camera starts behind the tripod, a little to one side
const view = { yaw: .45, pitch: HIGH, dist: 98, look: 0, run: false, crouch: false };
const setCrouch = v => { view.crouch = v; $('crouch').setAttribute('aria-pressed', v); };
const setRun = v => { view.run = v; $('run').setAttribute('aria-pressed', v); };
const reset = () => { if (probe.active) return; loco.reset(); chamber.clear(); props.reset(); heat.clear(); showCount();
  if (mode === 'human') { me.home.set(7, 0, 33); props.play(true); view.yaw = me.dir; view.look = .12; return; }
  setCrouch(false); setRun(false); Object.assign(view, { yaw: .45, pitch: HIGH, dist: 98 }); };

addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
  if (!e.repeat && mode === 'human' && e.code === 'Space') jump();
  if (!e.repeat && mode === 'tripod' && (e.code === 'KeyC' || e.code === 'Space')) setCrouch(!view.crouch);
  if (!e.repeat && e.code === 'KeyF') { pressF(); return; }
  if (!e.repeat && e.code === 'KeyL') toggleLights();
  if (!e.repeat && e.code === 'KeyG') probe.toggleGrab();
  if (!e.repeat && e.code === 'KeyH') harvest();
  if (!e.repeat && e.code === 'KeyP') { swap(); return; }
  if (!e.repeat && e.code === 'KeyR') reset();
  keys.add(e.code);
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); stick.set(0, 0); });
$('crouch').addEventListener('click', e => { setCrouch(!view.crouch); e.currentTarget.blur(); });
$('run').addEventListener('click', e => { setRun(!view.run); e.currentTarget.blur(); });
$('reset').addEventListener('click', e => { reset(); e.currentTarget.blur(); });

for (const id of ['launch', 'return']) $(id).addEventListener('click', e => { pressF(); e.currentTarget.blur(); });
for (const id of ['ashuman', 'astripod']) $(id).addEventListener('click', e => { swap(); e.currentTarget.blur(); });
$('grab').addEventListener('click', e => { probe.toggleGrab(); e.currentTarget.blur(); });
$('harvest').addEventListener('click', e => { harvest(); e.currentTarget.blur(); });
$('jump').addEventListener('click', e => { jump(); e.currentTarget.blur(); });
$('lights').addEventListener('click', e => { toggleLights(); e.currentTarget.blur(); });
// These buttons act while held, like the keys they stand for
for (const [id, code] of [['up', 'Space'], ['down', 'KeyC'], ['duck', 'KeyC'], ['fire', 'KeyG']]) {
  $(id).addEventListener('pointerdown', e => { $(id).setPointerCapture(e.pointerId); keys.add(code); });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) $(id).addEventListener(n, () => keys.delete(code));
}

const vr = setupVR({
  renderer, scene, camera, sun, spots, button: $('vr'),
  onPress: k => {
    if (k === 'ax') ({ probe: toggleLights, human: jump, tripod: () => setCrouch(!view.crouch) })[mode]();
    else ({ launch: pressF, by: reset, grab: () => probe.toggleGrab(), harvest, swap })[k]();
  },
  onStart: () => { keys.clear(); stick.set(0, 0); },
});

// The heat rays go where the mouse points; on touch screens, ahead of the tripod
const cursor = new THREE.Vector2(0, .12), caster = new THREE.Raycaster(); let rightDown = false;
addEventListener('pointermove', e => { if (e.pointerType === 'mouse') cursor.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2); });
renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());
renderer.domElement.addEventListener('pointerdown', e => { if (e.button === 2) rightDown = true; });
for (const n of ['pointerup', 'pointercancel', 'blur']) addEventListener(n, e => { if (n !== 'pointerup' || e.button === 2) rightDown = false; });
function takeAim() {
  if (mode === 'probe') return;
  if (mode === 'human') return heat.watch(me.pos, loco);
  if (vr.active) return heat.setAim(vr.aimFrom, vr.aimDir, loco);
  caster.setFromCamera(cursor, camera); heat.setAim(caster.ray.origin, caster.ray.direction, loco);
}

// Drag to look, two fingers or wheel to zoom
const canvas = renderer.domElement, touches = new Map(); let pinch = 0;
const zoom = k => { view.dist = clamp(view.dist * k, 28, 190); };
canvas.addEventListener('pointerdown', e => { if (e.button === 2) return; canvas.setPointerCapture(e.pointerId); touches.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; });
canvas.addEventListener('pointermove', e => {
  const t = touches.get(e.pointerId); if (!t) return;
  const dx = e.clientX - t[0], dy = e.clientY - t[1]; touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size > 1) {
    const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (pinch) zoom(pinch / d); pinch = d; return;
  }
  if (mode !== 'tripod') { view.yaw -= dx * .004; view.look = clamp(view.look + dy * .004, -1.35, 1.35); return; }
  view.yaw -= dx * .005; view.pitch = clamp(view.pitch + dy * .004, -.45, 1.25);
});
for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, e => { touches.delete(e.pointerId); pinch = 0; });
canvas.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(clamp(e.deltaY, -120, 120) * .0012)); }, { passive: false });

// On-screen stick for touch
const pad = $('stick'), knob = pad.firstElementChild;
const drive = e => {
  const r = pad.getBoundingClientRect(), k = r.width / 2; let x = (e.clientX - r.left) / k - 1, y = (e.clientY - r.top) / k - 1;
  const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
  stick.set(x, -y); knob.style.transform = `translate(${x * k * .6}px, ${y * k * .6}px)`;
};
pad.addEventListener('pointerdown', e => { pad.setPointerCapture(e.pointerId); drive(e); });
pad.addEventListener('pointermove', e => { if (pad.hasPointerCapture(e.pointerId)) drive(e); });
for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(n, () => { stick.set(0, 0); knob.style.transform = ''; });

// ---------- loop ----------
const move = new THREE.Vector3(), focus = new THREE.Vector3(), eye = new THREE.Vector3();
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let camY = loco.hub.y, shakeT = 0;
const on = (...c) => c.some(k => keys.has(k)) ? 1 : 0;

let shown = 0;
function step(dt) {
  if (on('KeyQ')) view.yaw += 1.4 * dt;
  if (on('KeyE')) view.yaw -= 1.4 * dt;
  let f = on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown') + stick.y + vr.move.y, s = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + stick.x + vr.move.x;
  const heading = vr.active ? vr.heading : view.yaw, sn = Math.sin(heading), cs = Math.cos(heading);
  move.set(sn * f - cs * s, 0, cs * f + sn * s); if (move.length() > 1) move.normalize();
  const flying = probe.active, feet = loco.legs.map(l => l.foot);
  if (flying) {
    const lift = clamp(on('Space') - on('KeyC') + vr.lift, -1, 1);
    if (probe.fly(dt, move, lift, loco)) { setMode('tripod'); $('lights').setAttribute('aria-pressed', false); vr.buzz(.8, 160); }
    if (probe.grab(dt)) vr.buzz(.7, 90);
    move.set(0, 0, 0); // the tripod stands still meanwhile
  } else if (mode === 'human') {
    me.want = { move: move.clone(), run: view.run || vr.run || on('ShiftLeft', 'ShiftRight') === 1, jump: jumping, crouch: on('KeyC') === 1, face: vr.active ? vr.heading : undefined }; jumping = false;
    move.copy(wander(dt));
  } else probe.cover = damp(probe.cover, 0, 4, dt);
  const both = mode === 'tripod' && !flying && (on('KeyG') === 1 || rightDown), firing = [both || vr.fire[0], both || vr.fire[1]];
  heat.update(dt, firing, mode === 'tripod' && !probe.active);
  chamber.update(dt, loco); if (chamber.count !== shown) { shown = chamber.count; showCount(); }
  if (mode === 'tripod') firing.forEach((f, i) => { if (f) { loco.impact = Math.max(loco.impact, .25); vr.buzz(.35, 30, i ? 'right' : 'left'); } });
  props.update(dt, feet, probe.state === 'flying' ? probe.pos : null);
  loco.update(dt, move, mode !== 'human' && (view.run || vr.run || on('ShiftLeft', 'ShiftRight') === 1), view.crouch);
}

// Bend the model to match the simulation; once per drawn frame is enough
function pose(dt) {
  // The head looks at the aiming spot, so its searchlight lands there. While the probe is out it watches that.
  let yaw = heat.yaw ?? 0, pitch = (heat.down ?? .5) - .476; // the lamp already points .476 down
  if (probe.active) { const r = Math.atan2(probe.pos.x - loco.hub.x, probe.pos.z - loco.hub.z) - loco.yaw; yaw = Math.atan2(Math.sin(r), Math.cos(r)); pitch = .15; }
  tripod.update(dt, loco, yaw, pitch);
  heat.pose(mode === 'tripod'); chamber.pose(); props.draw(dt);
}

const lookDir = new THREE.Vector3(), headAt = new THREE.Vector3(), handAt = new THREE.Vector3();
// Camera at the probe's or the person's eyes. On a screen the person is seen from behind instead.
function placeCloseCamera(dt) {
  const y = view.yaw, p = view.look, at = mode === 'human' ? me.pos : probe.pos;
  if (vr.active) {
    if (mode === 'human') {
      // Real steps move the person along; real ducking makes them crouch
      vr.absorb(handAt); me.pos.x += handAt.x; me.pos.z += handAt.z; me.sink = clamp(handAt.y, 0, .6);
      vr.place(eye.set(me.pos.x + Math.sin(me.dir) * .1, me.pos.y - .9 + EYES - me.crouch * .42, me.pos.z + Math.cos(me.dir) * .1), y);
    } else vr.place(probe.pos, y);
  } else {
    camera.position.copy(at); lookDir.set(Math.sin(y) * Math.cos(p), -Math.sin(p), Math.cos(y) * Math.cos(p));
    camera.up.set(0, 1, 0); camera.lookAt(headAt.copy(camera.position).add(lookDir));
    if (mode === 'human') {
      me.sink = 0; camera.position.y += .62 - me.crouch * .35; camera.position.x -= Math.cos(y) * .45; camera.position.z += Math.sin(y) * .45;
      // Back off until something solid is in the way
      for (let d = 0; d < 3.4; d += .2) { headAt.copy(camera.position).addScaledVector(lookDir, -.2); if (heightAt(headAt.x, headAt.z) + .25 > headAt.y) break; camera.position.copy(headAt); }
    }
  }
  camera.updateMatrixWorld(true); camera.getWorldDirection(lookDir); camera.getWorldPosition(headAt);
  sun.target.position.copy(at); sun.position.copy(sun.target.position).addScaledVector(SUN, 200);
  sky.position.copy(headAt);
}

function placeCamera(dt) {
  if (mode !== 'tripod') return placeCloseCamera(dt);
  camY = damp(camY, loco.pos.y, vr.active ? 1.2 : 3, dt); shakeT += dt;
  // Aim below the head when standing, so the legs are in frame
  focus.set(loco.pos.x, camY - lerp(18, 6, loco.crouch), loco.pos.z);
  const d = view.dist * lerp(1, .82, loco.crouch), tilt = (vr.active ? HIGH : view.pitch) + .1 * loco.crouch, c = Math.cos(tilt);
  eye.set(-Math.sin(view.yaw) * c, Math.sin(tilt), -Math.cos(view.yaw) * c).multiplyScalar(d).add(focus);
  eye.y = Math.max(eye.y, heightAt(eye.x, eye.z) + 2.5);
  if (vr.active) vr.place(eye, view.yaw); // the headset does the looking, and there is no shake
  else { camera.position.copy(eye); camera.lookAt(focus); }
  if (!vr.active && !calm.matches) camera.position.y += Math.sin(shakeT * 38) * loco.impact * .16;
  sun.target.position.set(loco.pos.x, loco.pos.y - 26, loco.pos.z); sun.position.copy(sun.target.position).addScaledVector(SUN, 200);
  sky.position.copy(eye);
}

function resize() {
  if (renderer.xr.isPresenting) return;
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h); camera.aspect = w / h;
  camera.fov = FOV[mode] ?? (w < h ? 68 : 50); camera.near = mode === 'tripod' ? .5 : .08; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

let last = performance.now();
step(1 / 60); pose(1 / 60); placeCamera(1);
$('loading').remove();
renderer.setAnimationLoop(now => {
  const dt = Math.min(.1, (now - last) / 1000); last = now;
  vr.poll(dt, view); takeAim();
  const n = Math.max(1, Math.ceil(dt / (1 / 45)));
  for (let i = 0; i < n; i++) step(dt / n);
  pose(dt);
  draw(dt);
});
function draw(dt) {
  placeCamera(dt);
  probe.pose(dt, headAt, lookDir, camera, loco);
  // In first person: your arms follow the controllers, and your own head is hidden except in the mirror
  const firstPerson = mode === 'human' && vr.active;
  if (firstPerson) { me.look = 0; if (me.state === 'walk') for (const s of ['left', 'right']) if (vr.hand(s, handAt)) me.man.reachFor(s, handAt); }
  me.man.showHead(!firstPerson);
  const k = vr.lightScale; tripod.spot.intensity = EYE_LIGHT * (mode === 'human' ? .4 : 1) / k ** tripod.spot.decay; // the probe's beam is only on at life size
  if (vr.active) renderer.xr.updateCamera(camera);
  mirror.update(renderer, scene, camera, !vr.active || mode !== 'tripod', on => { probe.dress(on); me.man.showHead(on || !firstPerson); });
  renderer.render(scene, camera);
}
window.game = { heat, takeAim, cursor, probe, props, mirror, draw, chamber, me, swap, harvest, setMode, mode: () => mode, press: { pressF, toggleLights }, loco, view, step, pose, vr, placeCamera, renderer, scene, camera, tripod }; // handy in the browser console
