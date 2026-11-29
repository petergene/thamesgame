// Procedural vessel geometry. Local frame: +x = bow, y up (0 = waterline), z = beam.
import * as THREE from 'three';
import { mergeGeometries } from './BufferGeometryUtils.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();

export class GB {
  constructor() { this.parts = []; }
  _prep(geo) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (g.attributes.uv) g.deleteAttribute('uv');
    if (g.attributes.uv1) g.deleteAttribute('uv1');
    if (!g.attributes.normal) g.computeVertexNormals();
    return g;
  }
  add(geo, color, pos = [0, 0, 0], rot = [0, 0, 0], scl = [1, 1, 1]) {
    const g = this._prep(geo);
    _e.set(rot[0], rot[1], rot[2]); _q.setFromEuler(_e);
    _m.compose(_p.set(pos[0], pos[1], pos[2]), _q, _s.set(scl[0], scl[1], scl[2]));
    g.applyMatrix4(_m);
    const n = g.attributes.position.count, arr = new Float32Array(n * 3);
    if (typeof color === 'function') {
      const P = g.attributes.position.array, N = g.attributes.normal.array;
      const c = new THREE.Color();
      for (let i = 0; i < n; i++) {
        color(c, P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 3], N[i * 3 + 1], N[i * 3 + 2]);
        arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
      }
    } else {
      const c = new THREE.Color(color);
      for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    this.parts.push(g); return g;
  }
  box(w, h, d, x, y, z, color, ry = 0, rx = 0, rz = 0) { return this.add(new THREE.BoxGeometry(w, h, d), color, [x, y, z], [rx, ry, rz]); }
  cyl(rt, rb, h, x, y, z, color, seg = 8, rx = 0, rz = 0, sz = 1) { return this.add(new THREE.CylinderGeometry(rt, rb, h, seg), color, [x, y, z], [rx, 0, rz], [1, 1, sz]); }
  // cylinder between two points
  spar(a, b, r, color, seg = 5) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const len = A.distanceTo(B); const g = new THREE.CylinderGeometry(r, r, len, seg);
    const mid = A.clone().add(B).multiplyScalar(0.5);
    const dir = B.clone().sub(A).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    const gg = this._prep(g);
    gg.applyMatrix4(new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
    return this.add(gg, color);
  }
  tri(pts, color) { // flat polygon (triangle fan) double-sided via material
    const v = [];
    for (let i = 1; i < pts.length - 1; i++) v.push(...pts[0], ...pts[i], ...pts[i + 1]);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals();
    return this.add(g, color);
  }
  build() { const g = mergeGeometries(this.parts, false); g.computeBoundingSphere(); return g; }
}

// half-breadth function generators
function hbShip(L, B, bowStart = 0.2, sternStart = -0.36) {
  const b = B / 2, xb = bowStart * L, xs = sternStart * L;
  return x => {
    if (x >= xb) { const t = Math.min(1, (x - xb) / (L / 2 - xb)); return b * Math.max(0, 1 - Math.pow(t, 1.9)); }
    if (x <= xs) { const t = Math.min(1, (xs - x) / (xs + L / 2)); return b * Math.sqrt(Math.max(0, 1 - t * t)); }
    return b;
  };
}
function hbBarge(L, B, rake = 0.06) {
  const b = B / 2;
  return x => { const e = L / 2 - Math.abs(x); return e < L * rake ? b * (0.72 + 0.28 * e / (L * rake)) : b; };
}
function outline(hb, xa, xb, n = 28) {
  const pts = [];
  for (let i = 0; i <= n; i++) { const x = xa + (xb - xa) * i / n; pts.push(new THREE.Vector2(x, Math.max(0.05, hb(x)))); }
  for (let i = n; i >= 0; i--) { const x = xa + (xb - xa) * i / n; pts.push(new THREE.Vector2(x, -Math.max(0.05, hb(x)))); }
  return new THREE.Shape(pts);
}
// extrude an outline from y0 to y1
function prism(hb, xa, xb, y0, y1, n) {
  const g = new THREE.ExtrudeGeometry(outline(hb, xa, xb, n), { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 });
  g.rotateX(-Math.PI / 2); g.translate(0, y0, 0);
  return g;
}

const HULLBLACK = 0x1c1c1e, RED = 0x7a2a22, DECK = 0x8c7a5e, WHITE = 0xe8e4d8, BUFF = 0xc8a46a, MAST = 0x9b8564, DARK = 0x2b2b2b, RUST = 0x5a3b2c;

// layered hull: red below the waterline, topsides colour above, optional sheer stripe, deck on top
function hull(g, hb, L, T, D, side, deck = DECK, stripe = null, boot = RED, n = 36) {
  const solid = c => (cc, x, y, z, nx, ny) => cc.set(c);
  const top = (c, d) => (cc, x, y, z, nx, ny) => cc.set(ny > 0.7 ? d : c);
  g.add(prism(hb, -L / 2, L / 2, -T, -0.3, n), solid(boot));
  if (stripe) { g.add(prism(hb, -L / 2, L / 2, -0.3, D - 0.5, n), solid(side)); g.add(prism(hb, -L / 2, L / 2, D - 0.5, D, n), top(stripe, deck)); }
  else g.add(prism(hb, -L / 2, L / 2, -0.3, D, n), top(side, deck));
}
function hullColorFn(sideColor, deck = DECK, boot = RED, stripe = null, D = 6) {
  return (c, x, y, z, nx, ny, nz) => {
    if (ny > 0.7) { c.set(deck); return; }
    if (y < -0.2) c.set(boot);
    else if (stripe && y > D - 0.5) c.set(stripe);
    else c.set(sideColor);
  };
}

export const FUNNELS = [
  { body: 0xc89a52, top: 0x151515, band: null },        // buff, black top
  { body: 0xa8321f, top: 0x151515, band: 0x151515 },    // red, black top + band
  { body: 0x1a1a1a, top: 0x151515, band: 0xb8321f },    // black, red band
  { body: 0x3a5f8a, top: 0x151515, band: null },        // blue, black top
  { body: 0xd8d2c2, top: 0x151515, band: 0x2a4a7a },    // white, blue band
];

function funnel(g, x, y0, h, rx, rz, F, rake = 0.1) {
  const segH = h;
  g.add(new THREE.CylinderGeometry(rx, rx, segH * 0.78, 12), F.body, [x, y0 + segH * 0.39, 0], [0, 0, rake], [1, 1, rz / rx]);
  g.add(new THREE.CylinderGeometry(rx * 1.02, rx * 1.02, segH * 0.22, 12), F.top, [x - Math.sin(rake) * segH * 0.89, y0 + segH * 0.89, 0], [0, 0, rake], [1, 1, rz / rx]);
  if (F.band) g.add(new THREE.CylinderGeometry(rx * 1.03, rx * 1.03, segH * 0.08, 12), F.band, [x - Math.sin(rake) * segH * 0.62, y0 + segH * 0.62, 0], [0, 0, rake], [1, 1, rz / rx]);
}

function derricks(g, x, y, B, h, dirSign = 1) {
  // a mast with two derricks
  g.cyl(0.35, 0.5, h, x, y + h / 2, 0, MAST, 6);
  g.spar([x, y + 1.5, -1.2], [x + dirSign * h * 0.55, y + h * 0.45, -B * 0.18], 0.18, MAST);
  g.spar([x, y + 1.5, 1.2], [x + dirSign * h * 0.55, y + h * 0.45, B * 0.18], 0.18, MAST);
  g.box(0.3, 0.3, B * 0.35, x, y + h * 0.78, 0, MAST);
}
function hatch(g, x, y, l, w) { g.box(l, 0.9, w, x, y + 0.45, 0, 0x3a3328); }
function lifeboats(g, x0, x1, y, B) {
  const n = Math.max(1, Math.floor((x1 - x0) / 9));
  for (let i = 0; i < n; i++) { const x = x0 + (i + 0.5) * (x1 - x0) / n; for (const s of [-1, 1]) g.box(7, 1.1, 2.0, x, y + 0.9, s * (B / 2 - 1.4), WHITE); }
}

export function makeLiner(L = 150, B = 19.2, F = FUNNELS[0], hullC = HULLBLACK) {
  const g = new GB(), D = 8.2, T = 8.8, hb = hbShip(L, B, 0.22, -0.38);
  hull(g, hb, L, T, D, hullC, DECK, 0xd8d0c0, RED, 40);
  g.add(prism(hb, 0.34 * L, L / 2, D, D + 2.6, 14), hullColorFn(hullC, DECK, RED, null, 99));   // fo'c'sle
  g.add(prism(hb, -L / 2, -0.36 * L, D, D + 2.4, 10), hullColorFn(hullC, DECK, RED, null, 99)); // poop
  // midship superstructure tiers
  const x0 = -0.08 * L, len = 0.26 * L;
  g.box(len, 3, B - 1, x0, D + 1.5, 0, WHITE);
  g.box(len * 0.78, 2.8, B - 3, x0 + len * 0.06, D + 4.4, 0, WHITE);
  g.box(len * 0.34, 2.6, B * 0.55, x0 + len * 0.28, D + 7.1, 0, WHITE);
  g.box(len * 0.2, 2.2, B * 0.8, x0 + len * 0.34, D + 9.4, 0, 0xd8d2c4); // bridge
  g.box(len * 0.2, 0.4, B * 0.86, x0 + len * 0.34, D + 10.7, 0, 0x6a5a48);
  for (let i = 0; i < 8; i++) g.box(len * 0.8 / 8 * 0.55, 0.8, 0.12, x0 - len * 0.35 + i * len * 0.8 / 8, D + 4.6, (B - 3) / 2 + 0.07, 0x2a2a2a);
  lifeboats(g, x0 - len * 0.38, x0 + len * 0.1, D + 5.8, B - 3);
  funnel(g, x0 - len * 0.12, D + 5.6, 12.5, 2.6, 3.6, F, 0.12);
  g.cyl(0.45, 0.55, 2.6, x0 + len * 0.1, D + 6.8, B * 0.25, F.top, 8); g.cyl(0.45, 0.55, 2.6, x0 + len * 0.1, D + 6.8, -B * 0.25, F.top, 8);
  // hatches + masts
  for (const hx of [0.29, 0.18]) hatch(g, hx * L, D, 9, B * 0.42);
  for (const hx of [-0.22, -0.31]) hatch(g, hx * L, D, 9, B * 0.42);
  derricks(g, 0.235 * L, D, B, 26, 1); derricks(g, -0.265 * L, D, B, 24, -1);
  g.box(1, 9, 1, 0.12 * L, D + 4.5, B * 0.3, MAST); g.box(1, 9, 1, 0.12 * L, D + 4.5, -B * 0.3, MAST); // kingposts
  g.cyl(0.12, 0.12, 6, L * 0.49, D + 4, 0, MAST, 4, 0, -1.2); // jackstaff
  return g.build();
}

export function makeTramp(L = 105, B = 15, F = FUNNELS[2], superC = 0x8a6a4a) {
  const g = new GB(), D = 6.2, T = 7, hb = hbShip(L, B, 0.2, -0.37);
  hull(g, hb, L, T, D, HULLBLACK);
  g.add(prism(hb, 0.36 * L, L / 2, D, D + 2.4, 12), hullColorFn(HULLBLACK, DECK, RED, null, 99));
  g.add(prism(hb, -L / 2, -0.38 * L, D, D + 2.2, 10), hullColorFn(HULLBLACK, DECK, RED, null, 99));
  const x0 = -0.04 * L, len = 0.2 * L;
  g.box(len, 2.6, B - 0.6, x0, D + 1.3, 0, HULLBLACK);
  g.box(len * 0.7, 2.6, B - 3, x0, D + 3.9, 0, superC);
  g.box(len * 0.4, 2.4, B * 0.7, x0 + len * 0.18, D + 6.4, 0, WHITE);
  g.box(len * 0.42, 0.35, B * 0.78, x0 + len * 0.18, D + 7.8, 0, 0x5a4a3a);
  lifeboats(g, x0 - len * 0.4, x0 + len * 0.05, D + 4.7, B - 3);
  funnel(g, x0 - len * 0.2, D + 4.8, 11, 1.6, 1.9, F, 0.08);
  for (const hx of [0.27, 0.15, -0.2, -0.3]) hatch(g, hx * L, D, 7, B * 0.45);
  derricks(g, 0.21 * L, D, B, 22, 1); derricks(g, -0.25 * L, D, B, 20, -1);
  return g.build();
}

export function makeCoaster(L = 62, B = 10, F = FUNNELS[2]) {
  const g = new GB(), D = 3.8, T = 4.4, hb = hbShip(L, B, 0.22, -0.38);
  hull(g, hb, L, T, D, HULLBLACK, DECK, null, RED, 30);
  g.add(prism(hb, 0.36 * L, L / 2, D, D + 2.0, 10), hullColorFn(HULLBLACK, DECK, RED, null, 99));
  const xa = -0.32 * L;
  g.add(prism(hb, -L / 2, -0.25 * L, D, D + 2.2, 10), hullColorFn(HULLBLACK, DECK, RED, null, 99));
  g.box(0.12 * L, 2.4, B * 0.62, xa + 1, D + 3.4, 0, 0x8a6a4a);
  g.box(0.08 * L, 2.0, B * 0.7, xa + 2.5, D + 5.6, 0, WHITE);
  funnel(g, xa - 3, D + 3.6, 7.5, 0.95, 1.1, F, 0.1);
  hatch(g, 0.18 * L, D, 9, B * 0.5); hatch(g, -0.02 * L, D, 9, B * 0.5);
  derricks(g, 0.3 * L, D, B, 15, -1); derricks(g, -0.15 * L, D, B, 13, 1);
  return g.build();
}

export function makeCollier(L = 85, B = 12.5, F = FUNNELS[1]) {
  const g = new GB(), D = 5, T = 6, hb = hbShip(L, B, 0.2, -0.38);
  hull(g, hb, L, T, D, HULLBLACK, DECK, null, RED, 32);
  g.add(prism(hb, 0.38 * L, L / 2, D, D + 2.2, 10), hullColorFn(HULLBLACK, DECK, RED, null, 99));
  g.add(prism(hb, -L / 2, -0.26 * L, D, D + 2.4, 12), hullColorFn(HULLBLACK, DECK, RED, null, 99));
  g.box(0.1 * L, 2.6, B * 0.6, -0.3 * L, D + 3.6, 0, 0x7a5a3e);
  g.box(0.06 * L, 2.2, B * 0.72, -0.28 * L, D + 6, 0, WHITE);
  funnel(g, -0.38 * L, D + 3.6, 10, 1.25, 1.4, F, 0.06);
  for (const hx of [0.28, 0.12, -0.04, -0.17]) hatch(g, hx * L, D, 8, B * 0.5);
  derricks(g, 0.2 * L, D, B, 18, 1); derricks(g, -0.1 * L, D, B, 16, -1);
  return g.build();
}

export function makeBarque(L = 85, B = 12.5) {
  const g = new GB(), D = 5.5, T = 6.5, hb = hbShip(L, B, 0.18, -0.36);
  g.add(prism(hb, -L / 2, L / 2, -T, -0.3, 36), 0x5a6a4a);
  g.add(prism(hb, -L / 2, L / 2, -0.3, D - 2.2, 36), 0x222222);
  g.add(prism(hb, -L / 2, L / 2, D - 2.2, D - 1.1, 36), 0xd8d0bc);
  g.add(prism(hb, -L / 2, L / 2, D - 1.1, D, 36), (c, x, y, z, nx, ny) => c.set(ny > 0.7 ? DECK : 0x222222));
  g.add(prism(hb, 0.38 * L, L / 2, D, D + 1.8, 10), hullColorFn(0x222222, DECK, RED, null, 99));
  g.add(prism(hb, -L / 2, -0.38 * L, D, D + 1.8, 10), hullColorFn(0x222222, DECK, RED, null, 99));
  g.box(8, 2.2, B * 0.5, 0.0, D + 1.1, 0, 0xc8c0b0);
  g.spar([L * 0.46, D + 1.5, 0], [L * 0.62, D + 6, 0], 0.4, MAST); // bowsprit
  const masts = [0.3, 0.08, -0.14, -0.33];
  masts.forEach((mx, i) => {
    const h = i === 3 ? 30 : 44 - i * 1.5, x = mx * L;
    g.cyl(0.35, 0.6, h, x, D + h / 2, 0, MAST, 6);
    if (i < 3) {
      for (let k = 0; k < 5; k++) {
        const y = D + 10 + k * 6.4, w = B * (1.35 - k * 0.18);
        g.cyl(0.25, 0.25, w, x, y, 0, 0x3a3020, 5, Math.PI / 2);
        g.cyl(0.6, 0.6, w * 0.92, x + 0.3, y + 0.55, 0, 0xd8ccb0, 6, Math.PI / 2);
      }
    } else {
      g.spar([x, D + 4, 0], [x - 14, D + 5.5, 0], 0.25, 0x3a3020);
      g.spar([x, D + 18, 0], [x - 12, D + 15, 0], 0.22, 0x3a3020);
    }
  });
  return g.build();
}

export function makeSchooner(L = 40, B = 8.5) {
  const g = new GB(), D = 2.8, T = 3.4, hb = hbShip(L, B, 0.15, -0.35);
  hull(g, hb, L, T, D, 0x2a3a4a, DECK, 0xc8c0a8, 0x4a5a40, 24);
  g.spar([L * 0.47, D + 0.8, 0], [L * 0.7, D + 3, 0], 0.25, MAST);
  [0.22, -0.02, -0.25].forEach((mx, i) => {
    const h = 24 - i, x = mx * L;
    g.cyl(0.22, 0.35, h, x, D + h / 2, 0, MAST, 6);
    g.spar([x, D + 2.5, 0], [x - L * 0.21, D + 3.2, 0], 0.18, MAST);
    g.cyl(0.45, 0.45, L * 0.2, x - L * 0.1, D + 3.3, 0, 0xd8ccb0, 6, 0, Math.PI / 2);
  });
  g.box(4, 1.6, 3.5, -L * 0.36, D + 0.8, 0, 0x6a5040);
  return g.build();
}

const SAIL = 0x9a3e22, SAIL2 = 0x8a3a20;
export function makeSailingBarge(set = false, L = 26, B = 6.2) {
  const g = new GB(), D = 1.4, T = 1.8, hb = hbBarge(L, B, 0.08);
  hull(g, hb, L, T, D, 0x2a2620, 0x5a4a38, 0xa8905e, 0x2a2620, 12);
  g.box(L * 0.55, 0.5, B * 0.55, 0.06 * L, D + 0.25, 0, 0x3a3226);
  for (const s of [-1, 1]) g.add(new THREE.CylinderGeometry(2.2, 2.2, 0.2, 10), 0x2a2620, [0.12 * L, -0.3, s * (B / 2 + 0.12)], [Math.PI / 2, 0, 0], [0.6, 1, 1]); // leeboards
  const mx = 0.14 * L, mh = 21;
  g.cyl(0.2, 0.28, mh, mx, D + mh / 2, 0, MAST, 6);
  g.cyl(0.1, 0.13, 8, -0.45 * L, D + 4, 0, MAST, 5);
  if (set) {
    // spritsail: luff on mast, peak at sprit top
    g.spar([mx, D + 1.5, 0], [mx - 15, D + 18, 0], 0.15, MAST);
    g.tri([[mx, D + 2, 0], [mx, D + 16, 0], [mx - 15, D + 17.6, 0], [mx - 11, D + 2.2, 0]], SAIL);
    g.tri([[mx, D + 16.4, 0], [mx, D + 21, 0], [mx - 7, D + 17.3, 0]], SAIL2);
    g.tri([[mx + 0.2, D + 1.8, 0], [mx + 0.2, D + 14, 0], [L * 0.47, D + 1.2, 0]], SAIL);
    g.tri([[-0.45 * L, D + 1, 0], [-0.45 * L, D + 7.5, 0], [-0.5 * L - 3, D + 1.2, 0]], SAIL);
  } else {
    g.spar([mx, D + 1.5, 0], [mx - 15, D + 18, 0], 0.15, MAST);
    g.add(new THREE.CylinderGeometry(0.55, 0.4, 14, 6), SAIL, [mx - 0.5, D + 9, 0], [0, 0, 0.02]);
  }
  g.box(2.5, 1.1, 2.4, -0.38 * L, D + 0.55, 0, 0x5a4030);
  return g.build();
}

export function makeLighter(covered = false, L = 25, B = 6.5) {
  const g = new GB(), D = 1.3, T = 1.8, hb = hbBarge(L, B, 0.1);
  hull(g, hb, L, T, D, 0x1e1c1a, 0x3a342c, null, 0x1e1c1a, 10);
  if (covered) g.box(L * 0.8, 1.2, B * 0.8, 0, D + 0.5, 0, 0x4a5040);
  else { g.box(L * 0.8, 0.12, B * 0.8, 0, D + 0.02, 0, 0x14110e); if (Math.random() < 0.5) g.box(L * 0.5, 0.9, B * 0.6, -1, D + 0.3, 0, 0x8a6a48); }
  return g.build();
}

export function makeTug(L = 30, B = 7.5, F = FUNNELS[2]) {
  const g = new GB(), D = 2.4, T = 3.4, hb = hbShip(L, B, 0.12, -0.32);
  hull(g, hb, L, T, D, HULLBLACK, DECK, 0x5a4030, RED, 24);
  g.add(prism(hb, 0.3 * L, L / 2, D, D + 1.0, 8), hullColorFn(HULLBLACK, DECK, RED, null, 99));
  g.box(L * 0.42, 2.0, B * 0.62, 0.02 * L, D + 1.0, 0, 0xb89a6a);
  g.box(L * 0.16, 2.1, B * 0.56, 0.17 * L, D + 3.0, 0, 0xd8cfbd);
  g.box(L * 0.17, 0.25, B * 0.62, 0.17 * L, D + 4.1, 0, 0x4a3a2a);
  funnel(g, -0.06 * L, D + 2, 6.2, 0.95, 1.15, F, 0.08);
  g.cyl(0.14, 0.18, 9, 0.26 * L, D + 4.5, 0, MAST, 5);
  g.box(0.6, 0.6, 0.6, -0.33 * L, D + 0.8, 0, 0x2a2a2a); // towing hook
  for (const s of [-1, 1]) g.box(L * 0.8, 0.5, 0.35, 0, D - 0.3, s * (B / 2 + 0.05), 0x3a2a1e);
  return g.build();
}

export function makeFerry(L = 50, B = 11) { // Woolwich paddle ferry
  const g = new GB(), D = 2.2, T = 1.8, hb = hbBarge(L, B, 0.15);
  hull(g, hb, L, T, D, HULLBLACK, 0x5a5048, null, RED, 12);
  for (const s of [-1, 1]) g.box(9, 3.2, 2.2, 0, D + 0.5, s * (B / 2 + 0.9), 0x2a2a2a);
  g.box(L * 0.6, 2.6, B * 0.6, 0, D + 1.3, 0, 0xd0c8b4);
  g.box(L * 0.12, 1.8, B * 1.1, 0, D + 3.4, 0, 0xe0d8c8);
  funnel(g, 6, D + 2.4, 8, 0.8, 0.9, FUNNELS[0], 0);
  funnel(g, -6, D + 2.4, 8, 0.8, 0.9, FUNNELS[0], 0);
  return g.build();
}

export function makeByType(t, variant = 0, dims) {
  const F = FUNNELS[variant % FUNNELS.length];
  switch (t) {
    case 'liner': return makeLiner(dims?.L ?? 142, dims?.B ?? 18.5, F, variant === 4 ? 0x5a5e62 : HULLBLACK);
    case 'tramp': return makeTramp(dims?.L ?? 102, dims?.B ?? 14.5, F, variant % 2 ? 0x8a6a4a : 0xb09a7a);
    case 'coaster': return makeCoaster(dims?.L ?? 58, dims?.B ?? 9.5, F);
    case 'collier': return makeCollier(dims?.L ?? 82, dims?.B ?? 12.5, F);
    case 'barque': return makeBarque(dims?.L ?? 85, dims?.B ?? 12.5);
    case 'schooner': return makeSchooner(dims?.L ?? 40, dims?.B ?? 8.5);
    case 'sbarge': return makeSailingBarge(false, dims?.L ?? 25.5, dims?.B ?? 6);
    case 'sbarge_set': return makeSailingBarge(true, dims?.L ?? 25.5, dims?.B ?? 6);
    case 'lighter': return makeLighter(variant % 3 === 0, dims?.L ?? 25, dims?.B ?? 6.5);
    case 'tug': return makeTug(dims?.L ?? 29, dims?.B ?? 7.4, F);
    case 'ferry': return makeFerry();
  }
}
export const NOMINAL = { liner: [142, 18.5], tramp: [102, 14.5], coaster: [58, 9.5], collier: [82, 12.5], barque: [85, 12.5], schooner: [40, 8.5], sbarge: [25.5, 6], lighter: [25, 6.5], tug: [29, 7.4] };
export const DRAFT = { liner: 8.5, tramp: 7, coaster: 4.4, collier: 6, barque: 6.5, schooner: 3.4, sbarge: 1.8, lighter: 1.8, tug: 3.4 };
