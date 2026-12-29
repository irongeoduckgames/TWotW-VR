// VR mode (WebXR). You float behind the tripod and look around with your own head.
// The world is then seen at 1/SCALE size, like a huge model in front of you. At true size the
// tripod would be so far away that both eyes see the same picture and all depth is lost.
// Flying the probe and playing as a person are different: there the world is life size.
import * as THREE from 'three';

export const SCALE = 12;
const DEAD = .18, TURN = 1.5; // turning speed in radians per second

export function setupVR({ renderer, scene, camera, sun, spots, button, onPress, onStart, onButton }) {
  const xr = renderer.xr, rig = new THREE.Group();
  const vr = { active: false, rig, move: new THREE.Vector2(), lift: 0, run: false, fire: [false, false], heading: 0, pitch: 0, aimFrom: new THREE.Vector3(), aimDir: new THREE.Vector3(0, 0, 1),
    poll, place, setMode, setCount, hand, absorb, buzz, setRows, recentre: settle, hands: {}, lightScale: 1 };
  scene.add(rig);
  xr.enabled = true;
  xr.setReferenceSpaceType('local'); // the start position of the head becomes the camera spot

  // Hand-held controllers, with a card of controls above the left one
  const head = new THREE.Vector3();
  const mat = new THREE.MeshStandardMaterial({ color: 0x2b2a28, roughness: .5 });
  const card = controlsCard(); let cardHand = null, aimHand = null, mode = 'tripod', count = 0, latched = false; const bodies = [], hands = vr.hands; let rows = null;
  for (let i = 0; i < 2; i++) {
    const grip = xr.getControllerGrip(i), body = new THREE.Mesh(new THREE.CapsuleGeometry(.014, .07, 4, 10).rotateX(Math.PI / 2 - .5), mat);
    bodies.push(body); grip.visible = false; grip.add(body); rig.add(grip);
    grip.addEventListener('connected', e => {
      hands[e.data.handedness] = grip; if (e.data.handedness === 'left') cardHand = grip;
    });
    // The direction the controller points in
    const ray = xr.getController(i); rig.add(ray);
    ray.addEventListener('connected', e => { if (e.data.handedness === 'right') aimHand = ray; });
    ray.addEventListener('disconnected', () => { if (aimHand === ray) aimHand = null; });
    grip.addEventListener('disconnected', () => { if (cardHand === grip) cardHand = null; });
  }
  rig.add(card);

  let session = null, before = null, held = {};
  const buttons = {}, recentre = new THREE.Vector3(), at = new THREE.Vector3(); let settling = 0, tracked = false, seenAt = 0;
  // Make wherever the head is now the player's normal position. A headset may need a while before it reports a real one.
  function settle() { settling = 12; }
  function track() {
    const now = performance.now(), dt = (now - seenAt) / 1000; seenAt = now;
    const pose = xr.getFrame()?.getViewerPose(xr.getReferenceSpace()); if (!pose) { tracked = false; return; }
    const p = pose.transform.position, x = at.x, y = at.y, z = at.z; at.set(p.x, p.y, p.z);
    // No head moves this far in one frame: tracking has started, or the player pressed the headset's recentre button
    if (!tracked || Math.hypot(p.x - x, p.y - y, p.z - z) > Math.max(.35, 4 * dt)) settle(); tracked = true;
    if (settling) { if (mode !== 'tripod') recentre.copy(at); if (!pose.emulatedPosition) settling--; }
  }

  button.addEventListener('click', async () => {
    if (session) return session.end();
    try {
      const s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
      s.addEventListener('end', stop);
      session = s; start();
      await xr.setSession(s); settle();
      xr.getReferenceSpace()?.addEventListener?.('reset', settle); // the headset's own recentre button
    } catch (e) {
      console.warn('VR did not start:', e);
      if (session) session.end().catch(() => {});
      button.textContent = 'VR did not start. Try again';
    }
  });
  navigator.xr?.isSessionSupported('immersive-vr').then(ok => { button.hidden = !ok; const row = document.getElementById('seatedrow'); if (row) row.hidden = !ok; }).catch(() => {});

  function start() {
    before = { near: camera.near, far: camera.far, fogNear: scene.fog.near, fogFar: scene.fog.far, dist: spots.map(l => l.distance) };
    rig.add(camera);
    xr.setFoveation(1);
    shadowSize(1024); // lighter work for standalone headsets
    vr.active = true; held = {}; at.set(0, 0, 0); tracked = false; button.textContent = 'Exit VR';
    setMode(mode);
    onStart();
  }
  // Life size for the probe and for people, model size for the tripod. Distances reach the shaders divided by
  // the scale, so fog and searchlights must match it.
  function setMode(next) {
    latched = true; // a trigger still held from before must be let go first
    mode = next; const life = mode !== 'tripod'; card.userData.draw(mode, count, rows);
    for (const b of bodies) b.visible = mode !== 'human'; // your own hands take their place
    if (!vr.active) return;
    const k = life ? 1 : SCALE;
    rig.scale.setScalar(k); vr.lightScale = k;
    camera.near = .05; camera.far = life ? 2500 : 400;
    scene.fog.near = before.fogNear / k; scene.fog.far = before.fogFar / k;
    spots.forEach((l, i) => { l.distance = before.dist[i] / k; });
    // The view starts exactly at the player's eyes, wherever they are sitting or standing
    if (life) recentre.copy(at); else recentre.set(0, 0, 0);
  }
  // Replace the card's text: pairs of [label, value]
  function setRows(r) { rows = r; card.userData.draw(mode, count, rows); }
  function setCount(n) { count = n; card.userData.draw(mode, n); }
  // World position of a hand; false if that controller is not there
  function hand(side, out) { const g = hands[side]; if (!vr.active || !g?.visible) return false; g.getWorldPosition(out); return true; }
  // How far the player's real head has moved since last time. Sideways steps move the person along;
  // y is how much lower the head is than at the start, for crouching.
  // grow: if the player has got up from a chair, take the new height as normal.
  function absorb(out, grow) {
    if (grow && at.y > recentre.y + .12) recentre.y += (at.y - .1 - recentre.y) * .06;
    recentre.y = Math.min(recentre.y, at.y + 1.2); // the eyes never go below the floor
    out.copy(at).sub(recentre); const low = Math.max(0, -out.y);
    recentre.x = at.x; recentre.z = at.z;
    out.y = 0; out.applyEuler(rig.rotation); out.y = low; return out;
  }
  function shadowSize(n) { sun.shadow.mapSize.set(n, n); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  function stop() {
    shadowSize(2048);
    session = null; vr.active = false; vr.move.set(0, 0); vr.lift = 0; vr.run = false; vr.lightScale = 1;
    camera.near = before.near; camera.far = before.far;
    scene.fog.near = before.fogNear; scene.fog.far = before.fogFar;
    spots.forEach((l, i) => { l.distance = before.dist[i]; });
    scene.add(camera); camera.scale.setScalar(1);
    button.textContent = 'Enter VR';
    dispatchEvent(new Event('resize')); // restores the normal camera shape
  }

  const dead = v => Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) / (1 - DEAD);
  const dir = new THREE.Vector3();

  // hand: 'left' or 'right', or nothing for both
  function buzz(strength, ms, hand) {
    for (const src of session?.inputSources ?? []) if (!hand || src.handedness === hand) src.gamepad?.hapticActuators?.[0]?.pulse?.(strength, ms);
  }

  // Read the controllers once per frame. view is the shared camera state from main.js.
  function poll(dt, view) {
    if (!session) return;
    track();
    vr.move.set(0, 0); vr.lift = 0; vr.run = false; vr.fire = [false, false]; let pulled = false;
    for (const k of ['launch', 'ax', 'by', 'grab', 'harvest', 'swap']) buttons[k] = false;
    for (const src of session.inputSources) {
      const pad = src.gamepad; if (!pad) continue;
      const x = dead(pad.axes[2] ?? pad.axes[0] ?? 0), y = dead(pad.axes[3] ?? pad.axes[1] ?? 0), down = i => !!pad.buttons[i]?.pressed;
      buttons.ax ||= down(4); buttons.by ||= down(5); pulled ||= down(0);
      const left = src.handedness === 'left';
      if (mode === 'tripod') { buttons[left ? 'harvest' : 'launch'] ||= down(1); vr.fire[left ? 0 : 1] ||= down(0) && !latched; }
      if (left) { vr.move.set(x, -y); vr.run = down(3); if (mode === 'probe') buttons.grab ||= down(0) && !latched; }
      else {
        if (mode === 'probe') buttons.launch ||= down(0) && !latched; // brings the probe back
        view.yaw -= x * TURN * dt;
        if (mode !== 'probe') buttons.swap ||= down(3);
        if (mode === 'probe') vr.lift = -y;
        else if (mode === 'tripod' && Math.abs(y) > Math.abs(x)) view.dist = THREE.MathUtils.clamp(view.dist * Math.exp(y * dt), 45, 190);
      }
    }
    if (!pulled) latched = false;
    if (onButton) {
      // Plain button changes: L or R, then the button's number (0 trigger, 1 grip, 3 stick, 4 A/X, 5 B/Y)
      const now = {};
      for (const src of session.inputSources) if (src.gamepad) for (const i of [0, 1, 3, 4, 5]) now[(src.handedness === 'left' ? 'L' : 'R') + i] = !!src.gamepad.buttons[i]?.pressed;
      for (const k in now) if (now[k] !== !!held[k]) onButton(k, now[k]);
      held = now;
    } else {
      for (const k in buttons) if (buttons[k] && !held[k]) onPress(k);
      held = { ...buttons };
    }
    // Float the card above the left hand, facing the player (controllers are held at all angles)
    card.visible = !!cardHand?.visible;
    if (card.visible) { card.position.copy(cardHand.position); card.position.y += .13; card.lookAt(camera.getWorldPosition(head)); }
    // Where the player is looking: walking is relative to this
    camera.getWorldDirection(dir);
    vr.heading = Math.atan2(dir.x, dir.z); vr.pitch = -Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
    // Where the right controller points: the tripod's head and heat rays follow it
    if (aimHand?.visible) aimHand.getWorldDirection(dir).negate();
    vr.aimDir.copy(dir); (aimHand?.visible ? aimHand : camera).getWorldPosition(vr.aimFrom);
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
  const TRIPOD = [['Left stick', 'Walk'], ['Hold it in', 'Run'], ['Right stick', 'Turn, zoom'], ['Right hand', 'Aim'], ['Triggers', 'Heat rays'], ['Right grip', 'Launch probe'], ['Left grip', 'Harvest'], ['Click right stick', 'Play as a human'], ['A or X', 'Crouch'], ['B or Y', 'Reset']];
  const PROBE = [['Left stick', 'Fly'], ['Right stick', 'Turn, up / down'], ['Left trigger', 'Grab / let go'], ['Right trigger', 'Return'], ['A or X', 'Lights']];
  const HUMAN = [['Left stick', 'Walk'], ['Hold it in', 'Run'], ['Right stick', 'Turn'], ['A or X', 'Jump'], ['Duck', 'Crouch'], ['Click right stick', 'Be the tripod'], ['B or Y', 'Reset']];
  const draw = (mode, count = 0, custom = null) => {
    g.fillStyle = '#211f1c'; g.fillRect(0, 0, 640, 400); g.fillStyle = '#f4f1ea';
    const rows = custom ?? { tripod: [...TRIPOD, ['Chamber', count + ' of 8']], probe: PROBE, human: HUMAN }[mode], gap = Math.min(45, 360 / rows.length);
    rows.forEach(([a, b], i) => {
      g.font = '600 28px system-ui, sans-serif'; g.fillText(a, 30, 42 + i * gap);
      g.font = '28px system-ui, sans-serif'; g.fillText(b, 320, 42 + i * gap);
    });
    t.needsUpdate = true;
  };
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const card = new THREE.Mesh(new THREE.PlaneGeometry(.16, .1), new THREE.MeshBasicMaterial({ map: t, fog: false, toneMapped: false }));
  card.userData.draw = draw; draw('tripod');
  return card;
}
