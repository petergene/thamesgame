// HUD, panels, chart, minimap, logbook and labels.
import * as THREE from 'three';
import { VERSION, UPDATES } from './updates.js';
import { fmtTime, ftin, tideAt, FT } from './sim.js';
import { engToSector } from './particulars.js';
import { DOCK_LEVEL, QUAY } from './world.js';

const $ = id => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const ORDERS = ['FULL ASTERN', 'HALF ASTERN', 'SLOW ASTERN', 'STOP', 'SLOW AHEAD', 'HALF AHEAD', 'FULL AHEAD'];

export class UI {
  constructor(W, audio) {
    this.W = W; this.audio = audio; this.panelLock = null; this.toastQ = []; this.labels = [];
    this.visited = {}; this.firstVisit = {};
    this.buildTelegraph(); this.buildCompass();
    for (const el of document.querySelectorAll('[data-close]')) el.onclick = () => this.closeOverlays();
    const iv = $('introVer'); if (iv) iv.textContent = VERSION;
    $('panelClose').onclick = () => { this.panelLock = null; this.panelMode = null; $('panel').style.display = 'none'; };
    this.chartBounds = { x0: -6700, x1: 7700, z0: -1950, z1: 2600 };
  }
  sim(s) { this.S = s; }
  closeOverlays() {
    for (const id of ['chart', 'log', 'help', 'updates']) $(id).style.display = 'none';
    this.overlayOpen = false;
    this.overlay = null;
    const intro = $('intro');
    if (intro && intro.style.display === 'none') {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      const gl = $('gl');
      if (gl) gl.focus();
    }
  }
  open(id) { this.closeOverlays(); $(id).style.display = 'flex'; this.overlayOpen = true; this.overlay = id; if (id === 'log') this.renderLog(); if (id === 'chart') this.drawChart(); if (id === 'updates') this.renderUpdates(); }
  // the chart is a live view: the clock, tide and vessel keep going while it is open; the logbook, help and updates pause
  get pausing() { return this.overlayOpen && this.overlay !== 'chart'; }
  get chartOpen() { return this.overlay === 'chart'; }

  // ------------------------------------------------ intro vessel cards
  vesselCards(onPick) {
    const box = $('vessels'); box.innerHTML = '';
    for (const [k, V] of Object.entries(this.W.vessels)) {
      const d = document.createElement('div'); d.className = 'vcard' + (k === 'coaster' ? ' sel' : ''); d.dataset.k = k;
      const [kind, name] = V.name.split(/\s{2,}/);
      d.innerHTML = `${this.silhouette(k)}<div class="cap">${kind}</div><h4>${name}</h4><div class="stats">${Math.round(V.L / FT)} FT · BEAM ${Math.round(V.B / FT)} FT · DRAWS ${Math.round(V.T / FT)} FT · ${V.kn} KN</div><p>${V.desc}</p>`;
      d.onclick = () => { for (const c of box.children) c.classList.remove('sel'); d.classList.add('sel'); onPick(k); };
      box.appendChild(d);
    }
  }
  silhouette(k) {
    const ink = '#1e2a36';
    if (k === 'tug') return `<svg viewBox="0 0 200 58"><path d="M40 40 L160 40 L172 33 L36 33 Z" fill="${ink}"/><rect x="78" y="25" width="40" height="9" fill="${ink}"/><rect x="108" y="17" width="14" height="9" fill="${ink}"/><path d="M90 25 l3 -15 h9 l-2 15z" fill="${ink}"/><rect x="128" y="6" width="2" height="28" fill="${ink}"/><path d="M0 44 H200" stroke="#8aa" stroke-width="1"/></svg>`;
    if (k === 'coaster') return `<svg viewBox="0 0 200 58"><path d="M22 42 L176 42 L190 31 L174 31 L174 27 L156 27 L156 31 L40 31 L40 27 L20 27 L14 31 Z" fill="${ink}"/><rect x="30" y="20" width="22" height="8" fill="${ink}"/><path d="M30 20 l3 -13 h8 l-2 13z" fill="${ink}"/><rect x="146" y="4" width="2" height="27" fill="${ink}"/><rect x="92" y="6" width="2" height="25" fill="${ink}"/><path d="M0 46 H200" stroke="#8aa" stroke-width="1"/></svg>`;
    if (k === 'mtb') return `<svg viewBox="0 0 200 58"><path d="M28 42 L168 42 L182 32 L112 34 L28 35 Z" fill="${ink}"/><path d="M88 34 L94 27 L116 27 L122 34 Z" fill="${ink}"/><line x1="94" y1="27" x2="90" y2="11" stroke="${ink}" stroke-width="2"/><line x1="86" y1="16" x2="98" y2="16" stroke="${ink}" stroke-width="1.4"/><line x1="98" y1="27" x2="100" y2="9" stroke="${ink}" stroke-width="1"/><line x1="84" y1="32" x2="132" y2="30" stroke="${ink}" stroke-width="3.2"/><rect x="150" y="30" width="6" height="4" fill="${ink}"/><line x1="154" y1="31" x2="168" y2="27" stroke="${ink}" stroke-width="1.8"/><path d="M30 35 L25 25" stroke="${ink}" stroke-width="1.2"/><path d="M18 25 L26 25 L27 29 L19 29 Z" fill="none" stroke="${ink}" stroke-width="1"/><path d="M0 44 H200" stroke="#8aa" stroke-width="1"/></svg>`;
    return `<svg viewBox="0 0 200 58"><path d="M8 44 L186 44 L196 30 L180 30 L180 26 L166 26 L166 30 L28 30 L28 26 L12 26 L4 30 Z" fill="${ink}"/><rect x="82" y="20" width="44" height="10" fill="${ink}"/><rect x="92" y="13" width="24" height="8" fill="${ink}"/><path d="M96 13 l3 -11 h9 l-2 11z" fill="${ink}"/><rect x="150" y="3" width="2" height="27" fill="${ink}"/><rect x="46" y="5" width="2" height="25" fill="${ink}"/><path d="M0 48 H200" stroke="#8aa" stroke-width="1"/></svg>`;
  }

  // ------------------------------------------------ instruments
  buildTelegraph() {
    const s = $('telegraph'); let h = '';
    h += `<circle cx="56" cy="56" r="52" fill="#efe6d1" stroke="#1e2a36" stroke-width="1.5"/><circle cx="56" cy="56" r="47" fill="none" stroke="#1e2a36" stroke-width=".6"/>`;
    for (let i = 0; i < 7; i++) {
      const a0 = Math.PI * (1 + i / 7), a1 = Math.PI * (1 + (i + 1) / 7);
      const p = (a, r) => `${56 + Math.cos(a) * r},${56 + Math.sin(a) * r}`;
      h += `<path id="tg${i}" d="M${p(a0, 46)} A46 46 0 0 1 ${p(a1, 46)} L${p(a1, 18)} A18 18 0 0 0 ${p(a0, 18)}Z" fill="${i < 3 ? '#e2d4bf' : i === 3 ? '#d9cfba' : '#d8dccc'}" stroke="#1e2a36" stroke-width=".5"/>`;
      const am = (a0 + a1) / 2; const w = ['FULL', 'HALF', 'SLOW', 'STOP', 'SLOW', 'HALF', 'FULL'][i]; const tx = 56 + Math.cos(am) * 32, ty = 56 + Math.sin(am) * 32;
      h += `<text x="${tx}" y="${ty + 2.5}" font-family="Barlow Condensed, Arial Narrow, sans-serif" font-size="${i === 3 ? 8.5 : 7.5}" font-weight="600" text-anchor="middle" fill="#1e2a36" transform="rotate(${am * 180 / Math.PI + 90} ${tx} ${ty})">${w}</text>`;
    }
    h += `<g id="tgOrderPtr"><polygon points="56,10 52,18 60,18" fill="#b08632" stroke="#1e2a36" stroke-width=".9"/><line x1="56" y1="56" x2="56" y2="18" stroke="#9a7428" stroke-width="3" opacity=".65"/></g>`;
    h += `<g id="tgNeedle"><line x1="56" y1="56" x2="56" y2="14" stroke="#8c2f22" stroke-width="2.2"/><circle cx="56" cy="56" r="5" fill="#1e2a36"/></g>`;
    h += `<text x="20" y="66" font-family="Barlow Condensed, Arial Narrow, sans-serif" font-size="7" text-anchor="middle" fill="#6a5040" letter-spacing=".5">ASTERN</text><text x="92" y="66" font-family="Barlow Condensed, Arial Narrow, sans-serif" font-size="7" text-anchor="middle" fill="#3a5a48" letter-spacing=".5">AHEAD</text>`;
    h += `<text id="tgOrder" x="56" y="84" font-family="Barlow Condensed, Arial Narrow, sans-serif" font-size="10.5" font-weight="600" text-anchor="middle" fill="#8c2f22">STOP</text>`;
    s.innerHTML = h;
  }
  buildCompass() {
    const s = $('compass'); let h = `<circle cx="35" cy="35" r="33" fill="#efe6d1" stroke="#1e2a36" stroke-width="1.2"/><g id="rose">`;
    for (let i = 0; i < 32; i++) { const a = i / 32 * Math.PI * 2, r1 = i % 8 === 0 ? 20 : i % 4 === 0 ? 25 : 28; h += `<line x1="${35 + Math.sin(a) * r1}" y1="${35 - Math.cos(a) * r1}" x2="${35 + Math.sin(a) * 31}" y2="${35 - Math.cos(a) * 31}" stroke="#1e2a36" stroke-width="${i % 8 === 0 ? 1.2 : .5}"/>`; }
    h += `<path d="M35 6 L39 35 L35 31 L31 35Z" fill="#8c2f22"/><path d="M35 64 L39 35 L35 39 L31 35Z" fill="#1e2a36"/>`;
    for (const [t, a] of [['N', 0], ['E', 90], ['S', 180], ['W', 270]]) h += `<text x="${35 + Math.sin(a * Math.PI / 180) * 14}" y="${35 - Math.cos(a * Math.PI / 180) * 14 + 3}" font-family="Barlow Condensed" font-size="8" text-anchor="middle" fill="#1e2a36" font-weight="600">${t}</text>`;
    h += `</g><path d="M35 1 L38 7 L32 7Z" fill="#1e2a36"/>`;
    s.innerHTML = h;
  }
  hud(sim, p) {
    const t = sim.t, tide = sim.tide, rising = tideAt(t + 300) > tide;
    $('clock').firstChild.nodeValue = fmtTime(t);
    $('rate').textContent = `×${sim.clockRate}`;
    $('bRealtime')?.classList.toggle('on', !!sim.realtime);
    $('bRealtime')?.setAttribute('aria-pressed', String(!!sim.realtime));
    const below = DOCK_LEVEL - tide;
    $('tideText').innerHTML = `Tide <b>${below > 0.05 ? ftin(below) + '</b> below' : below < -0.05 ? ftin(-below) + '</b> above' : '</b>at'} <abbr title="Trinity High Water">T.H.W.</abbr><br><i>${rising ? 'Flood — rising' : 'Ebb — falling'}</i>`;
    // gauge
    const y = v => 52 - (v + 7) / 8 * 46;
    $('tideSvg').innerHTML = `<rect x="10" y="4" width="14" height="50" fill="#e9e1cc" stroke="#1e2a36" stroke-width=".8"/><rect x="10" y="${y(tide)}" width="14" height="${54 - y(tide)}" fill="#7f9ea2"/>
      <line x1="6" y1="${y(0)}" x2="28" y2="${y(0)}" stroke="#8c2f22" stroke-width="1.2"/><text x="30" y="${y(0) + 3}" font-size="7" font-family="Barlow Condensed" fill="#8c2f22">THW</text>
      <path d="${rising ? `M3 ${y(tide) + 5} l3 -6 l3 6z` : `M3 ${y(tide) - 5} l3 6 l3 -6z`}" fill="#1e2a36"/>`;
    if (!p) return;
    const kn = Math.abs(p.speed) / 3.0 / 0.5144;
    $('speed').firstChild.nodeValue = (p.speed < -0.05 ? '−' : '') + kn.toFixed(1);
    $('helmTxt').textContent = Math.abs(p.rudder) < 0.08 ? 'helm amidships' : `${Math.round(Math.abs(p.rudder) * 35)}° ${p.rudder > 0 ? 'starboard' : 'port'}`;
    const aOrd = Math.PI * (1 + (p.telegraph + 3.5) / 7) - Math.PI * 1.5;
    const aEng = Math.PI * (1 + (engToSector(p.eng ?? 0) + 3.5) / 7) - Math.PI * 1.5;
    $('tgOrderPtr').setAttribute('transform', `rotate(${aOrd * 180 / Math.PI} 56 56)`);
    $('tgNeedle').setAttribute('transform', `rotate(${aEng * 180 / Math.PI} 56 56)`);
    $('tgOrder').textContent = ORDERS[p.telegraph + 3];
    const bearing = (p.h * 180 / Math.PI + 90 + 360) % 360;
    $('rose').setAttribute('transform', `rotate(${-bearing} 35 35)`);
  }
  where(a, b) { if (this._wa !== a) { $('whereA').textContent = a; this._wa = a; } if (this._wb !== b) { $('whereB').textContent = b; this._wb = b; } }
  prompt(text, cb) {
    const el = $('prompt');
    if (!text) { el.style.display = 'none'; this.promptCb = null; return; }
    if (this._pt !== text) { $('promptText').textContent = text; this._pt = text; }
    el.style.display = 'flex'; this.promptCb = cb; el.onclick = () => cb && cb();
  }
  toast(title, text, cap = '', ms = 8000) {
    const box = $('toasts'); const d = document.createElement('div'); d.className = 'toast paper';
    d.innerHTML = `${cap ? `<div class="cap">${cap}</div>` : ''}<h4>${title}</h4>${text ? `<p>${text}</p>` : ''}`;
    box.appendChild(d); while (box.children.length > 2) box.removeChild(box.firstChild);
    requestAnimationFrame(() => d.classList.add('show'));
    setTimeout(() => { d.classList.remove('show'); setTimeout(() => d.remove(), 600); }, ms);
  }
  bump(kind, frac) {
    const msg = { quay: 'Touched the quay', ground: 'Aground on the foreshore', barrier: 'Fouled the gates', vessel: 'Close aboard another vessel' }[kind] || 'Bump';
    const more = { quay: 'Easy with her. The wall is granite.', ground: `Not enough water here for your ${ftin(this.S.player.T)} draught at this state of the tide. Go astern into the channel.`, barrier: 'The gates or the bridge are shut across the fairway. Hail them first (E).', vessel: 'Give way, and mind the tows.' }[kind] || '';
    this.toast(msg, more, '', 4500); this.audio.thud(Math.min(1, frac + 0.3));
  }

  // ------------------------------------------------ lock panel
  openLock(L) {
    this.panelLock = L; this.panelMode = 'lock'; $('panel').style.display = 'block';
    $('pTitle').textContent = L.name;
    $('pSub').textContent = [this.W.systems[L.sys].name, L.dims, L.year].filter(Boolean).join(' · ');
    $('pFacts').textContent = L.note || '';
    $('msgs').innerHTML = ''; this.lockSteps(L);
  }
  lockMsg(L, who, text) {
    if (this.panelLock !== L) this.openLock(L);
    if (!text) return;
    const m = $('msgs'); const p = document.createElement('p'); p.innerHTML = `<b>${who || ''}</b>${text}`; m.appendChild(p);
    while (m.children.length > 3) m.removeChild(m.firstChild);
  }
  lockSteps(L) {
    if (this.panelLock !== L) return;
    $('steps').innerHTML = L.steps.map((s, i) => `<li class="${i < L.stepIdx ? 'done' : i === L.stepIdx && L.phase === 'run' ? 'cur' : ''}">${s.label}</li>`).join('');
  }
  lockDone(L) {
    if (this.panelLock === L) { const m = $('msgs'); const p = document.createElement('p'); p.innerHTML = `<b>Logged</b>Passed ${L.name}.`; m.appendChild(p); }
    this.toast(`${L.name}`, `Locked through: ${L.from === 'river' ? 'river to dock' : 'dock to river'}.`, 'Passage logged', 4500);
  }
  drawXsec(sim) {
    if (this.panelMode === 'tower') return this.drawTowerX(sim);
    const L = this.panelLock; if (!L) return;
    const p = sim.player, tide = sim.tide;
    const Y = v => 12 + (2.6 - v) * 6.6; const bot = Y(Math.max(-15, L.sill - 1.5));
    let h = '';
    h += `<rect x="0" y="0" width="320" height="130" fill="#ece4cf"/>`;
    h += `<rect x="0" y="${Y(tide)}" width="94" height="${bot - Y(tide)}" fill="#8fa9ab"/>`;
    h += `<rect x="100" y="${Y(L.level)}" width="120" height="${bot - Y(L.level)}" fill="#86a3a6"/>`;
    h += `<rect x="226" y="${Y(DOCK_LEVEL)}" width="94" height="${bot - Y(DOCK_LEVEL)}" fill="#8fa9ab"/>`;
    h += `<line x1="0" y1="${Y(0)}" x2="320" y2="${Y(0)}" stroke="#8c2f22" stroke-width=".6" stroke-dasharray="3 3"/><text x="316" y="${Y(0) - 3}" font-size="8" text-anchor="end" font-family="Barlow Condensed" fill="#8c2f22">T.H.W.</text>`;
    h += `<rect x="0" y="${bot}" width="320" height="${130 - bot}" fill="#4a4238"/>`;
    h += `<rect x="92" y="${Y(QUAY)}" width="10" height="${bot - Y(QUAY)}" fill="#5d5548" opacity=".35"/><rect x="218" y="${Y(QUAY)}" width="10" height="${bot - Y(QUAY)}" fill="#5d5548" opacity=".35"/>`;
    h += `<line x1="0" y1="${Y(QUAY)}" x2="320" y2="${Y(QUAY)}" stroke="#1e2a36" stroke-width=".8"/>`;
    for (const [w, x] of [['outer', 97], ['inner', 223]]) {
      const o = L.gates[w].open;
      h += `<rect x="${x - 3}" y="${Y(QUAY + 0.4)}" width="6" height="${bot - Y(QUAY + 0.4)}" fill="#2a241e" opacity="${1 - o * 0.85}"/>`;
    }
    // sluice flow arrows
    if (L.levelling) {
      const atInner = (L.levelling > 0) === (DOCK_LEVEL > tide);
      const xA = atInner ? 223 : 97;
      h += `<text x="160" y="${Y(L.level) - 4}" font-size="9" text-anchor="middle" font-family="Barlow Condensed" fill="#1e2a36" letter-spacing="1">${L.levelling > 0 ? '▲ FILLING' : '▼ EMPTYING'}</text>`;
      for (let k = 0; k < 3; k++) {
        const phase = (sim.rt * 30 + k * 12) % 36;
        const off = L.levelling > 0 ? 6 + phase : 42 - phase;
        h += `<circle cx="${xA + (xA < 160 ? 1 : -1) * off}" cy="${bot - 6}" r="2" fill="#fff" opacity=".7"/>`;
      }
    }
    // vessel silhouette
    if (p) {
      const s = L.sideOf(p.x, p.z), lat = Math.abs(L.lateral(p.x, p.z));
      if (lat < 200 && s > -600 && s < L.chamber + 600) {
        const sc = 120 / L.chamber; const lenPx = Math.min(180, p.L * sc);
        let cx = 100 + s * sc; cx = Math.max(-lenPx / 2 + 6, Math.min(320 + lenPx / 2 - 6, cx));
        const wl = Y(p.y), fb = 4 * Math.min(1.6, p.L / 60), dr = p.T * 6.6;
        h += `<path d="M${cx - lenPx / 2} ${wl - fb} L${cx + lenPx / 2} ${wl - fb} L${cx + lenPx / 2 - 6} ${wl + dr} L${cx - lenPx / 2 + 4} ${wl + dr}Z" fill="#1e1e1e" opacity=".85"/>`;
        h += `<rect x="${cx - lenPx * 0.1}" y="${wl - fb - 6}" width="${lenPx * 0.18}" height="6" fill="#d8d0c0" stroke="#1e1e1e" stroke-width=".5"/>`;
      }
    }
    h += `<text x="4" y="10" font-size="9" font-family="Barlow Condensed" fill="#1e2a36">RIVER ${tide >= 0 ? '+' : '−'}${ftin(tide)}</text>`;
    h += `<text x="160" y="10" font-size="9" text-anchor="middle" font-family="Barlow Condensed" fill="#1e2a36">CHAMBER ${L.level >= 0 ? '+' : '−'}${ftin(L.level)}</text>`;
    h += `<text x="316" y="10" font-size="9" text-anchor="end" font-family="Barlow Condensed" fill="#1e2a36">DOCK</text>`;
    h += `<text x="4" y="${bot + 11}" font-size="8" font-family="Barlow Condensed" fill="#efe6d1">SILL ${ftin(-L.sill)} BELOW T.H.W. · WATER OVER SILL ${ftin(Math.max(0, tide - L.sill))}</text>`;
    $('xsec').innerHTML = h;
  }
  // ------------------------------------------------ Tower Bridge panel
  towerBridge(phase, forPlayer = true) {
    const S = this.S;
    if (forPlayer && (phase === 'stopping' || this.panelMode !== 'tower')) {
      this.panelMode = 'tower'; this.panelLock = null; $('panel').style.display = 'block';
      $('pTitle').textContent = 'Tower Bridge'; $('pSub').textContent = 'Bascule bridge · 1894 · Horace Jones & John Wolfe Barry';
      $('pFacts').textContent = 'Two leaves of about 1,100 tons each, counterweighted and worked by Armstrong hydraulic engines fed from steam-pumped accumulators. The steelwork is still the original chocolate brown. A vessel passing through hoists a black ball where it can be seen.';
      $('msgs').innerHTML = ''; this.audio.bell(3, 1);
    } else if (!forPlayer && phase === 'stopping' && S?.cap?.cam && S?.tb) {
      const d = Math.hypot(S.tb.center[0] - S.cap.cam.x, S.tb.center[1] - S.cap.cam.z);
      if (d < 1200) this.audio.bell(3, Math.pow(Math.max(0, 1 - d / 1200), 1.4) * 0.75);
    }
    const msgs = {
      stopping: ['Bridge Master', forPlayer ? 'Signal acknowledged. The warning bell rings, the traffic gates close and the policemen hold the road. Hoist your black ball.' : 'Bridge lifting for river traffic. The warning bell rings and the road traffic gates close.'],
      raising: ['Bridge Master', 'Road clear. The engine room is raising the bascules.'],
      up: ['Bridge Master', forPlayer ? 'Bascules fully raised: 200 ft clear width, about 140 ft headroom to the high walkways. Pass through, Captain.' : 'Bascules fully raised for river traffic.'],
      lowering: ['Bridge Master', 'Lowering the bascules. Traffic will resume directly.'],
      down: ['Bridge Master', 'Bridge down and bolted. Good passage.'],
    };
    const [who, txt] = msgs[phase];
    if (this.panelMode === 'tower') { const m = $('msgs'); const p = document.createElement('p'); p.innerHTML = `<b>${who}</b>${txt}`; m.appendChild(p); while (m.children.length > 3) m.removeChild(m.firstChild); }
    const steps = ['Signal the Bridge Master', 'Stop the road traffic', 'Raise the bascules', 'Pass through the bridge', 'Lower the bascules'];
    const idx = { stopping: 1, raising: 2, up: 3, lowering: 4, down: 5 }[phase];
    if (this.panelMode === 'tower') $('steps').innerHTML = steps.map((s, i) => `<li class="${i < idx ? 'done' : i === idx ? 'cur' : ''}">${s}</li>`).join('');
  }
  logLift() { this.toast('Tower Bridge', `A lift logged: lift no. ${this.S.liftCount} of the day for you. In its first year, 1894, the bridge was raised 6,160 times.`, 'Passage logged', 6000); }
  drawTowerX(sim) {
    const tb = sim.tb, a = tb.angle; const tide = sim.tide; let h = `<rect width="320" height="130" fill="#ece4cf"/>`;
    const Y = v => 118 - (v + 7) * 1.55;
    h += `<rect x="0" y="${Y(tide)}" width="320" height="${130 - Y(tide)}" fill="#8fa9ab"/>`;
    for (const x of [92, 210]) { h += `<rect x="${x}" y="${Y(-6)}" width="18" height="${Y(-7) - Y(-6) + 20}" fill="#9d978a"/><rect x="${x + 1}" y="${Y(50)}" width="16" height="${Y(2) - Y(50)}" fill="#d2cbb8" stroke="#6a6458" stroke-width=".5"/><path d="M${x - 1} ${Y(50)} L${x + 9} ${Y(64)} L${x + 19} ${Y(50)}Z" fill="#4b4f55"/>`; }
    h += `<rect x="110" y="${Y(41)}" width="100" height="${Y(37) - Y(41)}" fill="#4e3427"/>`;
    const L = 50; const piv = [[110, Y(8.8)], [210, Y(8.8)]];
    h += `<line x1="${piv[0][0]}" y1="${piv[0][1]}" x2="${piv[0][0] + Math.cos(a) * L}" y2="${piv[0][1] - Math.sin(a) * L}" stroke="#4e3427" stroke-width="5"/>`;
    h += `<line x1="${piv[1][0]}" y1="${piv[1][1]}" x2="${piv[1][0] - Math.cos(a) * L}" y2="${piv[1][1] - Math.sin(a) * L}" stroke="#4e3427" stroke-width="5"/>`;
    h += `<line x1="0" y1="${Y(8.8)}" x2="92" y2="${Y(8.8)}" stroke="#4e3427" stroke-width="4"/><line x1="228" y1="${Y(8.8)}" x2="320" y2="${Y(8.8)}" stroke="#4e3427" stroke-width="4"/>`;
    const deg = Math.round(a / 1.5 * 86);
    h += `<text x="160" y="12" text-anchor="middle" font-size="10" font-family="Barlow Condensed" fill="#1e2a36" letter-spacing="1">BASCULES ${deg}° · HEADROOM CLOSED ${ftin(tb.deckY - tide)}</text>`;
    if (sim.player) h += `<text x="160" y="24" text-anchor="middle" font-size="10" font-family="Barlow Condensed" fill="#8c2f22">YOUR MASTHEAD ${ftin(sim.player.air)} ABOVE THE WATER</text>`;
    $('xsec').innerHTML = h;
  }

  // ------------------------------------------------ chart & minimap
  buildChart(W) {
    const c = document.createElement('canvas'); const B = this.chartBounds; const sc = 2400 / (B.x1 - B.x0);
    c.width = 2400; c.height = Math.round((B.z1 - B.z0) * sc); this.chartScale = sc; const g = c.getContext('2d');
    const X = x => (x - B.x0) * sc, Z = z => (z - B.z0) * sc;
    g.fillStyle = '#efe6d1'; g.fillRect(0, 0, c.width, c.height);
    const tris = (m, fill) => { g.fillStyle = fill; g.beginPath(); const v = m.v, I = m.i; for (let k = 0; k < I.length; k += 3) { g.moveTo(X(v[I[k] * 2]), Z(v[I[k] * 2 + 1])); g.lineTo(X(v[I[k + 1] * 2]), Z(v[I[k + 1] * 2 + 1])); g.lineTo(X(v[I[k + 2] * 2]), Z(v[I[k + 2] * 2 + 1])); g.closePath(); } g.fill(); };
    // buildings
    g.fillStyle = 'rgba(120,96,74,0.28)';
    for (const b of W.houses) { this._rect(g, X, Z, b[0], b[1], b[2], b[3], b[5]); }
    g.fillStyle = 'rgba(120,80,60,0.5)';
    for (const b of W.buildings) { this._rect(g, X, Z, b[0], b[1], b[2], b[3], b[5]); }
    g.fillStyle = 'rgba(200,170,110,0.6)';
    for (const b of W.timber) { this._rect(g, X, Z, b[0], b[1], b[2], b[3], b[5]); }
    tris(W.river_water, '#a9c0c0'); tris(W.dock_water, '#97b4b6');
    g.fillStyle = '#9fb9bb'; for (const L of W.locks) { const p = this._seg(L.g1, L.g2, L.width); g.beginPath(); p.forEach((q, i) => i ? g.lineTo(X(q[0]), Z(q[1])) : g.moveTo(X(q[0]), Z(q[1]))); g.fill(); }
    // land outline
    g.strokeStyle = 'rgba(30,42,54,.75)'; g.lineWidth = 0.8;
    for (const rings of W.land_rings) for (const r of rings) { g.beginPath(); let started = false; for (const p of r) { if (Math.abs(p[0]) > 20000 || Math.abs(p[1]) > 14000) { started = false; continue; } if (!started) { g.moveTo(X(p[0]), Z(p[1])); started = true; } else g.lineTo(X(p[0]), Z(p[1])); } g.stroke(); }
    // ships
    g.fillStyle = 'rgba(25,25,25,.7)'; for (const s of W.ships) this._rect(g, X, Z, s[0], s[1], s[4], s[5], s[2]);
    // gates
    g.strokeStyle = '#8c2f22'; g.lineWidth = 2;
    for (const L of W.locks) for (const G of [L.g1, L.g2]) { const n = [-L.dir[1], L.dir[0]]; g.beginPath(); g.moveTo(X(G[0] + n[0] * L.width * 0.7), Z(G[1] + n[1] * L.width * 0.7)); g.lineTo(X(G[0] - n[0] * L.width * 0.7), Z(G[1] - n[1] * L.width * 0.7)); g.stroke(); }
    // labels
    const lab = (t, x, z, size = 14, style = 'italic 600', col = '#1e2a36', spacing = 0) => { g.font = `${style} ${size}px "Cormorant Garamond", Georgia, serif`; g.fillStyle = col; g.textAlign = 'center'; if (spacing) g.letterSpacing = spacing + 'px'; g.fillText(t, X(x), Z(z)); g.letterSpacing = '0px'; };
    const cen = poly => { let x = 0, z = 0; for (const p of poly) { x += p[0]; z += p[1]; } return [x / poly.length, z / poly.length]; };
    const sysPos = {};
    for (const d of W.docks) { const c2 = cen(d.poly); (sysPos[d.sys] ||= []).push(c2); if (d.kind !== 'pond' && d.name.length < 22) lab(d.name, c2[0], c2[1] + 4, 11, 'italic 500', '#2a3a48'); }
    for (const [k, list] of Object.entries(sysPos)) { const [x, z] = cen(list); lab(W.systems[k].name.toUpperCase(), x, z - 130, 15, '600', '#1e2a36', 2); }
    for (const [name, i] of W.centerline.reaches) { if (!i) continue; const p = W.centerline.p[Math.min(W.centerline.p.length - 1, i + 6)]; lab(name.toUpperCase(), p[0], p[1] + 5, 13, 'italic 600', '#24485a', 3); }
    const LM = W.landmarks; for (const [k, t] of [['tower_bridge', 'Tower Bridge'], ['london_bridge', 'London Bridge'], ['white_tower', 'The Tower'], ['ornc', 'Royal Naval College'], ['observatory', 'Royal Observatory'], ['st_pauls', "St Paul's"], ['gasholder', 'Gasworks'], ['tate_lyle', 'Tate & Lyle'], ['trinity_buoy', 'Trinity Buoy Wharf'], ['woolwich_s', 'Woolwich Ferry']]) {
      const [x, z] = LM[k]; lab(t, x, z - 25, 12, 'italic 500', '#4a3a2a'); }
    // frame & title cartouche
    g.strokeStyle = '#1e2a36'; g.lineWidth = 3; g.strokeRect(6, 6, c.width - 12, c.height - 12); g.lineWidth = 1; g.strokeRect(13, 13, c.width - 26, c.height - 26);
    // compass rose
    const rx = c.width - 110, rz = c.height - 110; g.strokeStyle = '#1e2a36'; g.beginPath(); g.arc(rx, rz, 60, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#8c2f22'; g.beginPath(); g.moveTo(rx, rz - 70); g.lineTo(rx + 9, rz); g.lineTo(rx - 9, rz); g.fill(); g.fillStyle = '#1e2a36'; g.beginPath(); g.moveTo(rx, rz + 70); g.lineTo(rx + 9, rz); g.lineTo(rx - 9, rz); g.fill();
    g.font = '600 18px "Barlow Condensed"'; g.textAlign = 'center'; g.fillText('N', rx, rz - 76);
    // scale bar (1 mile)
    const mi = 1609 * sc; g.fillStyle = '#1e2a36'; g.fillRect(60, c.height - 50, mi, 5); g.font = '600 14px "Barlow Condensed"'; g.textAlign = 'left'; g.fillText('ONE STATUTE MILE', 60, c.height - 58);
    this.chartBase = c;
    // destinations
    this.dests = [];
    for (const L of W.locks) this.dests.push({ name: L.name, sub: W.systems[L.sys].name, x: L.B[0] - L.dir[0] * 150, z: L.B[1] - L.dir[1] * 150, h: Math.atan2(L.dir[1], L.dir[0]), lock: L });
    const cl = W.centerline.p; const at = (name, i, sub = 'River Thames', up = true) => { const p = cl[i], a = cl[Math.max(0, i - 1)], b = cl[Math.min(cl.length - 1, i + 1)]; this.dests.push({ name, sub, x: p[0], z: p[1], h: Math.atan2(b[1] - a[1], b[0] - a[0]) + (up ? Math.PI : 0) }); };
    const R = Object.fromEntries(W.centerline.reaches);
    at('Upper Pool', R['Upper Pool'] + 8); at('Lower Pool (below Tower Bridge)', R['Lower Pool'] + 7); at('Limehouse Reach', R['Limehouse Reach'] + 12);
    at('Greenwich Reach', R['Greenwich Reach'] + 8); at('Blackwall Reach', R['Blackwall Reach'] + 12); at("Bugsby's Reach", R["Bugsby's Reach"] + 6);
    at('Woolwich Reach', R['Woolwich Reach'] + 16); at('Gallions Reach', R['Gallions Reach'] + 8);
  }
  // dashed plotted tracks; k scales dash and width (1 on the chart, 1/zoom on the minimap)
  drawTracks(g, X, Z, k = 1, ticks = false) {
    const S = this.S;
    const path = (tr, head) => {
      g.beginPath(); let pen = false;
      for (const q of tr) { if (!q) { pen = false; continue; } if (!pen) { g.moveTo(X(q[0]), Z(q[1])); pen = true; } else g.lineTo(X(q[0]), Z(q[1])); }
      if (head && pen) g.lineTo(X(head[0]), Z(head[1]));
      g.stroke();
    };
    g.save(); g.lineCap = 'round';
    // other craft: dark dashes, amber where she was manoeuvring for another vessel, red after a collision
    const FLAG = ['rgba(30,42,54,.6)', 'rgba(196,118,18,.9)', 'rgba(176,40,28,.9)'];
    g.lineWidth = 1.5 * k; g.setLineDash([7 * k, 5 * k]);
    for (const a of S.ai) {
      const tr = a.track; if (!tr || a.mode === 'gone') continue;
      let flag = -1, pen = false;
      for (let i = 0; i <= tr.length; i++) {
        const q = i < tr.length ? tr[i] : [a.x, a.z, 0, tr.length ? tr[tr.length - 1][3] : 0];
        const f = q[3] || 0;
        if (f !== flag) { if (pen) { g.lineTo(X(q[0]), Z(q[1])); g.stroke(); } g.strokeStyle = FLAG[f]; g.beginPath(); g.moveTo(X(q[0]), Z(q[1])); flag = f; pen = true; }
        else g.lineTo(X(q[0]), Z(q[1]));
      }
      if (pen) g.stroke();
    }
    // planned courses (dotted, to the destination ring) and the manoeuvre in hand (amber)
    if (S.cap) {
      g.lineWidth = 1.1 * k;
      for (const a of S.ai) {
        const R = a.R; if (!R || a.mode === 'gone' || a.mode === 'stopped' || a.mode === 'collision') continue;
        const moving = a.mode === 'underway';
        g.setLineDash([1.5 * k, 4 * k]); g.strokeStyle = 'rgba(36,72,90,.55)'; g.beginPath(); g.moveTo(X(a.x), Z(a.z));
        if (moving) for (let i = a.ri + 1; i < R.n; i += 3) g.lineTo(X(R.x[i]), Z(R.z[i]));
        g.lineTo(X(R.x[R.n - 1]), Z(R.z[R.n - 1])); if (moving) g.stroke();
        if (R.endStop && moving) { g.setLineDash([]); g.beginPath(); g.arc(X(R.x[R.n - 1]), Z(R.z[R.n - 1]), 3.2 * k, 0, Math.PI * 2); g.stroke(); }
        if (moving && a.cmd.kind !== 'plan' && a.tr) {
          const T = a.tr.cur; g.setLineDash([4 * k, 3 * k]); g.strokeStyle = 'rgba(196,118,18,.95)'; g.lineWidth = 1.6 * k; g.beginPath(); g.moveTo(X(a.x), Z(a.z));
          for (let j = 1; j < T.length / 4; j++) g.lineTo(X(T[4 * j] - T[4 * j + 2] * a.cOff), Z(T[4 * j + 1] - T[4 * j + 3] * a.cOff));
          g.stroke(); g.lineWidth = 1.1 * k;
        }
      }
    }
    const p = S.player;
    if (p && p.track) {
      g.strokeStyle = '#c0281c'; g.lineWidth = 2.4 * k; g.setLineDash([11 * k, 6 * k]); path(p.track, [p.x, p.z]);
      if (ticks) {
        // time ticks every ten minutes of game time, in the old four-figure style
        g.setLineDash([]); g.lineWidth = 1.6 * k; g.fillStyle = '#8c2f22'; g.font = `600 ${12 * k}px "Barlow Condensed", sans-serif`; g.textAlign = 'left';
        let lastMark = null; const tr = p.track;
        for (let i = 1; i < tr.length; i++) {
          const a = tr[i - 1], b = tr[i]; if (!a || !b || b[3] === undefined) continue;
          const mark = Math.floor(b[3] / 600);
          if (lastMark !== null && mark !== lastMark) {
            const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L;
            g.beginPath(); g.moveTo(X(b[0]) - nx * 6 * k, Z(b[1]) - nz * 6 * k); g.lineTo(X(b[0]) + nx * 6 * k, Z(b[1]) + nz * 6 * k); g.stroke();
            const tt = ((mark * 600) % 86400 + 86400) % 86400; const hh = String(Math.floor(tt / 3600)).padStart(2, '0'), mm = String(Math.floor(tt / 60) % 60).padStart(2, '0');
            g.fillText(hh + mm, X(b[0]) + nx * 9 * k, Z(b[1]) + nz * 9 * k + 4 * k);
          }
          lastMark = mark;
        }
      }
    }
    g.restore();
  }
  _seg(a, b, w) { const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz), nx = -dz / L * w / 2, nz = dx / L * w / 2; return [[a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], [b[0] - nx, b[1] - nz], [a[0] - nx, a[1] - nz]]; }
  _rect(g, X, Z, x, z, L, B, a) { const ca = Math.cos(a), sa = Math.sin(a); g.beginPath(); [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sz], i) => { const px = X(x + ca * L / 2 * sx - sa * B / 2 * sz), pz = Z(z + sa * L / 2 * sx + ca * B / 2 * sz); i ? g.lineTo(px, pz) : g.moveTo(px, pz); }); g.fill(); }
  drawChart() {
    const cv = $('chartCanvas'); const B = this.chartBounds, sc = this.chartScale;
    if (cv.width !== this.chartBase.width) cv.width = this.chartBase.width;
    if (cv.height !== this.chartBase.height) cv.height = this.chartBase.height;
    const g = cv.getContext('2d'); g.drawImage(this.chartBase, 0, 0);
    const X = x => (x - B.x0) * sc, Z = z => (z - B.z0) * sc;
    this.drawTracks(g, X, Z, 1, true);
    // river traffic, coloured by the master's present role under the Rules
    g.font = '600 12px "Barlow Condensed", sans-serif'; g.textAlign = 'left';
    for (const a of this.S.ai) {
      if (a.mode === 'gone') continue;
      const d = this.S.cap ? this.S.cap.decision(a) : null, cls = d ? d.cls : '';
      const col = { give: '#b8620e', stand: '#24485a', col: '#b0281c' }[cls] || 'rgba(30,30,30,.8)';
      g.fillStyle = col;
      this._rect(g, X, Z, a.x, a.z, Math.max(a.L * 1.8, 50), Math.max(a.B * 2.2, 22), a.h);
      if (a.tows.length) {
        g.save(); g.strokeStyle = col; g.lineWidth = 1.2; g.beginPath();
        g.moveTo(X(a.x), Z(a.z));
        for (const t of a.tows) g.lineTo(X(t.x), Z(t.z));
        g.stroke(); g.restore();
      }
      for (const t of a.tows) this._rect(g, X, Z, t.x, t.z, 40, 18, t.h);
      if (a.dom && (cls === 'give' || cls === 'stand' || cls === 'col')) g.fillText(a.mode === 'collision' || a.mode === 'stopped' ? 'COLLISION' : a.dom.extremis ? 'ARTS. 21, 27' : a.dom.ruleShown.toUpperCase(), X(a.x) + 9, Z(a.z) - 6);
    }
    // Tower Bridge state
    const tb = this.S.tb; if (tb.phase !== 'down') { g.fillStyle = '#8c2f22'; g.font = '600 15px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.fillText(tb.phase === 'up' ? 'BRIDGE RAISED' : 'BRIDGE LIFTING', X(tb.center[0]), Z(tb.center[1]) + 26); }
    // locks being worked
    for (const L of this.S.locks) if (L.phase === 'run') { g.strokeStyle = '#d0281c'; g.lineWidth = 2.5; g.beginPath(); g.arc(X((L.g1[0] + L.g2[0]) / 2), Z((L.g1[1] + L.g2[1]) / 2), 14, 0, Math.PI * 2); g.stroke(); }
    for (const d of this.dests) {
      g.fillStyle = d.lock ? '#8c2f22' : '#24485a'; g.beginPath(); g.arc(X(d.x), Z(d.z), 7, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#efe6d1'; g.beginPath(); g.arc(X(d.x), Z(d.z), 2.5, 0, Math.PI * 2); g.fill();
    }
    const p = this.S.player;
    if (p) { g.save(); g.translate(X(p.x), Z(p.z)); g.rotate(p.h); g.fillStyle = '#d0281c'; g.beginPath(); g.moveTo(16, 0); g.lineTo(-10, 8); g.lineTo(-6, 0); g.lineTo(-10, -8); g.closePath(); g.fill(); g.restore(); }
    if (p) {
      const tide = this.S.tide, below = DOCK_LEVEL - tide, rising = tideAt(this.S.t + 300) > tide;
      const kn = Math.abs(p.speed) / 3.0 / 0.5144, cap = this.S.cap;
      const rr = cap ? ` · ${cap.list.filter(a => a.mode === 'underway').length} craft under way, ${cap.stats.enc} encounters · rule of the road ${cap.stats.ms.toFixed(2)} ms a frame` : '';
      $('chartStatus').textContent = `${fmtTime(this.S.t)} · tide ${below > 0.05 ? ftin(below) + ' below' : below < -0.05 ? ftin(-below) + ' above' : 'at'} T.H.W., ${rising ? 'flood' : 'ebb'} · ${kn.toFixed(1)} kn, ${ORDERS[p.telegraph + 3].toLowerCase()}${this.S.realtime ? ' · real time (1×)' : ''}${this.S.hasten > 1 ? ' · time hastened' : ''}${rr}`;
    }
    if (!cv._wired) {
      cv._wired = true;
      cv.onmousemove = e => {
        const a = this.vesselAt(e, cv);
        if (a) { const d = this.S.cap.decision(a); cv.title = `${a.title} · from ${a.from ? a.from.name : '?'}, bound for ${a.dest ? a.dest.name : '?'}${d ? '\n' + d.text : ''}`; cv.style.cursor = 'help'; return; }
        const d = this.destAt(e, cv); cv.title = d ? `${d.name} — ${d.sub}` : ''; cv.style.cursor = d ? 'pointer' : 'crosshair';
      };
      cv.onclick = e => { const d = this.destAt(e, cv); if (d && this.onTravel) { this.closeOverlays(); this.onTravel(d); } };
    }
  }
  vesselAt(e, cv) {
    if (!this.S.cap) return null;
    const r = cv.getBoundingClientRect(); const mx = (e.clientX - r.left) / r.width * cv.width, mz = (e.clientY - r.top) / r.height * cv.height;
    const B = this.chartBounds, sc = this.chartScale; let best = null, bd = 12;
    for (const a of this.S.ai) { if (a.mode === 'gone') continue; const dd = Math.hypot((a.x - B.x0) * sc - mx, (a.z - B.z0) * sc - mz); if (dd < bd) { bd = dd; best = a; } }
    return best;
  }
  destAt(e, cv) {
    const r = cv.getBoundingClientRect(); const mx = (e.clientX - r.left) / r.width * cv.width, mz = (e.clientY - r.top) / r.height * cv.height;
    const B = this.chartBounds, sc = this.chartScale; let best = null, bd = 30;
    for (const d of this.dests) { const dd = Math.hypot((d.x - B.x0) * sc - mx, (d.z - B.z0) * sc - mz); if (dd < bd) { bd = dd; best = d; } }
    return best;
  }
  drawMini(p, sim) {
    if (!this.chartBase || !p) return;
    const cv = $('miniCanvas'), g = cv.getContext('2d'), B = this.chartBounds, sc = this.chartScale;
    const zoom = 2.2, w = cv.width, h = cv.height;
    g.fillStyle = '#efe6d1'; g.fillRect(0, 0, w, h);
    g.save(); g.translate(w / 2, h / 2); g.scale(zoom, zoom); g.translate(-(p.x - B.x0) * sc, -(p.z - B.z0) * sc);
    g.imageSmoothingEnabled = true; g.drawImage(this.chartBase, 0, 0);
    // AI and plotted tracks
    if (this.tracksOn !== false) this.drawTracks(g, x => (x - B.x0) * sc, z => (z - B.z0) * sc, 1 / zoom * 1.1, false);
    for (const a of sim.ai) {
      if (a.mode === 'gone') continue;
      const d = sim.cap ? sim.cap.decision(a) : null;
      const col = { give: '#b8620e', stand: '#24485a', col: '#b0281c' }[d ? d.cls : ''] || '#333';
      g.fillStyle = col;
      const mX = x => (x - B.x0) * sc, mZ = z => (z - B.z0) * sc;
      this._rect(g, mX, mZ, a.x, a.z, Math.max(a.L, 30), Math.max(a.B * 1.4, 11), a.h);
      if (a.tows.length) {
        g.save(); g.strokeStyle = col; g.lineWidth = 0.7; g.beginPath();
        g.moveTo(mX(a.x), mZ(a.z));
        for (const t of a.tows) g.lineTo(mX(t.x), mZ(t.z));
        g.stroke(); g.restore();
        for (const t of a.tows) this._rect(g, mX, mZ, t.x, t.z, t.L, t.B * 1.3, t.h);
      }
    }
    g.restore();
    const stopM = p.speed > 0.15 && sim.stoppingDist ? sim.stoppingDist(p) : 0;
    g.save(); g.translate(w / 2, h / 2); g.rotate(p.h);
    if (stopM > 2) {
      const pxPerM = sc * zoom, bowPx = Math.max(11, (p.L / 2) * pxPerM), endPx = bowPx + stopM * pxPerM;
      g.strokeStyle = 'rgba(140, 47, 34, 0.55)'; g.lineWidth = 1.2; g.setLineDash([3, 3]);
      g.beginPath(); g.moveTo(bowPx, 0); g.lineTo(endPx, 0); g.stroke();
      g.setLineDash([]); g.beginPath(); g.moveTo(endPx, -4); g.lineTo(endPx, 4); g.stroke();
    }
    g.fillStyle = '#d0281c'; g.beginPath(); g.moveTo(11, 0); g.lineTo(-7, 6); g.lineTo(-4, 0); g.lineTo(-7, -6); g.closePath(); g.fill(); g.restore();
    g.strokeStyle = '#1e2a36'; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2);
  }

  // ------------------------------------------------ logbook
  visit(sysId, sim) {
    if (this.visited[sysId]) return;
    this.visited[sysId] = true; this.firstVisit[sysId] = fmtTime(sim.t);
    const s = this.W.systems[sysId];
    this.toast(s.name, s.note, `Entered · opened ${s.opened}`, 14000);
  }
  renderLog() {
    const S = this.S; const n = Object.keys(this.visited).length, tot = Object.keys(this.W.systems).length;
    const locks = Object.keys(S.locksPassed).length;
    $('logSummary').textContent = `${n} of ${tot} dock systems entered · ${locks} of ${this.W.locks.length} entrance locks worked · Tower Bridge lifted ${S.liftCount} time${S.liftCount === 1 ? '' : 's'} for you`;
    $('logList').innerHTML = Object.entries(this.W.systems).map(([k, s]) => {
      const ls = this.W.locks.filter(L => L.sys === k).map(L => `${S.locksPassed[L.id] ? '✓ ' : ''}${L.name}${L.dims ? ` (${L.dims})` : ''}`).join(' · ');
      return `<div class="logItem ${this.visited[k] ? '' : 'no'}"><h4>${this.visited[k] ? '<span class="tick">✓</span>' : ''}${s.name}</h4><div class="cap">Opened ${s.opened}${this.visited[k] ? ` · entered ${this.firstVisit[k]}` : ''}</div><p>${s.note}</p><p class="cap" style="text-transform:none;letter-spacing:.02em;font-size:12.5px">${ls}</p></div>`;
    }).join('');
  }
  renderUpdates() {
    const ver = $('updatesVer');
    if (ver) ver.textContent = VERSION;
    const box = $('updatesList');
    if (!box) return;
    box.replaceChildren();
    for (const u of UPDATES) {
      const item = document.createElement('div');
      item.className = 'upd';
      const head = document.createElement('div');
      head.className = 'updHead';
      const v = document.createElement('span');
      v.className = 'updVer';
      v.textContent = u.version;
      head.appendChild(v);
      const heading = u.title ?? u.summary;
      if (heading) {
        const t = document.createElement('span');
        t.className = 'updTitle';
        t.textContent = heading;
        head.appendChild(t);
      }
      if (u.date) {
        const d = document.createElement('span');
        d.className = 'updDate';
        d.textContent = u.date;
        head.appendChild(d);
      }
      item.appendChild(head);
      if (Array.isArray(u.items) && u.items.length) {
        const ul = document.createElement('ul');
        for (const text of u.items) {
          const li = document.createElement('li');
          li.textContent = text;
          ul.appendChild(li);
        }
        item.appendChild(ul);
      }
      box.appendChild(item);
    }
  }

  // ------------------------------------------------ floating labels
  addLabel(text, x, y, z, maxD = 1800, big = false) {
    const el = document.createElement('div'); el.className = 'lab' + (big ? ' big' : ''); el.textContent = text; $('labels').appendChild(el);
    this.labels.push({ el, v: new THREE.Vector3(x, y, z), maxD, vis: false });
  }
  // labels over river craft: name and destination close to, and the master's decision under the Rules
  placeVesselLabels(camera, placed) {
    const cap = this.S && this.S.cap; if (!cap) return;
    const w = innerWidth, h = innerHeight, v = new THREE.Vector3(), tide = this.S.tide;
    if (!this.vlabs) this.vlabs = new Map();
    const items = [];
    for (const a of cap.list) {
      let L = this.vlabs.get(a.id);
      if (!L) { const el = document.createElement('div'); el.className = 'vlab'; el.innerHTML = '<div class="n"></div><div class="d"></div>'; $('labels').appendChild(el); L = { el, n: el.firstChild, d: el.lastChild, vis: false, tn: '', td: '', tc: '' }; this.vlabs.set(a.id, L); }
      L.a = a; L.v = v.set(a.x, tide + a.air + 3, a.z).clone(); L.dist = camera.position.distanceTo(L.v);
      L.dec = a.mode === 'gone' ? null : cap.decision(a);
      L.prio = !L.dec ? 3 : L.dec.cls === 'col' ? 0 : (L.dec.cls === 'give' || L.dec.cls === 'stand') ? 1 : 2;
      items.push(L);
    }
    items.sort((p, q) => p.prio - q.prio || p.dist - q.dist);
    for (const L of items) {
      const a = L.a, d = L.dist, dec = L.dec;
      const showDec = dec && (dec.cls !== 'dim' ? d < 1100 : d < 380), showName = d < 520 || (showDec && dec.cls !== 'dim');
      v.copy(L.v).project(camera);
      let show = a.mode !== 'gone' && (showName || showDec) && d > 20 && v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
      const sx = (v.x + 1) / 2 * w, sy = (1 - v.y) / 2 * h;
      const tn = showName ? `${a.title}${a.dest ? ` · <i>for ${a.dest.name}</i>` : ''}` : '', td = showDec ? dec.text : '', tc = 'vlab ' + (showDec ? dec.cls : '');
      if (show) {
        const bw = Math.max(tn.replace(/<[^>]+>/g, '').length * 3.4, td.length * 3.2) + 6, r = [sx - bw, sy - (td ? 34 : 18), sx + bw, sy];
        if (placed.some(q => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) show = false; else placed.push(r);
      }
      if (show !== L.vis) { L.el.style.display = show ? 'block' : 'none'; L.vis = show; }
      if (!show) continue;
      if (tn !== L.tn) { L.n.innerHTML = tn; L.tn = tn; }
      if (td !== L.td) { L.d.textContent = td; L.td = td; }
      if (tc !== L.tc) { L.el.className = tc; L.tc = tc; }
      L.el.style.left = sx.toFixed(1) + 'px'; L.el.style.top = sy.toFixed(1) + 'px';
      L.el.style.opacity = Math.min(1, (1150 - d) / 300).toFixed(2);
    }
    // whistle signals: a badge over the vessel, one dot per short blast as it sounds
    if (this.sigs) for (let i = this.sigs.length - 1; i >= 0; i--) {
      const sg = this.sigs[i], t = this.S.rt - sg.t0, a = sg.v;
      if (t > sg.n * 1.9 + 4.5 || a.mode === 'gone') { sg.el.remove(); this.sigs.splice(i, 1); continue; }
      v.set(a.x, tide + a.air + 3, a.z).project(camera);
      const vis = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 && camera.position.distanceTo(new THREE.Vector3(a.x, tide, a.z)) < 2500;
      sg.el.style.display = vis ? 'block' : 'none'; if (!vis) continue;
      const on = Math.min(sg.n, Math.floor(t / 1.9) + 1);
      sg.dots.forEach((dt, k) => dt.classList.toggle('on', k < on));
      const L = this.vlabs.get(a.id), lift = L && L.vis ? (L.td ? 40 : 22) : 0;
      sg.el.style.left = ((v.x + 1) / 2 * w).toFixed(1) + 'px'; sg.el.style.top = ((1 - v.y) / 2 * h - lift).toFixed(1) + 'px';
      sg.el.style.opacity = t > sg.n * 1.9 + 3.5 ? Math.max(0, 1 - (t - sg.n * 1.9 - 3.5)).toFixed(2) : '1';
    }
  }
  signal(sg) {
    if (!this.sigs) this.sigs = [];
    const el = document.createElement('div'); el.className = 'sig';
    const prefix = sg.kind === 'tower' ? 'Long blast for Tower Bridge' : sg.n === 1 ? 'One short blast' : sg.n === 2 ? 'Two short blasts' : 'Three short blasts';
    const note = sg.kind === 'tower' ? `“${sg.text}”` : `“${sg.text}” · Art. 28`;
    el.innerHTML = `<div class="dots">${'<span></span>'.repeat(sg.n)}</div><div class="m">${prefix}: ${note}</div>`;
    $('labels').appendChild(el);
    this.sigs.push({ ...sg, el, dots: [...el.querySelectorAll('.dots span')] });
  }
  // the rule of the road as it bears on the player's vessel
  rule(adv) {
    const el = $('rule'); if (!el) return;
    const txt = adv ? adv.text : '';
    if (txt !== this._ruleTxt) { this._ruleTxt = txt; el.innerHTML = adv ? `<span class="cap">Rule of the road</span>${txt}` : ''; el.className = 'paper ' + (adv ? adv.cls : ''); el.style.display = adv ? 'block' : 'none'; }
  }
  updateLabels(camera) {
    const w = innerWidth, h = innerHeight, v = new THREE.Vector3(), placed = [];
    this.placeVesselLabels(camera, placed);
    for (const L of this.labels) L.d = camera.position.distanceTo(L.v);
    const order = [...this.labels].sort((a, b) => (b.el.classList.contains('big') - a.el.classList.contains('big')) || a.d - b.d);
    for (const L of order) {
      const d = L.d; v.copy(L.v).project(camera);
      let show = d < L.maxD && d > 25 && v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
      let sx = (v.x + 1) / 2 * w, sy = (1 - v.y) / 2 * h;
      if (show) {
        const bw = L.el.textContent.length * (L.el.classList.contains('big') ? 8.5 : 7) / 2 + 4, r = [sx - bw, sy - 20, sx + bw, sy];
        if (placed.some(q => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) show = false; else placed.push(r);
      }
      if (show !== L.vis) { L.el.style.display = show ? 'block' : 'none'; L.vis = show; }
      if (show) { L.el.style.left = sx.toFixed(1) + 'px'; L.el.style.top = sy.toFixed(1) + 'px'; L.el.style.opacity = Math.min(1, (L.maxD - d) / (L.maxD * 0.3)).toFixed(2); }
    }
  }
}
