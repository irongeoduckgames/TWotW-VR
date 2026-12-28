// VR mode (WebXR). You float behind the tripod and look around with your own head.
// The world is then seen at 1/SCALE size, like a huge model in front of you. At true size the
// tripod would be so far away that both eyes see the same picture and all depth is lost.
// Flying the probe is different: there the world is life size.
import * as THREE from 'three';

export const SCALE = 12;
const DEAD = .18, TURN = 1.5; // turning speed in radians per second

export function setupVR({ renderer, scene, camera, sun, spots, button, onPress, onStart }) {
  const xr = renderer.xr, rig = new THREE.Group();
  const vr = { active: false, rig, move: new THREE.Vector2(), lift: 0, run: false, grab: false, heading: 0, pitch: 0, aimYaw: 0, aimPitch: 0,
    poll, place, setMode, buzz, lightScale: 1 };
  scene.add(rig);
  xr.enabled = true;
  xr.setReferenceSpaceType('local'); // the start position of the head becomes the camera spot

  // Hand-held controllers, with a card of controls above the left one
  const head = new THREE.Vector3();
  const mat = new THREE.MeshStandardMaterial({ color: 0x2b2a28, roughness: .5 });
  const card = controlsCard(); let cardHand = null, aimHand = null, probing = false;
  for (let i = 0; i < 2; i++) {
    const grip = xr.getControllerGrip(i), body = new THREE.Mesh(new THREE.CapsuleGeometry(.014, .07, 4, 10).rotateX(Math.PI / 2 - .5), mat);
    grip.visible = false; grip.add(body); rig.add(grip);
    grip.addEventListener('connected', e => {
      if (e.data.handedness === 'left') cardHand = grip;
    });
    // The direction the controller points in
    const ray = xr.getController(i); rig.add(ray);
    ray.addEventListener('connected', e => { if (e.data.handedness === 'right') aimHand = ray; });
    ray.addEventListener('disconnected', () => { if (aimHand === ray) aimHand = null; });
    grip.addEventListener('disconnected', () => { if (cardHand === grip) cardHand = null; });
  }
  rig.add(card);

  let session = null, before = null, held = {};
  const buttons = {}, recentre = new THREE.Vector3();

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

  function start() {
    before = { near: camera.near, far: camera.far, fogNear: scene.fog.near, fogFar: scene.fog.far, dist: spots.map(l => l.distance) };
    rig.add(camera);
    xr.setFoveation(1);
    shadowSize(1024); // lighter work for standalone headsets
    vr.active = true; held = {}; button.textContent = 'Exit VR';
    setMode(probing);
    onStart();
  }
  // Life size for the probe, model size for the tripod. Distances reach the shaders divided by
  // the scale, so fog and searchlights must match it.
  function setMode(probe) {
    probing = probe; card.userData.draw(probe);
    if (!vr.active) return;
    const k = probe ? 1 : SCALE;
    rig.scale.setScalar(k); vr.lightScale = k;
    camera.near = .05; camera.far = probe ? 2500 : 400;
    scene.fog.near = before.fogNear / k; scene.fog.far = before.fogFar / k;
    spots.forEach((l, i) => { l.distance = before.dist[i] / k; });
    // The probe starts exactly at the player's eyes, wherever they are sitting or standing
    if (probe) recentre.copy(camera.position); else recentre.set(0, 0, 0);
  }
  function shadowSize(n) { sun.shadow.mapSize.set(n, n); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  function stop() {
    shadowSize(2048);
    session = null; vr.active = false; vr.move.set(0, 0); vr.lift = 0; vr.run = vr.grab = false; vr.lightScale = 1;
    camera.near = before.near; camera.far = before.far;
    scene.fog.near = before.fogNear; scene.fog.far = before.fogFar;
    spots.forEach((l, i) => { l.distance = before.dist[i]; });
    scene.add(camera); camera.scale.setScalar(1);
    button.textContent = 'Enter VR';
    dispatchEvent(new Event('resize')); // restores the normal camera shape
  }

  const dead = v => Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) / (1 - DEAD);
  const dir = new THREE.Vector3();

  function buzz(strength, ms) {
    for (const src of session?.inputSources ?? []) src.gamepad?.hapticActuators?.[0]?.pulse?.(strength, ms);
  }

  // Read the controllers once per frame. view is the shared camera state from main.js.
  function poll(dt, view) {
    if (!session) return;
    vr.move.set(0, 0); vr.lift = 0; vr.run = vr.grab = false;
    for (const k of ['launch', 'ax', 'by']) buttons[k] = false;
    for (const src of session.inputSources) {
      const pad = src.gamepad; if (!pad) continue;
      const x = dead(pad.axes[2] ?? pad.axes[0] ?? 0), y = dead(pad.axes[3] ?? pad.axes[1] ?? 0), down = i => !!pad.buttons[i]?.pressed;
      buttons.ax ||= down(4); buttons.by ||= down(5);
      if (src.handedness === 'left') { vr.move.set(x, -y); vr.run = down(3); vr.grab = down(0); }
      else {
        buttons.launch ||= down(0);
        view.yaw -= x * TURN * dt;
        if (probing) vr.lift = -y;
        else if (Math.abs(y) > Math.abs(x)) view.dist = THREE.MathUtils.clamp(view.dist * Math.exp(y * dt), 45, 190);
      }
    }
    for (const k in buttons) if (buttons[k] && !held[k]) onPress(k);
    held = { ...buttons };
    // Float the card above the left hand, facing the player (controllers are held at all angles)
    card.visible = !!cardHand?.visible;
    if (card.visible) { card.position.copy(cardHand.position); card.position.y += .13; card.lookAt(camera.getWorldPosition(head)); }
    // Where the player is looking: walking is relative to this
    camera.getWorldDirection(dir);
    vr.heading = Math.atan2(dir.x, dir.z); vr.pitch = -Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
    // Where the right controller points: the tripod's head follows it
    if (aimHand?.visible) aimHand.getWorldDirection(dir).negate();
    vr.aimYaw = Math.atan2(dir.x, dir.z); vr.aimPitch = -Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
  }

  // Put the player's starting head position at the camera spot, always level
  function place(eye, yaw) {
    rig.rotation.set(0, yaw + Math.PI, 0);
    rig.position.copy(recentre).applyEuler(rig.rotation).negate().add(eye);
    rig.updateMatrixWorld(true);
  }
  return vr;
}

function controlsCard() {
  const c = document.createElement('canvas'); c.width = 640; c.height = 400;
  const g = c.getContext('2d');
  const TRIPOD = [['Left stick', 'Walk'], ['Hold it in', 'Run'], ['Right stick', 'Turn, zoom'], ['Right hand', 'Aim the head'], ['Right trigger', 'Launch probe'], ['A or X', 'Crouch'], ['B or Y', 'Reset']];
  const PROBE = [['Left stick', 'Fly'], ['Right stick', 'Turn, up / down'], ['Left trigger', 'Hold to grab'], ['Right trigger', 'Return'], ['A or X', 'Lights']];
  const draw = probe => {
    g.fillStyle = '#211f1c'; g.fillRect(0, 0, 640, 400); g.fillStyle = '#f4f1ea';
    (probe ? PROBE : TRIPOD).forEach(([a, b], i) => {
      g.font = '600 32px system-ui, sans-serif'; g.fillText(a, 36, 58 + i * 50);
      g.font = '32px system-ui, sans-serif'; g.fillText(b, 300, 58 + i * 50);
    });
    t.needsUpdate = true;
  };
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const card = new THREE.Mesh(new THREE.PlaneGeometry(.16, .1), new THREE.MeshBasicMaterial({ map: t, fog: false, toneMapped: false }));
  card.userData.draw = draw; draw(false);
  return card;
}
