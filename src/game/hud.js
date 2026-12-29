// What the player reads: a page overlay on screens, and a floating panel plus wrist card in VR.
import * as THREE from 'three';
import { ITEMS, KINDS } from './items.js';
const $ = id => document.getElementById(id);

export class Hud {
  constructor(camera) {
    this.msg = ''; this.left = 0; this.key = '';
    $('slots').append(...KINDS.map((k, i) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.k = k; const n = document.createElement('kbd'), t = document.createElement('span'), c = document.createElement('b'); n.textContent = i + 1; t.textContent = ITEMS[k].name; b.append(n, t, c); return b; }));
    const c = document.createElement('canvas'); c.width = 1024; c.height = 320; this.g = c.getContext('2d'); this.t = new THREE.CanvasTexture(c); this.t.colorSpace = THREE.SRGBColorSpace;
    this.panel = new THREE.Mesh(new THREE.PlaneGeometry(.8, .25), new THREE.MeshBasicMaterial({ map: this.t, transparent: true, fog: false, toneMapped: false, depthTest: false, depthWrite: false })); this.panel.renderOrder = 1001; this.panel.position.set(0, -.3, -1.15); this.panel.visible = false; camera.add(this.panel);
    // Red edges when hurt, for VR where the page is not visible
    this.veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: { a: { value: 0 } }, vertexShader: 'varying vec2 u; void main(){ u = position.xy; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'uniform float a; varying vec2 u; void main(){ gl_FragColor = vec4(.55, .02, .01, a * smoothstep(.35, 1.3, length(u))); }' })); this.veil.frustumCulled = false; this.veil.renderOrder = 1002; this.veil.visible = false; camera.add(this.veil);
  }
  say(text, time = 4) { this.msg = text; this.left = time; }
  // s: { mode, vr, title, me, job, alert, clock, mates, machine, code }
  update(dt, s) {
    this.left -= dt; const text = this.left > 0 ? this.msg : '', prompt = s.job ? (s.job.q && !s.vr ? 'E  ' : '') + s.job.text : ''; const put = (id, t) => { const e = $(id); if (e.textContent !== t) e.textContent = t; };
    put('message', text || s.title || ''); put('prompt', prompt); put('clock', s.clock); $('hold').style.transform = `scaleX(${s.hold ?? 0})`; $('hold').parentNode.style.visibility = s.hold > 0 ? 'visible' : 'hidden';
    if (s.me) for (const k of ['hp', 'food', 'water', 'stam']) { const e = $('bar-' + k), v = Math.round(s.me[k]); if (e.dataset.v !== String(v)) { e.dataset.v = v; e.style.transform = `scaleX(${v / 100})`; e.parentNode.classList.toggle('low', v < 25); e.parentNode.setAttribute('aria-valuenow', v); } }
    if (s.me) for (const b of $('slots').children) { const n = s.me.bag[b.dataset.k], on = n > 0 && s.me.sel === b.dataset.k; if (b.dataset.n !== `${n}${on}`) { b.dataset.n = `${n}${on}`; b.lastChild.textContent = n || ''; b.disabled = !n; b.setAttribute('aria-pressed', on); } }
    const eye = $('eye'), al = Math.min(1, s.alert ?? 0); eye.style.opacity = al > .04 ? 1 : 0; eye.firstElementChild.style.transform = `scaleX(${al})`; eye.classList.toggle('seen', al >= 1); put('eyetext', al >= 1 ? 'Spotted' : 'A tripod is noticing you');
    $('hurt').style.opacity = s.me ? Math.max(s.me.flash, s.me.hp < 32 ? .35 : 0) : 0;
    const list = s.mates.map(m => `${m.name}\n${m.text}`).join('\n'); if (this.list !== list) { this.list = list; $('mates').replaceChildren(...s.mates.map(m => { const li = document.createElement('li'), a = document.createElement('span'), b = document.createElement('small'); a.textContent = m.name; b.textContent = m.text; li.append(a, b); return li; })); }
    this.panel.visible = false; this.veil.visible = s.vr && !!s.me && s.me.flash > .02; this.veil.material.uniforms.a.value = s.me?.flash ?? 0; if (!s.vr) return;
    const main = text || s.title || '', bar = s.me && s.mode === 'human' ? [s.me.hp, s.me.stam].map(v => Math.round(v / 4)) : null, key = [main, prompt, al >= 1 ? 2 : Math.ceil(al * 8), Math.round((s.hold ?? 0) * 20), bar].join('|'); this.panel.visible = !!(main || prompt || al > .04 || (bar && (bar[0] < 25 || bar[1] < 24))); if (key === this.key) return; this.key = key;
    const g = this.g; g.clearRect(0, 0, 1024, 320); g.textAlign = 'center'; g.lineWidth = 8; g.strokeStyle = '#000c'; g.lineJoin = 'round'; const line = (t, y, size, col) => { g.font = `600 ${size}px system-ui, sans-serif`; const w = t.split(' '), rows = ['']; for (const x of w) { const n = (rows.at(-1) + ' ' + x).trim(); if (g.measureText(n).width > 980) rows.push(x); else rows[rows.length - 1] = n; } rows.forEach((r, i) => { g.strokeText(r, 512, y + i * size * 1.15); g.fillStyle = col; g.fillText(r, 512, y + i * size * 1.15); }); };
    if (al > .04) { line(al >= 1 ? 'SPOTTED' : 'Being noticed', 44, 34, al >= 1 ? '#ff7a5c' : '#ffd98a'); g.fillStyle = '#0009'; g.fillRect(362, 58, 300, 10); g.fillStyle = al >= 1 ? '#ff5a3c' : '#ffd98a'; g.fillRect(362, 58, 300 * al, 10); }
    if (main) line(main, 118, 42, '#fff'); if (prompt) line(prompt, 216, 32, '#cfe3ff'); if (s.hold > 0) { g.fillStyle = '#0009'; g.fillRect(312, 262, 400, 14); g.fillStyle = '#fff'; g.fillRect(312, 262, 400 * s.hold, 14); }
    if (bar) { [['#d8473a', s.me.hp], ['#e8e4da', s.me.stam]].forEach(([c, v], i) => { g.fillStyle = '#0008'; g.fillRect(362, 288 + i * 15, 300, 9); g.fillStyle = c; g.fillRect(362, 288 + i * 15, 3 * v, 9); }); }
    this.t.needsUpdate = true;
  }
}
