// Simulation: clock & tide, entrance locks, swing bridges, Tower Bridge, the player's vessel and river traffic.
import * as THREE from 'three';
import { GB, makeByType } from './ships.js';
import { QUAY, DOCK_LEVEL, segRect } from './world.js';
import { MOVE_SCALE, particularsFor, stepVesselPhysics, stoppingDist as calcStoppingDist } from './particulars.js';

export const FT = 0.3048;
export const TIME_SCALE = 20;
const HW = 0.15, LW = -6.45, LW0 = 6 * 3600 + 40 * 60, CYCLE = 44700, FLOOD = 18900, EBB = CYCLE - FLOOD;

export function tideAt(t) {
  let tau = ((t - LW0) % CYCLE + CYCLE) % CYCLE;
  if (tau < FLOOD) return LW + (HW - LW) * (1 - Math.cos(Math.PI * tau / FLOOD)) / 2;
  return HW - (HW - LW) * (1 - Math.cos(Math.PI * (tau - FLOOD) / EBB)) / 2;
}
export function tideRate(t) { return (tideAt(t + 30) - tideAt(t - 30)) / 60; }
export function fmtTime(t) { t = ((t % 86400) + 86400) % 86400; const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }
export function ftin(m) { const tot = Math.abs(m) / FT; let f = Math.floor(tot), i = Math.round((tot - f) * 12); if (i === 12) { f++; i = 0; } return `${f} ft ${i} in`; }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// plotted track: a point every 10 m, oldest dropped past `max`; null marks a break (teleport)
export function recordTrack(o, x, z, max, t = null) {
  if (!o.track) { o.track = []; o.odo = 0; }
  const tr = o.track, last = tr.length ? tr[tr.length - 1] : null;
  if (last) { const d = Math.hypot(x - last[0], z - last[1]); if (d < 10) return; o.odo += d; }
  tr.push(t === null ? [x, z, o.odo] : [x, z, o.odo, t]);
  if (tr.length > max) tr.splice(0, tr.length - max);
}
export function breakTrack(o) { if (o.track && o.track.length && o.track[o.track.length - 1] !== null) o.track.push(null); }
const lerpAng = (a, b, t) => { let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; return a + d * t; };

// ---------------------------------------------------------------- geometry helpers
function segHitsRect(p0, p1, cx, cz, h, L, B) {
  // transform to ship frame, Liang–Barsky clip against box
  const ca = Math.cos(h), sa = Math.sin(h);
  const tx = (x, z) => [(x - cx) * ca + (z - cz) * sa, -(x - cx) * sa + (z - cz) * ca];
  const [x0, y0] = tx(p0[0], p0[1]), [x1, y1] = tx(p1[0], p1[1]);
  let t0 = 0, t1 = 1; const dx = x1 - x0, dy = y1 - y0;
  const P = [-dx, dx, -dy, dy], Q = [x0 + L / 2, L / 2 - x0, y0 + B / 2, B / 2 - y0];
  for (let i = 0; i < 4; i++) {
    if (P[i] === 0) { if (Q[i] < 0) return false; }
    else { const r = Q[i] / P[i]; if (P[i] < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; } }
  }
  return true;
}
function inRect(px, pz, cx, cz, h, L, B) {
  const ca = Math.cos(h), sa = Math.sin(h), u = (px - cx) * ca + (pz - cz) * sa, v = -(px - cx) * sa + (pz - cz) * ca;
  return Math.abs(u) <= L / 2 && Math.abs(v) <= B / 2;
}

// ---------------------------------------------------------------- shared meshes
const GATE_COL = 0x2a241e, BRIDGE_COL = 0x2f3236;
function gateLeafGeo(len, bottom, top) {
  const g = new GB();
  g.box(len, top - bottom, 1.3, len / 2, (top + bottom) / 2, 0, GATE_COL);
  g.box(len, 0.15, 1.6, len / 2, top + 0.05, 0, 0x7a6a56);
  for (let k = 0; k <= 4; k++) g.box(0.08, 1.0, 0.08, k * len / 4, top + 0.6, 0.7, 0xb8b0a0);
  g.box(len, 0.08, 0.08, len / 2, top + 1.05, 0.7, 0xb8b0a0);
  g.box(len * 0.35, 0.5, 0.5, -len * 0.15, top - 0.2, -2.2, 0x4a4038); // balance beam stub
  return g.build();
}
function swingBridgeGeo(len) {
  const g = new GB();
  g.box(len, 0.9, 7, len / 2, QUAY + 0.6, 0, BRIDGE_COL);
  for (const s of [-1, 1]) {
    g.box(len, 0.35, 0.4, len / 2, QUAY + 2.6, s * 3.4, BRIDGE_COL);
    for (let k = 0; k <= Math.floor(len / 3); k++) g.box(0.25, 1.8, 0.25, k * 3, QUAY + 1.7, s * 3.4, BRIDGE_COL);
    for (let k = 0; k < Math.floor(len / 3); k++) g.spar([k * 3, QUAY + 0.9, s * 3.4], [k * 3 + 3, QUAY + 2.5, s * 3.4], 0.07, BRIDGE_COL, 3);
  }
  g.cyl(2.6, 2.6, 1.2, 0, QUAY + 0.2, 0, 0x3a3a3a, 12);
  g.box(8, 1.6, 6.8, -4.5, QUAY + 0.9, 0, 0x45423e); // tail / counterweight
  return g.build();
}

// ---------------------------------------------------------------- swing bridge
class SwingBridge {
  constructor(scene, mat, center, dir, width, name, type = 'swing', openDir = 1) {
    this.name = name; this.type = type; this.c = center; this.d = dir; this.n = [-dir[1], dir[0]]; this.w = width;
    this.open = 0; this.target = 0; this.speed = 1 / 10; this.holdUntil = 0; this.requested = false;
    const len = width + 9;
    if (type === 'retract') {
      this.halves = [];
      for (const s of [-1, 1]) {
        const g = new GB(); g.box(width / 2 + 3, 0.6, 3, (width / 2 + 3) / 2, QUAY + 0.5, 0, 0x3a3530);
        g.box(width / 2 + 3, 0.1, 0.1, (width / 2 + 3) / 2, QUAY + 1.6, 1.4, 0x9a9080); g.box(width / 2 + 3, 0.1, 0.1, (width / 2 + 3) / 2, QUAY + 1.6, -1.4, 0x9a9080);
        const m = new THREE.Mesh(g.build(), mat); scene.add(m); this.halves.push({ m, s });
      }
    } else {
      this.pivot = [center[0] + this.n[0] * (width / 2 + 4.5), center[1] + this.n[1] * (width / 2 + 4.5)];
      this.mesh = new THREE.Mesh(swingBridgeGeo(len), mat); this.mesh.castShadow = true; scene.add(this.mesh);
      this.closedAng = Math.atan2(-this.n[1], -this.n[0]);
      this.openAng = Math.atan2(this.d[1] * openDir, this.d[0] * openDir);
    }
    this.update(0);
  }
  barrier() { if (this.open > 0.985) return null; const h = this.w / 2 + 2; return [[this.c[0] - this.n[0] * h, this.c[1] - this.n[1] * h], [this.c[0] + this.n[0] * h, this.c[1] + this.n[1] * h]]; }
  update(dt) {
    const prev = this.open;
    this.open = this.target > this.open ? Math.min(this.target, this.open + this.speed * dt) : Math.max(this.target, this.open - this.speed * dt);
    this.moving = Math.abs(prev - this.open) > 1e-6;
    const e = this.open * this.open * (3 - 2 * this.open);
    if (this.type === 'retract') {
      for (const { m, s } of this.halves) {
        const off = this.w / 2 + 2 - (this.w / 2 + 3) + e * (this.w / 2 + 3);
        const base = [this.c[0] + this.n[0] * s * (this.w / 2 + 2 + e * (this.w / 2 + 3)), this.c[1] + this.n[1] * s * (this.w / 2 + 2 + e * (this.w / 2 + 3))];
        m.position.set(base[0], 0, base[1]);
        const a = Math.atan2(-this.n[1] * s, -this.n[0] * s); m.rotation.y = -a;
      }
    } else {
      const a = lerpAng(this.closedAng, this.openAng, e);
      this.mesh.position.set(this.pivot[0], 0, this.pivot[1]); this.mesh.rotation.y = -a;
    }
  }
}

// ---------------------------------------------------------------- entrance lock
class Lock {
  constructor(L, idx, scene, mats, sys) {
    Object.assign(this, L); this.idx = idx; this.sysInfo = sys;
    this.n = [-this.dir[1], this.dir[0]];
    this.level = DOCK_LEVEL; this.levelTarget = null; this.levelling = 0;
    this.gates = { outer: { open: 0, target: 0 }, inner: { open: 1, target: 1 } };
    this.phase = 'idle'; this.steps = []; this.stepIdx = 0; this.log = []; this.from = null;
    // chamber water
    const pts = segRect(this.g1, this.g2, this.width);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([pts[0][0], 0, pts[0][1], pts[1][0], 0, pts[1][1], pts[2][0], 0, pts[2][1], pts[3][0], 0, pts[3][1]], 3));
    geo.setIndex([0, 2, 1, 0, 3, 2]); geo.computeBoundingSphere();
    this.water = new THREE.Mesh(geo, mats.water); scene.add(this.water);
    // gates
    const leafLen = this.width / 2 / Math.cos(0.32) + 0.4;
    const lg = gateLeafGeo(leafLen, this.sill - 0.5, QUAY + 0.4);
    this.leaves = [];
    for (const which of ['outer', 'inner']) {
      const G = which === 'outer' ? this.g1 : this.g2;
      for (const s of [-1, 1]) {
        const m = new THREE.Mesh(lg, mats.ship); m.castShadow = true; scene.add(m);
        const hinge = [G[0] + this.n[0] * s * this.width / 2, G[1] + this.n[1] * s * this.width / 2];
        m.position.set(hinge[0], 0, hinge[1]);
        const closed = Math.atan2(-this.n[1] * s * Math.cos(0.32) + this.dir[1] * Math.sin(0.32), -this.n[0] * s * Math.cos(0.32) + this.dir[0] * Math.sin(0.32));
        const open = Math.atan2(this.dir[1], this.dir[0]);
        this.leaves.push({ m, which, closed, open });
      }
    }
    this.bridgeObj = null;
    if (this.bridge) {
      const c = [this.bridge.x, this.bridge.z];
      this.bridgeObj = new SwingBridge(scene, mats.ship, c, this.dir, this.width, this.bridge.name, 'swing', this.bridge.at === 'outer' ? -1 : 1);
    }
    // lock-keeper's hut
    const hg = new GB(); hg.box(4, 3, 3, 0, QUAY + 1.5, 0, 0x7a5a44); hg.add(new THREE.ConeGeometry(3, 1.6, 4), 0x3a3a3a, [0, QUAY + 3.8, 0], [0, Math.PI / 4, 0]);
    const hut = new THREE.Mesh(hg.build(), mats.ship);
    const hp = [this.g1[0] + this.n[0] * (this.width / 2 + 7) + this.dir[0] * 6, this.g1[1] + this.n[1] * (this.width / 2 + 7) + this.dir[1] * 6];
    hut.position.set(hp[0], 0, hp[1]); hut.rotation.y = -Math.atan2(this.dir[1], this.dir[0]); scene.add(hut);
    this.updateMeshes();
  }
  sideOf(x, z) { const s = (x - this.g1[0]) * this.dir[0] + (z - this.g1[1]) * this.dir[1]; return s; }
  lateral(x, z) { return (x - this.g1[0]) * this.n[0] + (z - this.g1[1]) * this.n[1]; }
  barriers() {
    const out = [];
    for (const w of ['outer', 'inner']) if (this.gates[w].open < 0.985) {
      const G = w === 'outer' ? this.g1 : this.g2; const h = this.width / 2 + 1;
      out.push([[G[0] - this.n[0] * h, G[1] - this.n[1] * h], [G[0] + this.n[0] * h, G[1] + this.n[1] * h]]);
    }
    if (this.bridgeObj) { const b = this.bridgeObj.barrier(); if (b) out.push(b); }
    return out;
  }
  updateMeshes() {
    for (const lf of this.leaves) {
      const o = this.gates[lf.which].open, e = o * o * (3 - 2 * o);
      lf.m.rotation.y = -lerpAng(lf.closed, lf.open, e);
    }
    this.water.position.y = this.level;
  }
}

// ---------------------------------------------------------------- simulation
export class Sim {
  constructor(W, world, scene, mats, tb, lb, ui) {
    this.W = W; this.world = world; this.grid = world.grid; this.scene = scene; this.mats = mats; this.tb = tb; this.lb = lb; this.ui = ui;
    this.t = 9 * 3600; this.hasten = 1; this.realtime = false; this.paused = false;
    this.st = 0; this.rt = 0; this.sdt = 0;
    this.locks = W.locks.map((L, i) => new Lock(L, i, scene, mats, W.systems[L.sys]));
    // passage bridges
    this.bridges = [];
    for (const p of W.passages) if (p.bridge) {
      const d = [p.b[0] - p.a[0], p.b[1] - p.a[1]], l = Math.hypot(d[0], d[1]); d[0] /= l; d[1] /= l;
      const c = [(p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2];
      const br = new SwingBridge(scene, mats.ship, c, d, p.w, p.bridge.name, p.bridge.type);
      br.passage = p; this.bridges.push(br);
    }
    for (const L of this.locks) if (L.bridgeObj) L.bridgeObj.lock = L;
    // centerline
    const P = W.centerline.p; this.cl = P; this.cls = [0];
    for (let i = 1; i < P.length; i++) this.cls.push(this.cls[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    this.liftCount = 0; this.visited = {}; this.locksPassed = {};
    this.player = null; this.ai = []; this.ferries = [];
    this.msgCooldown = 0;
  }
  get tide() { return tideAt(this.t); }
  get clockRate() { return (this.realtime ? 1 : TIME_SCALE) * this.hasten; }
  get moveRate() { return this.realtime ? 1 / MOVE_SCALE : 1; }

  clAt(s) { // position on centerline at arc length s
    const S = this.cls; s = clamp(s, 0, S[S.length - 1]);
    let lo = 0, hi = S.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s) lo = m; else hi = m; }
    const t = (s - S[lo]) / Math.max(1e-6, S[hi] - S[lo]); const a = this.cl[lo], b = this.cl[hi];
    return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, w: a[2] + (b[2] - a[2]) * t, ang: Math.atan2(b[1] - a[1], b[0] - a[0]), i: lo };
  }
  nearestCl(x, z, hint = -1) {
    let bi = 0, bd = 1e18; const P = this.cl;
    const a = hint < 0 ? 0 : Math.max(0, hint - 25), b = hint < 0 ? P.length : Math.min(P.length, hint + 25);
    for (let i = a; i < b; i++) { const d = (P[i][0] - x) ** 2 + (P[i][1] - z) ** 2; if (d < bd) { bd = d; bi = i; } }
    if (hint >= 0 && bd > 450 * 450) return this.nearestCl(x, z, -1);
    return bi;
  }
  reachName(i) { let n = this.W.centerline.reaches[0][0]; for (const [name, k] of this.W.centerline.reaches) if (i >= k) n = name; return n; }
  waterLevelAt(x, z) {
    const r = this.grid.regionAt(x, z);
    if (r === 1) return this.tide; if (r === 2) return DOCK_LEVEL; if (r >= 10) return this.locks[r - 10].level; return null;
  }
  waterDepthAt(x, z) {
    const r = this.grid.regionAt(x, z);
    if (r === 1) return this.tide - this.grid.bedAt(x, z);
    if (r === 2) return DOCK_LEVEL - (-9.0);
    if (r >= 10) { const L = this.locks[r - 10]; return L.level - L.sill; }
    return null;
  }
  stoppingDist(p = this.player) {
    if (!p || !p.P) return 0;
    return calcStoppingDist(p, p.P, this.waterDepthAt(p.x, p.z));
  }
  currentAt(x, z, hint) {
    if (this.grid.regionAt(x, z) !== 1) return [0, 0];
    const i = this.nearestCl(x, z, hint); const p = this.cl[i];
    const a = this.cl[Math.max(0, i - 1)], b = this.cl[Math.min(this.cl.length - 1, i + 1)]; const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const lat = Math.hypot(p[0] - x, p[1] - z) / (p[2] / 2);
    const mag = -2.0 * (tideRate(this.t) / 5.48e-4) * Math.max(0, 1 - lat * lat);
    return [Math.cos(ang) * mag, Math.sin(ang) * mag];
  }
  nextWaterTime(need) { // first future time river >= need
    for (let dt = 0; dt < 14 * 3600; dt += 300) if (tideAt(this.t + dt) >= need) return this.t + dt;
    return null;
  }

  // ---------------------------------------------------------- player
  spawnPlayer(type, spawn) {
    const V = this.W.vessels[type];
    const P = particularsFor(type, V);
    const geoType = type === 'mtb' ? 'mtb' : type === 'tug' ? 'tug' : type === 'coaster' ? 'collier' : 'liner';
    const geo = makeByType(geoType, type === 'liner' ? 1 : type === 'tug' ? 0 : 2, { L: P.L, B: P.B });
    const mesh = new THREE.Group();
    const hull = new THREE.Mesh(geo, this.mats.ship); hull.castShadow = true; hull.receiveShadow = true; mesh.add(hull);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 8), new THREE.MeshStandardMaterial({ color: 0x080808, roughness: 0.6 }));
    ball.position.set(P.L * (type === 'tug' ? 0.26 : type === 'mtb' ? -0.06 : 0.2), Math.max(2.2, P.air - 2.5), 0); ball.visible = false; mesh.add(ball);
    const lights = new THREE.Group();
    const addNavLight = (col, x, y, z, r = 0.36) => {
      const s = new THREE.Mesh(new THREE.SphereGeometry(r, 6, 6), new THREE.MeshBasicMaterial({ color: col }));
      s.position.set(x, y, z); lights.add(s);
      const halo = new THREE.Mesh(new THREE.SphereGeometry(r * 2.5, 6, 6), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.26, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.position.set(x, y, z); lights.add(halo);
    };
    const bx = type === 'tug' ? 0.17 * P.L : type === 'coaster' ? -0.27 * P.L : type === 'mtb' ? 0.04 * P.L : 0.01 * P.L;
    const by = type === 'tug' ? 6.2 : type === 'coaster' ? 10.2 : type === 'mtb' ? 2.32 : 18.8;
    const bz = type === 'mtb' ? P.B * 0.27 : P.B * 0.44;
    const lr = type === 'mtb' ? 0.20 : 0.34;
    addNavLight(0xff3020, bx, by, -bz, lr); // port red
    addNavLight(0x20ff60, bx, by, bz, lr);  // starboard green
    const mx = type === 'tug' ? 0.26 * P.L : type === 'coaster' ? 0.2 * P.L : type === 'mtb' ? -0.08 * P.L : 0.235 * P.L;
    addNavLight(0xfff2d0, mx, type === 'mtb' ? P.air - 0.6 : P.air - 1.2, 0, type === 'mtb' ? 0.22 : 0.4);   // fore masthead white
    if (type !== 'tug' && type !== 'mtb') addNavLight(0xfff2d0, type === 'coaster' ? -0.1 * P.L : -0.265 * P.L, P.air + 1.2, 0, 0.38); // aft masthead white
    addNavLight(0xfff2d0, -P.L / 2, type === 'liner' ? 11.2 : type === 'coaster' ? 8.2 : type === 'mtb' ? 1.42 : 3.2, 0, type === 'mtb' ? 0.19 : 0.32); // stern white
    lights.visible = false; mesh.add(lights);
    this.scene.add(mesh);
    this.player = { type, V, P, L: P.L, B: P.B, T: P.T, air: P.air, vmax: P.vmax,
      mass: P.mass, turn: P.turnRate,
      x: spawn.x, z: spawn.z, h: spawn.h, speed: 0, telegraph: 0, eng: 0, rudder: 0, yawRate: 0,
      dx: 0, dz: 0, yr: 0, y: this.tide, mesh, ball, lights, hint: -1, bumpT: 0, region: 1,
      lockId: null, dockId: null };
    this.player.y = this.waterLevelAt(spawn.x, spawn.z) ?? this.tide;
  }
  hullPoints(x, z, h, L, B) {
    const ca = Math.cos(h), sa = Math.sin(h), pts = [];
    const add = (u, v) => pts.push([x + ca * u - sa * v, z + sa * u + ca * v]);
    add(L / 2, 0); add(L * 0.42, B * 0.3); add(L * 0.42, -B * 0.3);
    for (const u of [0.25, 0, -0.25, -0.42]) { add(u * L, B / 2); add(u * L, -B / 2); }
    add(-L / 2, 0);
    return pts;
  }
  barriersFor(p) {
    const out = [];
    for (const L of this.locks) { if (Math.hypot(L.g1[0] - p.x, L.g1[1] - p.z) < 900) out.push(...L.barriers()); }
    for (const b of this.bridges) { if (Math.hypot(b.c[0] - p.x, b.c[1] - p.z) < 500) { const s = b.barrier(); if (s) out.push(s); } }
    const tb = this.tb, clr = tb.deckY - this.tide;
    if (p.air > clr - 0.3) { if (tb.angle < 1.36) out.push(tb.barrierMain); out.push(...tb.barrierSides); }
    out.push(this.lb.barrier);
    return out;
  }
  poseBlocked(x, z, h, vessels = false) {
    const p = this.player, g = this.grid;
    for (const [px, pz] of this.hullPoints(x, z, h, p.L, p.B)) {
      if (g.blocked(px, pz)) return 'quay';
      if (g.regionAt(px, pz) === 1 && g.bedAt(px, pz) > this.tide - p.T * 0.8) return 'ground';
    }
    for (const s of this.barriersFor(p)) if (segHitsRect(s[0], s[1], x, z, h, p.L + 1, p.B + 0.6)) return 'barrier';
    if (vessels) for (const a of this.ai) {
      if (a.mode === 'gone' || Math.hypot(a.x - x, a.z - z) > (a.L + p.L) / 2 + 5) continue;
      for (const [px, pz] of this.hullPoints(x, z, h, p.L, p.B)) if (inRect(px, pz, a.x, a.z, a.h, a.L, a.B)) return 'vessel';
      for (const [px, pz] of this.hullPoints(a.x, a.z, a.h, a.L, a.B)) if (inRect(px, pz, x, z, h, p.L, p.B)) return 'vessel';
    }
    return null;
  }
  // the helmsman works in real time, whatever the clock is doing
  updateHelm(dt, input) {
    const p = this.player; if (!p) return;
    if (input.left) p.rudder = Math.max(-1, p.rudder - dt * 1.8); else if (input.right) p.rudder = Math.min(1, p.rudder + dt * 1.8);
    else p.rudder *= Math.pow(0.15, dt);
    p.bumpT -= dt;
  }
  // vessel physics run in simulation time (dt already multiplied by the hasten factor)
  updatePlayer(dt) {
    const p = this.player; if (!p) return;
    const depth = this.waterDepthAt(p.x, p.z);
    stepVesselPhysics(p, p.P, dt, depth);
    const frac = Math.min(1, Math.abs(p.speed) / p.vmax);
    const cur = this.currentAt(p.x, p.z, p.hint);
    // dx, dz, yr: sideways way and swing left by a collision (see captains.js); they die away in the water
    const nh = p.h + (p.yawRate + (p.yr || 0)) * dt;
    const nx = p.x + (Math.cos(nh) * p.speed + cur[0] + (p.dx || 0)) * dt, nz = p.z + (Math.sin(nh) * p.speed + cur[1] + (p.dz || 0)) * dt;
    if (p.dx || p.dz || p.yr) { const k = Math.exp(-dt / (6 + p.L / 25)); p.dx *= k; p.dz *= k; p.yr *= Math.exp(-dt / 3); }
    const hit = this.poseBlocked(nx, nz, nh);
    if (!hit) { p.x = nx; p.z = nz; p.h = nh; }
    else {
      // try turning in place, then nothing
      const hit2 = this.poseBlocked(p.x, p.z, nh);
      if (!hit2) p.h = nh; else p.yawRate = 0;
      const before = Math.abs(p.speed);
      p.speed *= -0.25; p.dx = 0; p.dz = 0; p.yr = 0;
      if (before > 1.2 && p.bumpT <= 0) { p.bumpT = 1.6; this.ui.bump(hit, before / p.vmax); }
    }
    if (this.cap) this.cap.collidePlayer();
    p.hint = this.nearestCl(p.x, p.z, p.hint);
    recordTrack(p, p.x, p.z, 900, this.t);
    const r = this.grid.regionAt(p.x, p.z); p.region = r;
    const wl = this.waterLevelAt(p.x, p.z);
    if (wl !== null) p.y += (wl - p.y) * Math.min(1, dt * 3);
    const spFrac = clamp(p.speed / Math.max(0.1, p.vmax), -1, 1), absFrac = Math.abs(spFrac);
    const chop = p.region === 1 ? 1.0 : 0.22;
    const sizeScale = p.type === 'mtb' ? 1.55 : p.type === 'tug' ? 1.35 : p.type === 'coaster' ? 1.0 : 0.78;
    const waveHeave = (Math.sin(this.rt * 1.35) * 0.05 + Math.sin(this.rt * 2.4 + 1.1) * 0.024) * chop * sizeScale;
    const plane = p.type === 'mtb' && spFrac > 0 ? Math.pow(Math.max(0, (spFrac - 0.15) / 0.85), 1.35) : 0;
    const speedSquat = p.type === 'mtb'
      ? (spFrac > 0 ? 0.34 * plane : -0.04 * absFrac * absFrac)
      : (p.type === 'tug' ? 0.06 : -0.04) * absFrac * absFrac;
    const turnSig = p.yawRate ? clamp((p.yawRate || 0) / Math.max(0.05, p.turn), -1.5, 1.5) : p.rudder * (0.4 + 0.6 * absFrac);
    const heelTurn = p.type === 'mtb'
      ? turnSig * (spFrac >= 0 ? absFrac : -absFrac * 0.25) * 0.14
      : -turnSig * absFrac * (p.type === 'tug' ? 0.052 : 0.036);
    const targetHeel = heelTurn + (Math.sin(this.rt * 0.92) * 0.0075 + Math.sin(this.rt * 1.65 + 0.7) * 0.0035) * chop * sizeScale;
    const thrustPitch = p.type === 'mtb'
      ? (spFrac > 0 ? 0.052 * Math.pow(absFrac, 1.3) + clamp(p.telegraph / 3, -1, 1) * 0.008 : -0.012 * absFrac)
      : (spFrac > 0 ? (p.type === 'tug' ? 0.016 : 0.006) * Math.pow(absFrac, 1.4) : -0.007 * absFrac) + clamp(p.telegraph / 3, -1, 1) * 0.003;
    const targetPitch = thrustPitch + (Math.sin(this.rt * 0.72) * 0.005 + Math.sin(this.rt * 1.45 + 2.0) * 0.0024) * chop * sizeScale;
    const kSmooth = dt > 0 ? Math.min(1, dt * 6) : 1;
    p._heave = p._heave === undefined ? waveHeave + speedSquat : p._heave + (waveHeave + speedSquat - p._heave) * kSmooth;
    p._heel = p._heel === undefined ? targetHeel : p._heel + (targetHeel - p._heel) * kSmooth;
    p._pitch = p._pitch === undefined ? targetPitch : p._pitch + (targetPitch - p._pitch) * kSmooth;
    p.mesh.position.set(p.x, p.y + p._heave, p.z);
    p.mesh.rotation.set(0, 0, 0);
    p.mesh.rotation.y = -p.h;
    p.mesh.rotateX(p._heel);
    p.mesh.rotateZ(p._pitch);
  }

  // ---------------------------------------------------------- locks
  lockNear(p) {
    let best = null;
    for (const L of this.locks) {
      const s = L.sideOf(p.x, p.z), lat = Math.abs(L.lateral(p.x, p.z));
      if (s > -450 && s < L.chamber + 450 && lat < (s > -40 && s < L.chamber + 40 ? L.width : 220)) {
        const d = s < 0 ? -s : s > L.chamber ? s - L.chamber : 0;
        if (!best || d < best.d) best = { L, s, d, side: s < 0 ? 'river' : s > L.chamber ? 'dock' : 'chamber' };
      }
    }
    return best;
  }
  hailLock(L, side) {
    const p = this.player, V = p.V;
    if (L.phase !== 'idle') { this.ui.lockMsg(L, 'Lock-keeper', 'We are working the lock for you now. Mind the gates.'); return; }
    if (side === 'chamber') { this.ui.lockMsg(L, 'Lock-keeper', 'You are in the chamber. Bring her clear of the gates first.'); return; }
    this.ui.openLock(L);
    if (L.small && this.player.type !== 'tug' && this.player.type !== 'mtb') { this.ui.lockMsg(L, 'Dockmaster', `This entrance is closed to large craft — lighters and small craft only. Use another entrance to the ${this.W.systems[L.sys].short}.`); return; }
    if (p.L > L.chamber - 3) { this.ui.lockMsg(L, 'Dockmaster', `She's ${Math.round(p.L / FT)} ft long, and this chamber is only ${Math.round(L.chamber / FT)} ft between the gates. We can't take you, Captain.`); return; }
    if (p.B > L.width - 1.2) { this.ui.lockMsg(L, 'Dockmaster', `Your beam is ${Math.round(p.B / FT)} ft and the entrance is ${Math.round(L.width / FT)} ft wide. She won't go in.`); return; }
    const need = L.sill + p.T + 0.6;
    if (this.tide < need) {
      const when = this.nextWaterTime(need);
      this.ui.lockMsg(L, 'Dockmaster', `Not enough water over the sill: ${ftin(this.tide - L.sill)} now, and you draw ${ftin(p.T)}. ` + (when ? `There'll be water for you at about ${fmtTime(when)}. (Hold T to let the tide make.)` : 'Wait for the next tide.'));
      return;
    }
    const river = this.tide, free = Math.abs(river - DOCK_LEVEL) < 0.08;
    L.from = side; L.steps = []; L.stepIdx = 0; L.phase = 'run';
    const near = side === 'river' ? 'outer' : 'inner', far = side === 'river' ? 'inner' : 'outer';
    const nearLevel = () => side === 'river' ? this.tide : DOCK_LEVEL, farLevel = () => side === 'river' ? DOCK_LEVEL : this.tide;
    const br = L.bridgeObj, brAt = L.bridge ? L.bridge.at : null;
    const S = (label, start, done, who = null, say = null) => L.steps.push({ label, start, done, who, say });
    const gate = (w, v) => () => { L.gates[w].target = v; };
    const gateDone = (w, v) => () => Math.abs(L.gates[w].open - v) < 0.002;
    const level = fn => () => { L.levelTarget = fn; };
    const levelDone = fn => () => Math.abs(L.level - fn()) < 0.03;
    const inside = () => { const s = L.sideOf(p.x, p.z), lat = Math.abs(L.lateral(p.x, p.z)); return s - p.L / 2 > 2 && s + p.L / 2 < L.chamber - 2 && lat < L.width / 2 && Math.abs(p.speed) < 1.6; };
    const clearOf = () => { const s = L.sideOf(p.x, p.z); return side === 'river' ? s - p.L / 2 > L.chamber + 12 : s + p.L / 2 < -12; };
    const bridgeOpen = at => () => { if (br && brAt === at) br.target = 1; };
    const bridgeOpenDone = at => () => !(br && brAt === at) || br.open > 0.995;
    const bridgeClose = () => { if (br) br.target = 0; };
    if (free) {
      S('River and dock are level — both gates to open', () => { L.levelTarget = null; }, () => true, 'Dockmaster', `Tide's at the top, Captain. River and dock are level, so we'll open both gates and you can go straight through.`);
      S('Swing the bridge', () => { if (br) br.target = 1; }, () => !br || br.open > 0.995, 'Bridgeman', br ? `${br.name}: traffic stopped, bridge swinging.` : null);
      S('Open outer and inner gates', () => { L.gates.outer.target = 1; L.gates.inner.target = 1; }, () => L.gates.outer.open > 0.998 && L.gates.inner.open > 0.998, 'Lock-keeper', 'Gates opening.');
      S(side === 'river' ? 'Proceed into the dock' : 'Proceed out into the river', null, clearOf, 'Dockmaster', 'Carry on through. Dead slow, mind.');
      S('Close up behind you', () => { bridgeClose(); L.gates.outer.target = 0; }, () => L.gates.outer.open < 0.002, null, null);
    } else {
      const rising = farLevel() > nearLevel();
      S(`Shut the ${far} gates`, gate(far, 0), gateDone(far, 0), 'Lock-keeper', `Right you are. Shutting the ${far} gates first.`);
      S(`Level the chamber with the ${side === 'river' ? 'river' : 'dock'}`, level(nearLevel), levelDone(nearLevel), 'Lock-keeper', `Running the sluices to make a level with the ${side === 'river' ? 'river' : 'dock'}.`);
      if (br && brAt === near) S(`Swing ${br.name}`, bridgeOpen(near), bridgeOpenDone(near), 'Bridgeman', `Stopping the road traffic and swinging the bridge.`);
      S(`Open the ${near} gates`, gate(near, 1), gateDone(near, 1), 'Lock-keeper', `${near === 'outer' ? 'Outer' : 'Inner'} gates opening. Bring her in when they're right back.`);
      S('Bring her into the chamber', null, inside, 'Lock-keeper', `Come ahead slow and stop her inside the chamber, clear of both pairs of gates. Ropes ready.`);
      S(`Close the ${near} gates`, () => { L.gates[near].target = 0; if (br && brAt === near) br.target = 0; }, () => gateDone(near, 0)() && (!(br && brAt === near) || br.open < 0.005), 'Lock-keeper', `All fast. Closing the ${near} gates behind you.`);
      S(rising ? `Fill the lock (${ftin(farLevel() - nearLevel())})` : `Empty the lock (${ftin(nearLevel() - farLevel())})`, level(farLevel), levelDone(farLevel), 'Lock-keeper', rising ? `Opening the sluices. She'll rise ${ftin(farLevel() - nearLevel())} to the ${far === 'inner' ? 'dock' : 'river'}.` : `Drawing off. She'll drop ${ftin(nearLevel() - farLevel())} to the ${far === 'inner' ? 'dock' : 'river'}.`);
      if (br && brAt === far) S(`Swing ${br.name}`, bridgeOpen(far), bridgeOpenDone(far), 'Bridgeman', `Holding the traffic. Swinging the bridge.`);
      S(`Open the ${far} gates`, gate(far, 1), gateDone(far, 1), 'Lock-keeper', `${far === 'outer' ? 'Outer' : 'Inner'} gates opening.`);
      S(side === 'river' ? 'Proceed into the dock' : 'Proceed out into the river', null, clearOf, 'Dockmaster', side === 'river' ? `Welcome to the ${this.W.systems[L.sys].name}. Your berth's posted. Dead slow in the docks, please.` : `Away you go, Captain. Mind the set of the tide as you come out.`);
      S('Bridge back for traffic', () => { bridgeClose(); }, () => !br || br.open < 0.005, null, null);
    }
    L.steps[0].start && L.steps[0].start();
    if (L.steps[0].say) this.ui.lockMsg(L, L.steps[0].who, L.steps[0].say);
    L.abandonT = 0;
    this.ui.lockSteps(L);
  }
  updateLocks(sdt) {
    const p = this.player;
    for (const L of this.locks) {
      const k = sdt;
      for (const w of ['outer', 'inner']) { const G = L.gates[w]; G.open = G.target > G.open ? Math.min(G.target, G.open + k / 9) : Math.max(G.target, G.open - k / 9); }
      if (L.gates.outer.open > 0.02) { L.level = this.tide; }
      else if (L.gates.inner.open > 0.02) { L.level = DOCK_LEVEL; }
      else if (L.levelTarget) {
        const tg = L.levelTarget(); const d = tg - L.level, rate = 0.2 * k * (0.35 + Math.min(1, Math.abs(d) / 1.2));
        L.levelling = Math.abs(d) > 0.03 ? Math.sign(d) : 0;
        L.level += clamp(d, -rate, rate);
      } else L.levelling = 0;
      if (L.bridgeObj) L.bridgeObj.update(k);
      L.updateMeshes();
      if (L.phase === 'run') {
        const st = L.steps[L.stepIdx];
        if (st && st.done()) {
          L.stepIdx++;
          const nx = L.steps[L.stepIdx];
          if (nx) { nx.start && nx.start(); if (nx.say) this.ui.lockMsg(L, nx.who, nx.say); }
          else { L.phase = 'idle'; L.levelTarget = null; this.onLockPassed(L); }
          this.ui.lockSteps(L);
        }
        // abandonment
        if (p && Math.hypot(p.x - L.g1[0], p.z - L.g1[1]) > 900) { L.abandonT += sdt; if (L.abandonT > 20) this.resetLock(L); } else L.abandonT = 0;
      }
    }
  }
  resetLock(L) { L.phase = 'idle'; L.steps = []; L.levelTarget = null; L.gates.outer.target = 0; L.gates.inner.target = L.level === DOCK_LEVEL ? 1 : 0; if (L.bridgeObj) L.bridgeObj.target = 0; this.ui.lockSteps(L); }
  onLockPassed(L) { this.locksPassed[L.id] = (this.locksPassed[L.id] || 0) + 1; this.ui.lockDone(L); }

  // ---------------------------------------------------------- passage bridges
  bridgeNear(p) {
    let best = null;
    for (const b of this.bridges) {
      const dx = p.x - b.c[0], dz = p.z - b.c[1], s = dx * b.d[0] + dz * b.d[1], lat = dx * b.n[0] + dz * b.n[1];
      const d = Math.hypot(dx, dz);
      if (d < 260 + p.L / 2 && Math.abs(lat) < b.w * 2 + 30 && (!best || d < best.d)) best = { b, d, s };
    }
    return best;
  }
  hailBridge(b) {
    if (b.target === 1) return;
    b.target = 1; b.requested = true; b.holdUntil = this.st + 45;
    this.ui.toast(`${b.name}`, b.type === 'retract' ? 'The footbridge halves draw back.' : 'The bridgeman stops the traffic and swings the bridge open.');
  }
  updateBridges(sdt) {
    const p = this.player;
    for (const b of this.bridges) {
      b.update(sdt);
      if (b.target === 1 && p) {
        const dx = p.x - b.c[0], dz = p.z - b.c[1];
        const far = Math.hypot(dx, dz) > p.L / 2 + b.w + 40;
        const s = dx * b.d[0] + dz * b.d[1];
        if (b._lastSide !== undefined && Math.sign(s) !== Math.sign(b._lastSide)) b.crossed = true;
        b._lastSide = s;
        if ((b.crossed && far) || this.st > b.holdUntil + (far ? 0 : 60)) { b.target = 0; b.crossed = false; b._lastSide = undefined; }
      }
    }
  }

  // ---------------------------------------------------------- Tower Bridge
  towerBridgeNeed(p) { return p.air > (this.tb.deckY - this.tide) - 0.3; }
  tbAlong(x, z) { return (x - this.tb.center[0]) * this.tb.along[0] + (z - this.tb.center[1]) * this.tb.along[1]; }
  requestTowerBridge(v) {
    const tb = this.tb;
    tb.aiReqs.add(v);
    v.tbSideAtReq = Math.sign(this.tbAlong(v.x, v.z)) || 1;
    v.tbReqT = this.st;
    if (v.ball) v.ball.visible = true;
    if (tb.phase === 'down') {
      tb.phase = 'stopping'; tb.t = 0; tb.requestT = this.st;
      this.ui.towerBridge('stopping', false);
    } else if (tb.phase === 'lowering') {
      tb.phase = 'raising'; tb.t = 0;
      this.ui.towerBridge('raising', false);
    }
  }
  hailTowerBridge() {
    const tb = this.tb, p = this.player;
    tb.playerReq = true; tb.playerPassed = false;
    if (p) { tb.playerSideAtRaise = Math.sign(this.tbAlong(p.x, p.z)) || 1; p.ball.visible = true; }
    if (tb.phase === 'down') {
      tb.phase = 'stopping'; tb.t = 0; tb.requestT = this.st;
      this.ui.towerBridge('stopping', true);
    } else if (tb.phase === 'lowering') {
      tb.phase = 'raising'; tb.t = 0;
      this.ui.towerBridge('raising', true);
    } else {
      this.ui.towerBridge(tb.phase, true);
    }
  }
  updateTowerBridge(sdt) {
    const tb = this.tb, p = this.player; const k = sdt;
    tb.t += k;
    const ex = tb.half + 70, zone = tb.inner + 22;

    for (const v of [...tb.aiReqs]) {
      const vs = this.tbAlong(v.x, v.z);
      const passed = v.tbSideAtReq !== undefined && Math.sign(vs) !== v.tbSideAtReq && Math.abs(vs) > v.L / 2 + 40;
      const abandoned = v.mode === 'gone' || v.mode === 'collision' || v.mode === 'stopped' || Math.abs(vs) > 750 || (this.st - (v.tbReqT || 0)) > 220;
      if (passed || abandoned) {
        tb.aiReqs.delete(v);
        if (v.ball) v.ball.visible = false;
        if (passed && v.tbState) v.tbState = null;
      }
    }

    let playerHolding = false;
    if (p) {
      const ps = this.tbAlong(p.x, p.z);
      if (tb.phase === 'up' && (tb.playerReq || (this.towerBridgeNeed(p) && Math.abs(ps) < 200))) {
        if (tb.playerSideAtRaise === undefined) tb.playerSideAtRaise = Math.sign(ps) || 1;
        if (Math.sign(ps) !== tb.playerSideAtRaise && Math.abs(ps) > p.L / 2 + 30) {
          tb.playerPassed = true; tb.playerReq = false; tb.playerSideAtRaise = undefined;
          this.liftCount++; this.ui.logLift();
        }
      }
      playerHolding = this.towerBridgeNeed(p) && Math.abs(ps) < 150 && Math.hypot(p.x - tb.center[0], p.z - tb.center[1]) < 180;
    }

    if (tb.phase === 'stopping') {
      if (tb.t > 4 && tb.vehicles.every(v => Math.abs(v.s) > zone)) { tb.phase = 'raising'; tb.t = 0; this.ui.towerBridge('raising', tb.playerReq); }
    } else if (tb.phase === 'raising') {
      tb.angle = Math.min(1.5, tb.angle + k * 1.5 / 13);
      if (tb.angle >= 1.5) { tb.phase = 'up'; tb.t = 0; this.ui.towerBridge('up', tb.playerReq); }
    } else if (tb.phase === 'up') {
      if ((tb.aiReqs.size === 0 && !tb.playerReq && !playerHolding && tb.t > 3) || tb.t > 240) {
        if (tb.t > 240) {
          for (const v of tb.aiReqs) { if (v.ball) v.ball.visible = false; v.tbState = null; }
          tb.aiReqs.clear(); tb.playerReq = false;
        }
        tb.phase = 'lowering'; tb.t = 0; tb.playerSideAtRaise = undefined;
        this.ui.towerBridge('lowering', tb.playerPassed || tb.playerReq);
      }
    } else if (tb.phase === 'lowering') {
      tb.angle = Math.max(0, tb.angle - k * 1.5 / 13);
      if (tb.angle <= 0) {
        tb.phase = 'down';
        this.ui.towerBridge('down', tb.playerPassed);
        tb.playerPassed = false;
        if (p && !tb.playerReq) p.ball.visible = false;
      }
    }
    for (const L of tb.leaves) L.pivot.rotation.z = -L.s * tb.angle;
    const targetGate = tb.phase === 'down' ? 0 : 1;
    tb.gateFrac = clamp((tb.gateFrac || 0) + clamp(targetGate - (tb.gateFrac || 0), -k * 1.4, k * 1.4), 0, 1);
    if (tb.roadGates) for (const rg of tb.roadGates) rg.arm.rotation.x = -rg.lane * 1.52 * tb.gateFrac;
    if (tb.signalMat) tb.signalMat.color.setHex(tb.phase === 'down' ? 0x2e8a4a : 0xc82c22);
    // vehicles
    for (const v of tb.vehicles) {
      const dir = v.lane; // lane +1 moves +X, -1 moves -X
      const inZone = Math.abs(v.s) < zone;
      let ns = v.s + dir * v.v * k * (tb.phase === 'stopping' && inZone ? 3 : 1);
      if (tb.phase === 'stopping' && inZone && tb.t > 7) ns = Math.sign(v.s || 1) * (zone + 1);
      if (tb.phase !== 'down') {
        const entering = Math.abs(ns) < zone && Math.abs(v.s) >= zone;
        if (entering) ns = v.s;
      }
      // keep spacing
      if (!(tb.phase === 'stopping' && inZone)) for (const o of tb.vehicles) if (o !== v && o.lane === v.lane) { const gap = (o.s - ns) * dir; if (gap > 0 && gap < 12) ns = v.s; }
      v.s = ns; if (v.s > ex) v.s = -ex; if (v.s < -ex) v.s = ex;
      const a = Math.abs(v.s); const y = a < tb.half + 8 ? tb.deckY + 0.8 : tb.deckY + 0.8 - (a - tb.half - 8) / 82 * (tb.deckY - QUAY);
      v.m.position.set(v.s, Math.max(QUAY, y), v.lane * 3.3); v.m.rotation.y = dir > 0 ? 0 : Math.PI;
      v.m.visible = a < ex - 2;
    }
  }

  // ---------------------------------------------------------- river traffic: see captains.js
  update(dt, input) {
    if (dt <= 0) { this.sdt = 0; return; }
    this.rt = (this.rt || 0) + dt;                 // real seconds (animation)
    const clockDt = dt * this.hasten;
    const sdt = clockDt * this.moveRate;           // simulation seconds
    this.sdt = sdt;
    this.st = (this.st || 0) + sdt;
    this.t += clockDt * (this.realtime ? 1 : TIME_SCALE);
    this.updateLocks(sdt);
    this.updateBridges(sdt);
    this.updateTowerBridge(sdt);
    this.updateHelm(dt, input);
    // vessels move in simulation time; sub-step so fast-forward doesn't skip past quays or gates
    const n = Math.max(1, Math.ceil(sdt / 0.05));
    for (let i = 0; i < n; i++) { this.updatePlayer(sdt / n); if (this.cap) this.cap.step(sdt / n); }
    if (this.cap) this.cap.post(dt);
  }
}
