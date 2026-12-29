// The player on foot: health, hunger, thirst, stamina, and what they carry.
import * as THREE from 'three';
import { ITEMS, KINDS } from './items.js';
import { DAY } from './rules.js';
const { clamp } = THREE.MathUtils;

export class Survivor {
  // io: { ask(q), say(text), sound, buzz, mates(): others still standing }
  constructor(io) { this.io = io; this.reset(); }
  reset() { this.hp = 100; this.food = 85; this.water = 80; this.stam = 100; this.bag = Object.fromEntries(KINDS.map(k => [k, 0])); this.bag.water = 1; this.bag.flare = 1; this.sel = 'water'; this.torch = false; this.hold = 0; this.job = null; this.koLeft = 0; this.why = ''; this.puffed = false; this.beat = 0; this.dying = false; this.flash = 0; }
  get item() { return this.bag[this.sel] > 0 ? this.sel : ''; }
  choose(k) { if (this.bag[k] > 0) { this.sel = k; return true; } return false; }
  next(d = 1) { const i = KINDS.indexOf(this.sel); for (let n = 1; n <= KINDS.length; n++) { const k = KINDS[(i + d * n + KINDS.length * n) % KINDS.length]; if (this.bag[k] > 0) { this.sel = k; return; } } }
  gain(k) { this.bag[k] = Math.min(ITEMS[k].max, this.bag[k] + 1); if (!this.item) this.sel = k; this.io.sound.pick(); this.io.say(`${ITEMS[k].name} (${this.bag[k]} of ${ITEMS[k].max})`, 1.6); }
  full(k) { return this.bag[k] >= ITEMS[k].max; }
  spend(k) { this.bag[k]--; if (!this.bag[k]) this.next(); }

  hurt(n, why, body) {
    if (body.gone || this.dying || body.state === 'ko') return; this.hp -= n; this.why = why; this.flash = Math.min(1, this.flash + .25 + n / 60); this.io.sound.hurt(); this.io.buzz(.8, 120);
    if (this.hp > 0) return; this.hp = 0; this.hold = 0; if (this.io.mates() && !body.caged) { body.state = 'ko'; this.koLeft = 45; } else this.die(why);
  }
  die(why) { if (this.dying) return; this.dying = true; this.io.ask({ a: 'die', why }); }

  update(dt, body, running) {
    if (body.gone || this.dying) return; const rate = dt / DAY; this.flash = Math.max(0, this.flash - dt * 1.4);
    if (body.state === 'ko') { this.koLeft -= dt; if (this.koLeft <= 0 || !this.io.mates()) this.die(this.why); return; }
    this.food = Math.max(0, this.food - (running ? 85 : 52) * rate); this.water = Math.max(0, this.water - (running ? 115 : 68) * rate);
    this.stam = clamp(this.stam + (running ? -11 : 13 * (this.water > 0 ? 1 : .5)) * dt, 0, 100); if (this.stam <= 0) this.puffed = true; if (this.stam > 28) this.puffed = false;
    if (!this.food || !this.water) { this.hp -= dt * (this.food || this.water ? .7 : 1.4); if (this.hp <= 0) { this.hp = 1; this.hurt(5, this.water ? 'hunger' : 'thirst', body); } } else if (this.food > 35 && this.water > 35) this.hp = Math.min(100, this.hp + dt * .55);
    if (this.hp < 32 && (this.beat -= dt) <= 0) { this.beat = .95; this.io.sound.beat(); }
  }

  // Use what is in the hand. aim: { from, dir, vel } for throwing. Returns true if something happened.
  use(body, aim) {
    const k = this.item; if (!k || body.gone || body.held || !['walk', 'caged'].includes(body.state)) return false; const S = this.io.sound;
    if (k === 'food') { if (this.food > 92) return this.no('You are not hungry'); this.food = Math.min(100, this.food + 42); }
    else if (k === 'water') { if (this.water > 92) return this.no('You are not thirsty'); this.water = Math.min(100, this.water + 46); }
    else if (k === 'med') { if (this.hp > 96) return this.no('You are not hurt'); this.hp = Math.min(100, this.hp + 65); }
    else if (k === 'axe') { if (body.swing > 0 || body.caged) return false; body.swing = .35; S.swing(); this.io.ask({ a: 'hit' }); return true; }
    else { if (body.caged && k !== 'grenade') return this.no('Not in here'); const v = k === 'rocket' ? aim.dir.clone().multiplyScalar(75) : aim.vel ?? aim.dir.clone().multiplyScalar(15).add(new THREE.Vector3(0, 3.4, 0)); body.swing = .35; S.swing(); this.io.ask({ a: 'throw', kind: k, p: aim.from.toArray(), v: v.toArray() }); this.spend(k); return true; }
    S.use(k); this.spend(k); return true;
  }
  no(t) { this.io.say(t, 1.6); return false; }

  // Taking things, helping someone up, or forcing the cage open. on: the button is held. Sets this.job to what can be done here.
  interact(dt, on, pressed, body, loot, from, dir, others, wreck) {
    let job = null; if (!body.gone && !this.dying) {
      if (body.caged) job = { text: this.bag.grenade ? 'Use a grenade to destroy the tripod, or hold to force the cage open' : 'Hold to force the cage open', time: 11, q: { a: 'pry' } };
      else if (body.state === 'pilot') job = { text: 'Hold to climb out', time: 2, q: { a: 'leave' } };
      else if (body.state === 'walk') {
        const mate = others.find(o => o.state === 'ko' && o.pos.distanceTo(body.pos) < 2.6); if (mate) job = { text: `Hold to help ${mate.name} up`, time: 3, q: { a: 'revive', b: mate.id } };
        else if (wreck) job = { text: 'Hold to climb in and take over the tripod', time: 4, q: { a: 'board', m: wreck.id } };
        else { const i = loot.near(from, dir); if (i) job = this.full(i.kind) ? { text: `${ITEMS[i.kind].name}: you cannot carry more`, item: i } : { text: `Take ${ITEMS[i.kind].name.toLowerCase()}`, q: { a: 'pick', i: i.id }, item: i }; }
      }
    }
    const same = job && this.job && job.text === this.job.text; this.job = job; if (!same) this.hold = 0; if (!job?.q) { this.hold = 0; return; }
    if (!job.time) { if (pressed) this.io.ask(job.q); return; }
    this.hold = on ? this.hold + dt / job.time : Math.max(0, this.hold - dt * .6); if (this.hold >= 1) { this.hold = 0; this.io.ask(job.q); }
  }
}
