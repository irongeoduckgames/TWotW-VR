// VR mode (WebXR). You float behind the tripod and look around with your own head.
// The world is seen at 1/SCALE size, like a huge model in front of you. At true size the
// tripod would be so far away that both eyes see the same picture and all depth is lost.
import * as THREE from 'three';

export const SCALE = 12;
const DEAD = .18, SNAP = Math.PI / 6;

export function setupVR({ renderer, scene, camera, sun, spot, button, onToggleCrouch, onReset, onStart }) {
  const xr = renderer.xr, rig = new THREE.Group();
  const vr = { active: false, rig, move: new THREE.Vector2(), run: false, heading: 0, pitch: 0, poll, place };
  scene.add(rig);
  xr.enabled = true;
  xr.setReferenceSpaceType('local'); // the start position of the head becomes the camera spot

  // Hand-held controllers, with a card of controls above the left one
  const head = new THREE.Vector3();
  const mat = new THREE.MeshStandardMaterial({ color: 0x2b2a28, roughness: .5 });
  const card = controlsCard(); let cardHand = null;
  for (let i = 0; i < 2; i++) {
    const grip = xr.getControllerGrip(i), body = new THREE.Mesh(new THREE.CapsuleGeometry(.014, .07, 4, 10).rotateX(Math.PI / 2 - .5), mat);
    grip.visible = false; grip.add(body); rig.add(grip);
    grip.addEventListener('connected', e => {
      if (e.data.handedness === 'left') cardHand = grip;
    });
    grip.addEventListener('disconnected', () => { if (cardHand === grip) cardHand = null; });
  }
  rig.add(card);

  let session = null, before = null, held = {}, snapReady = true;
  const buttons = {};

  button.addEventListener('click', async () => {
    if (session) return session.end();
    try {
      const s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
      s.addEventListener('end', stop);
      session = s; start();
      await xr.setSession(s);
    } catch (e) {
      console.warn('VR did not start:', e);
      if (session) session.end().catch(() => {});
      button.textContent = 'VR did not start. Try again';
    }
  });
  navigator.xr?.isSessionSupported('immersive-vr').then(ok => { button.hidden = !ok; }).catch(() => {});

  // Distances reach the shaders divided by SCALE, so fog and the searchlight must match
  function start() {
    before = { near: camera.near, far: camera.far, fogNear: scene.fog.near, fogFar: scene.fog.far, dist: spot.distance, power: spot.intensity };
    camera.near = .05; camera.far = 400;
    scene.fog.near /= SCALE; scene.fog.far /= SCALE;
    spot.distance /= SCALE; spot.intensity /= SCALE ** spot.decay;
    rig.scale.setScalar(SCALE); rig.add(camera);
    xr.setFoveation(1);
    shadowSize(1024); // lighter work for standalone headsets
    vr.active = true; held = {}; snapReady = true; button.textContent = 'Exit VR';
    onStart();
  }
  function shadowSize(n) { sun.shadow.mapSize.set(n, n); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  function stop() {
    shadowSize(2048);
    session = null; vr.active = false; vr.move.set(0, 0); vr.run = false;
    camera.near = before.near; camera.far = before.far;
    scene.fog.near = before.fogNear; scene.fog.far = before.fogFar;
    spot.distance = before.dist; spot.intensity = before.power;
    scene.add(camera); camera.scale.setScalar(1);
    button.textContent = 'Enter VR';
    dispatchEvent(new Event('resize')); // restores the normal camera shape
  }

  const dead = v => Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) / (1 - DEAD);
  const dir = new THREE.Vector3();

  // Read the controllers once per frame. view is the shared camera state from main.js.
  function poll(dt, view) {
    if (!session) return;
    vr.move.set(0, 0); vr.run = false;
    for (const k in buttons) buttons[k] = false;
    for (const src of session.inputSources) {
      const pad = src.gamepad; if (!pad) continue;
      const x = dead(pad.axes[2] ?? pad.axes[0] ?? 0), y = dead(pad.axes[3] ?? pad.axes[1] ?? 0);
      if (pad.buttons[0]?.pressed) vr.run = true;
      buttons.crouch ||= !!pad.buttons[4]?.pressed; // A or X
      buttons.reset ||= !!pad.buttons[5]?.pressed;  // B or Y
      if (src.handedness === 'left') vr.move.set(x, -y);
      else {
        // Turning in steps is easier on the stomach than turning smoothly
        if (Math.abs(x) > .6 && snapReady) { view.yaw -= Math.sign(x) * SNAP; snapReady = false; }
        if (Math.abs(x) < .3) snapReady = true;
        if (Math.abs(y) > Math.abs(x)) view.dist = THREE.MathUtils.clamp(view.dist * Math.exp(y * dt), 45, 190);
      }
    }
    if (buttons.crouch && !held.crouch) onToggleCrouch();
    if (buttons.reset && !held.reset) onReset();
    held = { ...buttons };
    // Float the card above the left hand, facing the player (controllers are held at all angles)
    card.visible = !!cardHand?.visible;
    if (card.visible) { card.position.copy(cardHand.position); card.position.y += .13; card.lookAt(camera.getWorldPosition(head)); }
    // Where the player is looking: walking is relative to this
    camera.getWorldDirection(dir);
    vr.heading = Math.atan2(dir.x, dir.z); vr.pitch = -Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
  }

  // Put the player's starting head position at the camera spot, always level
  function place(eye, yaw) {
    rig.position.copy(eye); rig.rotation.set(0, yaw + Math.PI, 0);
    rig.updateMatrixWorld(true);
  }
  return vr;
}

function controlsCard() {
  const c = document.createElement('canvas'); c.width = 640; c.height = 400;
  const g = c.getContext('2d');
  g.fillStyle = '#211f1c'; g.fillRect(0, 0, 640, 400);
  g.fillStyle = '#f4f1ea';
  [['Left stick', 'Walk'], ['Trigger', 'Run'], ['A or X', 'Crouch / stand'], ['Right stick', 'Turn, zoom'], ['B or Y', 'Reset']].forEach(([a, b], i) => {
    g.font = '600 36px system-ui, sans-serif'; g.fillText(a, 36, 72 + i * 68);
    g.font = '36px system-ui, sans-serif'; g.fillText(b, 290, 72 + i * 68);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(.16, .1), new THREE.MeshBasicMaterial({ map: t, fog: false, toneMapped: false }));
}
