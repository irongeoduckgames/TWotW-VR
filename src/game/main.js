// The survival game: starts everything, handles input, the camera and the network, and draws each frame.
import * as THREE from 'three';
import { Town } from './town.js';
import { Crowd, SEATS } from './crowd.js';
import { Machine } from './machine.js';
import { Rules, DAY, DUSK } from './rules.js';
import { Loot, ITEMS, KINDS, shape, mat as itemMat } from './items.js';
import { Survivor } from './survivor.js';
import { Sound } from './sound.js';
import { Sky } from './sky.js';
import { Hud } from './hud.js';
import * as Net from './net.js';
import { Smoke } from './smoke.js';
import { Debris } from './debris.js';
import { Supply } from './supply.js';
import { HeatRay } from '../heatray.js';
import { loadHuman } from '../human.js';
import { setupVR } from '../vr.js';
import { V } from '../shapes.js';

const { clamp, damp, lerp } = THREE.MathUtils, $ = id => document.getElementById(id);
const store = { get: k => { try { return localStorage.getItem('twotw-' + k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('twotw-' + k, v); } catch { /* private window */ } } };

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.shadowMap.enabled = true; renderer.toneMapping = THREE.ACESFilmicToneMapping; $('view').append(renderer.domElement);
const canvas = renderer.domElement, scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(62, 1, .08, 2500); scene.add(camera);
const sky = new Sky(renderer, scene), town = new Town(scene), sound = new Sound();
await loadHuman().catch(e => { $('loading').textContent = 'The people could not be loaded. Reload the page to try again.'; throw e; });
const crowd = new Crowd(scene, town), loot = new Loot(scene, town), smoke = new Smoke(scene), debris = new Debris(scene), supply = new Supply(scene, smoke), machines = [0, 1, 2].map(i => new Machine(scene, town, crowd, i, smoke));
for (const m of machines) m.heat.hulls = () => machines.filter(o => o !== m && o.active && !o.dead && o.sink < 10 && o.tame !== m.tame).map(o => ({ m: o, at: V(o.loco.hub.x, o.loco.hub.y + 3, o.loco.hub.z), r: 10 }));
// Blasts, dust and fire that belong to no tripod
const fx = new HeatRay(scene, town.heightAt, { along: () => [], burn: () => '' }, null); fx.ring.visible = false;
// Three real lamps are shared: two for the nearest searchlights, one for your torch or probe
const LAMP = 9000, lamps = [0, 1].map(() => new THREE.SpotLight(0xdfeaff, 0, 190, .34, .6, 1.7)), torch = new THREE.SpotLight(0xfff0cc, 0, 60, .46, .5, 1.4); for (const l of [...lamps, torch]) scene.add(l, l.target);

// ---------- state ----------
let state = 'menu', mode = 'watch', net = null, rules = null, myId = 0, list = [], set = { days: 3, level: 'normal' }, driver = null, time = 0, alerts = {}, ended = null, me = crowd.byId.get(0), clock = 0, watching = null, room = '';
const hud = new Hud(camera), thrown = [], view = { yaw: 0, look: 0, pitch: .55, dist: 98, run: false, crouch: false, first: store.get('first') !== '0', seated: store.get('seated') === '1' };
const others = () => crowd.players.filter(b => b !== me);
const self = new Survivor({ ask, say: (t, s) => hud.say(t, s), sound, buzz: (a, b) => vr.buzz(a, b), mates: () => others().some(b => !b.gone && b.state !== 'ko') });
const myMachine = () => state === 'play' ? machines.find(m => m.active && !m.dead && m.driver === myId) ?? null : null; // yours from the start, or taken over
const playing = () => state === 'play', hosting = () => !!rules;

function setMode(next) {
  if (mode === next) return; mode = document.body.dataset.mode = next; vr.setMode(next === 'watch' ? 'human' : next); keys.clear(); stick.set(0, 0); firing = false; if (next !== 'human' && document.pointerLockElement) document.exitPointerLock(); sky.shadows(next === 'tripod' ? 85 : 42); resize(); cards = '';
}
function setState(next) { state = document.body.dataset.state = next; $('menu').hidden = next !== 'menu'; $('lobby').hidden = next !== 'lobby'; $('over').hidden = next !== 'over'; if (next !== 'play' && document.pointerLockElement) document.exitPointerLock(); cards = ''; }

// ---------- starting and joining ----------
const cleanName = n => String(n ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 16) || 'Survivor';
const myName = () => cleanName($('name').value), problem = (t, fine) => { notice = t ?? ''; $('problem').hidden = !t; $('problem').textContent = notice; $('problem').classList.toggle('error', !fine); if (t) $('menu').scrollTop = 0; };
let notice = '';
function newRules() { rules = new Rules({ town, crowd, machines, loot, emit }); crowd.authority = true; return rules; }
function demo() { leaveNet(); list = []; driver = null; myId = 0; wipe(); newRules().begin({ days: 9 }, null, true); setState('menu'); setMode('watch'); watching = null; }
function leaveNet() { const n = net; net = null; n?.close(); room = ''; }

// Back to a clean town
function wipe() {
  town.reset(); for (const m of machines) { m.off(); m.chamber.clear(); m.fuse = 0; m.horned = 0; } crowd.reset(); for (const b of crowd.bodies) { b.used = false; b.item = ''; b.torch = false; b.name = ''; b.hands = null; b.grip = null; } fx.clear(); smoke.clear(); debris.clear(); supply.clear(); loot.set([]); for (const t of thrown) scene.remove(t.mesh); thrown.length = 0; time = 0; alerts = {}; ended = null; self.reset(); sky.strikes.length = 0;
}
function seat(id, name) { const b = crowd.byId.get(id); if (!b || b.folk || b.mesh) return; b.used = true; b.name = cleanName(name); crowd.set(b, 'walk'); b.shrink = 1; b.pos.copy(town.spawn(id)); b.dir = id * 1.3; b.awake = false; b.up = 0; return b; }

// Everyone runs this when a round starts. d: { list, driver, set, loot }
function begin(d) {
  wipe(); list = d.list; driver = d.driver; set = d.set; loot.set(d.loot); for (const [id, name, role] of list) if (id !== driver) seat(id, name);
  me = crowd.byId.get(myId); me.onLand = v => { const soft = me.soft; me.soft = false; self.hurt(soft ? 34 : Math.max(0, (v - 11) * 6), 'fall', me); }; setState('play'); Object.assign(view, { yaw: Math.PI * .1, look: .02, run: false, crouch: false }); syncPads();
  setMode(driver === myId ? 'watch' : 'human'); hud.say(driver === myId ? 'You are the tripod. Rising...' : `Find supplies in the houses. Hold out for ${set.days} days.`, 7);
}
function hostRound() {
  driver = list.find(p => p[2] === 'tripod')?.[0] ?? null; newRules(); const d = { list, driver, set, loot: [] }; town.reset(); loot.set([]); rules.begin(set, driver); d.loot = rules.makeLoot(); net?.all({ k: 'start', d }); begin(d); rules.begin(set, driver); rules.nextLoot = d.loot.length + 1;
}
const readSettings = () => { set = { days: +$('days').value || 3, level: $('level').value }; };
function startSolo() { sound.start(); readSettings(); leaveNet(); myId = 0; list = [[0, myName(), $('role').value]]; hostRound(); }

const busy = (on, t = '') => { for (const id of ['solo', 'host']) $(id).disabled = on; $('joinform').lastElementChild.disabled = on; if (on) problem(t, true); else if (notice === busy.last) problem(''); busy.last = t; working = on; };
let working = false;
async function startHost() {
  if (working) return; sound.start(); readSettings(); busy(true, 'Opening a room...');
  try {
    net = await Net.host({
      join: () => {}, message: heardHost,
      leave: id => { const p = list.find(q => q[0] === id); if (!p) return; list = list.filter(q => q !== p); if (playing()) { if (driver !== id) rules.abandon(id); emit({ k: 'left', b: id }); if (driver === id) { driver = null; rules.orphan(); } } sendRoom(); },
    });
    room = net.code; myId = 0; list = [[0, myName(), $('role').value]]; lobby();
  } catch (e) { console.warn(e); problem(Net.explain(e)); } finally { busy(false); }
}
async function startJoin(code) {
  sound.start(); if (working) return; if (code.length !== 5) return problem('Room codes have 5 letters.'); busy(true, `Connecting to room ${code}. This can take half a minute.`);
  try {
    net = await Net.join(code, { message: heardClient, lost: () => { net = null; demo(); problem('The connection to the host was lost.'); } }); room = code; rules = null; crowd.authority = false; myId = -1; net.send(0, { k: 'hi', v: Net.VERSION, name: myName(), role: $('role').value });
  } catch (e) { console.warn(e); net = null; problem(Net.explain(e)); } finally { busy(false); }
}
function sendRoom() { net?.all({ k: 'room', list, set }); if (state === 'lobby') lobby(); }
function lobby() {
  if (!playing() && state !== 'over') setState('lobby'); const host = !!net?.host; $('roomcode').textContent = room; $('begin').hidden = !host; $('lobbytitle').textContent = host ? 'Your room is open' : 'Waiting for the host'; const pilot = list.find(p => p[2] === 'tripod')?.[0];
  $('people').replaceChildren(...list.map(([id, name]) => { const li = document.createElement('li'), a = document.createElement('span'), b = document.createElement('small'); a.textContent = name + (id === myId ? ' (you)' : ''); b.textContent = id === pilot ? 'Tripod' : 'Survivor'; li.append(a, b); return li; }));
  $('lobbynote').textContent = `${set.days} days, ${{ easy: 'easy', normal: 'normal', hard: 'hard' }[set.level]}. ${host ? 'Friends can also join after you start.' : 'The game begins when the host starts it.'}`;
}

// ---------- messages ----------
function emit(ev) { apply(ev); net?.all({ k: 'e', e: ev }); }
function ask(q) { if (rules) rules.ask(myId, q); else net?.send(0, { k: 'q', q }); }
function heardHost(id, d) {
  if (d.k === 'hi') {
    if (list.some(p => p[0] === id)) return; if (d.v !== Net.VERSION) { net.send(id, { k: 'old' }); return; }
    const role = d.role === 'tripod' && !list.some(p => p[2] === 'tripod') && !playing() ? 'tripod' : 'survivor'; let name = cleanName(d.name); for (let n = 2; list.some(p => p[1] === name); n++) name = `${cleanName(d.name).slice(0, 13)} ${n}`; list = [...list, [id, name, role]]; net.send(id, { k: 'you', id });
    if (playing()) { emit({ k: 'join', b: id, name }); net.send(id, { k: 'late', d: { list, driver, set, loot: lootList() }, now: snapshotAll() }); } sendRoom(); return;
  }
  if (!playing() || !list.some(p => p[0] === id)) return; const b = crowd.byId.get(id);
  if (d.k === 'q' && d.q && typeof d.q === 'object') rules.ask(id, d.q);
  else if (d.k === 's') { if (d.m) rules.piloted(id)?.receive(d.m, d.f); else if (d.a && b.used && Array.isArray(d.a)) { crowd.receive(b, d.a, d.st); b.item = ITEMS[d.i] ? d.i : ''; b.torch = !!d.t; b.hp = clamp(+d.h || 0, 0, 100); if (d.w) b.swing = .35; } }
}
const lootList = () => [...loot.list.values()].map(i => [i.id, i.kind, ...i.pos.toArray()]);
function snapshotAll() { return { t: rules.time, h: town.houses.filter(o => o.gone).map(o => o.id), m: machines.filter(m => m.active).map(m => [m.id, m.loco.pos.x, m.loco.pos.z, m.loco.yaw, m.driver, m.dead ? 1 : 0, m.chamber.slots.map(b => b?.id ?? -1), m.probe.held?.id ?? -1, m.tame ? 1 : 0, m.hp, m.why]), br: town.houses.filter(o => o.broken && !o.gone).map(o => [o.id, town.damageText(o)]), tr: town.felled, g: crowd.bodies.filter(b => b.gone).map(b => b.id), c: crowd.bodies.filter(b => b.burnt).map(b => b.id) }; }
function heardClient(_, d) {
  if (d.k === 'you') { myId = d.id; me = crowd.byId.get(myId); }
  else if (d.k === 'full' || d.k === 'old') { leaveNet(); demo(); problem(d.k === 'full' ? 'That room is full.' : 'You and the host have different versions. Both reload the page.'); }
  else if (d.k === 'bye') { leaveNet(); demo(); problem('The host closed the room.'); }
  else if (d.k === 'room') { list = d.list; set = d.set; if (state === 'menu') wipe(); if (state === 'menu' || state === 'lobby') lobby(); }
  else if (d.k === 'start') begin(d.d);
  else if (d.k === 'late') { begin(d.d); const n = d.now; time = n.t; for (const id of n.h) { const o = town.houses[id]; o.hp = 0; town.look(o); } for (const [id, s] of n.br) town.smash(town.houses[id], town.fromText(s)); for (const [i, a, c] of n.tr) town.fell(i, a, c, true); for (const [id, x, z, yaw, dr, dead, slots, held, tame, hp, why] of n.m) { const m = machines[id]; m.emerge(x, z, yaw, dr); m.sink = 0; m.hp = hp; if (tame) { m.tame = true; crowd.set(crowd.byId.get(dr), 'pilot'); } if (dead) m.kill(why); slots.forEach((s, i) => { const b = crowd.byId.get(s); if (b) { crowd.set(b, 'caged'); b.by = id; m.chamber.slots[i] = b; } }); const h = crowd.byId.get(held); if (h) { crowd.set(h, 'held'); m.probe.held = h; } } for (const id of n.g) if (id !== myId) crowd.set(crowd.byId.get(id), 'gone'); for (const id of n.c) char(crowd.byId.get(id)); }
  else if (d.k === 'e') apply(d.e);
  else if (d.k === 'n' && playing()) {
    if (Math.abs(time - d.t) > .5) time = d.t; else time += (d.t - time) * .1; alerts = d.al;
    for (const [id, st, a, i, t, h, w] of d.p) { const b = crowd.byId.get(id); if (id === myId || !b.used) continue; crowd.receive(b, a, st); b.item = i; b.torch = !!t; b.hp = h; if (w) b.swing = .35; }
    for (const [id, st, a] of d.b ?? []) { const b = crowd.byId.get(id); if (b.gone && b.folk && st !== 'gone') crowd.set(b, 'walk'); crowd.receive(b, a, st); }
    for (const [id, a, f, hp, guard] of d.m) { const m = machines[id]; m.hp = hp; m.guard = guard; if (m !== myMachine()) m.receive(a, f); }
  }
}
let sendIn = 0, beatNo = 0;
function talk(dt) {
  if (!net || !playing() || (sendIn -= dt) > 0) return; sendIn = 1 / 13; beatNo++; const swung = me.swing > .2 ? 1 : 0;
  if (!net.host) { const m = myMachine(); if (m) net.send(0, { k: 's', m: m.pack(), f: m.flags() }); else if (me.used && !me.gone && !me.held && !me.caged) net.all({ k: 's', a: crowd.pack(me), st: me.state, i: me.item, t: me.torch ? 1 : 0, h: Math.round(self.hp), w: swung }); else net.send(0, { k: 's' }); return; }
  me.hp = Math.round(self.hp); const p = crowd.players.filter(b => !b.gone && !b.held && !b.caged).map(b => [b.id, b.state, b.track.list.length && b !== me ? b.track.list.at(-1).a : crowd.pack(b), b.item, b.torch ? 1 : 0, b.hp ?? 100, (b.swing > .2) ? 1 : 0]);
  // Townspeople and objects change less, so they are sent half as often, and only while they move
  const b = beatNo % 2 ? undefined : crowd.bodies.filter(o => (o.folk || o.mesh) && !o.gone && !o.held && !o.caged && (o.folk || o.awake || o.wasAwake)).map(o => { o.wasAwake = o.awake; return [o.id, o.state, crowd.pack(o)]; });
  net.all({ k: 'n', t: Net.round(time), al: alerts, p, b, m: machines.filter(m => m.active && !m.dead).map(m => [m.id, m.pack(), m.flags(), Math.round(m.hp), Math.round(m.guard)]) }, undefined, true);
}

// ---------- what happens, on every screen alike ----------
const WHY = { ash: 'The heat ray turned you to ash.', harvest: 'You were harvested.', stomp: 'A tripod stepped on you.', burn: 'You burned.', rubble: 'A building fell on you.', blast: 'You were caught in a blast.', fall: 'You fell.', hunger: 'You starved.', thirst: 'You died of thirst.' };
const quiet = () => state === 'menu';
// Throw the pieces of a building about. hard: the ones that were hit rather than just falling
function scatter(o, list, p, f, hard, burnt) {
  const turn = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), o.rot), step = Math.max(1, list.length / 110);
  for (let i = 0; i < list.length; i += step) { const c = list[i | 0], at = o.at(...c.c); if (at.distanceTo(headAt) > 190) continue; const v = V().subVectors(at, p), l = v.length() || 1, k = hard?.has(c.i) ? f / (1 + l * .25) : .5; v.multiplyScalar(k * (.6 + Math.random() * .8) / l); v.y += k * (.2 + Math.random() * .5); v.x += (Math.random() - .5) * k * .5; v.z += (Math.random() - .5) * k * .5; const r = Math.min(4, k * .6); debris.add(at, turn.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), c.rz)), c.s, burnt && hard?.has(c.i) ? 0x2a2420 : c.hex, v, V((Math.random() - .5) * r, (Math.random() - .5) * r, (Math.random() - .5) * r)); }
  // What stood on broken furniture ends up on the floor
  for (const i of loot.list.values()) if (i.pos.y > .4 && list.some(c => c.kind === 'prop' && o.at(...c.c).distanceTo(i.pos) < 1.6)) { i.pos.y = .16; loot.redraw(); }
}
let quietCrash = 0; const thud = (p, k = 1) => { if (quiet() || clock < quietCrash) return; quietCrash = clock + .14; sound.crash(p, k); };
function char(b) { b.burnt = true; b.mesh.material = crowd.charred; }
function letGo(m, b) { if (!b) return; if (m.probe.held === b) m.probe.held = null; m.probe.grabbing = false; if (!b.held) return; crowd.set(b, 'fall'); if (b.mesh) b.state = 'walk'; b.awake = true; b.vel.set(0, 0, 0); b.spin.set(0, 0, 0); }
function apply(e) {
  const m = machines[e.m], b = crowd.byId.get(e.b), mine = b && b === me && b.used, S = quiet() ? { __proto__: null } : sound, play = (n, ...a) => S[n]?.call(sound, ...a);
  switch (e.k) {
    case 'emerge': m.emerge(e.x, e.z, e.yaw, e.d); if (!quiet()) { sky.storm(e.x, e.z); if (e.d === myId && playing()) { setMode('tripod'); Object.assign(view, { yaw: e.yaw + .3, pitch: .55, dist: 98, crouch: false }); hud.say('Hunt the survivors before the last dawn', 6); } else hud.say('Lightning. Something is coming up out of the ground', 6); play('alarm'); } break;
    case 'horn': play('horn', m.loco.hub); if (!quiet() && mode === 'human') hud.say('It has seen you', 2.5); break;
    case 'probe': play('zap', m.loco.hub); break;
    case 'grab': m.probe.held = b; m.probe.grabbing = true; crowd.set(b, 'held'); b.by = m.id; play('grab', b.pos); if (mine) { hud.say(others().length ? 'The probe has you. A friend can hit it with an axe' : 'The probe has you', 5); vr.buzz(1, 400); } break;
    case 'drop': letGo(m, m.probe.held ?? b); break;
    case 'cage': if (m.probe.held === b) m.probe.held = null; if (m.chamber.add(b)) { crowd.set(b, 'caged'); b.by = m.id; } if (mine) hud.say('You are in the cage. Get out before you are harvested', 6); else if (b.name && !quiet()) hud.say(`${b.name} was taken`, 4); break;
    case 'harvest': if (m.chamber.harvest()) { play('grab', m.loco.hub); if (m.chamber.job.b === me && me.used) hud.say('You are next', 3); } break;
    case 'break': { const o = town.houses[e.h], p = V(...e.p), burnt = e.f === 4, out = town.smash(o, e.c); scatter(o, out, p, e.f, new Set(e.c), burnt); thud(p, Math.min(1, .25 + out.length * .06)); smoke.puff(p, Math.min(10, 1 + out.length / 2 | 0), { wide: 2.5, tall: 2, speed: 3, size: 3, life: 2.6, rise: .7, shade: burnt ? .12 : .42, dense: .6 }); if (burnt) fx.spray(p, 5, { wide: 1.5, speed: 6, size: .14, life: 1, hot: true }); break; }
    case 'tree': town.fell(e.i, e.a, e.c); break;
    case 'chop': fx.spray(V(...e.p), 7, { wide: .3, speed: 2.4, size: .05, life: .7, tint: 0x9a7a52 }); thud(V(...e.p), .2); break;
    case 'supply': supply.drop(e.x, e.z); hud.say('A supply crate is coming down. Look for the red smoke', 6); break;
    case 'gone': { const t = thrown.find(t => t.n === e.n); if (t) t.done = true; break; }
    case 'board': crowd.set(b, 'pilot'); m.board(b.id); rules?.brains.delete(m.id); play('horn', m.loco.hub); if (mine) { setMode('tripod'); Object.assign(view, { yaw: m.loco.yaw + .3, pitch: .55, dist: 98, crouch: false, run: false }); vr.buzz(1, 500); hud.say('It is yours! Turn its rays on the others', 6); } else hud.say(`${b.name} has taken over a tripod!`, 5); break;
    case 'leave': m.driver = null; crowd.set(b, 'walk'); b.awake = false; b.up = 0; b.drop = 0; b.vel.set(0, 0, 0); b.pos.set(...e.p); if (mine) setMode('human'); break;
    case 'free': { for (const o of machines) { const i = o.chamber.slots.indexOf(b); if (i >= 0) o.chamber.slots[i] = null; if (o.chamber.job?.b === b) o.chamber.job = null; } crowd.set(b, 'fall'); b.shrink = 1; b.pos.set(...e.p); b.awake = true; b.vel.set(e.high ? 3 : 0, 0, 0); b.spin.set(.5, 0, .4); b.soft = true; if (mine) { if (mode !== 'human') setMode('human'); hud.say('You are out!', 3); } break; }
    case 'ash': { const o = fx; o.spray(b.pos, 30, { wide: .5, tall: 1.6, speed: 1.3, up: .8, size: .07, life: 2.8, float: .9 }); crowd.set(b, 'gone'); break; }
    case 'dead': { for (const o of machines) if (o.probe.held === b) o.probe.held = null; crowd.set(b, 'gone'); if (mine) { self.dying = false; self.hp = 0; ended = WHY[e.why] ?? 'You died.'; setMode('watch'); watching = null; hud.say(ended + (others().some(o => !o.gone) ? ' You come back at dawn if someone holds out.' : ''), 8); vr.buzz(1, 500); } else if (!quiet()) hud.say(`${b.name} is dead`, 4); break; }
    case 'hurt': if (mine && !b.gone && !b.held && !b.caged) { if (e.v && b.state !== 'ko') crowd.throw(b, ...e.v); self.hurt(e.n, e.why, b); } break;
    case 'revive': if (b.state === 'ko') b.state = 'walk'; if (mine) { self.hp = 35; self.hold = 0; b.quat.setFromAxisAngle(V(0, 1, 0), b.dir); hud.say(`${crowd.byId.get(e.by)?.name ?? 'Someone'} helped you up`, 3); } break;
    case 'loot': loot.take(e.i) && e.by === myId && me.used && self.gain(rulesKind(e)); break;
    case 'stock': loot.add(e.l); break;
    case 'folk': crowd.set(b, 'walk'); break;
    case 'throw': { const mesh = new THREE.Mesh(shape(e.kind), itemMat); scene.add(mesh); const t = { kind: e.kind, pos: V(...e.p), vel: V(...e.v), left: e.kind === 'grenade' ? 2.6 : 24, by: e.b, mesh, age: 0, n: e.n }; if (e.kind === 'rocket') { t.left = 4; mesh.quaternion.setFromUnitVectors(V(0, 1, 0), t.vel.clone().normalize()); play('boom', t.pos, .35); smoke.puff(t.pos, 6, { wide: .6, speed: 3, size: 1.6, life: 1.6, rise: .5, shade: .6, dense: .5 }); } thrown.push(t); if (rules) { if (t.kind !== 'flare') rules.thrown.push(t); else rules.flares.push({ p: t.pos, left: 24 }); } const o = crowd.byId.get(e.b); if (o !== me) o.swing = .35; break; }
    case 'stuff': m.fuse = 2.4; m.bomber = e.b; play('clang', m.loco.hub); if (!quiet()) hud.say(e.b === myId ? 'Grenade in. Hold on!' : `${b.name} put a grenade in it!`, 3); break;
    case 'kill': { const was = m.driver, tame = m.tame; letGo(m, m.probe.held); m.kill(e.why); m.loco.impact = 1; if (was === myId && was !== null && !tame) { setMode('watch'); hud.say('Your tripod was destroyed. Another one is on its way', 6); } if (!['sick', 'empty'].includes(e.why)) { play('boom', m.loco.hub, 1.4); blast(m.loco.hub, 2); if (tame) hud.say('The tripod you took is finished', 4); else if (was !== myId) hud.say(`${crowd.byId.get(e.by)?.name ?? 'A tripod'} brought a tripod down! Climb into the wreck to take it over`, 8); } play('horn', m.loco.hub); break; }
    case 'cured': if (!quiet()) hud.say('The tripods are falling. Our air has killed them', 8); if (mode === 'tripod' || mode === 'probe') setMode('watch'); break;
    case 'stun': if (!quiet() && !m.tame && mode === 'human') hud.say('Its shield is down! Hit it with a rocket', 4); m.stun = e.t; m.guard = 0; m.shieldOn = 1.6; m.fire = [false, false]; play('clang', m.loco.hub); if (m === myMachine() && m.probe.state === 'flying') m.probe.goBack(); break;
    case 'clang': play('clang', m.probe.pos); fx.spray(m.probe.pos, 12, { wide: .4, speed: 5, size: .05, life: .5, hot: true }); break;
    case 'saved': m.probe.goBack(); if (!quiet()) hud.say(`${b === me ? 'You' : b.name} drove the probe off`, 3); break;
    case 'boom': { const p = V(...e.p); play('boom', p); blast(p, 1); break; }
    case 'char': char(b); play('boom', b.pos, .8); blast(b.pos, .8); break;
    case 'house': { const o = town.houses[e.h]; if (!o.gone) { scatter(o, o.chunks.filter(c => !c.off && c.kind !== 'floor'), V(o.x, 1, o.z), 2.5); o.hp = 0; town.look(o); } o.fire = 45; const p = V(o.x, 2.5, o.z); play('crash', p); smoke.puff(p, 34, { wide: o.w, tall: 3, speed: 5, size: 6, life: 5, rise: 1.6, shade: .3, dense: .8 }); fx.spray(p, 40, { wide: o.w, tall: 3, speed: 9, size: .3, life: 1.2, hot: true }); shake = Math.max(shake, .8 - p.distanceTo(headAt) / 70); break; }
    case 'dawn': hud.say(`Day ${e.day + 1}. Fresh supplies have turned up`, 6); for (const o of crowd.players) if (o.gone) { seat(o.id, o.name); if (o === me) { self.reset(); ended = null; setMode('human'); hud.say('You are back. Stay with the others', 6); } } break;
    case 'join': seat(e.b, e.name); if (e.b !== myId) hud.say(`${b.name} joined`, 3); break;
    case 'left': hud.say(`${b.name || 'A player'} left`, 3); for (const o of machines) { letGo(o, o.probe.held === b ? b : null); const i = o.chamber.slots.indexOf(b); if (i >= 0) o.chamber.slots[i] = null; if (o.chamber.job?.b === b) o.chamber.job = null; } crowd.set(b, 'gone'); b.used = false; break;
    case 'end': finish(e); break;
  }
}
// The thing taken has already left the list, so remember what it was
let lastTaken = null; const take0 = loot.take.bind(loot); loot.take = id => (lastTaken = take0(id)); const rulesKind = () => lastTaken.kind;
function blast(p, k) { fx.spray(p, 40 * k, { wide: 1.4 * k, speed: 13, size: .24 * k, life: .9, hot: true }); debris.kick(p, 7 * k, 9 * k); smoke.puff(p, 12, { wide: 2 * k, speed: 5 * k, size: 4 * k, life: 3.4, rise: 1.8, shade: .16, dense: .8 }); const d = p.distanceTo(headAt); if (d < 60) shake = Math.max(shake, 1 - d / 60); }
function finish(e) {
  const tripod = driver === myId, solo = tripod && list.length === 1, good = tripod ? !e.won : e.won; setState('over'); setMode('watch'); sound.over(good); $('overtitle').textContent = solo ? (e.won ? 'You ran out of time' : 'The town is empty') : e.won ? (tripod ? 'The survivors held out' : 'You survived') : tripod ? 'Nobody is left' : 'The tripods won';
  const mins = `${Math.floor(e.time / 60)} min ${e.time % 60} s`; $('overtext').textContent = `${e.won ? `All ${e.days} days` : `Reached day ${e.day} of ${e.days}`} in ${mins}. Tripods destroyed: ${e.kills}. Townspeople alive: ${e.folk}.`; $('again').hidden = !!net && !net.host; if (net && !net.host) $('overtext').textContent += ' The host can start another round.'; hud.say($('overtitle').textContent + (hosting() ? '. Press A to play again' : ''), 9999);
}

// ---------- input ----------
const keys = new Set(), stick = new THREE.Vector2(), cursor = new THREE.Vector2(0, .12), caster = new THREE.Raycaster(); let firing = false, jumping = false, pressed = false, vrTake = false, cards = '';
const on = (...c) => c.some(k => keys.has(k)) ? 1 : 0;
const syncPads = () => { for (const [k, v] of [['run', view.run], ['crouch', view.crouch], ['torch', self.torch || !!myMachine()?.probe.lights]]) for (const e of document.querySelectorAll(`[data-tap=${k}]`)) e.setAttribute('aria-pressed', !!v); };
const useIt = vel => { if (mode !== 'human') return; const from = me.pos.clone().setY(me.pos.y + .7), dir = lookDir.clone(); if (vr.active) { vr.hand('right', from); dir.copy(vr.aimDir); } if (self.use(me, { from: from.addScaledVector(dir, .3), dir, vel })) vr.buzz(.4, 60, 'right'); };
const doProbe = () => { const m = myMachine(); if (!m || m.busy) return; if (mode === 'probe') m.probe.goBack(); else if (m.probe.state === 'docked') { m.probe.launch(m.loco); m.probe.dir.set(Math.sin(m.loco.yaw), 0, Math.cos(m.loco.yaw)); view.yaw = m.loco.yaw; view.look = 0; setMode('probe'); vr.buzz(.6, 120); } };
const doGrab = () => { const p = myMachine()?.probe; if (!p || p.state !== 'flying') return; if (p.held) ask({ a: 'drop' }); else if (p.grabbing) p.grabbing = false; else { p.grabbing = true; p.tryFor = 1.2; } };
const TAPS = { use: () => useIt(), jump: () => { jumping = true; }, run: () => { view.run = !view.run; }, crouch: () => { view.crouch = !view.crouch; }, torch: () => { const p = mode === 'probe' && myMachine()?.probe; if (p) p.setLights(!p.lights); else if (mode === 'human') self.torch = !self.torch; }, probe: doProbe, harvest: () => { if (mode === 'tripod') ask({ a: 'harvest' }); }, grab: doGrab };
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || !playing() || /INPUT|SELECT/.test(e.target.tagName)) return; if (/^(Arrow|Space)/.test(e.code)) e.preventDefault(); if (e.repeat) return; const c = e.code, n = +c.replace('Digit', '');
  if (mode === 'human') { if (c === 'Space') jumping = true; if (c === 'KeyE') pressed = true; if (c === 'KeyF') TAPS.torch(); if (c === 'KeyV') { view.first = !view.first; store.set('first', view.first ? '1' : '0'); } if (n >= 1 && n <= KINDS.length) self.choose(KINDS[n - 1]); }
  else if (mode === 'tripod') { if (c === 'KeyC' || c === 'Space') view.crouch = !view.crouch; if (c === 'KeyF') { doProbe(); syncPads(); return; } if (c === 'KeyH') TAPS.harvest(); }
  else if (mode === 'probe') { if (c === 'KeyF') doProbe(); if (c === 'KeyG') doGrab(); if (c === 'KeyL') TAPS.torch(); }
  if (c === 'KeyM') $('mute').click(); keys.add(c); syncPads();
});
addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => { keys.clear(); stick.set(0, 0); firing = false; });
for (const b of $('pads').children) {
  if (b.dataset.key) { b.addEventListener('pointerdown', e => { b.setPointerCapture(e.pointerId); keys.add(b.dataset.key); if (b.dataset.key === 'KeyE') pressed = true; }); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, () => keys.delete(b.dataset.key)); }
  else b.addEventListener('click', () => { TAPS[b.dataset.tap](); syncPads(); b.blur(); });
}
$('slots').addEventListener('click', e => { const k = e.target.closest('button')?.dataset.k; if (k) self.choose(k); document.activeElement?.blur(); });

const click = (id, f) => $(id).addEventListener('click', e => { e.currentTarget.blur(); f(); });
const again = () => { if (net?.host || !net) hostRound(); }, quit = () => { rules = null; demo(); problem(''); };
click('solo', startSolo); click('host', startHost); click('begin', hostRound); click('leave', quit); click('again', () => { sound.start(); again(); }); click('quit', quit); click('exit', quit);
click('mute', () => { sound.mute(!sound.muted); $('mute').setAttribute('aria-pressed', sound.muted); });
click('copy', async () => { const u = `${location.origin}${location.pathname}?join=${room}`; try { await navigator.clipboard.writeText(u); $('copy').textContent = 'Copied'; } catch { $('copy').textContent = u; } setTimeout(() => { $('copy').textContent = 'Copy invite link'; }, 4000); });
$('joinform').addEventListener('submit', e => { e.preventDefault(); startJoin(Net.cleanCode($('code').value)); });
$('name').value = store.get('name') ?? ''; $('name').addEventListener('change', () => store.set('name', myName()));
const invited = Net.cleanCode(new URLSearchParams(location.search).get('join') ?? ''); if (invited) $('code').value = invited;
// With a full code typed or an invite link opened, joining becomes the main button
const readyToJoin = () => { const c = Net.cleanCode($('code').value), ok = c.length === 5; $('joinform').lastElementChild.textContent = 'Join'; $('joinform').lastElementChild.classList.toggle('main', ok); $('solo').classList.toggle('main', !ok); };
$('code').addEventListener('input', readyToJoin); readyToJoin(); if (invited.length === 5) { $('menu').firstElementChild.insertBefore($('joinform'), $('names')); problem('You are invited to a game. Press Join to go in.', true); }
// Typing a code with the left stick, inside VR
const spell = { on: invited.length === 5, i: 0, s: [...(invited.length === 5 ? invited : 'AAAAA')], wait: 0 };
function spelling(dt) { if (!vr.active || state !== 'menu' || !spell.on || working) return; spell.wait -= dt; const { x, y } = vr.move; if (Math.hypot(x, y) < .5) { spell.wait = 0; return; } if (spell.wait > 0) return; spell.wait = .22; if (Math.abs(x) > Math.abs(y)) spell.i = (spell.i + Math.sign(x) + 5) % 5; else { const L = Net.LETTERS, n = L.length; spell.s[spell.i] = L[(L.indexOf(spell.s[spell.i]) - Math.sign(y) + n) % n] ?? 'A'; } vr.buzz(.2, 20, 'left'); }

const vr = setupVR({
  renderer, scene, camera, sun: sky.sun, spots: [...lamps, torch], button: $('vr'),
  onStart: () => { keys.clear(); sound.start(); }, onButton: (k, down) => {
    if (k === 'R3') stickHeld = 0; if (!down) { if (['R1', 'L0', 'R5', 'L5'].includes(k)) vrTake = false; if (k === 'R0' && mode === 'human' && arm.ready) { arm.ready = false; useIt(arm.vel.length() > 1.6 ? arm.vel.clone().multiplyScalar(1.9) : undefined); } return; }
    if (k === 'R3' && mode !== 'tripod' && mode !== 'probe') stickHeld = performance.now();
    if (state !== 'play' && k === 'L4') { setSeated(!view.seated); return; }
    if (state !== 'play' && state !== 'menu' && k === 'L5') { quit(); return; }
    if (state === 'menu') { if (working) return; if (k === 'R4') spell.on ? startJoin(spell.s.join('')) : startSolo(); else if (k === 'R5') spell.on ? (spell.on = false) : startHost(); else if (k === 'L5') { spell.on = true; problem(''); } cards = ''; return; } if (state === 'lobby') { if (k === 'R4' && net?.host) hostRound(); return; } if (state === 'over') { if (k === 'R4') again(); return; }
    if (mode === 'human') { if (k === 'R3') view.crouch = !view.crouch; else if (k === 'R4') { if (view.crouch) view.crouch = false; else jumping = true; } else if (k === 'L4') TAPS.torch(); else if (k === 'R5') self.next(); else if (k === 'L5') self.next(-1); else if (k === 'R1' || k === 'L0') { vrTake = pressed = true; } else if (k === 'R0') { if (['grenade', 'flare'].includes(self.item)) arm.ready = true; else useIt(); } }
    else if (mode === 'tripod') { if (k === 'R5' || k === 'L5') vrTake = true; else if (k === 'R1') doProbe(); else if (k === 'L1') TAPS.harvest(); else if (k === 'R4' || k === 'L4') view.crouch = !view.crouch; }
    else if (mode === 'probe') { if (k === 'R0') doProbe(); else if (k === 'L0') doGrab(); else if (k === 'R4' || k === 'L4') TAPS.torch(); }
  },
});
// Seated: you see from standing height, and lowering your head does not crouch you. The right stick's click does.
function setSeated(v) { view.seated = $('seated').checked = v; store.set('seated', v ? '1' : '0'); vr.recentre(); cards = ''; hud.say(v ? 'Seated. Click the right stick to crouch' : 'Standing. Duck, or click the right stick, to crouch', 4); }
$('seated').checked = view.seated; $('seated').addEventListener('change', () => { view.seated = $('seated').checked; store.set('seated', view.seated ? '1' : '0'); });
let stickHeld = 0, low = 0;
const arm = { ready: false, vel: V(0, 0, 0), last: null, cool: 0 };

// Mouse: on foot it is captured and turns your head. Elsewhere, drag to look.
const touches = new Map(); let pinch = 0; const zoom = k => { view.dist = clamp(view.dist * k, 28, 190); };
const turn = (dx, dy) => { if (mode !== 'tripod') { view.yaw -= dx; view.look = clamp(view.look + dy, -1.4, 1.4); } else { view.yaw -= dx * 1.25; view.pitch = clamp(view.pitch + dy, -.2, 1.25); } };
addEventListener('mousemove', e => { if (document.pointerLockElement === canvas) turn(e.movementX * .0023, e.movementY * .0023); });
addEventListener('pointermove', e => { if (e.pointerType === 'mouse') cursor.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2); });
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {
  if (!playing()) return; if (e.pointerType === 'mouse' && (mode === 'human' || mode === 'probe')) { if (document.pointerLockElement === canvas) { if (e.button === 0) mode === 'human' ? useIt() : doGrab(); } else canvas.requestPointerLock?.()?.catch?.(() => {}); if (document.pointerLockElement === canvas) return; }
  if (e.button === 2) { firing = true; return; } try { canvas.setPointerCapture(e.pointerId); } catch { /* already gone */ } touches.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0;
});
canvas.addEventListener('pointermove', e => { const t = touches.get(e.pointerId); if (!t || document.pointerLockElement) return; const dx = e.clientX - t[0], dy = e.clientY - t[1]; touches.set(e.pointerId, [e.clientX, e.clientY]); if (touches.size > 1) { const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom(pinch / d); pinch = d; return; } turn(dx * .0042, dy * .0042); });
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => { touches.delete(e.pointerId); pinch = 0; if (n !== 'pointerup' || e.button === 2) firing = false; });
canvas.addEventListener('wheel', e => { e.preventDefault(); if (mode === 'human') self.next(e.deltaY > 0 ? 1 : -1); else zoom(Math.exp(clamp(e.deltaY, -120, 120) * .0012)); }, { passive: false });
const pad = $('stick'), knob = pad.firstElementChild, drive = e => { const r = pad.getBoundingClientRect(), k = r.width / 2; let x = (e.clientX - r.left) / k - 1, y = (e.clientY - r.top) / k - 1; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } stick.set(x, -y); knob.style.transform = `translate(${x * k * .6}px, ${y * k * .6}px)`; };
pad.addEventListener('pointerdown', e => { pad.setPointerCapture(e.pointerId); drive(e); }); pad.addEventListener('pointermove', e => { if (pad.hasPointerCapture(e.pointerId)) drive(e); }); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(n, () => { stick.set(0, 0); knob.style.transform = ''; });

// ---------- simulation ----------
const move = V(0, 0, 0), still = V(0, 0, 0), headAt = V(0, 40, 0), lookDir = V(0, 0, 1), handAt = V(0, 0, 0), focus = V(0, 0, 0), eye = V(0, 0, 0); let shake = 0, camY = 40, stepAt = 0;
function step(dt) {
  clock += dt; if (playing()) time = rules ? rules.time : time + dt; else if (rules && state === 'menu') time = DAY * .28; const S = !quiet();
  if (on('KeyQ')) view.yaw += 1.6 * dt; if (on('ArrowLeft') && mode === 'human') view.yaw += 1.8 * dt; if (on('ArrowRight') && mode === 'human') view.yaw -= 1.8 * dt;
  const f = on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown') + stick.y + vr.move.y, s = on('KeyD') - on('KeyA') + (mode === 'human' ? 0 : on('ArrowRight') - on('ArrowLeft')) + stick.x + vr.move.x, h = vr.active ? vr.heading : view.yaw, sn = Math.sin(h), cs = Math.cos(h); move.set(sn * f - cs * s, 0, cs * f + sn * s); if (move.length() > 1) move.normalize(); if (!playing()) move.set(0, 0, 0);
  // Holding the right stick in for a second swaps between seated and standing
  if (stickHeld && performance.now() - stickHeld > 1000) { stickHeld = 0; if (mode === 'human' && playing()) view.crouch = !view.crouch; setSeated(!view.seated); vr.buzz(.6, 120, 'right'); }
  if (vr.run && mode === 'human') view.crouch = false; // running stands you up
  const run = view.run || vr.run || on('ShiftLeft', 'ShiftRight') === 1;
  if (rules && state !== 'lobby') { rules.update(dt); alerts = {}; for (const b of rules.brains.values()) for (const [id, a] of b.alert) if (id < SEATS && a > (alerts[id] ?? 0)) alerts[id] = Net.round(a); }
  // You, on foot
  if (playing() && me.used) {
    const moving = move.lengthSq() > .1, running = run && moving && !self.puffed && me.state === 'walk' && !(view.crouch || on('KeyC')); const free = me.state === 'walk' && !me.gone;
    me.want = { move: free ? move.clone() : still, run: running, jump: jumping && self.stam > 8, crouch: view.crouch || on('KeyC') === 1, face: vr.active ? vr.heading : view.yaw, slow: self.puffed ? .8 : 1 }; if (jumping && free) self.stam -= 7; jumping = false; self.update(dt, me, running); me.item = self.item; me.torch = self.torch; me.nod = clamp(vr.active ? vr.pitch : view.look, -.9, .9);
    if (free && !me.air && me.stride - stepAt > Math.PI) { stepAt = me.stride; sound.walk(me.pos, running); if (running) ask({ a: 'noise' }); }
    self.interact(dt, on('KeyE') === 1 || vrTake, pressed, me, loot, headAt, lookDir, others(), machines.find(m => m.open && Math.hypot(m.loco.hub.x - me.pos.x, m.loco.hub.z - me.pos.z) < 15)); if (me.gone) self.job = null;
  } else self.job = null; pressed = false;
  // Tripods
  const own = myMachine(), feet = [], threats = [];
  for (const m of machines) {
    if (!m.active) continue; const was = m.loco.legs.map(g => g.planted), brain = rules?.brains.get(m.id); let deep = m.sink > 1;
    if (m === own) { m.fire = mode === 'tripod' && !m.busy ? [firing || !!on('KeyG') || vr.fire[0], firing || !!on('KeyG') || vr.fire[1]] : [false, false]; const p = m.probe; if (p.state !== 'docked') flyProbe(dt, m, p); m.update(dt, true, mode === 'tripod' ? move : still, run, view.crouch); }
    else if (brain) m.update(dt, true, brain.move, false, brain.crouch); else m.update(dt, !!rules && m.dead > 0, still, false, false);
    if (m.tame && m.driver !== null) crowd.byId.get(m.driver)?.pos.copy(m.loco.hub);
    m.loco.legs.forEach((g, i) => { if (g.planted && !was[i] && !deep && !m.dead) { if (S) sound.step(g.foot); debris.kick(g.foot, 6, 7); const d = g.foot.distanceTo(headAt); if (d < 70 && mode === 'human') { shake = Math.max(shake, .7 * (1 - d / 70)); if (d < 40) vr.buzz(.3 * (1 - d / 40), 80); } smoke.puff(g.foot, 4, { wide: 2.4, tall: .3, speed: 4, size: 2.6, life: 1.8, rise: .5, shade: .45, dense: .5 }); } });
    if (!m.dead && !deep) { feet.push(...m.loco.legs.map(g => g.foot)); if (m.probe.active) threats.push(m.probe.pos); if (m.fire[0]) threats.push(m.heat.rays[0].hit); }
  }
  crowd.update(dt, feet, [...feet, ...threats], playing() && me.used ? me : null);
  // Things in the air
  for (let i = thrown.length - 1; i >= 0; i--) { const t = thrown[i]; t.age += dt; if (!rules || t.kind === 'flare') t.left -= dt; if (t.left <= 0 || t.done) { scene.remove(t.mesh); thrown.splice(i, 1); continue; } if (t.kind === 'rocket') { t.pos.addScaledVector(t.vel, dt); smoke.puff(t.pos, 1, { wide: .3, speed: .5, size: 1.3, life: 1.8, rise: .3, shade: .65, dense: .5 }); fx.spray(t.pos, 1, { wide: .1, speed: 2, size: .12, life: .3, hot: true }); continue; } t.vel.y -= 13 * dt; t.pos.addScaledVector(t.vel, dt); if (town.push(t.pos, .09, t.pos.y - .05, t.pos.y + .05)) { t.vel.x *= -.3; t.vel.z *= -.3; } const g = town.floorAt(t.pos.x, t.pos.z, t.pos.y) + .05; if (t.pos.y < g) { t.pos.y = g; t.vel.y = t.vel.y < -1.5 ? -t.vel.y * .34 : 0; t.vel.x *= .55; t.vel.z *= .55; } if (t.kind === 'flare' && Math.random() < dt * 40) fx.spray(t.pos, 1, { wide: .1, speed: 2.4, size: .09, life: .7, tint: 0xff3a20 }); }
  // Fires near you
  for (const o of town.houses) if (o.fire > 0) { o.fire -= dt; if (Math.random() < dt * 9 && Math.hypot(o.x - headAt.x, o.z - headAt.z) < 120) { const p = V(o.x + (Math.random() - .5) * o.w, .8, o.z + (Math.random() - .5) * o.d); fx.spray(p, 2, { wide: 1, speed: 2.4, size: .35, life: 1, hot: true, float: .8 }); if (Math.random() < .5) smoke.puff(p, 1, { wide: 2, size: 4.5, life: 7, rise: 2.8, shade: .07, dense: .6 }); } }
  fx.update(dt, [false, false], false); smoke.update(dt); supply.update(dt, p => { smoke.puff(p, 10, { wide: 3, speed: 4, size: 2.4, life: 2, rise: .5, shade: .45, dense: .6 }); thud(p, .3); });
  debris.update(dt, (b, v) => { const size = Math.max(b.h.x, b.h.y, b.h.z); if (v > 5 && size > .6) thud(b.pos, .22); rules?.rubble(b.pos, v, size); }); town.update(dt, p => { smoke.puff(p, 6, { wide: 4, tall: .5, speed: 3, size: 2.6, life: 1.8, rise: .5, shade: .4, dense: .5 }); thud(p, .4); }); smoke.light.value = clamp(scene.environmentIntensity, .12, 1.1); talk(dt);
}
function flyProbe(dt, m, p) {
  if (mode !== 'probe') { if (p.state === 'flying') p.goBack(); } const lift = clamp(on('Space') - on('KeyC') + vr.lift, -1, 1); if (p.grabbing && !p.held && (p.tryFor -= dt) < 0) p.grabbing = false;
  p.target = p.state === 'flying' && !p.held ? crowd.find(p.pos, p.dir, 9) : null; if (p.grabbing && !p.held && p.target && p.reach > .8 && !(p.asked > clock)) { p.asked = clock + .5; ask({ a: 'grab', b: p.target.id }); }
  if (p.fly(dt, move, lift, m.loco)) { ask({ a: 'dock' }); p.setLights(false); if (mode === 'probe') setMode('tripod'); vr.buzz(.8, 160); }
}
function aim() {
  const m = myMachine(); if (!m) return; if (mode === 'probe') { m.lookAt(m.probe.pos); return; } if (vr.active) m.heat.setAim(vr.aimFrom, vr.aimDir, m.loco); else { caster.setFromCamera(cursor, camera); m.heat.setAim(caster.ray.origin, caster.ray.direction, m.loco); } m.head = [m.heat.yaw, m.heat.down];
}

// ---------- camera ----------
function placeCamera(dt) {
  shake = damp(shake, 0, 4.5, dt); const sh = calm.matches || vr.active ? 0 : shake, y = view.yaw, own = myMachine() ?? machines[0];
  if (mode === 'tripod') {
    const l = own.loco; camY = damp(camY, l.pos.y - own.sink, vr.active ? 1.2 : 3, dt); focus.set(l.pos.x, camY - lerp(18, 6, l.crouch), l.pos.z); const d = view.dist * lerp(1, .82, l.crouch), tilt = (vr.active ? .55 : view.pitch) + .1 * l.crouch, c = Math.cos(tilt); eye.set(-Math.sin(y) * c, Math.sin(tilt), -Math.cos(y) * c).multiplyScalar(d).add(focus); eye.y = Math.max(eye.y, town.heightAt(eye.x, eye.z) + 2.5);
    if (vr.active) vr.place(eye, y); else { camera.position.copy(eye); camera.lookAt(focus); camera.position.y += Math.sin(clock * 38) * l.impact * .16 * (calm.matches ? 0 : 1); } headAt.copy(eye); camera.getWorldDirection(lookDir); focus.y -= 8; return;
  }
  if (mode === 'watch') {
    // Follow someone who is still alive, or circle the nearest tripod
    if (!watching || watching.gone) watching = crowd.players.find(b => !b.gone && b !== me) ?? null; const m = machines.find(o => o.active && !o.dead) ?? machines.find(o => o.active), menu = state === 'menu' || state === 'lobby';
    if (watching && playing()) { focus.copy(watching.pos); if (watching.caged || watching.held) { eye.set(-Math.sin(y) * 13, 4, -Math.cos(y) * 13).add(focus); } else eye.set(-Math.sin(y) * 4.2, 1.6, -Math.cos(y) * 4.2).add(focus); }
    else if (menu) { const a = clock * .03; focus.set(4, 21, 8); eye.set(focus.x + Math.sin(a + 2.6) * 78, 9, focus.z + Math.cos(a + 2.6) * 78); }
    else { focus.set(m?.loco.pos.x ?? 0, 24, m?.loco.pos.z ?? 0); eye.set(focus.x - Math.sin(y) * 80, 34, focus.z - Math.cos(y) * 80); }
    eye.y = Math.max(eye.y, town.heightAt(eye.x, eye.z) + 1.2); if (vr.active) vr.place(eye, Math.atan2(focus.x - eye.x, focus.z - eye.z)); else { camera.position.copy(eye); camera.lookAt(focus); if (menu && innerWidth > 900) camera.rotateY(.24); }
  } else {
    const probe = mode === 'probe', b = me, p = probe ? own.probe.pos : b.pos, k = view.look; lookDir.set(Math.sin(y) * Math.cos(k), -Math.sin(k), Math.cos(y) * Math.cos(k));
    if (probe) { if (vr.active) vr.place(p, y); else { camera.position.copy(p); camera.lookAt(headAt.copy(p).add(lookDir)); } }
    else {
      const up = b.state === 'ko' || b.state === 'down' ? .1 : b.caged ? .3 : .78 - b.crouch * .42, free = b.state === 'walk'; eye.set(p.x, p.y + up, p.z);
      if (vr.active) { vr.absorb(handAt, !view.seated); if (free) { b.pos.x += clamp(handAt.x, -.3, .3); b.pos.z += clamp(handAt.z, -.3, .3); town.push(b.pos, .3, b.pos.y - .45, b.pos.y + .5); } const down = b.crouch * .42; low = free && !view.seated && handAt.y > .25 ? low + dt : low < 0 ? low : 0; if (low > 8) { low = -1e9; hud.say('Sitting down? Hold the right stick in for a second to play seated', 7); }
        b.sink = free && !view.seated ? clamp(handAt.y, 0, Math.max(0, .75 - down)) : 0; if (free) eye.y += down - Math.min(down, Math.max(0, 1.2 - handAt.y)); /* ducking and the button together stay above the floor */ vr.place(eye.addScaledVector(V(Math.sin(b.dir), 0, Math.cos(b.dir)), free ? .1 : 0), y); }
      else {
        b.sink = 0; eye.x += Math.sin(y) * .1; eye.z += Math.cos(y) * .1; const bob = free && !b.air ? Math.min(1, b.speed / 6) * .035 : 0; eye.y += Math.abs(Math.cos(b.stride)) * bob; camera.position.copy(eye);
        if (!view.first || b.held) { camera.position.y += .15; const far = b.held || b.caged ? 7 : 3, q = V(-Math.cos(y) * .5, 0, Math.sin(y) * .5); if (far === 3) camera.position.add(q); for (let d = 0; d < far; d += .15) { headAt.copy(camera.position).addScaledVector(lookDir, -.15); if (far === 3 && town.solidAt(headAt, .18)) break; camera.position.copy(headAt); } }
        camera.lookAt(headAt.copy(camera.position).add(lookDir));
      }
    }
    focus.copy(p);
  }
  if (sh > .01) { camera.position.y += Math.sin(clock * 41) * sh * .07; camera.rotateZ(Math.sin(clock * 33) * sh * .008); }
  camera.updateMatrixWorld(true); camera.getWorldDirection(lookDir); camera.getWorldPosition(headAt);
}
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function resize() { if (renderer.xr.isPresenting) return; renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.fov = mode === 'tripod' ? (camera.aspect < 1 ? 68 : 50) : mode === 'watch' ? 50 : camera.aspect < 1 ? 78 : 68; camera.near = mode === 'tripod' ? .5 : .08; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); addEventListener('pagehide', () => net?.close());

// ---------- drawing ----------
let glare = 1; const X90 = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), -Math.PI / 2);
function draw(dt) {
  const own = myMachine(), first = mode === 'human' && me.used && (vr.active || (view.first && !me.held)), night = clamp((1.2 - scene.environmentIntensity) / 1, 0, 1), near = machines.filter(m => m.active && !m.dead).sort((a, b) => a.loco.hub.distanceToSquared(headAt) - b.loco.hub.distanceToSquared(headAt));
  for (const m of machines) m.pose(dt, headAt, m === own && mode === 'tripod', m === own); placeCamera(dt);
  for (const m of machines) m.poseProbe(dt, headAt, lookDir, camera, m === own && mode === 'probe'); if (mode === 'probe' && own) { own.probe.dir.copy(lookDir); }
  // Searchlights
  lamps.forEach((l, i) => { const m = near[i]; l.intensity = 0; if (!m || m.sink > 20) return; m.tripod.head.localToWorld(l.position.set(0, 5.75, 8.2)); m.tripod.head.localToWorld(l.target.position.set(0, -22, 62)); l.target.updateMatrixWorld(); l.intensity = LAMP * (mode === 'tripod' ? 1 : .32 + .3 * night) / vr.lightScale ** l.decay; });
  for (const m of machines) m.glow.material.uniforms.a.value = .03 + .13 * night;
  const p = mode === 'probe' && own ? own.probe : null, lit = p ? p.lights : mode === 'human' && self.torch && !me.gone; torch.intensity = lit ? (p ? 330 : 120) / vr.lightScale ** torch.decay : 0; torch.color.set(p ? 0xd9ecff : 0xfff0cc);
  if (lit) { if (vr.active && !p && vr.hand('left', handAt)) { torch.position.copy(handAt); torch.target.position.copy(handAt).add(V(0, 0, -1).applyQuaternion(vr.hands.left.getWorldQuaternion(new THREE.Quaternion())).multiplyScalar(10)); } else { torch.position.copy(headAt).addScaledVector(lookDir, .75); torch.position.y -= .1; torch.target.position.copy(headAt).addScaledVector(lookDir, 10); } torch.target.updateMatrixWorld();
    // Dim it when a wall is close, as an eye would
    let d = .4; handAt.copy(torch.target.position).sub(torch.position).normalize(); while (d < 6 && !town.solidAt(focus.copy(torch.position).addScaledVector(handAt, d), .05)) d += .4; glare = damp(glare, Math.min(1, (d / 6) ** 1.4 + .03), 8, dt); torch.intensity *= glare; focus.copy(p ? p.pos : me.pos); }
  for (const t of thrown) { t.mesh.position.copy(t.pos); if (t.kind !== 'rocket') t.mesh.rotation.set(t.age * 7 * Math.min(1, t.vel.length()), 0, t.age * 4 * Math.min(1, t.vel.length())); }
  // Your own arms in first person: they follow the controllers, or hold things in view
  me.man.showHead(!first); me.grip = null; me.hands = null; const seen = vr.active && mode === 'human' && me.used && me.state === 'walk';
  if (seen) { const q = ['left', 'right'].map(s => vr.hand(s, handAt) ? handAt.clone().sub(me.pos).toArray() : null); if (q[0] && q[1]) me.hands = q; }
  crowd.draw(dt, headAt, playing() && me.used ? me : null, first);
  if (first && me.state === 'walk') {
    if (vr.active) { for (const s of ['left', 'right']) if (vr.hand(s, handAt)) me.man.reachFor(s, handAt); if (vr.hands.right) me.grip = vr.hands.right.getWorldQuaternion(new THREE.Quaternion()).multiply(X90); }
    else { const side = V(-Math.cos(view.yaw), 0, Math.sin(view.yaw)), up = V().crossVectors(side, lookDir), sw = me.swing > 0 ? Math.sin((1 - me.swing / .35) * Math.PI) : 0; if (me.swing > 0) me.swing -= dt; const at = (r, f, u) => headAt.clone().addScaledVector(side, r).addScaledVector(lookDir, f).addScaledVector(up, u); if (me.item) { me.man.reachFor('right', at(.24 - sw * .18, .5 + sw * .06, -.3 + sw * .16)); me.grip = camera.quaternion.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-.25 - sw * 1.5, Math.PI, .15))); } if (self.torch) me.man.reachFor('left', at(-.24, .4, -.26)); }
    if (me.item) { const r = me.man.bone.rightHand.getWorldPosition(me.prop.position); r.addScaledVector(lookDir, .05); if (me.prop.geometry !== shape(me.item)) me.prop.geometry = shape(me.item); me.prop.visible = true; me.prop.scale.setScalar(vr.active ? 1 : me.item === 'rocket' ? .5 : .8); if (me.grip) me.prop.quaternion.copy(me.grip); }
  }
  if (vr.active) swingArm(dt);
  sky.update(dt, state === 'menu' || state === 'lobby' ? .6 : time / DAY % 1, focus, headAt, () => sound.thunder()); const lf = vr.lightScale; if (vr.active) { scene.fog.near = sky.near / lf; scene.fog.far = sky.far / lf; } else { scene.fog.near = sky.near * (mode === 'tripod' ? 2 : 1); scene.fog.far = sky.far * (mode === 'tripod' ? 1.6 : 1); }
  noises(); words(dt); renderer.render(scene, camera);
}
// A real throw or swing with the right controller
function swingArm(dt) { if (!vr.hand('right', handAt)) { arm.last = null; return; } const p = handAt.clone().sub(me.pos); if (arm.last && dt > .001) arm.vel.lerp(p.clone().sub(arm.last).divideScalar(dt), .45); arm.last = p; arm.cool -= dt; if (self.item === 'axe' && mode === 'human' && arm.vel.length() > 2.6 && arm.cool <= 0) { arm.cool = .55; useIt(); } }
function noises() {
  if (!sound.on) return; Object.assign(sound.ear, { x: headAt.x, y: headAt.y, z: headAt.z, yaw: Math.atan2(lookDir.x, lookDir.z) }); const live = state === 'play', best = f => machines.filter(f).sort((a, b) => a.loco.hub.distanceToSquared(headAt) - b.loco.hub.distanceToSquared(headAt))[0], r = live && best(m => m.active && (m.fire[0] || m.fire[1]) && !m.busy), p = live && best(m => m.active && m.probe.active), h = live && best(m => m.active && !m.dead && m.sink < 5);
  sound.level('wind', state === 'over' ? .02 : .05); sound.level('ray', r ? .16 : 0, r && r.heat.rays[0].hit, 40); sound.level('hiss', r ? .3 : 0, r && r.heat.rays[0].hit, 16); sound.level('probe', p ? .3 : 0, p && p.probe.pos, 5); sound.level('hum', h ? .3 : 0, h && h.loco.hub, 45);
}
function clockText() { const t = time / DAY, d = Math.min(set.days, Math.floor(t) + 1), h = (6 + (t % 1) * 24) % 24, mm = Math.floor(h % 1 * 6) * 10; return `Day ${d} of ${set.days}, ${String(Math.floor(h)).padStart(2, '0')}:${String(mm).padStart(2, '0')}${t % 1 > DUSK && t % 1 < .97 ? ', night' : ''}`; }
const STATE = { pilot: 'Driving a tripod', ko: 'Needs help', held: 'Caught', caged: 'In the cage', gone: 'Dead' };
function words(dt) {
  const own = myMachine(), at = clockText(), mates = playing() ? others().map(b => ({ name: b.name, text: STATE[b.gone ? 'gone' : b.state] ?? `${b.hp ?? 100}%` })) : []; let title = '';
  if (state === 'menu') title = working ? notice : `${vr.active && notice ? notice + ' ' : ''}${spell.on ? `Room code: ${spell.s.map((c, i) => i === spell.i ? `[${c}]` : c).join(' ')}. Left stick changes it, A joins` : 'A: play alone. B: host a game. Y: join a friend'}`; else if (state === 'lobby') title = `Room ${room}. ${list.length} here. ${net?.host ? 'Press A to start' : 'Waiting for the host'}. Y: leave`; else if (playing()) { if (me.used && me.state === 'ko' && !me.gone) title = `You are down. A friend can help you up (${Math.ceil(self.koLeft)} s)`; else if (mode === 'watch') title = driver === myId ? 'Your next tripod is on its way' : ended ?? ''; else if (own && mode === 'tripod') title = own.wake > 0 ? 'Getting up...' : `Hull ${Math.ceil(own.hp)}%. Shield ${Math.round(own.guard)}%.${own.tame ? '' : ` Chamber ${own.chamber.count} of 8.`}`; }
  hud.update(dt, { mode, vr: vr.active, title: vr.active || playing() ? title : '', me: mode === 'human' ? self : null, job: self.job, hold: self.hold, alert: mode === 'human' && !me.held && !me.caged ? alerts[myId] ?? 0 : 0, clock: at, mates });
  $('climb').hidden = !own?.tame; document.querySelector('[data-tap=harvest]').hidden = !!own?.tame;
  if (!vr.active) return; const bars = ['hp', 'food', 'water'].map(k => Math.round(self[k] / 5) * 5), key = [mode, state, at, bars, self.item, self.bag[self.sel], own?.chamber.count, own?.tame, view.crouch, view.seated].join(); if (key === cards) return; cards = key;
  vr.setRows(!playing() ? [...(state === 'menu' ? spell.on ? [['A', 'Join the room'], ['Left stick', 'Change the code'], ['B', 'Back']] : [['A', 'Play alone'], ['B', 'Host a game'], ['Y', 'Join a friend']] : [['A', 'Start'], ['Y', 'Leave']]), ['X', view.seated ? 'Seated. Change to standing' : 'Standing. Change to seated']] : mode === 'human' ? [[at.split(',')[0], at.split(', ').slice(1).join(', ')], ['Health', bars[0] + '%'], ['Food', bars[1] + '%'], ['Water', bars[2] + '%'], ['Holding', self.item ? `${ITEMS[self.item].name} x${self.bag[self.item]}` : 'Nothing'], ['Right trigger', self.item ? ITEMS[self.item].use : '-'], ['B or Y', 'Next item'], ['Right grip', 'Take, help up'], ['X', 'Torch'], ['A', 'Jump'], ['Click right stick', view.crouch ? 'Stand up' : 'Crouch'], ['Hold right stick', view.seated ? 'Play standing' : 'Play seated']] : mode === 'tripod' ? [[at.split(',')[0], at.split(', ').slice(1).join(', ')], ['Chamber', `${own?.chamber.count ?? 0} of 8`], ['Triggers', 'Heat rays'], ['Right grip', 'Launch probe'], own?.tame ? ['Hold B or Y', 'Climb out'] : ['Left grip', 'Harvest'], ['A or X', 'Crouch'], ['Hold left stick', 'Run']] : mode === 'probe' ? [['Left trigger', 'Grab / let go'], ['Right trigger', 'Return'], ['A or X', 'Lights'], ['Right stick', 'Turn, up / down']] : [['Watching', watching?.name ?? '']]);
}

// ---------- loop ----------
let last = performance.now();
function advance(now) { const dt = Math.min(.12, (now - last) / 1000); last = now; const n = Math.max(1, Math.ceil(dt * 45)); for (let i = 0; i < n; i++) step(dt / n); return dt; }
demo(); setMode('watch'); resize(); step(1 / 60); draw(1 / 60); $('loading').remove();
renderer.setAnimationLoop(now => { vr.poll(Math.min(.1, (now - last) / 1000), view); spelling(Math.min(.1, (now - last) / 1000)); aim(); draw(advance(now)); });
// Browsers stop drawing pages in the background. The host must keep the world going for the others, so a worker keeps time.
try { const ticker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 50)']))); ticker.onmessage = () => { if (document.hidden && net && !renderer.xr.isPresenting && performance.now() - last > 45) advance(performance.now()); }; } catch { /* not allowed on this page */ }
window.game = { aim, debris, supply, smoke, town, crowd, loot, machines, self, view, sky, vr, renderer, scene, camera, keys, step, draw, apply, emit, ask, fx, thrown, setMode, startSolo, startHost, startJoin, hostRound, get me() { return me; }, get rules() { return rules; }, get mode() { return mode; }, get state() { return state; }, get time() { return time; }, get net() { return net; }, get room() { return room; }, get list() { return list; }, get alerts() { return alerts; } }; // handy in the browser console
