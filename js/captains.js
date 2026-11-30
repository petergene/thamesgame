// River traffic with a master in every wheelhouse.
// Each vessel has a voyage (where she is bound), keeps a lookout, and applies the Steering and Sailing Rules
// of the Regulations for Preventing Collisions at Sea (Order in Council of 13 October 1910). Those were the
// rules in force on the Thames in 1938; the 1948 Regulations only came into force on 1 January 1954.
//
//   Art. 17  sailing vessels: free gives way to close-hauled, port tack to starboard tack, wind aft gives way
//   Art. 18  steam vessels meeting end-on: both alter course to starboard
//   Art. 19  steam vessels crossing: the one with the other on her own starboard side keeps out of the way
//   Art. 20  steam keeps out of the way of sail
//   Art. 21  the other keeps her course and speed (but acts if the give-way vessel alone cannot avert collision)
//   Art. 22  the give-way vessel avoids crossing ahead
//   Art. 23  a steam vessel giving way slackens her speed, stops or reverses if necessary
//   Art. 24  every vessel overtaking another keeps out of her way
//   Art. 25  in a narrow channel a steam vessel keeps to the starboard side of the fairway
//   Art. 27/29  special circumstances; the ordinary practice of seamen
//   Art. 28  one short blast: "I am directing my course to starboard"; two: "to port"; three: "my engines are going full speed astern"
import * as THREE from 'three';
import { makeByType, makeFerryRigged, makeSailingBargeRigged, setBargeMastLower, makeTowlineMesh, updateTowlineMesh } from './ships.js';
import { tideRate } from './sim.js';
import { ADDED_MASS, LIGHTER_DISP, particularsFor } from './particulars.js';

const TAU = Math.PI * 2, POINT = Math.PI / 16, ABAFT = Math.PI / 2 + 2 * POINT;
const wrap = a => ((a + Math.PI) % TAU + TAU) % TAU - Math.PI;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const sstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];

const LW_REF = -6.45;      // plan every passage for low water, so the falling tide never strands a vessel
const K = 18, DT_K = 3;    // look-ahead: 18 steps of 3 s of simulation time
const LOOK = v => clamp(1.0 * v.L + 3 * Math.abs(v.v), 30, 110);   // pursuit distance along the route
const DECIDE = 0.5;        // each master re-assesses every half second
const RANGE = 1000;        // lookout range, metres
const STEP = 20;           // route spacing, metres
export const WIND_FROM = Math.atan2(0.8, -2.2);   // a light west-south-westerly, matching the smoke drift
export const SIGNALS = { 1: 'I am directing my course to starboard', 2: 'I am directing my course to port', 3: 'My engines are going full speed astern' };

const NAMES = {
  barge: ['Cambria', 'Centaur', 'Edith May', 'Ironsides', 'Kitty', 'Mirosa', 'Thalatta', 'Wyvenhoe', 'Will Everard', 'Ena', 'Marjorie', 'Xylonite', 'Pudge', 'Sirdar'],
  tow: ['Sun XV', 'Sun VIII', 'Ocean Cock', 'Watercock', 'Contest', 'Doria', 'Vanquisher'],
  coaster: ['Woodcock', 'Starling', 'Mallard', 'Petrel', 'Halcyon'],
  collier: ['Mr Therm', 'Firelight', 'Flashlight', 'Gaslight', 'Brixton'],
  ferry: ['Gordon', 'Squires'],
};
const TS = [1.8, 3.0, 4.4, 5.4];  // draught classes for the channel survey

const NAV_GEO = new THREE.SphereGeometry(0.28, 5, 5);
const NAV_MATS = {
  r: new THREE.MeshBasicMaterial({ color: 0xff3020 }),
  g: new THREE.MeshBasicMaterial({ color: 0x20ff60 }),
  w: new THREE.MeshBasicMaterial({ color: 0xfff2d0 }),
};
function makeAiNavLights(sub, sp) {
  const g = new THREE.Group();
  const put = (k, x, y, z) => { const m = new THREE.Mesh(NAV_GEO, NAV_MATS[k]); m.position.set(x, y, z); g.add(m); };
  const bx = sub === 'tow' ? 0.17 * sp.L : (sub === 'coaster' || sub === 'collier') ? -0.27 * sp.L : 0;
  const by = sub === 'barge' ? 2.4 : sub === 'ferry' ? 5.8 : sub === 'tow' ? 5.8 : sp.air * 0.55;
  put('r', bx, by, -sp.B * 0.44);
  put('g', bx, by, sp.B * 0.44);
  put('w', -sp.L / 2, sub === 'barge' ? 2.0 : sub === 'tow' ? 3.2 : sp.air * 0.42, 0);
  if (sp.steam) {
    if (sub === 'tow') {
      put('w', 0.26 * sp.L, sp.air - 1.2, 0);
      put('w', 0.26 * sp.L, sp.air - 2.6, 0);
    } else if (sub === 'ferry') {
      put('w', 0, sp.air - 1.5, 0);
    } else {
      put('w', 0.22 * sp.L, sp.air - 1.5, 0);
      put('w', -0.1 * sp.L, sp.air + 0.5, 0);
    }
  }
  g.visible = false;
  return g;
}

export class Captains {
  constructor(sim, scene, mat, ui) {
    this.S = sim; this.scene = scene; this.mat = mat; this.ui = ui;
    this.list = []; this.signals = []; this.events = [];
    this.cam = { x: 0, z: 0 };
    this.playerEnc = new Map();
    this.tick = -1; this.decN = 0; this.stamp = 0;
    this.stats = { ms: 0, acc: 0, decisions: 0, cands: 0, dps: 0, cps: 0, enc: 0, collisions: 0, t0: performance.now() };
    this.P = { id: 'player', isPlayer: true, pc: { i: -1, s: 0, d: 0, ang: 0, w: 300 }, tr: { tick: -2, plan: new Float32Array(4 * (K + 1)), cur: null } };
    this.P.tr.cur = this.P.tr.plan;
    this.scratch = { i: 0, x: 0, z: 0, tx: 1, tz: 0 };
    this.candT = new Float32Array(4 * (K + 1));
    this.longT = new Float32Array(4 * 28); this.longT2 = new Float32Array(4 * 28);
    this.surveyChannel();
    this.places();
    this.spawn();
  }

  // ------------------------------------------------------------ river frame
  // arc length s along the centreline (downstream +) and lateral offset d (+ = right bank when facing downstream)
  proj(x, z, hint, out) {
    const S = this.S, P = S.cl, n = P.length;
    let i = hint;
    const d2 = k => (P[k][0] - x) ** 2 + (P[k][1] - z) ** 2;
    if (i < 0 || i >= n) i = S.nearestCl(x, z);
    else {
      let d = d2(i);
      while (i > 0 && d2(i - 1) < d) { i--; d = d2(i); }
      while (i < n - 1 && d2(i + 1) < d) { i++; d = d2(i); }
      if (d > 300 * 300) i = S.nearestCl(x, z);
    }
    let best = 1e18;
    for (const j of [i - 1, i]) {
      if (j < 0 || j >= n - 1) continue;
      const a = P[j], b = P[j + 1], ex = b[0] - a[0], ez = b[1] - a[1], L2 = ex * ex + ez * ez;
      const t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / L2, 0, 1);
      const px = a[0] + ex * t, pz = a[1] + ez * t, dd = (x - px) ** 2 + (z - pz) ** 2;
      if (dd < best) {
        best = dd; const L = Math.sqrt(L2);
        out.s = S.cls[j] + t * L; out.d = (-(x - px) * ez + (z - pz) * ex) / L;
        out.ang = Math.atan2(ez, ex); out.w = a[2] + (b[2] - a[2]) * t;
      }
    }
    out.i = i;
    return out;
  }
  world(s, d, out) { const c = this.S.clAt(s); out.x = c.x - Math.sin(c.ang) * d; out.z = c.z + Math.cos(c.ang) * d; out.ang = c.ang; return out; }

  // survey the navigable channel every 20 m for each draught class, at low water
  surveyChannel() {
    const S = this.S, g = S.grid, len = S.cls[S.cls.length - 1];
    this.len = len; this.N = Math.floor(len / STEP) + 2;
    this.ch = TS.map(() => ({ lo: new Float32Array(this.N), hi: new Float32Array(this.N) }));
    const tmp = [];
    for (let k = 0; k < this.N; k++) {
      const c = S.clAt(Math.min(len, k * STEP)), nx = -Math.sin(c.ang), nz = Math.cos(c.ang), half = c.w / 2 + 40;
      tmp.length = 0;
      for (let d = -half; d <= half; d += 3.5) {
        const x = c.x + nx * d, z = c.z + nz * d;
        tmp.push([d, g.blocked(x, z) || g.regionAt(x, z) !== 1 ? 99 : g.bedAt(x, z)]);
      }
      TS.forEach((T, ci) => {
        const thr = LW_REF - T - 0.5;
        let runs = [], st = null;
        for (const [d, b] of tmp) { if (b < thr) { if (st === null) st = d; } else if (st !== null) { runs.push([st, d - 3.5]); st = null; } }
        if (st !== null) runs.push([st, tmp[tmp.length - 1][0]]);
        let r = runs.find(r => r[0] <= 0 && r[1] >= 0) || runs.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
        if (!r || r[1] - r[0] < 25) r = ci > 0 ? [this.ch[ci - 1].lo[k], this.ch[ci - 1].hi[k]] : [-c.w * 0.3, c.w * 0.3];
        this.ch[ci].lo[k] = r[0]; this.ch[ci].hi[k] = r[1];
      });
    }
  }
  chan(ci, s) {
    const k = clamp(Math.floor(s / STEP), 0, this.N - 2), C = this.ch[ci];
    return [Math.max(C.lo[k], C.lo[k + 1]), Math.min(C.hi[k], C.hi[k + 1])];
  }

  // ------------------------------------------------------------ places
  places() {
    const S = this.S, W = S.W, o = {};
    const tbIdx = S.nearestCl(...S.tb.center);
    const sLB = S.cls[S.nearestCl(...S.lb.center)] + 220, sTB = S.cls[tbIdx] + 260;
    this.sLB = sLB; this.sTB = sTB; this.sTBCenter = S.cls[tbIdx]; this.sSea = this.len - 260;
    this.locks = S.locks.map(L => { const p = this.proj(L.B[0], L.B[1], -1, o); return { kind: 'lock', name: L.name, s: p.s, side: Math.sign(p.d), L, width: L.width }; });
    const LM = W.landmarks, at = (name, key, side, s = null) => { const p = s === null ? this.proj(LM[key][0], LM[key][1], -1, o) : null; return { kind: 'wharf', name, s: s === null ? p.s : s, side }; };
    this.wharves = [
      at("Hay's Wharf", null, 1, 2060), at('Custom House Quay', null, -1, 1960), at("Butler's Wharf", null, 1, 2700),
      at('Free Trade Wharf, Ratcliff', null, -1, 4250), at('Stepney Power Station', 'stepney_ps', -1), at('Deptford Power Station', 'deptford_ps', 1),
      at('Greenwich Power Station', 'greenwich_ps', 1), at('East Greenwich Gasworks', 'gasholder', 1), at("Lyle's Plaistow Wharf", 'lyles', -1),
      at('Tate & Lyle, Thames Refinery', 'tate_lyle', -1), at('Royal Arsenal Pier', 'arsenal', 1),
    ];
    this.colliery = this.wharves.filter(w => /Power|Gasworks/.test(w.name));
    this.upperPoolWharves = this.wharves.filter(w => w.s < this.sTBCenter - 100);
    // Woolwich free ferry: two berths at each floating pier, one for each boat
    if (S.woolwichPiers && S.woolwichPiers.berths) {
      this.piers = S.woolwichPiers.berths;
    } else {
      const [nx, nz] = W.landmarks.woolwich_n, [sx, sz] = W.landmarks.woolwich_s;
      const pn = this.proj(nx, nz + 30, -1, {}), ps = this.proj(sx, sz - 30, -1, {});
      const tn = [Math.cos(pn.ang), Math.sin(pn.ang)], ts = [Math.cos(ps.ang), Math.sin(ps.ang)];
      this.piers = [-1, 1].map(k => ({
        n: { name: 'North Woolwich pier', x: nx + tn[0] * 38 * k, z: nz + 30 + tn[1] * 38 * k },
        s: { name: 'Woolwich pier', x: sx + ts[0] * 38 * k, z: sz - 30 + ts[1] * 38 * k },
      }));
    }
  }
  destFor(v) {
    const ok = p => p.s >= (v.type === 'steamer' ? this.sTB : this.sLB) - 1;
    if (v.type === 'steamer') {
      if (v.sub === 'coaster' && this.upperPoolWharves?.length && Math.random() < 0.35) return pick(this.upperPoolWharves);
      const locks = this.locks.filter(l => ok(l) && l.width >= (v.sub === 'collier' ? 18 : 13));
      return v.sub === 'collier' && Math.random() < 0.55 ? pick(this.colliery) : pick(locks);
    }
    return pick([...this.locks.filter(ok), ...this.wharves.filter(ok)]);
  }
  // where a vessel lies at a place: (s, d)
  // slot k: vessels bound for the same place lie 80 m apart along the bank (k = 0, 1, -1, 2, ...)
  berthAt(v, p, slot = 0) {
    if (p.kind === 'sea') { const [lo, hi] = this.chan(v.cls, this.sSea); return [this.sSea, (lo + hi) / 2]; }
    if (p.kind === 'lock') {
      const L = p.L, off = v.L / 2 + 25, x = L.B[0] - L.dir[0] * off, z = L.B[1] - L.dir[1] * off;
      const q = this.proj(x, z, -1, {}), s = clamp(q.s + slot * 80, 0, this.len), [lo, hi] = this.chan(v.cls, s);
      return [s, clamp(q.d, lo + v.B / 2 + 2, hi - v.B / 2 - 2)];
    }
    const s = clamp(p.s + slot * 80, 0, this.len), [lo, hi] = this.chan(v.cls, s);
    return [s, p.side > 0 ? hi - v.B / 2 - 2 : lo + v.B / 2 + 2];
  }
  freeSlot(v, p) {
    for (const k of [0, 1, -1, 2, -2, 3, -3]) if (!this.list.some(o => o !== v && o.mode !== 'gone' && o.dest === p && o.slot === k)) return k;
    return 4;
  }

  // ------------------------------------------------------------ routes
  riverRoute(v, s0, d0, s1, d1, endStop, fixedD = null) {
    const dirn = Math.sign(s1 - s0) || 1, span = Math.abs(s1 - s0), n = Math.max(3, Math.ceil(span / STEP) + 1);
    const ss = new Float32Array(n), dd = new Float32Array(n);
    const q = v.sail ? 0.3 : 0.42, b0 = Math.min(350, span * 0.35), b1 = Math.min(420, span * 0.4);
    const crossesTB = this.sTBCenter !== undefined && (s0 - this.sTBCenter) * (s1 - this.sTBCenter) < 0;
    for (let i = 0; i < n; i++) {
      const s = s0 + (s1 - s0) * i / (n - 1); ss[i] = s;
      const [lo, hi] = this.chan(v.cls, s), inset = v.B / 2 + 5, mid = (lo + hi) / 2, half = (hi - lo) / 2;
      let d = clamp(mid + dirn * q * half, lo + inset, Math.max(lo + inset, hi - inset));       // Art. 25
      if (crossesTB) {
        const wTB = 1 - sstep(70, 320, Math.abs(s - this.sTBCenter));
        if (wTB > 0) d += (clamp(dirn * 9, -18, 18) - d) * wTB;
      }
      const a = sstep(0, b0, Math.abs(s - s0)), b = sstep(0, b1, Math.abs(s1 - s));
      d = d0 + (d - d0) * a; d = d1 + (d - d1) * b; dd[i] = fixedD === null ? d : fixedD;
    }
    for (let pass = 0; pass < 3; pass++) for (let i = 1; i < n - 1; i++) dd[i] = dd[i] * 0.5 + (dd[i - 1] + dd[i + 1]) * 0.25;
    const R = { n, dirn, endStop, ferry: false, s: ss, d: dd, x: new Float32Array(n), z: new Float32Array(n), tx: new Float32Array(n), tz: new Float32Array(n), c: new Float32Array(n), lo: new Float32Array(n), hi: new Float32Array(n) };
    const o = {};
    for (let i = 0; i < n; i++) { this.world(ss[i], dd[i], o); R.x[i] = o.x; R.z[i] = o.z; }
    this.finishRoute(R, (i) => {
      let [lo, hi] = this.chan(v.cls, ss[i]), ins = v.B / 2 + 3;
      if (this.sTBCenter !== undefined && Math.abs(ss[i] - this.sTBCenter) < 150) {
        const archHalf = 28 - v.B / 2;
        lo = Math.max(lo, -archHalf); hi = Math.min(hi, archHalf);
      }
      return dirn > 0 ? [lo + ins - dd[i], hi - ins - dd[i]] : [dd[i] - (hi - ins), dd[i] - (lo + ins)];
    });
    return R;
  }
  lineRoute(a, b, lat) { // straight route (ferry crossing)
    const L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(3, Math.ceil(L / 15) + 1);
    const R = { n, dirn: 0, endStop: true, ferry: true, x: new Float32Array(n), z: new Float32Array(n), tx: new Float32Array(n), tz: new Float32Array(n), c: new Float32Array(n), lo: new Float32Array(n), hi: new Float32Array(n), s: new Float32Array(n), d: new Float32Array(n) };
    const o = {};
    for (let i = 0; i < n; i++) { const t = i / (n - 1); R.x[i] = a.x + (b.x - a.x) * t; R.z[i] = a.z + (b.z - a.z) * t; this.proj(R.x[i], R.z[i], -1, o); R.s[i] = o.s; R.d[i] = o.d; }
    this.finishRoute(R, i => { const e = Math.min(R.c[i] || 0, L - (R.c[i] || 0)); const w = lat * sstep(10, 70, e); return [-w, w]; });
    return R;
  }
  finishRoute(R, bounds) {
    const n = R.n; R.c[0] = 0;
    for (let i = 1; i < n; i++) R.c[i] = R.c[i - 1] + Math.hypot(R.x[i] - R.x[i - 1], R.z[i] - R.z[i - 1]);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), ex = R.x[b] - R.x[a], ez = R.z[b] - R.z[a], l = Math.hypot(ex, ez) || 1;
      R.tx[i] = ex / l; R.tz[i] = ez / l;
    }
    for (let i = 0; i < n; i++) { const [lo, hi] = bounds(i); R.lo[i] = Math.min(lo, 0); R.hi[i] = Math.max(hi, 0); }
    R.len = R.c[n - 1];
  }
  rp(R, c, o) { // position on route at distance c (o.i caches the segment)
    c = clamp(c, 0, R.len); let i = clamp(o.i, 0, R.n - 2);
    while (i < R.n - 2 && R.c[i + 1] < c) i++;
    while (i > 0 && R.c[i] > c) i--;
    const t = (c - R.c[i]) / Math.max(1e-6, R.c[i + 1] - R.c[i]);
    o.i = i; o.x = R.x[i] + (R.x[i + 1] - R.x[i]) * t; o.z = R.z[i] + (R.z[i + 1] - R.z[i]) * t;
    o.tx = R.tx[i] + (R.tx[i + 1] - R.tx[i]) * t; o.tz = R.tz[i] + (R.tz[i + 1] - R.tz[i]) * t;
    const l = Math.hypot(o.tx, o.tz) || 1; o.tx /= l; o.tz /= l;
    return o;
  }
  progress(v) {
    const R = v.R; let best = 1e18, bi = v.ri, bt = 0;
    for (let i = Math.max(0, v.ri - 2); i <= Math.min(R.n - 2, v.ri + 6); i++) {
      const ex = R.x[i + 1] - R.x[i], ez = R.z[i + 1] - R.z[i], L2 = ex * ex + ez * ez || 1;
      const t = clamp(((v.x - R.x[i]) * ex + (v.z - R.z[i]) * ez) / L2, 0, 1);
      const dx = v.x - R.x[i] - ex * t, dz = v.z - R.z[i] - ez * t, dd = dx * dx + dz * dz;
      if (dd < best) { best = dd; bi = i; bt = t; }
    }
    v.ri = bi; v.u = R.c[bi] + (R.c[bi + 1] - R.c[bi]) * bt;
    const px = R.x[bi] + (R.x[bi + 1] - R.x[bi]) * bt, pz = R.z[bi] + (R.z[bi + 1] - R.z[bi]) * bt;
    v.da = (v.x - px) * -R.tz[bi] + (v.z - pz) * R.tx[bi];
  }

  // ------------------------------------------------------------ vessels
  make(type, sub, k) {
    const sp = particularsFor(sub, { ai: true });
    let mesh, ferryRig = null, bargeRig = null, ball = null;
    if (type === 'ferry') {
      ferryRig = makeFerryRigged(this.mat, sp.L, sp.B);
      mesh = ferryRig.group;
    } else if (type === 'barge') {
      bargeRig = makeSailingBargeRigged(this.mat, sp.L, sp.B);
      mesh = bargeRig.group;
    } else {
      mesh = new THREE.Mesh(makeByType(sp.geo, k % 3, { L: sp.L, B: sp.B }), this.mat);
      mesh.castShadow = true;
      if (type === 'steamer') {
        ball = new THREE.Mesh(new THREE.SphereGeometry(0.85, 8, 6), new THREE.MeshStandardMaterial({ color: 0x080808, roughness: 0.6 }));
        ball.position.set(0.2 * sp.L, sp.air - 2.0, 0);
        ball.visible = false;
        mesh.add(ball);
      }
    }
    const lights = makeAiNavLights(sub, sp); mesh.add(lights);
    this.scene.add(mesh);
    const nm = NAMES[sub][k % NAMES[sub].length];
    const v = { id: 'v' + this.list.length, type, sub, ...sp, name: nm, mesh, lights, ball, ferryRig, bargeRig, mastLower: 0, tbState: null, paddleAngle: 0, dwellTotal: 0, pierInfo: null, x: 0, z: 0, h: 0, v: 0, dx: 0, dz: 0, yr: 0,
      R: null, ri: 0, u: 0, dc: 0, da: 0, cmd: { dT: 0, f: 1, kind: 'plan' }, encs: new Map(), mode: 'underway', pc: { i: -1, s: 0, d: 0, ang: 0, w: 300 },
      tows: [], trail: [], track: null, odo: 0, vf: type === "ferry" ? 1 : rnd(0.84, 1), tack: Math.random() < 0.5 ? 1 : -1, tacking: false, tackT: 0,
      nextDecide: Math.random() * DECIDE, dwell: 0, resumeT: 35, act: null, lastSig: -99, lastSigRt: -99, tr: { tick: -2, plan: new Float32Array(4 * (K + 1)), cur: new Float32Array(4 * (K + 1)) } };
    v.title = { barge: 'Sailing barge ', tow: 'Tug ', steamer: 'SS ', ferry: 'Ferry ' }[type] + nm;
    v.short = v.title;
    v.Lf = v.L; v.Bf = v.B; v.cOff = 0; v.sweptB = v.B;
    if (type === 'tow') {
      const nt = 2 + (k % 3);
      let back = v.L * 0.35;
      for (let j = 0; j < nt; j++) {
        const lm = new THREE.Mesh(makeByType('lighter', j), this.mat);
        lm.castShadow = true;
        this.scene.add(lm);
        const line = makeTowlineMesh();
        this.scene.add(line);
        const ropeLen = j === 0 ? 11.5 : 6.5;
        const hookA = j === 0 ? -0.35 * v.L : -0.455 * 25;
        const bittB = 0.455 * 25;
        back += ropeLen + 25 - (j === 0 ? 0 : 25 - 2 * 0.455 * 25);
        v.tows.push({
          mesh: lm, line, x: 0, z: 0, h: 0, vx: 0, vz: 0, w: 0,
          L: 25, B: 6.5, ropeLen, hookA, bittB,
          pc: { i: -1, s: 0, d: 0, ang: 0, w: 300 },
        });
      }
      v.nomLf = v.L / 2 + back;
      v.Lf = v.nomLf; v.cOff = v.L / 2 - v.Lf / 2; v.mass += nt * LIGHTER_DISP * ADDED_MASS;
      v.title += ` with ${nt} lighters`;
    }
    v.I = v.mass * (v.Lf * v.Lf + v.B * v.B) / 12;
    this.list.push(v);
    return v;
  }
  initTows(v) {
    if (!v.tows.length) return;
    const ch = Math.cos(v.h), sh = Math.sin(v.h);
    let ax = v.x + ch * v.tows[0].hookA, az = v.z + sh * v.tows[0].hookA;
    for (const t of v.tows) {
      const bx = ax - ch * t.ropeLen, bz = az - sh * t.ropeLen;
      t.x = bx - ch * t.bittB; t.z = bz - sh * t.bittB;
      t.h = v.h;
      t.vx = ch * v.v; t.vz = sh * v.v; t.w = 0;
      this.proj(t.x, t.z, v.pc.i, t.pc);
      ax = t.x - ch * t.bittB; az = t.z - sh * t.bittB;
    }
    this.updateTowEnvelope(v);
  }
  setTowVisible(v, vis) {
    for (const t of v.tows) { t.mesh.visible = vis; t.line.visible = vis; }
  }
  updateTowEnvelope(v) {
    if (!v.tows.length) return;
    const ch = Math.cos(v.h), sh = Math.sin(v.h);
    let minAl = -v.L / 2, maxAl = v.L / 2, maxAc = v.B / 2;
    for (const t of v.tows) {
      const ct = Math.cos(t.h), st = Math.sin(t.h), hl = t.L * 0.5, hb = t.B * 0.5;
      for (const [su, sv] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const dx = t.x + ct * hl * su - st * hb * sv - v.x;
        const dz = t.z + st * hl * su + ct * hb * sv - v.z;
        const al = dx * ch + dz * sh, ac = Math.abs(-dx * sh + dz * ch);
        if (al < minAl) minAl = al;
        if (al > maxAl) maxAl = al;
        if (ac > maxAc) maxAc = ac;
      }
    }
    v.Lf = Math.max(v.L, maxAl - minAl);
    v.cOff = (minAl + maxAl) * 0.5;
    v.sweptB = clamp(maxAc * 2, v.B, 28);
  }
  spawn() {
    let k = 0;
    for (let i = 0; i < 12; i++) this.make('barge', 'barge', k++);
    for (let i = 0; i < 6; i++) this.make('tow', 'tow', i);
    for (let i = 0; i < 4; i++) { this.make('steamer', 'coaster', i); this.make('steamer', 'collier', i); }
    for (let i = 0; i < 2; i++) this.make('ferry', 'ferry', i);
    let seededCoaster = false;
    for (const v of this.list) {
      if (v.type === 'ferry') { this.ferryBerth(v, this.list.indexOf(v) % 2 === 0 ? 'n' : 's', rnd(5, 60)); continue; }
      if (!seededCoaster && v.sub === 'coaster' && this.upperPoolWharves?.length) {
        seededCoaster = true;
        this.voyage(v, 'in', this.upperPoolWharves[0], 0.88);
        continue;
      }
      for (let tries = 0; tries < 12; tries++) { this.voyage(v, 'fresh'); if (!this.crowded(v)) break; }
    }
  }
  crowded(v, margin = 30) {
    for (const o of this.list) if (o !== v && o.R && Math.hypot(o.x - v.x, o.z - v.z) < (o.Lf + v.Lf) / 2 + margin) return true;
    const p = this.S.player; if (p && Math.hypot(p.x - v.x, p.z - v.z) < (p.L + v.Lf) / 2 + margin * 2) return true;
    return false;
  }
  // plan a new voyage. mode: 'fresh' (somewhere along it, at the start of the day), 'depart' (from where she lies),
  // 'in' (coming up from sea or the Estuary), 'out' (a steamer coming out of a dock, bound for sea)
  voyage(v, mode, forceTo = null, forceFrac = null) {
    let from, to;
    const sea = { kind: 'sea', name: v.type === 'barge' ? 'the Estuary' : 'sea' };
    const steamerLocks = () => this.locks.filter(l => l.s >= this.sTB && l.width >= (v.sub === 'collier' ? 18 : 13));
    if (v.type === 'steamer') {
      if (forceTo) { from = sea; to = forceTo; }
      else if (mode === 'in' || (mode === 'fresh' && Math.random() < 0.5)) { from = sea; to = this.destFor(v); }
      else { from = pick(steamerLocks()); to = sea; }
    } else {
      from = mode === 'depart' ? v.dest : mode === 'in' ? sea : (v.type === 'barge' && Math.random() < 0.15 ? sea : this.destFor(v));
      for (let g = 0; g < 30; g++) {
        to = v.type === 'barge' && from.kind !== 'sea' && Math.random() < 0.12 ? sea : this.destFor(v);
        if (to !== from && (to.kind === 'sea' || from.kind === 'sea' || Math.abs(to.s - from.s) >= 1200)) break;
      }
    }
    const [s0, d0] = mode === 'depart' ? [v.pc.s, v.pc.d] : this.berthAt(v, from);
    v.slot = this.freeSlot(v, to);
    const [s1, d1] = this.berthAt(v, to, v.slot);
    v.from = from; v.dest = to;
    v.R = this.riverRoute(v, s0, d0, s1, d1, to.kind !== 'sea');
    v.ri = 0; v.u = 0; v.dc = 0; v.cmd = { dT: 0, f: 1, kind: 'plan' }; v.mode = 'underway'; v.windDir = 0; v.dom = null;
    v.tbState = null; v.mastLower = 0; if (v.ball) v.ball.visible = false;
    for (const e of [...v.encs.values()]) this.endEnc(v, e.o);
    const fresh = mode === 'fresh', u0 = forceFrac !== null ? v.R.len * forceFrac : (fresh ? v.R.len * rnd(0.04, 0.85) : 0);
    const o = this.rp(v.R, u0, { i: 0 });
    if (mode !== 'depart') { v.x = o.x; v.z = o.z; v.h = Math.atan2(o.tz, o.tx); }
    v.v = fresh || forceFrac !== null ? v.vmax * v.vf * 0.8 : mode === 'depart' ? 0 : v.vmax * 0.6;
    v.ri = o.i; this.progress(v); this.proj(v.x, v.z, -1, v.pc);
    if (mode !== 'depart') { v.trail.length = 0; if (v.tows.length) this.initTows(v); }
  }
  depart(v) { this.voyage(v, 'depart'); this.windIfNeeded(v); }
  // casting off facing the wrong way: wind her (turn round), swinging the bow out towards mid-river
  windIfNeeded(v) {
    const R = v.R, t0 = Math.atan2(R.tz[0], R.tx[0]);
    if (Math.abs(wrap(t0 - v.h)) <= Math.PI * 0.55) return;
    const side = Math.sign(v.pc.d) || 1, cx = Math.sin(v.pc.ang) * side, cz = -Math.cos(v.pc.ang) * side;
    v.windDir = Math.sign(Math.cos(v.h) * cz - Math.sin(v.h) * cx) || 1; v.windT = 0; v.Bf = v.Lf;
  }
  recycle(v, inbound) {
    const old = { x: v.x, z: v.z };
    this.voyage(v, v.type !== 'steamer' || inbound ? 'in' : 'out');
    if (Math.hypot(v.x - this.cam.x, v.z - this.cam.z) < 700 || this.crowded(v, 60)) {
      v.x = old.x; v.z = old.z; v.mode = 'gone'; v.mesh.visible = false; this.setTowVisible(v, false); return false;
    }
    v.mesh.visible = true; this.setTowVisible(v, true); v.v = v.vmax * 0.6; v.track = null; v.odo = 0;
    for (const o of this.list) o.encs.delete(v.id);
    this.playerEnc.delete(v.id);
    return true;
  }
  ferryBerth(v, side, dwell) {
    const pr = this.piers[this.list.filter(f => f.type === 'ferry').indexOf(v)];
    const at = pr[side], other = pr[side === 'n' ? 's' : 'n'];
    v.pierSide = side; v.pierInfo = at; v.x = at.x; v.z = at.z; this.proj(v.x, v.z, -1, v.pc);
    const a = at.ang !== undefined ? at.ang : v.pc.ang;
    v.h = Math.abs(wrap(a - v.h)) < Math.PI / 2 ? a : a + Math.PI;
    v.R = this.lineRoute(at, other, 35); v.ri = 0; v.u = 0; v.dc = 0; v.v = 0;
    v.from = { name: at.name }; v.dest = { name: other.name, kind: 'pier' };
    v.mode = 'berthed'; v.dwell = dwell; v.dwellTotal = Math.max(20, dwell); v.waitT = 0; v.cmd = { dT: 0, f: 1, kind: 'plan' };
  }

  // ------------------------------------------------------------ helpers
  sailK(h) { // sailing barge polar: fraction of best speed for a heading
    const a = Math.abs(wrap(h - WIND_FROM));
    if (a < 0.65) return 0.12 + 0.3 * a / 0.65;
    if (a < 0.9) return 0.42 + (a - 0.65) / 0.25 * 0.38;
    if (a < 2.4) return 0.8 + 0.2 * Math.min(1, (a - 0.9) / 0.8);
    return 0.85;
  }
  vPlan(v, u) {
    let vm = v.vmax * v.vf;
    if (!v.R.endStop) return vm;
    const rem = v.R.len - u - 2;
    return rem <= 0 ? 0 : Math.min(vm, Math.sqrt(2 * v.acc * 0.5 * rem) + 0.12);
  }
  curAt(pc, out) { // tidal stream along the river at a river-frame position
    const lat = pc.d / (pc.w / 2), mag = this.curK * Math.max(0, 1 - lat * lat);
    out[0] = Math.cos(pc.ang) * mag; out[1] = Math.sin(pc.ang) * mag; return out;
  }
  velOf(o, out) {
    if (o.isPlayer) { const p = this.S.player; out[0] = Math.cos(p.h) * p.speed + (p.dx || 0); out[1] = Math.sin(p.h) * p.speed + (p.dz || 0); }
    else { out[0] = Math.cos(o.h) * o.v + o.dx; out[1] = Math.sin(o.h) * o.v + o.dz; }
    return out;
  }

  // ------------------------------------------------------------ per step
  step(dt) {
    const t0 = performance.now(), S = this.S;
    this.curK = -2.0 * (tideRate(S.t) / 5.48e-4);
    const tick = Math.floor(S.st / 0.25);
    if (S.player) this.P.stopT = Math.abs(S.player.speed) < 0.3 ? (this.P.stopT || 0) + dt : 0;
    if (tick !== this.tick) { this.tick = tick; this.updatePlayerContact(); }
    for (const v of this.list) {
      if (v.mode === 'gone') { if (!this.frozen && Math.random() < dt * 0.5) this.recycle(v, Math.random() < 0.5); continue; }
      if (v.mode === 'underway') { if (S.st >= v.nextDecide && !v.windDir) this.decide(v); this.steer(v, dt); }
      else if (v.mode === 'collision' || v.mode === 'stopped') this.drift(v, dt);
      else this.lie(v, dt);
      if (v.mode !== 'gone') this.record(v);
    }
    this.stats.acc += performance.now() - t0;
  }
  // once per frame: separate vessels that touched, place meshes, keep statistics
  post(realDt) {
    const t0 = performance.now();
    this.safetyNet();
    this.sync();
    this.stats.acc += performance.now() - t0;
    const st = this.stats; st.ms = st.ms * 0.95 + st.acc * 0.05; st.acc = 0;
    const now = performance.now();
    if (now - st.t0 > 1000) { st.dps = st.decisions * 1000 / (now - st.t0); st.cps = st.cands * 1000 / (now - st.t0); st.decisions = 0; st.cands = 0; st.t0 = now; }
    let e = 0; for (const v of this.list) e += v.encs.size; st.enc = e;
  }
  updatePlayerContact() {
    const p = this.S.player, P = this.P;
    if (!p) { P.active = false; return; }
    Object.assign(P, { x: p.x, z: p.z, h: p.h, v: p.speed, L: p.L, B: p.B, Lf: p.L, Bf: p.B, cOff: 0, steam: true, sail: false, mode: 'underway', name: p.V.name.split(/\s{2,}/)[1], type: p.type });
    P.short = P.name; P.title = P.name; P.mass = p.mass ?? particularsFor(p.type, p.V).mass;
    P.active = p.region === 1;
    if (P.active) this.proj(p.x, p.z, P.pc.i, P.pc);
  }

  steer(v, dt) {
    const R = v.R; this.progress(v);
    const rem = R.len - v.u;
    // arrival
    if (R.endStop && rem < Math.max(6, v.L * 0.25) && Math.abs(v.v) < 1.5) { this.arrive(v); return; }
    // her berth is taken (or the way to it is blocked): she brings up short and waits her turn
    if (R.endStop && rem < 260 && v.cmd.kind !== 'plan' && v.cmd.f <= 0 && Math.abs(v.v) < 0.25) { this.arrive(v); return; }
    if (!R.endStop && rem < 30) { if (!this.recycle(v, v.type === 'steamer' || Math.random() < 0.5)) return; return; }
    v.stopT = Math.abs(v.v) < 0.3 ? (v.stopT || 0) + dt : 0;
    // watchdog: if she has made no headway along her route for two minutes with nothing in the way, re-plan from where she is
    if ((v.wdT = (v.wdT || 0) + dt) > 120) {
      if (v.u - (v.wdU ?? -1e9) < 15 && v.cmd.kind === 'plan' && !v.windDir && !v.tacking && v.R.endStop !== undefined) {
        const to = v.dest, [s1, d1] = this.berthAt(v, to, v.slot || 0);
        if (to.kind !== 'pier') { v.R = this.riverRoute(v, v.pc.s, v.pc.d, s1, d1, to.kind !== 'sea'); v.ri = 0; v.u = 0; v.dc = 0; this.progress(v); this.stats.replans = (this.stats.replans || 0) + 1; }
      }
      v.wdT = 0; v.wdU = v.u;
    }
    v.Bf = v.windDir ? v.Lf : Math.max(v.B, v.sweptB || v.B);   // turning round or swinging a tow sweeps wider
    if (v.windDir && (v.windT = (v.windT || 0) + dt) > 120) v.windDir = 0;
    const cmd = v.cmd, lat = Math.max(0.8, 0.32 * Math.abs(v.v));
    v.dc += clamp(cmd.dT - v.dc, -lat * dt, lat * dt);
    this.scratch.i = v.ri;
    const look = v.windDir ? 3 * v.L : LOOK(v), o = this.rp(R, v.u + look, this.scratch);
    let tx = o.x - o.tz * v.dc, tz = o.z + o.tx * v.dc;
    if (rem < look) { const e = this.rp(R, R.len, this.scratch); tx = e.x - e.tz * v.dc + e.tx * 20; tz = e.z + e.tx * v.dc + e.tz * 20; }
    let hd = Math.atan2(tz - v.z, tx - v.x);
    // allow for the tidal stream: head up so that her track over the ground runs to the target
    if (Math.abs(v.v) > 0.5) { const c = this.curAt(v.pc, CUR), cp = -c[0] * Math.sin(hd) + c[1] * Math.cos(hd); hd -= Math.asin(clamp(cp / Math.abs(v.v), -0.8, 0.8)); }
    // sailing barges turn to windward on alternate tacks (except shooting Tower Bridge with lowered gear)
    const tbS = this.sTBCenter;
    const crossesTB = tbS !== undefined && (R.s[0] - tbS) * (R.s[R.n - 1] - tbS) < 0;
    const sDiffTB = tbS !== undefined ? (v.pc.s - tbS) * (R.dirn || 1) : 1e9;
    const distTB = tbS !== undefined ? Math.abs(v.pc.s - tbS) : 1e9;
    if (v.type === 'barge' && v.bargeRig) {
      const wantLower = (crossesTB && sDiffTB > -250 && sDiffTB < 120) || distTB < 140;
      v.mastLower = clamp((v.mastLower || 0) + (wantLower ? 1 : -1) * 0.14 * dt, 0, 1);
      v.air = 23 - 18.5 * v.mastLower;
    }
    v.tacking = false;
    if (v.sail && rem > 160 && distTB > 260 && (v.mastLower || 0) < 0.05) {
      const ta = Math.atan2(o.tz, o.tx);
      if (Math.abs(wrap(ta - WIND_FROM)) < 0.9) {
        v.tacking = true;
        const late = Math.sin(wrap(v.h - ta)), lo = R.lo[v.ri] * 0.85, hi = R.hi[v.ri] * 0.85;
        if (S_ST(this) - v.tackT > 12 && ((v.da > hi && late > 0.1) || (v.da < lo && late < -0.1) || cmd.tackNow)) { v.tack = -v.tack; v.tackT = S_ST(this); cmd.tackNow = false; }
        hd = WIND_FROM - v.tack * 0.82;
      } else if (Math.abs(wrap(hd - WIND_FROM)) < 0.82) hd = WIND_FROM + Math.sign(wrap(hd - WIND_FROM) || 1) * 0.82;
    }
    let err = wrap(hd - v.h);
    if (v.windDir) { if (Math.abs(err) > 1.4) err = v.windDir * Math.abs(err); else v.windDir = 0; }
    const frac = Math.min(1, Math.abs(v.v) / v.vmax), wmax = v.turn * (0.25 + 0.75 * frac) * (v.tows.length ? 0.75 : 1);
    v.h = wrap(v.h + (clamp(err * 0.9, -wmax, wmax) + v.yr) * dt);
    // speed
    let vc = cmd.f >= 0 ? this.vPlan(v, v.u) * cmd.f : cmd.f * v.vmax * 0.6;
    if (v.windDir) vc = Math.min(vc, v.vmax * 0.15);
    if (v.sail) {
      vc = Math.max(0, Math.min(vc, v.vmax * this.sailK(v.h)));
      if ((v.mastLower || 0) > 0.05 && cmd.f > 0) vc = Math.max(vc, 1.35 * cmd.f);
    }
    if (v.type === 'steamer' && this.S.towerBridgeNeed(v)) {
      if (crossesTB && sDiffTB > -450 && sDiffTB < 40) {
        if (sDiffTB < -20 && !v.tbState) {
          this.S.requestTowerBridge(v);
          v.tbState = 'requested';
          this.signalTower(v);
        }
        if (sDiffTB < 25 && this.S.tb.angle < 1.36) {
          const gap = Math.max(0, -sDiffTB - 75);
          const maxV = gap < 5 ? 0 : Math.sqrt(2 * v.acc * 0.4 * gap);
          vc = Math.min(vc, maxV);
          v.wdT = 0;
        } else if (this.S.tb.angle >= 1.36 && v.tbState === 'requested') {
          v.tbState = 'passing';
        }
      } else if (v.tbState && sDiffTB >= 70) {
        v.tbState = null;
      }
    }
    const a = (Math.sign(vc - v.v) !== Math.sign(v.v) && Math.abs(v.v) > 0.05) ? (v.brakeAcc || v.acc * 1.25) : v.acc;
    v.v += clamp(vc - v.v, -a * dt, a * dt);
    this.move(v, dt, true);
  }
  move(v, dt, current) {
    const c = current ? this.curAt(v.pc, CUR) : ZERO2;
    v.x += (Math.cos(v.h) * v.v + v.dx + c[0]) * dt; v.z += (Math.sin(v.h) * v.v + v.dz + c[1]) * dt;
    const kd = Math.exp(-dt / 7); v.dx *= kd; v.dz *= kd; v.yr *= Math.exp(-dt / 4);
    this.proj(v.x, v.z, v.pc.i, v.pc);
    if (v.type === 'ferry') v.paddleAngle = (v.paddleAngle || 0) + (v.v / 2.55) * dt;
    if (v.tows.length) this.stepTows(v, dt, current);
  }
  stepTows(v, dt, current) {
    if (dt <= 0 || !v.tows.length) return;
    const g = this.S.grid;
    // 1. Anisotropic hydrodynamic drag & tidal stream on each lighter
    for (const t of v.tows) {
      this.proj(t.x, t.z, v.pc.i, t.pc);
      const c = current ? this.curAt(t.pc, CUR_TOW) : ZERO2;
      const rvx = t.vx - c[0], rvz = t.vz - c[1];
      const ch = Math.cos(t.h), sh = Math.sin(t.h);
      let u = rvx * ch + rvz * sh;
      let s = -rvx * sh + rvz * ch;
      u *= Math.exp(-0.22 * dt);
      s *= Math.exp(-1.55 * dt);
      t.w = clamp((t.w - 0.055 * u * s * dt) * Math.exp(-1.85 * dt), -0.45, 0.45);
      t.vx = clamp(ch * u - sh * s + c[0], -15, 15);
      t.vz = clamp(sh * u + ch * s + c[1], -15, 15);
      t.x += t.vx * dt;
      t.z += t.vz * dt;
      t.h = wrap(t.h + t.w * dt);
    }

    // 2. Articulated towline constraints (pull-only taut hawser + bow lever arm) & anti-override
    const invM = 1.0, invI = 12 / ((25 * 25 + 6.5 * 6.5) * 1.4);
    const vch = Math.cos(v.h), vsh = Math.sin(v.h);
    const tvx = vch * v.v + v.dx, tvz = vsh * v.v + v.dz;
    for (let iter = 0; iter < 3; iter++) {
      for (let j = 0; j < v.tows.length; j++) {
        const t = v.tows[j];
        let ax, az, avx, avz, lh;
        if (j === 0) {
          ax = v.x + vch * t.hookA; az = v.z + vsh * t.hookA;
          avx = tvx; avz = tvz; lh = v.h;
        } else {
          const prev = v.tows[j - 1];
          const pch = Math.cos(prev.h), psh = Math.sin(prev.h);
          const prx = -pch * prev.bittB, prz = -psh * prev.bittB;
          ax = prev.x + prx; az = prev.z + prz;
          avx = prev.vx - prev.w * prz; avz = prev.vz + prev.w * prx; lh = prev.h;
        }
        const rx = Math.cos(t.h) * t.bittB, rz = Math.sin(t.h) * t.bittB;
        const bx = t.x + rx, bz = t.z + rz;
        const dx = bx - ax, dz = bz - az;
        const dist = Math.hypot(dx, dz);
        if (dist > t.ropeLen) {
          const ux = dx / dist, uz = dz / dist;
          const err = dist - t.ropeLen;
          const rCrossU = rx * uz - rz * ux;
          const wSum = invM + invI * rCrossU * rCrossU;
          const corr = err / wSum;
          t.x -= ux * corr * invM;
          t.z -= uz * corr * invM;
          t.h = wrap(t.h - rCrossU * corr * invI);
          if (iter === 2) {
            const rx2 = Math.cos(t.h) * t.bittB, rz2 = Math.sin(t.h) * t.bittB;
            const vBx = t.vx - t.w * rz2, vBz = t.vz + t.w * rx2;
            const relV = (vBx - avx) * ux + (vBz - avz) * uz;
            if (relV > 0) {
              const rCrossU2 = rx2 * uz - rz2 * ux;
              const wSum2 = invM + invI * rCrossU2 * rCrossU2;
              const jv = relV / wSum2;
              t.vx = clamp(t.vx - ux * jv * invM, -15, 15);
              t.vz = clamp(t.vz - uz * jv * invM, -15, 15);
              t.w = clamp(t.w - rCrossU2 * jv * invI, -0.5, 0.5);
            }
          }
        } else if (dist < 2.2) {
          // Anti-override fender repulsion when slowing/stopping
          const ux = dist > 0.05 ? dx / dist : -Math.cos(lh);
          const uz = dist > 0.05 ? dz / dist : -Math.sin(lh);
          const push = (2.2 - dist) * 0.5;
          t.x += ux * push; t.z += uz * push;
          if (iter === 2) {
            const relV = (t.vx - avx) * ux + (t.vz - avz) * uz;
            if (relV < 0) { t.vx -= ux * relV * 0.6; t.vz -= uz * relV * 0.6; }
          }
        }
      }
    }

    // 3. Soft bank clearance so trailing lighters never snag inside quays
    for (const t of v.tows) {
      this.proj(t.x, t.z, v.pc.i, t.pc);
      const ch = Math.cos(t.h), sh = Math.sin(t.h);
      for (const sgn of [0.48, -0.48]) {
        const px = t.x + ch * t.L * sgn, pz = t.z + sh * t.L * sgn;
        if (g.blocked(px, pz) || g.regionAt(px, pz) !== 1) {
          const inD = -Math.sign(t.pc.d || 1);
          const nx = -Math.sin(t.pc.ang) * inD, nz = Math.cos(t.pc.ang) * inD;
          t.x += nx * 0.45; t.z += nz * 0.45;
          const outV = t.vx * (-nx) + t.vz * (-nz);
          if (outV > 0) { t.vx += nx * outV; t.vz += nz * outV; }
        }
      }
    }
    this.updateTowEnvelope(v);
  }
  forget(v) { for (const o of this.list) if (o !== v) o.encs.delete(v.id); }   // others reassess a vessel that has stopped
  arrive(v) {
    v.v = 0; v.dx = v.dz = 0; this.forget(v);
    if (v.type === 'ferry') { this.ferryBerth(v, v.pierSide === 'n' ? 's' : 'n', rnd(45, 80)); return; }
    v.mode = v.dest.kind === 'lock' ? 'waiting' : 'berthed';
    v.dwell = v.mode === 'waiting' ? rnd(80, 200) : rnd(120, 320);
    v.cmd = { dT: 0, f: 1, kind: 'plan' };
    for (const e of v.encs.values()) this.endEnc(v, e.o);
  }
  // alongside, or waiting off a lock
  lie(v, dt) {
    v.v = 0; v.dwell -= dt;
    const a = (v.type === 'ferry' && v.pierInfo?.ang !== undefined) ? v.pierInfo.ang : v.pc.ang;
    const want = Math.abs(wrap(a - v.h)) < Math.PI / 2 ? a : a + Math.PI;
    const rate = v.type === 'ferry' ? 0.18 : 0.05;
    v.h = wrap(v.h + clamp(wrap(want - v.h), -rate * dt, rate * dt));
    if (v.tows.length) this.stepTows(v, dt, false);
    if (v.dwell > 0) return;
    if (v.type === 'ferry' || v.ready) { if (this.S.st >= v.nextDecide) this.readyCheck(v); return; }
    if (v.type === 'steamer' && v.mode === 'waiting') {
      // she locks in: when nobody is looking, she is gone, and another vessel comes up from sea or out of a dock
      if (Math.hypot(v.x - this.cam.x, v.z - this.cam.z) > 600) { if (!this.recycle(v, Math.random() < 0.5)) v.dwell = 10; } else v.dwell = 20;
      return;
    }
    if (v.type === 'steamer') { // discharged at the jetty: away to sea, light
      const fromB = v.dest; v.dest = { kind: 'sea', name: 'sea' }; const [s1, d1] = this.berthAt(v, v.dest);
      v.R = this.riverRoute(v, v.pc.s, v.pc.d, s1, d1, false); v.from = fromB; v.ri = 0; v.u = 0; v.dc = 0; v.v = 0;
      this.windIfNeeded(v);
    } else this.depart(v);
    // she has her orders, but casts off only when the river is clear (Art. 29)
    v.mode = 'berthed'; v.ready = true; v.waitT = 0; v.nextDecide = this.S.st;
  }
  // after a collision: no steering, engines stopped then astern, until she lies stopped
  drift(v, dt) {
    v.colT += dt;
    if (v.mode === 'collision') {
      const f = v.steam && !v.tows.length && v.colT > 1.5 ? -0.6 : 0;
      const vc = f * v.vmax * 0.6;
      const ba = v.brakeAcc || v.acc * 1.25;
      if (f < 0 && v.v <= 0.05) v.v = Math.max(v.v, 0) * 0.9; else v.v += clamp(vc - v.v, -ba * dt, ba * dt);
      const px = v.x, pz = v.z, ph = v.h;
      v.h = wrap(v.h + v.yr * dt);
      this.move(v, dt, true);
      if (this.hullBlocked(v)) { v.x = px; v.z = pz; v.h = ph; v.dx = v.dz = 0; v.yr = 0; v.v = 0; this.proj(v.x, v.z, v.pc.i, v.pc); }
      if (v.v < 0.12 && Math.hypot(v.dx, v.dz) < 0.15 && Math.abs(v.yr) < 0.01 && v.colT > 3) { v.mode = 'stopped'; v.colT = 0; v.v = 0; v.dx = v.dz = 0; v.resumeT = rnd(25, 50); }
    } else if (v.colT > v.resumeT && !this.list.some(o => o !== v && o.mode !== 'gone' && Math.hypot(o.x - v.x, o.z - v.z) < (o.Lf + v.Lf) / 2 + 15)) { // examined the damage, and is clear: resumes her voyage
      v.mode = 'underway'; v.cmd = { dT: 0, f: 1, kind: 'plan' };
      const to = v.dest, [s1, d1] = to.kind === 'pier' ? [null, null] : this.berthAt(v, to, v.slot || 0);
      if (v.type === 'ferry') { const pr = this.piers[this.list.filter(f => f.type === 'ferry').indexOf(v)]; const other = pr[v.pierSide === 'n' ? 's' : 'n']; v.R = this.lineRoute({ x: v.x, z: v.z }, other, 35); }
      else v.R = this.riverRoute(v, v.pc.s, v.pc.d, s1, d1, to.kind !== 'sea');
      v.ri = 0; v.u = 0; v.dc = 0; v.encs.clear();
    }
  }
  hullBlocked(v) {
    const g = this.S.grid, ca = Math.cos(v.h), sa = Math.sin(v.h), tide = this.S.tide;
    for (const [u, w] of [[0.5, 0], [0.4, 0.5], [0.4, -0.5], [-0.45, 0.5], [-0.45, -0.5]]) {
      const x = v.x + ca * u * v.L - sa * w * v.B, z = v.z + sa * u * v.L + ca * w * v.B;
      if (g.blocked(x, z) || (g.regionAt(x, z) === 1 && g.bedAt(x, z) > tide - v.T * 0.7)) return true;
    }
    return false;
  }
  record(v) {
    if (!v.track) { v.track = []; v.odo = 0; }
    const tr = v.track, last = tr[tr.length - 1];
    const flag = v.mode === 'collision' ? 2 : (v.cmd.kind === 'avoid' || v.cmd.kind === 'extremis') ? 1 : 0;
    if (last) { const d = Math.hypot(v.x - last[0], v.z - last[1]); if (d < 10) { if (flag > last[3]) last[3] = flag; return; } v.odo += d; }
    tr.push([v.x, v.z, v.odo, flag]);
    if (tr.length > 220) tr.splice(0, tr.length - 220);
  }

  // ------------------------------------------------------------ prediction
  traj(o) {
    const T = o.tr;
    if (T.tick === this.tick) return T;
    T.tick = this.tick;
    if (o.isPlayer) { this.predictLinear(o, 1, T.plan); T.cur = T.plan; return T; }
    this.predict(o, PLAN(o), T.plan);
    const same = o.cmd.kind === 'plan' || o.mode !== 'underway';
    if (same) T.cur.set(T.plan); else this.predict(o, o.cmd, T.cur);
    return T;
  }
  predict(v, cmd, out, KK = K) {
    if (v.mode !== 'underway' || v.windDir) {
      if (v.mode === 'collision') return this.predictDrift(v, out, KK);
      const ch = Math.cos(v.h), sh = Math.sin(v.h);
      for (let k = 0; k <= KK; k++) { const i = 4 * k; out[i] = v.x + ch * v.cOff; out[i + 1] = v.z + sh * v.cOff; out[i + 2] = ch; out[i + 3] = sh; }
      return out;
    }
    if (v.tacking && !cmd.forceRoute) return this.predictLinear(v, cmd.f, out, KK, cmd.tackNow);
    const R = v.R, o = this.scratch2 || (this.scratch2 = { i: 0 });
    const oTail = this.scratch3 || (this.scratch3 = { i: 0 });
    o.i = v.ri; oTail.i = Math.max(0, v.ri - 8);
    let u = v.u, vel = v.v, dc = v.dc, da = v.da;
    const lat = Math.max(0.8, 0.32 * Math.abs(v.v));
    this.rp(R, u, o);
    const c = this.curAt(v.pc, CUR2), along = c[0] * o.tx + c[1] * o.tz;
    const ex = v.x - (o.x - o.tz * da), ez = v.z - (o.z + o.tx * da);
    const hasTow = v.tows.length > 0;
    const lastTow = hasTow ? v.tows[v.tows.length - 1] : null;
    const tailLen = hasTow ? Math.max(v.L * 0.5, (v.nomLf || v.Lf) - v.L * 0.5) : 0;
    const actTailX = lastTow ? lastTow.x - Math.cos(lastTow.h) * (lastTow.L * 0.5) : 0;
    const actTailZ = lastTow ? lastTow.z - Math.sin(lastTow.h) * (lastTow.L * 0.5) : 0;
    for (let k = 0; k <= KK; k++) {
      if (k > 0) {
        let tgt = cmd.f >= 0 ? this.vPlan(v, u) * cmd.f : cmd.f * v.vmax * 0.6;
        if (v.sail) tgt = Math.min(tgt, v.vmax * this.sailK(Math.atan2(o.tz, o.tx)));
        const a = (Math.sign(tgt - vel) !== Math.sign(vel) && Math.abs(vel) > 0.05 ? (v.brakeAcc || v.acc * 1.25) : v.acc) * DT_K;
        const nv = vel + clamp(tgt - vel, -a, a);
        u += ((vel + nv) / 2 + along) * DT_K; vel = nv;
        dc += clamp(cmd.dT - dc, -lat * DT_K, lat * DT_K);
        da += (dc - da) * Math.min(1, DT_K * Math.max(1, Math.abs(vel)) / (LOOK(v) * 1.2));   // she answers her helm with a lag
        this.rp(R, u, o);
      }
      const fade = Math.max(0, 1 - k / 4), i = 4 * k;
      if (hasTow) {
        const bx = o.x - o.tz * da + ex * fade + o.tx * (v.L * 0.5);
        const bz = o.z + o.tx * da + ez * fade + o.tz * (v.L * 0.5);
        this.rp(R, Math.max(0, u - tailLen), oTail);
        const rtx = oTail.x - oTail.tz * da * 0.65, rtz = oTail.z + oTail.tx * da * 0.65;
        const tailX = rtx + (actTailX - rtx) * fade, tailZ = rtz + (actTailZ - rtz) * fade;
        const dx = bx - tailX, dz = bz - tailZ, dl = Math.hypot(dx, dz) || 1;
        out[i] = (bx + tailX) * 0.5; out[i + 1] = (bz + tailZ) * 0.5;
        out[i + 2] = dx / dl; out[i + 3] = dz / dl;
      } else {
        const ch = o.tx, sh = o.tz;
        out[i] = o.x - o.tz * da + ex * fade + ch * v.cOff; out[i + 1] = o.z + o.tx * da + ez * fade + sh * v.cOff; out[i + 2] = ch; out[i + 3] = sh;
      }
    }
    return out;
  }
  // straight on in the river frame (the player, and a barge on a tack, which goes about at the edge of the fairway)
  predictLinear(o, f, out, KK = K, flip = false) {
    const pc = o.pc, ve = this.velOf(o, VEL), c = o.isPlayer ? this.curAtPlayer() : this.curAt(pc, CUR2);
    let vx = ve[0] * (o.isPlayer ? 1 : f) + c[0], vz = ve[1] * (o.isPlayer ? 1 : f) + c[1];
    const ca = Math.cos(pc.ang), sa = Math.sin(pc.ang);
    let vs = vx * ca + vz * sa, vd = -vx * sa + vz * ca, psi = wrap(o.h - pc.ang);
    if (flip) { vd = -vd; psi = -psi; }
    let s = pc.s, d = pc.d, lo = -1e9, hi = 1e9;
    if (o.tacking && o.R) { const R = o.R, i = o.ri, dr = R.d[i], a1 = dr + R.dirn * R.lo[i] * 0.85, a2 = dr + R.dirn * R.hi[i] * 0.85; lo = Math.min(a1, a2); hi = Math.max(a1, a2); }
    const w = WTMP;
    for (let k = 0; k <= KK; k++) {
      if (k > 0) { s += vs * DT_K; d += vd * DT_K; if (d > hi) { d = 2 * hi - d; vd = -vd; psi = -psi; } else if (d < lo) { d = 2 * lo - d; vd = -vd; psi = -psi; } }
      this.world(clamp(s, 0, this.len), d, w);
      const hh = w.ang + psi, i = 4 * k, ch = Math.cos(hh), sh = Math.sin(hh);
      out[i] = w.x + ch * (o.cOff || 0); out[i + 1] = w.z + sh * (o.cOff || 0); out[i + 2] = ch; out[i + 3] = sh;
    }
    return out;
  }
  curAtPlayer() { const p = this.S.player, c = this.S.currentAt(p.x, p.z, p.hint); CUR3[0] = c[0]; CUR3[1] = c[1]; return CUR3; }
  predictDrift(v, out, KK) {
    const vx = Math.cos(v.h) * Math.max(0, v.v) + v.dx, vz = Math.sin(v.h) * Math.max(0, v.v) + v.dz, ch = Math.cos(v.h), sh = Math.sin(v.h);
    for (let k = 0; k <= KK; k++) { const t = 7 * (1 - Math.exp(-k * DT_K / 7)), i = 4 * k; out[i] = v.x + vx * t + ch * v.cOff; out[i + 1] = v.z + vz * t + sh * v.cOff; out[i + 2] = ch; out[i + 3] = sh; }
    return out;
  }
  // closest approach between two predicted tracks, as a fraction of the room each needs (< 1 = too close)
  minSep(A, a, B, b, KK = K) {
    let best = 1e9, bk = 0;
    const mA = 12 + 0.12 * (a.Lf + b.Lf), mC = 11 + 0.35 * (a.Bf + b.Bf);
    const evalSep = (dx, dz, ca, sa, cb, sb) => {
      const al = dx * ca + dz * sa, ac = -dx * sa + dz * ca;
      const ct = Math.abs(ca * cb + sa * sb), st = Math.abs(ca * sb - sa * cb);
      const eA = a.Lf / 2 + b.Lf / 2 * ct + b.Bf / 2 * st + mA, eC = a.Bf / 2 + b.Lf / 2 * st + b.Bf / 2 * ct + mC;
      return (al / eA) ** 2 + (ac / eC) ** 2;
    };
    for (let k = 0; k <= KK; k++) {
      const i = 4 * k, dx = B[i] - A[i], dz = B[i + 1] - A[i + 1];
      if (dx * dx + dz * dz <= 360000) {
        const q = evalSep(dx, dz, A[i + 2], A[i + 3], B[i + 2], B[i + 3]);
        if (q < best) { best = q; bk = k; }
      }
      if (k < KK) {
        const j = i + 4;
        const dvx = (B[j] - A[j]) - dx, dvz = (B[j + 1] - A[j + 1]) - dz;
        const dv2 = dvx * dvx + dvz * dvz;
        if (dv2 > 1e-6) {
          let ca = A[i + 2] + A[j + 2], sa = A[i + 3] + A[j + 3];
          const la = Math.hypot(ca, sa); if (la > 1e-6) { ca /= la; sa /= la; } else { ca = A[i + 2]; sa = A[i + 3]; }
          let cb = B[i + 2] + B[j + 2], sb = B[i + 3] + B[j + 3];
          const lb = Math.hypot(cb, sb); if (lb > 1e-6) { cb /= lb; sb /= lb; } else { cb = B[i + 2]; sb = B[i + 3]; }
          const ct = Math.abs(ca * cb + sa * sb), st = Math.abs(ca * sb - sa * cb);
          const eA = a.Lf / 2 + b.Lf / 2 * ct + b.Bf / 2 * st + mA, eC = a.Bf / 2 + b.Lf / 2 * st + b.Bf / 2 * ct + mC;
          const p0 = (dx * ca + dz * sa) / eA, dp = (dvx * ca + dvz * sa) / eA;
          const r0 = (-dx * sa + dz * ca) / eC, dr = (-dvx * sa + dvz * ca) / eC;
          const denom = dp * dp + dr * dr;
          const u = denom > 1e-9 ? -(p0 * dp + r0 * dr) / denom : -(dx * dvx + dz * dvz) / dv2;
          if (u > 0 && u < 1) {
            const dxu = dx + dvx * u, dzu = dz + dvz * u;
            if (dxu * dxu + dzu * dzu <= 360000) {
              let cau = A[i + 2] + (A[j + 2] - A[i + 2]) * u, sau = A[i + 3] + (A[j + 3] - A[i + 3]) * u;
              const lau = Math.hypot(cau, sau); if (lau > 1e-6) { cau /= lau; sau /= lau; } else { cau = ca; sau = sa; }
              let cbu = B[i + 2] + (B[j + 2] - B[i + 2]) * u, sbu = B[i + 3] + (B[j + 3] - B[i + 3]) * u;
              const lbu = Math.hypot(cbu, sbu); if (lbu > 1e-6) { cbu /= lbu; sbu /= lbu; } else { cbu = cb; sbu = sb; }
              const q = evalSep(dxu, dzu, cau, sau, cbu, sbu);
              if (q < best) { best = q; bk = k + u; }
            }
          }
        }
      }
    }
    this._sep = Math.sqrt(best); this._k = bk;
    return this._sep;
  }

  // ------------------------------------------------------------ the Rules
  classify(a, b) {
    const ds = b.pc.s - a.pc.s, dd = b.pc.d - a.pc.d;
    const pa = wrap(a.h - a.pc.ang), pb = wrap(b.h - b.pc.ang);
    const brgA = wrap(Math.atan2(dd, ds) - pa), brgB = wrap(Math.atan2(-dd, -ds) - pb), relH = wrap(pb - pa);
    const va = a.v, vb = b.v;
    const r = (ra, rb, rule, code, star = false) => ({ ra, rb, rule, code, star });
    // a vessel alongside, waiting off a lock or lying stopped cannot get out of anyone's way: keep clear of her
    if (b.mode !== 'underway' || b.windDir) return r('give', 'stand', 'Art. 29', b.windDir ? 'winding' : 'obstacle');
    if (a.mode !== 'underway' || a.windDir) return r('stand', 'give', 'Art. 29', 'obstacle-b');
    // Art. 24 overtaking: coming up from more than two points abaft her beam
    // (a vessel more than two points abaft the other's beam is deemed to be overtaking; if both are, the slower one ahead stands on)
    const abaftB = Math.abs(brgB) > ABAFT, abaftA = Math.abs(brgA) > ABAFT;
    if (Math.abs(relH) < Math.PI / 2 && (abaftB || abaftA)) {
      if (abaftB && (!abaftA || va >= vb)) return r('give', 'stand', 'Art. 24', 'overtaking');
      return r('stand', 'give', 'Art. 24', 'overtaken');
    }
    if (a.sail && !b.sail) return r('stand', 'give', 'Art. 20', 'sail-stand');
    if (b.sail && !a.sail) return r('give', 'stand', 'Art. 20', 'steam-give');
    if (a.sail && b.sail) {
      const wa = wrap(WIND_FROM - a.h), wb = wrap(WIND_FROM - b.h), CH = 1.15;
      const chA = Math.abs(wa) < CH, chB = Math.abs(wb) < CH, aftA = Math.abs(wa) > 2.7, aftB = Math.abs(wb) > 2.7;
      const wx = Math.cos(WIND_FROM), wz = Math.sin(WIND_FROM), windward = (a.x - b.x) * wx + (a.z - b.z) * wz > 0;  // a further up to windward?
      if (chA !== chB) return chA ? r('stand', 'give', 'Art. 17(a)', 'free-b') : r('give', 'stand', 'Art. 17(a)', 'free-a');
      if (chA && chB && Math.sign(wa) !== Math.sign(wb)) return wa < 0 ? r('give', 'stand', 'Art. 17(b)', 'port-a') : r('stand', 'give', 'Art. 17(b)', 'port-b');
      if (!chA && aftA !== aftB) return aftA ? r('give', 'stand', 'Art. 17(e)', 'aft-a') : r('stand', 'give', 'Art. 17(e)', 'aft-b');
      if (!chA && Math.sign(wa) !== Math.sign(wb)) return wa < 0 ? r('give', 'stand', 'Art. 17(c)', 'portwind-a') : r('stand', 'give', 'Art. 17(c)', 'portwind-b');
      return windward ? r('give', 'stand', 'Art. 17(d)', 'windward-a') : r('stand', 'give', 'Art. 17(d)', 'windward-b');
    }
    // both steam: meeting end-on (in a winding river, opposite ways along the fairway), else crossing
    if (Math.abs(wrap(relH - Math.PI)) < 0.6 && Math.abs(brgA) < 1.0) return r('both', 'both', 'Art. 18', 'meeting', true);
    if (brgA > 0 && brgA < ABAFT) return r('give', 'stand', 'Art. 19', 'crossing', true);
    if (brgB > 0 && brgB < ABAFT) return r('stand', 'give', 'Art. 19', 'crossing', true);
    if (Math.abs(relH) > Math.PI / 2) return r('both', 'both', 'Art. 18', 'meeting', true);   // passing on opposite courses: both keep to starboard
    return r('both', 'both', 'Art. 27', 'special');
  }
  // what a role means, in a master's words (third person for labels) or as advice to the player
  phrase(role, rule, code, other, you = false) {
    const O = other;
    if (you) {
      const t = {
        'give|overtaking': `You are overtaking ${O}: keep out of her way.`, 'stand|overtaken': `${O} is overtaking you: hold your course and speed.`,
        'give|steam-give': `${O} is under sail: steam gives way to sail.`, 'stand|sail-stand': `${O} is to keep out of your way.`,
        'both|meeting': `Meeting ${O} end-on: both of you alter course to starboard.`,
        'give|crossing': `${O} is crossing from your starboard side: keep out of her way, and do not cross ahead of her.`,
        'stand|crossing': `${O} is crossing from your port side: she gives way. Hold your course and speed.`,
        'both|special': `Close quarters with ${O}: take whatever action best avoids a collision.`,
      }[role + '|' + code];
      const refs = role === 'stand' && rule !== 'Art. 21' ? `Arts. ${rule.slice(5)}, 21` : code === 'crossing' && role === 'give' ? 'Arts. 19, 22' : rule;
      return t ? `${t} (${refs})` : `${O}: keep a good lookout.`;
    }
    if (role === 'both') return code === 'meeting' ? `meeting ${O} end-on` : `close quarters with ${O}`;
    if (role === 'give') return { winding: `keeping clear of ${O}, turning round`, obstacle: `keeping clear of ${O}, which has stopped`, overtaking: `overtaking ${O}`, 'steam-give': `steam gives way to sail, ${O}`, crossing: `crossing, ${O} on my starboard side` }[code] || `giving way to ${O}`;
    return { overtaken: `being overtaken by ${O}`, 'sail-stand': `${O} to keep clear of sail`, crossing: `crossing, ${O} to give way` }[code] || `${O} to give way`;
  }
  newEnc(v, o) {
    const r = this.classify(v, o);
    const e = { o, role: r.ra, rule: r.rule, code: r.code, star: r.star, t0: this.S.st, sep: 9 };
    if (r.ra === 'stand' && r.rule !== 'Art. 21') e.ruleShown = 'Art. 21'; else e.ruleShown = r.rule;
    v.encs.set(o.id, e);
    if (o.isPlayer) this.playerEnc.set(v.id, { v, role: r.rb, rule: r.rule, code: r.code, sep: 9 });
    return e;
  }
  endEnc(v, o) { v.encs.delete(o.id); if (o.isPlayer) this.playerEnc.delete(v.id); }

  contacts(v) {
    const out = CONTACTS; out.length = 0;
    for (const o of this.list) if (o !== v && o.mode !== 'gone' && Math.abs(o.x - v.x) < RANGE && Math.abs(o.z - v.z) < RANGE && (o.x - v.x) ** 2 + (o.z - v.z) ** 2 < RANGE * RANGE) out.push(o);
    const P = this.P; if (P.active && (P.x - v.x) ** 2 + (P.z - v.z) ** 2 < RANGE * RANGE) out.push(P);
    return out;
  }
  decide(v) {
    // every half second; when time is hastened, no more often than every ~0.12 s of real time (she still looks 54 s ahead)
    const S = this.S; v.nextDecide = S.st + DECIDE * Math.max(1, S.hasten / 4) * rnd(0.85, 1.15); this.stats.decisions++;
    const T0 = this.traj(v), C = this.contacts(v), stamp = ++this.stamp;
    let need = false, extremis = false, starOnly = false, dom = null, domSep = 9;
    const va = this.velOf(v, VA);
    for (const o of C) {
      const To = this.traj(o);
      const sPP = this.minSep(T0.plan, v, To.plan, o);
      let e = v.encs.get(o.id);
      if (!e && sPP < 1.1) e = this.newEnc(v, o);
      if (!e) continue;
      e.stamp = stamp;
      const sCC = this.minSep(T0.cur, v, To.cur, o), kCC = this._k;
      const sPC = this.minSep(T0.plan, v, To.cur, o), kPC = this._k;
      const vb = this.velOf(o, VB), rx = o.x - v.x, rz = o.z - v.z, dist = Math.hypot(rx, rz);
      const opening = rx * (vb[0] - va[0]) + rz * (vb[1] - va[1]) > 0;
      if (sPP >= 1.15 && sCC > 1.2 && (opening || dist > 650)) { this.endEnc(v, o); continue; }
      e.sep = sCC; e.tc = kCC * DT_K; e.extremis = false;
      // the give-way vessel has stopped in her path and stays stopped: go round her (Art. 29)
      if (e.role === 'stand' && (o.stopT || 0) > 12) { e.role = 'give'; e.rule = e.ruleShown = 'Art. 29'; e.code = 'obstacle'; e.star = false; }
      if (o.isPlayer) { const pe = this.playerEnc.get(v.id); if (pe) { pe.sep = sCC; pe.tc = e.tc; } }
      if (e.role === 'give' || e.role === 'both') { need = true; if (e.star) starOnly = true; }
      else if (sPC < 0.8 && kPC * DT_K < 24) { extremis = true; e.extremis = true; }
      if (sCC < domSep) { domSep = sCC; dom = e; }
    }
    for (const [id, e] of v.encs) if (e.stamp !== stamp) this.endEnc(v, e.o);
    let cmd;
    if (need || extremis) cmd = this.choose(v, C, starOnly, !need);
    else cmd = v.cmd.kind === 'plan' ? v.cmd : { ...PLAN(v), kind: 'plan', resumed: S.st };
    this.apply(v, cmd, dom);
  }
  choose(v, C, starOnly, extremisOnly) {
    const R = v.R, base = 0, S = this.S;
    let lo = -1e9, hi = 1e9;
    for (let i = v.ri; i < Math.min(R.n, v.ri + 22); i++) { lo = Math.max(lo, R.lo[i]); hi = Math.min(hi, R.hi[i]); }
    lo = Math.min(lo, v.da, 0); hi = Math.max(hi, v.da, 0);
    const ds = [base];
    if (!v.tacking) {
      if (hi > base + 3) for (const f of [0.15, 0.3, 0.5, 0.75, 1]) ds.push(base + (hi - base) * f);
      if (!starOnly && lo < base - 3) for (const f of [0.15, 0.3, 0.5, 0.75, 1]) ds.push(base + (lo - base) * f);
      if (v.cmd.kind !== 'plan' && !ds.includes(v.cmd.dT)) ds.push(clamp(v.cmd.dT, lo, hi));
    }
    const fs = v.sail ? [1, 0.6, 0.35, 0] : v.tows.length ? [1, 0.6, 0.3, 0] : [1, 0.65, 0.35, 0, -0.6];
    const flips = v.tacking ? [false, true] : [false];
    const prevSide = v.cmd.kind === 'plan' ? 0 : Math.sign(v.cmd.dT - base);
    let overtaking = false; for (const e of v.encs.values()) if (e.code === 'overtaking') overtaking = true;
    let best = null, bc = 1e18, bsep = 0;
    for (const flip of flips) for (const dT of ds) for (const f of fs) {
      const cand = { dT, f, tackNow: flip, kind: extremisOnly ? 'extremis' : 'avoid' };
      if (flip && S.st - v.tackT < 12) continue;
      this.predict(v, cand, this.candT); this.stats.cands++;
      let c = 0, ms = 9;
      for (const o of C) {
        const To = o.tr; const s = this.minSep(this.candT, v, To.cur, o), k = this._k; if (s < ms) ms = s;
        if (s < 1.4) { const urg = 1 + (K - k) / K; c += (40 * (1.4 - s) ** 2 + (s < 1 ? 60 * (1 - s) + 25 : 0)) * urg; }
        const e = v.encs.get(o.id);
        if (e && e.role === 'give' && (e.code === 'crossing' || e.code === 'steam-give') && s < 1.8) { // Art. 22: do not cross ahead
          const kf = Math.min(K - 1, Math.floor(k)), ku = k - kf, i0 = 4 * kf, i1 = i0 + 4;
          const ax = this.candT[i0] + (this.candT[i1] - this.candT[i0]) * ku;
          const az = this.candT[i0 + 1] + (this.candT[i1 + 1] - this.candT[i0 + 1]) * ku;
          const bx = To.cur[i0] + (To.cur[i1] - To.cur[i0]) * ku;
          const bz = To.cur[i0 + 1] + (To.cur[i1 + 1] - To.cur[i0 + 1]) * ku;
          const bcx = To.cur[i0 + 2] + (To.cur[i1 + 2] - To.cur[i0 + 2]) * ku;
          const bcz = To.cur[i0 + 3] + (To.cur[i1 + 3] - To.cur[i0 + 3]) * ku;
          const rx = ax - bx, rz = az - bz;
          if (rx * bcx + rz * bcz > 0) c += 1.6;
        }
      }
      c += Math.abs(dT - base) / 45 + (1 - Math.max(0, f)) * (overtaking ? 5 : 2.4) + (f <= 0 ? 1.2 : 0) + (f < 0 ? 2 : 0) + (flip ? 0.8 : 0);
      if (dT < base - 1 && !overtaking) c += extremisOnly ? 1.0 : 0.9;   // the practice of seamen: alter to starboard
      if (prevSide && Math.sign(dT - base) === -prevSide) c += 3; // no flip-flopping
      if (v.cmd.kind !== 'plan' && Math.abs(dT - v.cmd.dT) < 3 && Math.abs(f - v.cmd.f) < 0.05) c -= 0.6 + 0.06 * c;   // hold to a manoeuvre once begun
      if (c < bc) { bc = c; best = cand; bsep = ms; }
    }
    v.choice = { c: bc, sep: bsep, n: ds.length * fs.length * flips.length, lo, hi };
    return best;
  }
  apply(v, cmd, dom) {
    const S = this.S, prev = v.cmd;
    if (v.steam && cmd.kind !== 'plan') {
      let n = 0;
      if (cmd.f < 0 && prev.f >= 0) n = 3;
      else if (cmd.dT > prev.dT + 6 && cmd.dT > 0) n = 1;      // a growing alteration to starboard
      else if (cmd.dT < prev.dT - 6 && cmd.dT < 0) n = 2;      // a growing alteration to port
      if (n) this.signal(v, n);
    }
    v.cmd = cmd; v.dom = dom;
  }
  signal(v, n) {
    const S = this.S;
    if (S.st - v.lastSig < 6 || S.rt - v.lastSigRt < 4.5) return;
    v.lastSig = S.st; v.lastSigRt = S.rt;
    this.signals.push({ v, n, t0: S.rt, text: SIGNALS[n] });
  }
  signalTower(v) {
    const S = this.S;
    v.lastSig = S.st; v.lastSigRt = S.rt;
    this.signals.push({ v, n: 1, kind: 'tower', t0: S.rt, text: 'Requesting Tower Bridge lift' });
  }
  // the Woolwich ferry leaves the pier, and any vessel her berth, only when the river is clear (Art. 29), or after waiting four minutes
  readyCheck(v) {
    const S = this.S; v.nextDecide = S.st + DECIDE; this.stats.decisions++;
    v.mode = 'underway'; const KK = 26;
    this.predict(v, PLAN(v), this.longT, KK); v.mode = 'berthed';
    let clear = true;
    for (const o of this.contacts(v)) {
      if ((v.type === 'ferry' && o.type === 'ferry') || o.mode !== 'underway') continue;   // only craft under way can come down on her
      if (o.isPlayer) this.predictLinear(o, 1, this.longT2, KK); else this.predict(o, o.cmd, this.longT2, KK);
      if (this.minSep(this.longT, v, this.longT2, o, KK) < 1.3) { clear = false; v.waitFor = o; break; }
    }
    v.waitT += DECIDE;
    if (clear || v.waitT > 240) { v.mode = 'underway'; v.waitFor = null; v.v = 0.3; v.ready = false; }
  }

  // ------------------------------------------------------------ contact
  obb(ax, az, ah, aL, aB, bx, bz, bh, bL, bB) {
    const ua = [Math.cos(ah), Math.sin(ah)], va = [-ua[1], ua[0]], ub = [Math.cos(bh), Math.sin(bh)], vb = [-ub[1], ub[0]];
    const D = [bx - ax, bz - az]; let minO = 1e9, nrm = null;
    if (!(isFinite(ax) && isFinite(az) && isFinite(ah) && isFinite(bx) && isFinite(bz) && isFinite(bh))) return null;
    for (const u of [ua, va, ub, vb]) {
      const ra = aL / 2 * Math.abs(ua[0] * u[0] + ua[1] * u[1]) + aB / 2 * Math.abs(va[0] * u[0] + va[1] * u[1]);
      const rb = bL / 2 * Math.abs(ub[0] * u[0] + ub[1] * u[1]) + bB / 2 * Math.abs(vb[0] * u[0] + vb[1] * u[1]);
      const dp = D[0] * u[0] + D[1] * u[1], ov = ra + rb - Math.abs(dp);
      if (ov <= 0) return null;
      if (ov < minO) { minO = ov; nrm = dp >= 0 ? [u[0], u[1]] : [-u[0], -u[1]]; }
    }
    // contact point: corners of either box inside the other
    let cx = 0, cz = 0, cn = 0;
    const inside = (px, pz, x, z, u, v2, L, B) => Math.abs((px - x) * u[0] + (pz - z) * u[1]) <= L / 2 && Math.abs((px - x) * v2[0] + (pz - z) * v2[1]) <= B / 2;
    for (const [s1, s2] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const px = ax + ua[0] * aL / 2 * s1 + va[0] * aB / 2 * s2, pz = az + ua[1] * aL / 2 * s1 + va[1] * aB / 2 * s2;
      if (inside(px, pz, bx, bz, ub, vb, bL, bB)) { cx += px; cz += pz; cn++; }
      const qx = bx + ub[0] * bL / 2 * s1 + vb[0] * bB / 2 * s2, qz = bz + ub[1] * bL / 2 * s1 + vb[1] * bB / 2 * s2;
      if (inside(qx, qz, ax, az, ua, va, aL, aB)) { cx += qx; cz += qz; cn++; }
    }
    if (!cn) { cx = (ax + bx) / 2; cz = (az + bz) / 2; cn = 1; }
    return { n: nrm, pen: minO, cx: cx / cn, cz: cz / cn };
  }
  // impulse between two hulls (restitution 0.15); A and B are {m, I, x, z, vx, vz, w}
  impulse(A, B, c) {
    const n = c.n, e = 0.15;
    const rAx = c.cx - A.x, rAz = c.cz - A.z, rBx = c.cx - B.x, rBz = c.cz - B.z;
    const vAx = A.vx - A.w * rAz, vAz = A.vz + A.w * rAx, vBx = B.vx - B.w * rBz, vBz = B.vz + B.w * rBx;
    const vrel = (vBx - vAx) * n[0] + (vBz - vAz) * n[1];
    if (vrel >= 0) return 0;
    const rAn = rAx * n[1] - rAz * n[0], rBn = rBx * n[1] - rBz * n[0];
    const j = -(1 + e) * vrel / (1 / A.m + 1 / B.m + rAn * rAn / A.I + rBn * rBn / B.I);
    A.vx -= j / A.m * n[0]; A.vz -= j / A.m * n[1]; A.w -= j * rAn / A.I;
    B.vx += j / B.m * n[0]; B.vz += j / B.m * n[1]; B.w += j * rBn / B.I;
    return -vrel;
  }
  bodyOf(v) { return { m: v.mass, I: v.I, x: v.x, z: v.z, vx: Math.cos(v.h) * v.v + v.dx, vz: Math.sin(v.h) * v.v + v.dz, w: v.yr }; }
  setBody(v, b) { const ch = Math.cos(v.h), sh = Math.sin(v.h); v.v = b.vx * ch + b.vz * sh; v.dx = b.vx - ch * v.v; v.dz = b.vz - sh * v.v; v.yr = b.w; }
  strike(v, rel, byPlayer) {
    if (rel > 0.35 && v.mode !== 'collision') {
      this.stats.collisions++;
      v.mode = 'collision'; v.colT = 0; v.colBy = byPlayer; this.forget(v);
      if (v.steam && !v.tows.length) { v.lastSig = -99; v.lastSigRt = -99; this.signal(v, 3); }
      for (const e of v.encs.values()) this.endEnc(v, e.o);
    }
  }
  bodyOfPart(v, q) {
    if (!q || !q.lighter) return this.bodyOf(v);
    const t = q.lighter, m = LIGHTER_DISP * ADDED_MASS;
    return { m, I: m * (t.L * t.L + t.B * t.B) / 12, x: t.x, z: t.z, vx: t.vx, vz: t.vz, w: t.w };
  }
  setBodyPart(v, q, b, dvx = 0, dvz = 0) {
    if (!q || !q.lighter) { this.setBody(v, b); return; }
    const t = q.lighter;
    t.vx = clamp(b.vx, -15, 15); t.vz = clamp(b.vz, -15, 15); t.w = clamp(b.w, -0.5, 0.5);
    // Transfer a damped pull onto the towing tug
    const share = 0.35 * (b.m / Math.max(1, v.mass));
    const ch = Math.cos(v.h), sh = Math.sin(v.h);
    const vx = ch * v.v + v.dx + dvx * share, vz = sh * v.v + v.dz + dvz * share;
    v.v = vx * ch + vz * sh; v.dx = vx - ch * v.v; v.dz = vz - sh * v.v;
  }
  collidePlayer() {
    const p = this.S.player; if (!p) return;
    const pm = p.mass ?? particularsFor(p.type, p.V).mass;
    for (const v of this.list) {
      if (v.mode === 'gone' || Math.abs(v.x - p.x) > 400 || Math.abs(v.z - p.z) > 400) continue;
      const parts = [{ x: v.x, z: v.z, h: v.h, L: v.L * 0.96, B: v.B, lighter: null }];
      for (const t of v.tows) parts.push({ x: t.x, z: t.z, h: t.h, L: 24.5, B: 6.5, lighter: t });
      for (const q of parts) {
        if (Math.hypot(q.x - p.x, q.z - p.z) > (q.L + p.L) / 2 + 2) continue;
        const c = this.obb(p.x, p.z, p.h, p.L * 0.96, p.B, q.x, q.z, q.h, q.L, q.B);
        if (!c) continue;
        const A = { m: pm, I: pm * (p.L * p.L + p.B * p.B) / 12, x: p.x, z: p.z, vx: Math.cos(p.h) * p.speed + (p.dx || 0), vz: Math.sin(p.h) * p.speed + (p.dz || 0), w: p.yr || 0 };
        const B = this.bodyOfPart(v, q);
        const obx = B.vx, obz = B.vz;
        const rel = this.impulse(A, B, c);
        // positional correction, shared by inverse mass (the lighter vessel is shoved)
        const kb = A.m / (A.m + B.m), ka = 1 - kb;
        let pa = ka;
        if (q.lighter) {
          q.lighter.x += c.n[0] * c.pen * kb; q.lighter.z += c.n[1] * c.pen * kb;
          this.proj(q.lighter.x, q.lighter.z, v.pc.i, q.lighter.pc);
        } else {
          const px = v.x, pz = v.z;
          v.x += c.n[0] * c.pen * kb; v.z += c.n[1] * c.pen * kb;
          if (this.hullBlocked(v)) { v.x = px; v.z = pz; pa = 1; B.vx = B.vz = 0; }
        }
        p.x -= c.n[0] * c.pen * pa; p.z -= c.n[1] * c.pen * pa;
        const ch = Math.cos(p.h), sh = Math.sin(p.h); p.speed = A.vx * ch + A.vz * sh; p.dx = A.vx - ch * p.speed; p.dz = A.vz - sh * p.speed; p.yr = A.w;
        this.setBodyPart(v, q, B, B.vx - obx, B.vz - obz);
        if (!q.lighter) this.proj(v.x, v.z, v.pc.i, v.pc);
        if (rel > 0.35) {
          const pe = this.playerEnc.get(v.id) || this.lastPlayerEnc(v);
          this.strike(v, rel, true);
          if (this.S.rt - (this.lastToast || -99) > 6) { this.lastToast = this.S.rt; this.events.push({ kind: 'collision', v, rel, c, pe }); }
        }
      }
    }
  }
  lastPlayerEnc(v) { const e = v.encs.get('player'); return e ? { role: e.role === 'give' ? 'stand' : e.role === 'stand' ? 'give' : 'both', rule: e.rule, code: e.code } : null; }
  safetyNet() {
    const L = this.list;
    for (let i = 0; i < L.length; i++) {
      const a = L[i]; if (a.mode === 'gone') continue;
      const acx = a.x + Math.cos(a.h) * a.cOff, acz = a.z + Math.sin(a.h) * a.cOff;
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j]; if (b.mode === 'gone') continue;
        const bcx = b.x + Math.cos(b.h) * b.cOff, bcz = b.z + Math.sin(b.h) * b.cOff;
        const r = (a.Lf + b.Lf) / 2 + 24;
        if (Math.abs(acx - bcx) > r || Math.abs(acz - bcz) > r) continue;
        const partsA = [{ x: a.x, z: a.z, h: a.h, L: a.L * 0.96, B: a.B, lighter: null }];
        for (const t of a.tows) partsA.push({ x: t.x, z: t.z, h: t.h, L: 24.5, B: 6.5, lighter: t });
        const partsB = [{ x: b.x, z: b.z, h: b.h, L: b.L * 0.96, B: b.B, lighter: null }];
        for (const t of b.tows) partsB.push({ x: t.x, z: t.z, h: t.h, L: 24.5, B: 6.5, lighter: t });
        for (const pa of partsA) for (const pb of partsB) {
          if (Math.hypot(pa.x - pb.x, pa.z - pb.z) > (pa.L + pb.L) / 2 + 2) continue;
          const c = this.obb(pa.x, pa.z, pa.h, pa.L, pa.B, pb.x, pb.z, pb.h, pb.L, pb.B);
          if (!c) continue;
          const A = this.bodyOfPart(a, pa), B = this.bodyOfPart(b, pb);
          const oax = A.vx, oaz = A.vz, obx = B.vx, obz = B.vz;
          const rel = this.impulse(A, B, c);
          const kb = A.m / (A.m + B.m);
          if (pa.lighter) { pa.lighter.x -= c.n[0] * c.pen * (1 - kb); pa.lighter.z -= c.n[1] * c.pen * (1 - kb); }
          else { a.x -= c.n[0] * c.pen * (1 - kb); a.z -= c.n[1] * c.pen * (1 - kb); }
          if (pb.lighter) { pb.lighter.x += c.n[0] * c.pen * kb; pb.lighter.z += c.n[1] * c.pen * kb; }
          else { b.x += c.n[0] * c.pen * kb; b.z += c.n[1] * c.pen * kb; }
          this.setBodyPart(a, pa, A, A.vx - oax, A.vz - oaz);
          this.setBodyPart(b, pb, B, B.vx - obx, B.vz - obz);
          if (rel > 0.35) {
            if (this.log && this.log.length > 30) this.log.shift();
            (this.log || (this.log = [])).push(`${this.S.st.toFixed(0)}s ${a.short}[${a.mode},${a.cmd.kind}] x ${b.short}[${b.mode},${b.cmd.kind}] rel ${rel.toFixed(2)} encA ${a.encs.has(b.id)} encB ${b.encs.has(a.id)} s ${a.pc.s.toFixed(0)} d ${a.pc.d.toFixed(0)}/${b.pc.d.toFixed(0)}`);
            this.strike(a, rel, false); this.strike(b, rel, false);
          }
        }
      }
    }
  }

  // ------------------------------------------------------------ meshes
  sync() {
    const tide = this.S.tide, rt = this.S.rt || 0;
    for (const v of this.list) {
      if (v.mode === 'gone') continue;
      const bob = Math.sin(rt * 1.1 + v.L) * 0.05;
      v.mesh.position.set(v.x, tide + bob, v.z); v.mesh.rotation.set(0, -v.h, 0);
      if (v.ferryRig) this.syncFerry(v);
      if (v.bargeRig) setBargeMastLower(v.bargeRig, v.mastLower || 0);
      if (v.tows.length) this.placeTows(v, tide);
    }
  }
  syncFerry(v) {
    const rig = v.ferryRig;
    const wa = -(v.paddleAngle || 0);
    rig.wheels[0].rotation.z = wa;
    rig.wheels[1].rotation.z = wa;

    const closeGates = () => {
      for (const side of ['port', 'stbd']) {
        for (const pm of rig.gates[side].panels) pm.rotation.y = 0;
      }
    };

    if (v.mode !== 'berthed' || !v.pierInfo || v.pierInfo.pontoonX === undefined) {
      closeGates();
      for (const veh of rig.vehicles) {
        veh.mesh.visible = true;
        veh.mesh.position.set(veh.homeX, veh.deckY, veh.homeZ);
        veh.mesh.rotation.set(0, 0, 0);
      }
      return;
    }

    // Determine which local side (+1 starboard, -1 port) faces the floating pontoon
    const nx = -Math.sin(v.h), nz = Math.cos(v.h);
    const dot = (v.pierInfo.pontoonX - v.x) * nx + (v.pierInfo.pontoonZ - v.z) * nz;
    const pierDir = dot >= 0 ? 1 : -1;
    const a = v.pierInfo.ang !== undefined ? v.pierInfo.ang : v.pc.ang;
    const want = Math.abs(wrap(a - v.h)) < Math.PI / 2 ? a : a + Math.PI;
    const aligned = Math.abs(wrap(want - v.h)) < 0.14;

    const p = aligned ? clamp(1 - v.dwell / Math.max(1, v.dwellTotal || 60), 0, 1) : 0;
    const gateOpen = v.dwell <= 0 || !aligned ? 0 : (p < 0.06 ? p / 0.06 : p > 0.90 ? Math.max(0, (0.96 - p) / 0.06) : 1);
    const activeGate = pierDir > 0 ? rig.gates.stbd : rig.gates.port;
    const idleGate = pierDir > 0 ? rig.gates.port : rig.gates.stbd;
    for (const pm of idleGate.panels) pm.rotation.y = 0;
    for (const pm of activeGate.panels) pm.rotation.y = pierDir * gateOpen * 1.35;

    for (let i = 0; i < rig.vehicles.length; i++) {
      const veh = rig.vehicles[i];
      const bx = veh.slot === 2 ? -10.8 : 10.8;
      const outStart = 0.06 + i * 0.045, outEnd = outStart + 0.16;
      const inStart = 0.48 + i * 0.048, inEnd = inStart + 0.18;

      if (!aligned || p < outStart || p > inEnd) {
        veh.mesh.visible = true;
        veh.mesh.position.set(veh.homeX, veh.deckY, veh.homeZ);
        veh.mesh.rotation.set(0, 0, 0);
      } else if (p <= outEnd) {
        // Disembarking from deck lane through side gangway onto floating pontoon
        const t = (p - outStart) / (outEnd - outStart);
        veh.mesh.visible = true;
        if (t < 0.35) {
          const u = sstep(0, 0.35, t);
          veh.mesh.position.set(veh.homeX + (bx - veh.homeX) * u, veh.deckY, veh.homeZ + (pierDir * 2.6 - veh.homeZ) * u);
          veh.mesh.rotation.set(0, -pierDir * Math.PI * 0.35 * u, 0);
        } else {
          const u = sstep(0.35, 1, t);
          const z = pierDir * (2.6 + u * 16.5);
          const y = veh.deckY + (2.15 - veh.deckY) * clamp(u * 1.4, 0, 1);
          veh.mesh.position.set(bx, y, z);
          veh.mesh.rotation.set(0, -pierDir * Math.PI * (0.35 + 0.15 * Math.min(1, u * 3)), 0);
        }
      } else if (p < inStart) {
        veh.mesh.visible = false;
      } else {
        // Boarding from floating pontoon across side gangway into deck lane
        const t = (p - inStart) / (inEnd - inStart);
        veh.mesh.visible = true;
        if (t < 0.65) {
          const u = sstep(0, 0.65, t);
          const z = pierDir * (19.1 - u * 16.5);
          const y = 2.15 + (veh.deckY - 2.15) * clamp((u - 0.3) * 1.5, 0, 1);
          veh.mesh.position.set(bx, y, z);
          veh.mesh.rotation.set(0, pierDir * Math.PI * (0.5 - 0.15 * Math.max(0, u - 0.65) / 0.35), 0);
        } else {
          const u = sstep(0.65, 1, t);
          veh.mesh.position.set(bx + (veh.homeX - bx) * u, veh.deckY, pierDir * 2.6 + (veh.homeZ - pierDir * 2.6) * u);
          veh.mesh.rotation.set(0, pierDir * Math.PI * 0.35 * (1 - u), 0);
        }
      }
    }
  }
  placeTows(v, tide) {
    const rt = this.S.rt || 0;
    let ax = v.x + Math.cos(v.h) * v.tows[0].hookA;
    let ay = tide + 3.2;
    let az = v.z + Math.sin(v.h) * v.tows[0].hookA;
    for (let j = 0; j < v.tows.length; j++) {
      const t = v.tows[j];
      const bob = Math.sin(rt * 1.1 + t.L + j * 1.4) * 0.04;
      const ly = tide + bob;
      t.mesh.position.set(t.x, ly, t.z);
      t.mesh.rotation.set(0, -t.h, 0);
      const ch = Math.cos(t.h), sh = Math.sin(t.h);
      const bx = t.x + ch * t.bittB, bz = t.z + sh * t.bittB;
      updateTowlineMesh(t.line, ax, ay, az, bx, ly + 1.85, bz, t.ropeLen, tide);
      ax = t.x - ch * t.bittB;
      ay = ly + 1.85;
      az = t.z - sh * t.bittB;
    }
  }

  // ------------------------------------------------------------ for the view
  // the master's present decision, in words, for the label over the vessel
  decision(v) {
    const S = this.S;
    if (v.mode === 'collision') return { cls: 'col', text: 'Collision: ' + (v.steam && !v.tows.length ? 'full astern, taking the way off her' : 'engines stopped, taking the way off her') };
    if (v.mode === 'stopped') return { cls: 'col', text: 'Lying stopped after a collision · examining the damage' };
    if (v.mode === 'waiting') return { cls: '', text: `Waiting off ${v.dest.name} for the lock` };
    if (v.mode === 'berthed') {
      if (v.type === 'ferry') {
        if (v.dwell <= 0) return { cls: 'stand', text: `Waiting at the pier until the river is clear${v.waitFor ? ` of ${v.waitFor.short}` : ''} · Art. 29` };
        const p = 1 - v.dwell / Math.max(1, v.dwellTotal || 60);
        return { cls: '', text: p < 0.46 ? 'Disembarking carts and lorries' : 'Loading carts, lorries and passengers' };
      }
      if (v.ready) return { cls: 'stand', text: `Ready to cast off for ${v.dest.name}, waiting for a clear river${v.waitFor ? ` (${v.waitFor.short})` : ''} · Art. 29` };
      return { cls: '', text: `Alongside ${v.dest.name}` };
    }
    const e = v.dom, c = v.cmd;
    if (e && (c.kind !== 'plan' || e.role === 'stand')) {
      const rule = e.extremis ? 'Arts. 21, 27' : e.ruleShown, what = this.phrase(e.role, e.rule, e.code, e.o.short);
      const act = this.actionText(v, c), cls = e.extremis ? 'col' : e.role === 'stand' ? 'stand' : 'give';
      const idle = act === 'keeping her course and speed';
      if (e.extremis) return { cls, text: `${rule} · ${e.o.short} is not keeping clear: ${idle ? 'holding on, ready to act' : act}` };
      return { cls, text: `${rule} · ${what}: ${e.role === 'stand' ? 'standing on' : idle ? 'holding on, passing clear' : act}` };
    }
    if (c.resumed && S.st - c.resumed < 8) return { cls: '', text: 'Clear: resuming her course' };
    if (v.type === 'steamer' && v.tbState) {
      if (S.tb.angle < 1.36) return { cls: 'stand', text: 'Signalled Tower Bridge · waiting for bascules to lift' };
      return { cls: '', text: 'Passing through Tower Bridge (black ball hoisted)' };
    }
    if (v.type === 'barge' && (v.mastLower || 0) > 0.05) {
      const sDiff = v.R ? (v.pc.s - this.sTBCenter) * (v.R.dirn || 1) : 0;
      return { cls: '', text: sDiff < 30 ? 'Lowering mast and sprit for Tower Bridge' : 'Hoisting mast and sprit' };
    }
    if (v.tacking) return { cls: '', text: `Turning to windward, ${v.tack > 0 ? 'starboard' : 'port'} tack` };
    if (v.windDir) return { cls: '', text: 'Winding: turning round in the river' };
    if (v.steam && v.type !== 'ferry') return { cls: 'dim', text: 'Starboard side of the fairway · Art. 25' };
    return null;
  }
  actionText(v, c) {
    const parts = [];
    if (c.tackNow) parts.push('going about');
    if (c.dT > 5) parts.push('altering to starboard'); else if (c.dT < -5) parts.push('altering to port');
    if (c.f < 0) parts.push('full astern'); else if (c.f === 0) parts.push(v.sail ? 'spilling her wind' : 'engines stopped'); else if (c.f < 0.5) parts.push(v.sail ? 'luffing to slow' : 'slow ahead'); else if (c.f < 0.9) parts.push('easing her speed');
    return parts.length ? parts.join(' and ') : 'keeping her course and speed';
  }
  // the most pressing rule-of-the-road situation for the player
  playerAdvice() {
    let best = null;
    for (const pe of this.playerEnc.values()) if (pe.v.mode === 'underway' && (!best || pe.sep < best.sep)) best = pe;
    if (!best) return null;
    return { cls: best.role, text: this.phrase(best.role, best.rule, best.code, best.v.short, true) };
  }
}
const S_ST = c => c.S.st;
const PLAN = v => (v._plan || (v._plan = { dT: 0, f: 1, kind: 'plan', forceRoute: false }));
const CUR = [0, 0], CUR2 = [0, 0], CUR3 = [0, 0], CUR_TOW = [0, 0], ZERO2 = [0, 0], VEL = [0, 0], VA = [0, 0], VB = [0, 0], WTMP = {}, CONTACTS = [];
