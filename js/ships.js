// Procedural vessel geometry. Local frame: +x = bow, y up (0 = waterline), z = beam.
import * as THREE from 'three';
import { mergeGeometries } from './BufferGeometryUtils.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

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
    if (pos[0] || pos[1] || pos[2] || rot[0] || rot[1] || rot[2] || scl[0] !== 1 || scl[1] !== 1 || scl[2] !== 1) {
      _e.set(rot[0], rot[1], rot[2]); _q.setFromEuler(_e);
      _m.compose(_p.set(pos[0], pos[1], pos[2]), _q, _s.set(scl[0], scl[1], scl[2]));
      g.applyMatrix4(_m);
    }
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
  // Push raw non-indexed triangles with explicit vertex normals and colors (avoids extra prep).
  raw(pos, nrm, col) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.parts.push(g); return g;
  }
  box(w, h, d, x, y, z, color, ry = 0, rx = 0, rz = 0) { return this.add(new THREE.BoxGeometry(w, h, d), color, [x, y, z], [rx, ry, rz]); }
  cyl(rt, rb, h, x, y, z, color, seg = 8, rx = 0, rz = 0, sz = 1) { return this.add(new THREE.CylinderGeometry(rt, rb, h, seg), color, [x, y, z], [rx, 0, rz], [1, 1, sz]); }
  spar(a, b, r, color, seg = 4) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const len = A.distanceTo(B); if (len < 1e-4) return null;
    const g = new THREE.CylinderGeometry(r, r, len, seg);
    const mid = A.clone().add(B).multiplyScalar(0.5);
    const dir = B.clone().sub(A).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    const gg = this._prep(g);
    gg.applyMatrix4(new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
    return this.add(gg, color);
  }
  tri(pts, color) {
    const v = [];
    for (let i = 1; i < pts.length - 1; i++) v.push(...pts[0], ...pts[i], ...pts[i + 1]);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals();
    return this.add(g, color);
  }
  build() { const g = mergeGeometries(this.parts, false); g.computeBoundingSphere(); return g; }
}

// half-breadth function generators (used by loftHull)
function hbShip(L, B, bowStart = 0.2, sternStart = -0.36) {
  const b = B / 2, xb = bowStart * L, xs = sternStart * L;
  return x => {
    if (x >= xb) { const t = Math.min(1, (x - xb) / (L / 2 - xb)); return b * Math.max(0, 1 - Math.pow(t, 1.85)); }
    if (x <= xs) { const t = Math.min(1, (xs - x) / (xs + L / 2)); return b * Math.sqrt(Math.max(0, 1 - t * t)); }
    return b;
  };
}
function hbBarge(L, B, rake = 0.08) {
  const b = B / 2;
  return x => { const e = L / 2 - Math.abs(x); return e < L * rake ? b * (0.68 + 0.32 * e / (L * rake)) : b; };
}

const HULLBLACK = 0x1c1c1e, RED = 0x7a2a22, BOOT = 0x1e2022, DECK = 0x8c7a5e, WHITE = 0xe8e4d8, BUFF = 0xc8a46a, MAST = 0x9b8564, DARK = 0x2b2b2b, WIN = 0x18222a, RIG = 0x22201e;

// ---------------------------------------------------------------- lofted 3D hull generator
// Builds flared/raked bows, rising sheer forward & aft, tapered/counter sterns,
// boot-topping waterline band, sheer stripe, cambered deck, raised bulwarks, and optional foc/poop.
export function loftHull(g, opts) {
  const {
    L, B, T, D,
    side = HULLBLACK, deck = DECK, under = RED, boot = BOOT, stripe = null, stripeH = 0.42,
    bowStart = 0.2, sternStart = -0.36, isBarge = false, bargeRake = 0.08,
    sheerBow = D * 0.22, sheerStern = D * 0.1,
    bowRake = isBarge ? L * 0.03 : L * 0.055,
    sternOverhang = isBarge ? L * 0.025 : L * 0.065,
    flare = isBarge ? 0 : B * 0.055,
    transom = isBarge ? B * 0.34 : B * 0.16,
    bulwark = 0.85,
    foc = null,    // [tStart, height] where tStart in (0, 1)
    poop = null,   // [tEnd, height] where tEnd in (0, 1)
    nx = isBarge ? 16 : 28,
    camber = Math.min(0.28, B * 0.016),
  } = opts;

  const hb = isBarge ? hbBarge(L, B, bargeRake) : hbShip(L, B, bowStart, sternStart);

  // Sheer height above D at longitudinal parameter t in [0, 1]
  const sheerAt = t => {
    const uF = Math.max(0, (t - 0.44) / 0.56);
    const uA = Math.max(0, (0.44 - t) / 0.44);
    return sheerBow * uF * uF + sheerStern * uA * uA;
  };
  const yDeckAt = t => D + sheerAt(t);
  const yKeelAt = t => {
    const bowCut = sstep(0.84, 1.0, t);
    const sternCut = sstep(0.14, 0.0, t);
    return -T * (1 - 0.46 * bowCut - 0.52 * sternCut);
  };

  // Evaluate hull surface point (x, y, z) on starboard side (z >= 0) at (t, y, isDeck)
  const hullPoint = (t, y) => {
    const xd = -L / 2 + t * L;
    const yd = yDeckAt(t);
    const yk = yKeelAt(t);
    const hNorm = clamp((y - yk) / Math.max(0.1, yd - yk), 0, 1);

    // Longitudinal rake: bow stem leans forward; underwater sternpost sets forward under counter
    const bowW = sstep(0.68, 1.0, t);
    const xBow = -bowRake * (1 - Math.pow(hNorm, 0.85)) * bowW;
    const sternW = sstep(0.24, 0.0, t);
    const underFrac = y <= 0 ? (1 - 0.45 * clamp((y - yk) / Math.max(0.1, -yk), 0, 1)) : 0.55 * (1 - clamp(y / Math.max(0.1, yd), 0, 1));
    const xStern = sternOverhang * underFrac * sternW;
    const x = xd + xBow + xStern;

    // Half-breadth: blend stern into counter transom above waterline, add bow flare above waterline
    let bBase = hb(xd);
    if (!isBarge && t < 0.28) {
      const st = 1 - t / 0.28; // 0 at 0.28, 1 at 0
      const transomH = transom * clamp((y + T * 0.25) / (yd + T * 0.25), 0.04, 1);
      bBase = Math.max(bBase, transomH * Math.pow(st, 1.35));
    }
    if (isBarge && t < 0.06) bBase = Math.max(bBase, transom * clamp((y + T * 0.3) / (yd + T * 0.3), 0.2, 1));

    // Bilge rounding / V-shape
    let sec;
    if (hNorm <= 0.001) {
      sec = 0;
    } else if (isBarge) {
      sec = hNorm < 0.14 ? 0.55 + 0.45 * (hNorm / 0.14) : 1.0;
    } else {
      const endFine = Math.max(sstep(0.7, 1.0, t), sstep(0.24, 0.0, t));
      const bilgeExp = 0.26 + 0.48 * endFine; // fuller amidships, sharper V at ends
      sec = Math.pow(hNorm, bilgeExp);
    }

    // Flare: flares the bow cheeks above waterline while keeping the stem tip sharp
    const flareEnv = Math.sin(Math.PI * clamp((t - 0.6) / 0.4, 0, 1));
    const flareAdd = flare * Math.pow(clamp(y / Math.max(0.2, yd), 0, 1), 1.15) * flareEnv;
    const z = Math.max(hNorm <= 0.001 ? 0 : 0.025, bBase * sec + flareAdd);
    return [x, y, z];
  };

  const pos = [], nrm = [], col = [];
  const cTmp = new THREE.Color();
  const pushTri = (a, b, c, na, nb, nc, hex) => {
    cTmp.setHex(hex);
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    nrm.push(na[0], na[1], na[2], nb[0], nb[1], nb[2], nc[0], nc[1], nc[2]);
    col.push(cTmp.r, cTmp.g, cTmp.b, cTmp.r, cTmp.g, cTmp.b, cTmp.r, cTmp.g, cTmp.b);
  };
  const flatTri = (a, b, c, hex) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const n = [nx, ny, nz];
    pushTri(a, b, c, n, n, n, hex);
  };
  const flatQuad = (a, b, c, d, hex) => { flatTri(a, b, c, hex); flatTri(a, c, d, hex); };

  // Build main hull grid: 7 vertical rings for crisp anti-fouling, boot-top, topsides, sheer stripe
  // j: 0=keel, 1=bilge, 2=bootBottom(-0.32), 3=bootTop(+0.22), 4=midSide, 5=stripeBot, 6=deckEdge
  const ny = 6;
  const gridS = []; // [i][j] = [x,y,z]
  const nrmS = [];  // smoothed normals per [i][j]
  for (let i = 0; i <= nx; i++) {
    const t = i / nx, yd = yDeckAt(t), yk = yKeelAt(t);
    const yBoot0 = -0.32, yBoot1 = Math.min(0.22, yd * 0.28);
    const yStr0 = stripe ? Math.max(yBoot1 + 0.15, yd - stripeH) : (yBoot1 + yd) * 0.72;
    const ys = [
      yk,
      yk + (yBoot0 - yk) * 0.5,
      yBoot0,
      yBoot1,
      yBoot1 + (yStr0 - yBoot1) * 0.5,
      yStr0,
      yd,
    ];
    gridS.push(ys.map(y => hullPoint(t, y)));
    nrmS.push(ys.map(() => [0, 0, 0]));
  }

  // Accumulate smooth normals on starboard grid
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const a = gridS[i][j], b = gridS[i + 1][j], c = gridS[i + 1][j + 1], d = gridS[i][j + 1];
      const addN = (p0, p1, p2, o0, o1, o2) => {
        const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
        const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
        const nx0 = uy * vz - uz * vy, ny0 = uz * vx - ux * vz, nz0 = ux * vy - uy * vx;
        for (const o of [o0, o1, o2]) { o[0] += nx0; o[1] += ny0; o[2] += nz0; }
      };
      addN(a, b, c, nrmS[i][j], nrmS[i + 1][j], nrmS[i + 1][j + 1]);
      addN(a, c, d, nrmS[i][j], nrmS[i + 1][j + 1], nrmS[i][j + 1]);
    }
  }
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) {
    const n = nrmS[i][j], l = Math.hypot(n[0], n[1], n[2]) || 1;
    n[0] /= l; n[1] /= l; n[2] /= l;
  }

  const mirP = p => [p[0], p[1], -p[2]];
  const mirN = n => [n[0], n[1], -n[2]];
  const bandColor = [under, under, boot, side, side, stripe || side];

  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const hc = bandColor[j];
      const a = gridS[i][j], b = gridS[i + 1][j], c = gridS[i + 1][j + 1], d = gridS[i][j + 1];
      const na = nrmS[i][j], nb = nrmS[i + 1][j], nc = nrmS[i + 1][j + 1], nd = nrmS[i][j + 1];
      pushTri(a, b, c, na, nb, nc, hc);
      pushTri(a, c, d, na, nc, nd, hc);
      pushTri(mirP(a), mirP(c), mirP(b), mirN(na), mirN(nc), mirN(nb), hc);
      pushTri(mirP(a), mirP(d), mirP(c), mirN(na), mirN(nd), mirN(nc), hc);
    }
  }

  // Stern transom closure at i = 0
  for (let j = 0; j < ny; j++) {
    const ps0 = gridS[0][j], ps1 = gridS[0][j + 1];
    flatQuad(mirP(ps0), ps0, ps1, mirP(ps1), bandColor[j]);
  }

  // Cambered main deck (two strips: port->center, center->starboard)
  for (let i = 0; i < nx; i++) {
    const ps0 = gridS[i][ny], ps1 = gridS[i + 1][ny];
    const pp0 = mirP(ps0), pp1 = mirP(ps1);
    const c0 = [(ps0[0] + pp0[0]) * 0.5, ps0[1] + camber, 0];
    const c1 = [(ps1[0] + pp1[0]) * 0.5, ps1[1] + camber, 0];
    flatQuad(pp0, c0, c1, pp1, deck);
    flatQuad(c0, ps0, ps1, c1, deck);
  }

  // Bulwarks along main deck (skipping raised forecastle / poop sections where covered)
  if (bulwark > 0) {
    const bwThick = Math.min(0.28, B * 0.025);
    const tFoc = foc ? foc[0] : 1.01, tPoop = poop ? poop[0] : -0.01;
    const bwH = t => (t > tFoc + 0.01 || t < tPoop - 0.01) ? 0 : bulwark;
    const bwCol = stripe || side;
    const railCol = 0x5a4632;
    for (let i = 0; i < nx; i++) {
      const t0 = i / nx, t1 = (i + 1) / nx;
      const h0 = bwH(t0), h1 = bwH(t1);
      if (h0 <= 0.01 && h1 <= 0.01) continue;
      const p0 = gridS[i][ny], p1 = gridS[i + 1][ny];
      const o0 = [p0[0], p0[1] + h0, p0[2]], o1 = [p1[0], p1[1] + h1, p1[2]];
      const i0 = [p0[0], p0[1] + h0, Math.max(0.02, p0[2] - bwThick)], i1 = [p1[0], p1[1] + h1, Math.max(0.02, p1[2] - bwThick)];
      const b0 = [p0[0], p0[1], Math.max(0.02, p0[2] - bwThick)], b1 = [p1[0], p1[1], Math.max(0.02, p1[2] - bwThick)];
      // Starboard outer, cap, inner
      flatQuad(p0, p1, o1, o0, bwCol);
      flatQuad(i0, o0, o1, i1, railCol);
      flatQuad(b0, i0, i1, b1, WHITE);
      // Port outer, cap, inner
      flatQuad(mirP(p0), mirP(o0), mirP(o1), mirP(p1), bwCol);
      flatQuad(mirP(o0), mirP(i0), mirP(i1), mirP(o1), railCol);
      flatQuad(mirP(i0), mirP(b0), mirP(b1), mirP(i1), WHITE);
    }
  }

  // Helper to loft a raised forecastle or poop that seamlessly follows bow rake/flare or counter stern
  const loftUpper = (tA, tB, h, steps, closeStart, closeEnd) => {
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = tA + (tB - tA) * (i / steps);
      const y0 = yDeckAt(t), y1 = y0 + h;
      pts.push([hullPoint(t, y0), hullPoint(t, y1)]);
    }
    for (let i = 0; i < steps; i++) {
      const [b0, u0] = pts[i], [b1, u1] = pts[i + 1];
      flatQuad(b0, b1, u1, u0, side);
      flatQuad(mirP(b0), mirP(u0), mirP(u1), mirP(b1), side);
      const c0 = [u0[0], u0[1] + camber * 0.8, 0], c1 = [u1[0], u1[1] + camber * 0.8, 0];
      flatQuad(mirP(u0), c0, c1, mirP(u1), deck);
      flatQuad(c0, u0, u1, c1, deck);
    }
    if (closeStart) {
      const [b0, u0] = pts[0];
      flatQuad(mirP(b0), b0, u0, mirP(u0), side);
    }
    if (closeEnd) {
      const [b1, u1] = pts[steps];
      flatQuad(b1, mirP(b1), mirP(u1), u1, side);
    }
  };
  if (foc) loftUpper(foc[0], 1.0, foc[1], 8, true, false);
  if (poop) loftUpper(0.0, poop[0], poop[1], 7, true, true);

  g.raw(pos, nrm, col);

  // Return helper query so deck fittings can sit accurately on the sheered deck
  return {
    yDeck: x => yDeckAt(clamp((x + L / 2) / L, 0, 1)),
    hbDeck: x => {
      const t = clamp((x + L / 2) / L, 0, 1);
      return hullPoint(t, yDeckAt(t))[2];
    },
  };
}

export const FUNNELS = [
  { body: 0xc89a52, top: 0x151515, band: null },        // buff, black top
  { body: 0xa8321f, top: 0x151515, band: 0x151515 },    // red, black top + band
  { body: 0x1a1a1a, top: 0x151515, band: 0xb8321f },    // black, red band
  { body: 0x3a5f8a, top: 0x151515, band: null },        // blue, black top
  { body: 0xd8d2c2, top: 0x151515, band: 0x2a4a7a },    // white, blue band
];

// Curated 1938 Royal Docks shipping-line liveries (applied at load time to sys === 'roy' liners)
export const ROYAL_DOCKS_LIVERIES = [
  {
    key: 'po',
    name: 'P&O',
    hull: HULLBLACK,
    funnel: {
      top: 0x18181a,
      bands: [
        { yFrac: 0.00, hFrac: 1.00, color: 0x18181a },
      ],
    },
  },
  {
    key: 'union_castle',
    name: 'Union-Castle Line',
    hull: 0x8a8f9b, // lavender-grey hull
    funnel: {
      top: 0x151515,
      bands: [
        { yFrac: 0.00, hFrac: 0.76, color: 0xc63626 }, // vermilion-red
        { yFrac: 0.76, hFrac: 0.24, color: 0x151515, rScale: 1.02 },
      ],
    },
  },
  {
    key: 'shaw_savill',
    name: 'Shaw Savill & Albion',
    hull: HULLBLACK,
    funnel: {
      top: 0x151515,
      bands: [
        { yFrac: 0.00, hFrac: 0.72, color: 0xd0a04c }, // ochre-buff
        { yFrac: 0.72, hFrac: 0.28, color: 0x151515, rScale: 1.02 }, // deep black top
      ],
    },
  },
  {
    key: 'nzsc',
    name: 'New Zealand Shipping Co.',
    hull: HULLBLACK,
    funnel: {
      top: 0x222222,
      bands: [
        { yFrac: 0.00, hFrac: 1.00, color: 0xd8ae56 }, // plain yellow-buff
      ],
    },
  },
  {
    key: 'port_line',
    name: 'Port Line',
    hull: 0x464c52, // slate-grey hull
    funnel: {
      top: 0x151515,
      bands: [
        { yFrac: 0.00, hFrac: 0.52, color: 0xb63022 }, // red
        { yFrac: 0.52, hFrac: 0.05, color: 0x151515 }, // narrow black ring 1
        { yFrac: 0.57, hFrac: 0.06, color: 0xb63022 },
        { yFrac: 0.63, hFrac: 0.05, color: 0x151515 }, // narrow black ring 2
        { yFrac: 0.68, hFrac: 0.08, color: 0xb63022 },
        { yFrac: 0.76, hFrac: 0.24, color: 0x151515, rScale: 1.02 }, // black top
      ],
    },
  },
  {
    key: 'blue_funnel',
    name: 'Blue Funnel Line',
    hull: HULLBLACK,
    funnel: {
      top: 0x151515,
      bands: [
        { yFrac: 0.00, hFrac: 0.72, color: 0x386aa4 }, // Holt's blue
        { yFrac: 0.72, hFrac: 0.28, color: 0x151515, rScale: 1.02 }, // deep black top
      ],
    },
  },
  {
    key: 'glen_line',
    name: 'Glen Line',
    hull: HULLBLACK,
    funnel: {
      top: 0x151515,
      bands: [
        { yFrac: 0.00, hFrac: 0.74, color: 0xa42820 }, // crimson-red
        { yFrac: 0.74, hFrac: 0.26, color: 0x151515, rScale: 1.02 },
      ],
    },
  },
  {
    key: 'royal_mail',
    name: 'Royal Mail Lines',
    hull: HULLBLACK,
    funnel: {
      top: 0x222222,
      bands: [
        { yFrac: 0.00, hFrac: 1.00, color: 0xd8b472 }, // plain pale buff
      ],
    },
  },
  {
    key: 'british_india',
    name: 'British India S.N. Co.',
    hull: HULLBLACK,
    funnel: {
      top: 0x18181a,
      bands: [
        { yFrac: 0.00, hFrac: 0.52, color: 0x18181a }, // black
        { yFrac: 0.52, hFrac: 0.06, color: 0xe8e4d8 }, // white band 1
        { yFrac: 0.58, hFrac: 0.06, color: 0x18181a },
        { yFrac: 0.64, hFrac: 0.06, color: 0xe8e4d8 }, // white band 2
        { yFrac: 0.70, hFrac: 0.30, color: 0x18181a, rScale: 1.02 }, // black top
      ],
    },
  },
  {
    key: 'ellerman_city',
    name: 'Ellerman / City Line',
    hull: 0x44494f, // dark slate-grey hull
    funnel: {
      top: 0x151515,
      bands: [
        { yFrac: 0.00, hFrac: 0.60, color: 0xcfa056 }, // buff
        { yFrac: 0.60, hFrac: 0.12, color: 0xe8e4d8 }, // white band
        { yFrac: 0.72, hFrac: 0.28, color: 0x151515, rScale: 1.02 }, // black top
      ],
    },
  },
  {
    key: 'clan_line',
    name: 'Clan Line',
    hull: HULLBLACK,
    funnel: {
      top: 0x18181a,
      bands: [
        { yFrac: 0.00, hFrac: 0.48, color: 0x18181a }, // black
        { yFrac: 0.48, hFrac: 0.08, color: 0xb82e22 }, // red band 1
        { yFrac: 0.56, hFrac: 0.07, color: 0x18181a },
        { yFrac: 0.63, hFrac: 0.08, color: 0xb82e22 }, // red band 2
        { yFrac: 0.71, hFrac: 0.29, color: 0x18181a, rScale: 1.02 }, // black top
      ],
    },
  },
];

// ---------------------------------------------------------------- shared detail builders
function funnel(g, x, y0, h, rx, rz, F, rake = 0.1, z0 = 0) {
  const sz = rz / rx;
  const bands = F.bands ?? (F.band
    ? [
        { yFrac: 0.00, hFrac: 0.58, color: F.body },
        { yFrac: 0.58, hFrac: 0.08, color: F.band },
        { yFrac: 0.66, hFrac: 0.12, color: F.body },
        { yFrac: 0.78, hFrac: 0.22, color: F.top, rScale: 1.02 },
      ]
    : [
        { yFrac: 0.00, hFrac: 0.78, color: F.body },
        { yFrac: 0.78, hFrac: 0.22, color: F.top, rScale: 1.02 },
      ]);
  for (let i = 0; i < bands.length; i++) {
    const b = bands[i];
    const sh = b.hFrac * h;
    const fm = b.yFrac + b.hFrac * 0.5;
    const r = rx * (b.rScale ?? 1.0);
    const openEnded = i < bands.length - 1;
    const cx = x - Math.sin(rake) * (fm * h);
    const cy = y0 + Math.cos(rake) * (fm * h);
    g.add(
      new THREE.CylinderGeometry(r, r, sh, 12, 1, openEnded),
      b.color,
      [cx, cy, z0],
      [0, 0, rake],
      [1, 1, sz]
    );
  }
  // steam waste pipe along forward face, parallel to raked funnel axis
  const px = x + Math.cos(rake) * (rx * 1.04) - Math.sin(rake) * (h * 0.39);
  const py = y0 + Math.sin(rake) * (rx * 1.04) + Math.cos(rake) * (h * 0.39);
  g.cyl(0.08, 0.08, h * 0.78, px, py, z0, 0xc8a448, 5, 0, rake);
}

function bridgeWindows(g, x, y, w, h, d, winH = 0.75) {
  // Forward glass strip + port & starboard side strips, with thin vertical mullions
  g.box(0.08, winH, d * 0.88, x + w / 2 + 0.03, y + h * 0.14, 0, WIN);
  for (const s of [-1, 1]) {
    g.box(w * 0.78, winH, 0.08, x + w * 0.04, y + h * 0.14, s * (d / 2 + 0.03), WIN);
  }
  // Vertical mullions on front face
  const cols = Math.max(3, Math.round(d / 2.2));
  for (let i = 1; i < cols; i++) {
    const z = -d * 0.44 + (i / cols) * d * 0.88;
    g.box(0.11, winH + 0.06, 0.12, x + w / 2 + 0.03, y + h * 0.14, z, WHITE);
  }
}

function railing(g, x0, z0, x1, z1, y, h = 0.9, nPosts = 5, col = WHITE) {
  const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
  if (len < 0.2) return;
  const ry = -Math.atan2(dz, dx);
  g.box(len, 0.06, 0.06, (x0 + x1) / 2, y + h, (z0 + z1) / 2, col, ry);
  g.box(len, 0.04, 0.04, (x0 + x1) / 2, y + h * 0.5, (z0 + z1) / 2, col, ry);
  for (let i = 0; i <= nPosts; i++) {
    const t = i / nPosts;
    g.box(0.05, h, 0.05, x0 + dx * t, y + h / 2, z0 + dz * t, col);
  }
}

function deckRailsRect(g, cx, y, l, w, h = 0.9, skipFront = false) {
  const x0 = cx - l / 2, x1 = cx + l / 2, z0 = -w / 2, z1 = w / 2;
  const nL = Math.max(2, Math.round(l / 3.5)), nW = Math.max(2, Math.round(w / 3.5));
  railing(g, x0, z1, x1, z1, y, h, nL);
  railing(g, x0, z0, x1, z0, y, h, nL);
  railing(g, x0, z0, x0, z1, y, h, nW);
  if (!skipFront) railing(g, x1, z0, x1, z1, y, h, nW);
}

function lifeboats(g, x0, x1, y, B, boatLen = 6.6) {
  const n = Math.max(1, Math.floor((x1 - x0) / (boatLen + 1.8)));
  for (let i = 0; i < n; i++) {
    const x = x0 + (i + 0.5) * (x1 - x0) / n;
    for (const s of [-1, 1]) {
      const z = s * (B / 2 - 1.0);
      // Shaped boat hull (pointed cylinder/octagonal hull + canvas cover + keel)
      g.cyl(0.85, 0.65, boatLen * 0.72, x, y + 1.05, z, WHITE, 6, 0, Math.PI / 2, 0.9);
      g.add(new THREE.ConeGeometry(0.75, boatLen * 0.24, 6), WHITE, [x + boatLen * 0.44, y + 1.08, z], [0, 0, -Math.PI / 2]);
      g.add(new THREE.ConeGeometry(0.75, boatLen * 0.24, 6), WHITE, [x - boatLen * 0.44, y + 1.08, z], [0, 0, Math.PI / 2]);
      g.box(boatLen * 0.7, 0.14, 1.35, x, y + 1.55, z, 0xb8ae98); // canvas boat cover
      // Pair of swan-neck davits
      for (const dx of [-boatLen * 0.36, boatLen * 0.36]) {
        g.spar([x + dx, y, z - s * 0.55], [x + dx, y + 2.25, z - s * 0.2], 0.08, DARK, 4);
        g.spar([x + dx, y + 2.25, z - s * 0.2], [x + dx, y + 1.9, z + s * 0.18], 0.07, DARK, 4);
      }
    }
  }
}

function anchorsAndHawse(g, L, B, yBow, xFrac = 0.43) {
  const ax = L * xFrac;
  for (const s of [-1, 1]) {
    const z = s * B * 0.21;
    // Hawsepipe collar
    g.box(0.55, 0.48, 0.35, ax, yBow - 1.15, z, DARK, s * 0.42);
    // Stockless anchor crown & twin flukes tucked against bow plating
    g.box(0.7, 0.95, 0.25, ax - 0.15, yBow - 1.75, z + s * 0.12, 0x222224, s * 0.42);
    g.box(0.28, 0.55, 0.28, ax + 0.05, yBow - 1.25, z + s * 0.08, 0x222224, s * 0.42);
  }
}

function hatch(g, x, y, l, w) {
  // Raised steel/timber coaming + dark tarpaulin crown + cross battens
  g.box(l, 0.72, w, x, y + 0.36, 0, 0x42382c);
  g.box(l - 0.35, 0.26, w - 0.35, x, y + 0.85, 0, 0x2f2b24);
  const nb = Math.max(2, Math.floor(l / 2.6));
  for (let i = 0; i < nb; i++) {
    const bx = x - l * 0.36 + (i / Math.max(1, nb - 1)) * l * 0.72;
    g.box(0.14, 0.08, w - 0.2, bx, y + 1.0, 0, 0x6a5a44);
  }
}

function cargoWinch(g, x, y, z = 0, s = 1) {
  g.box(1.5 * s, 0.75 * s, 1.8 * s, x, y + 0.38 * s, z, DARK);
  g.cyl(0.32 * s, 0.32 * s, 2.2 * s, x, y + 0.68 * s, z, 0x484440, 6, Math.PI / 2);
}

function derricks(g, x, y, B, h, dirSign = 1, hasWinch = true) {
  g.cyl(0.3, 0.48, h, x, y + h / 2, 0, MAST, 6);
  g.spar([x, y + 1.6, -1.0], [x + dirSign * h * 0.52, y + h * 0.46, -B * 0.18], 0.16, MAST, 4);
  g.spar([x, y + 1.6, 1.0], [x + dirSign * h * 0.52, y + h * 0.46, B * 0.18], 0.16, MAST, 4);
  g.box(0.28, 0.28, B * 0.34, x, y + h * 0.78, 0, MAST); // crosstrees
  // Shrouds to port/stbd bulwarks + topping lifts
  for (const s of [-1, 1]) {
    g.spar([x, y + h * 0.76, s * B * 0.14], [x - dirSign * 2.0, y + 0.4, s * B * 0.44], 0.04, RIG, 3);
    g.spar([x, y + h * 0.76, s * B * 0.1], [x + dirSign * h * 0.52, y + h * 0.46, s * B * 0.18], 0.03, RIG, 3);
  }
  if (hasWinch) cargoWinch(g, x + dirSign * 1.9, y, 0, B > 13 ? 1.0 : 0.78);
}

function ensign(g, x, y, z = 0, len = 2.6) {
  // Raked ensign staff + Red Ensign (British merchant ensign)
  g.spar([x, y, z], [x - len * 0.35, y + len * 1.55, z], 0.06, MAST, 4);
  const fx = x - len * 0.32, fy = y + len * 1.25;
  const fw = len * 0.85, fh = len * 0.5;
  g.box(fw, fh, 0.04, fx - fw * 0.5, fy, z, 0xb8221e);
  // Union canton in upper hoist
  g.box(fw * 0.42, fh * 0.48, 0.055, fx - fw * 0.21, fy + fh * 0.24, z, 0x1a3468);
  g.box(fw * 0.42, fh * 0.12, 0.065, fx - fw * 0.21, fy + fh * 0.24, z, 0xe8e4d8);
  g.box(fw * 0.1, fh * 0.48, 0.065, fx - fw * 0.21, fy + fh * 0.24, z, 0xe8e4d8);
}

function whiteEnsign(g, x, y, z = 0, len = 1.6) {
  // Raked ensign staff + Royal Navy White Ensign
  g.spar([x, y, z], [x - len * 0.35, y + len * 1.55, z], 0.04, MAST, 4);
  const fx = x - len * 0.32, fy = y + len * 1.25;
  const fw = len * 0.85, fh = len * 0.5;
  g.box(fw, fh, 0.036, fx - fw * 0.5, fy, z, 0xf2efe6);
  // Full red St George's Cross
  g.box(fw, fh * 0.18, 0.046, fx - fw * 0.5, fy, z, 0xb8221e);
  g.box(fw * 0.12, fh, 0.046, fx - fw * 0.5, fy, z, 0xb8221e);
  // Upper-hoist Union canton
  g.box(fw * 0.44, fh * 0.5, 0.056, fx - fw * 0.22, fy + fh * 0.25, z, 0x1a3468);
  g.box(fw * 0.44, fh * 0.14, 0.064, fx - fw * 0.22, fy + fh * 0.25, z, 0xf2efe6);
  g.box(fw * 0.11, fh * 0.5, 0.064, fx - fw * 0.22, fy + fh * 0.25, z, 0xf2efe6);
  g.box(fw * 0.44, fh * 0.08, 0.072, fx - fw * 0.22, fy + fh * 0.25, z, 0xb8221e);
  g.box(fw * 0.06, fh * 0.5, 0.072, fx - fw * 0.22, fy + fh * 0.25, z, 0xb8221e);
}

function resolveLivery(liveryOrKey) {
  if (!liveryOrKey) return null;
  if (typeof liveryOrKey === 'string') return ROYAL_DOCKS_LIVERIES.find(l => l.key === liveryOrKey) ?? null;
  return liveryOrKey;
}

// ---------------------------------------------------------------- vessel builders
export function makeLiner(dimsOrL = 150, schemeOrVariant = FUNNELS[0], optsOrHull = HULLBLACK, legacyHullC = HULLBLACK) {
  let L, B, F, hullC, stripe = 0xd8d0c0, superC = WHITE;
  if (typeof dimsOrL === 'number') {
    L = dimsOrL;
    B = typeof schemeOrVariant === 'number' ? schemeOrVariant : 19.2;
    F = (optsOrHull && typeof optsOrHull === 'object') ? optsOrHull : FUNNELS[0];
    hullC = typeof legacyHullC === 'number' ? legacyHullC : HULLBLACK;
  } else {
    const dims = dimsOrL;
    const opts = (optsOrHull && typeof optsOrHull === 'object' && !('body' in optsOrHull) && !('bands' in optsOrHull)) ? optsOrHull : {};
    L = dims?.L ?? 150;
    B = dims?.B ?? 19.2;
    const optLivery = resolveLivery(opts?.livery);
    if (optLivery) {
      F = optLivery.funnel;
      hullC = optLivery.hull ?? HULLBLACK;
      if (optLivery.stripe !== undefined) stripe = optLivery.stripe;
      if (optLivery.superC !== undefined) superC = optLivery.superC;
    } else if (typeof schemeOrVariant === 'number') {
      const v = schemeOrVariant;
      F = FUNNELS[v % FUNNELS.length];
      hullC = v === 4 ? 0x5a5e62 : HULLBLACK;
    } else if (schemeOrVariant && typeof schemeOrVariant === 'object' && 'funnel' in schemeOrVariant) {
      F = schemeOrVariant.funnel;
      hullC = schemeOrVariant.hull ?? HULLBLACK;
      if (schemeOrVariant.stripe !== undefined) stripe = schemeOrVariant.stripe;
      if (schemeOrVariant.superC !== undefined) superC = schemeOrVariant.superC;
    } else {
      F = (schemeOrVariant && typeof schemeOrVariant === 'object') ? schemeOrVariant : FUNNELS[0];
      hullC = HULLBLACK;
    }
    if (opts?.hull !== undefined) hullC = opts.hull;
    if (opts?.stripe !== undefined) stripe = opts.stripe;
    if (opts?.superC !== undefined) superC = opts.superC;
  }
  const topCol = F.top ?? F.bands?.[F.bands.length - 1]?.color ?? 0x151515;

  const g = new GB(), D = 8.2, T = 8.8;
  const hq = loftHull(g, {
    L, B, T, D, side: hullC, deck: DECK, under: RED, boot: 0x202224, stripe,
    bowStart: 0.22, sternStart: -0.38, sheerBow: 2.0, sheerStern: 0.9,
    bulwark: 0.95, foc: [0.83, 2.5], poop: [0.15, 2.3], nx: 30,
  });
  // Midship multi-tier superstructure
  const x0 = -0.08 * L, len = 0.26 * L;
  g.box(len, 3.0, B - 1.1, x0, D + 1.5, 0, superC);
  g.box(len * 0.78, 2.8, B - 3.0, x0 + len * 0.06, D + 4.4, 0, superC);
  g.box(len * 0.34, 2.6, B * 0.55, x0 + len * 0.28, D + 7.1, 0, superC);
  // Wheelhouse & bridge wings
  const bx = x0 + len * 0.34, by = D + 9.4;
  g.box(len * 0.2, 2.2, B * 0.62, bx, by, 0, 0xd8d2c4);
  g.box(len * 0.14, 0.95, B * 0.92, bx, by - 0.55, 0, superC); // bridge wing dodgers
  g.box(len * 0.21, 0.35, B * 0.66, bx, D + 10.68, 0, 0x6a5a48);
  bridgeWindows(g, bx, by, len * 0.2, 2.2, B * 0.62, 0.75);
  // Promenade windows
  for (let i = 0; i < 8; i++) g.box(len * 0.8 / 8 * 0.55, 0.8, 0.12, x0 - len * 0.35 + i * len * 0.8 / 8, D + 4.6, (B - 3) / 2 + 0.07, WIN);
  for (let i = 0; i < 8; i++) g.box(len * 0.8 / 8 * 0.55, 0.8, 0.12, x0 - len * 0.35 + i * len * 0.8 / 8, D + 4.6, -(B - 3) / 2 - 0.07, WIN);
  // Boat deck & bridge railings
  deckRailsRect(g, x0 + len * 0.06, D + 5.8, len * 0.78, B - 3.2, 0.95);
  deckRailsRect(g, bx, D + 10.85, len * 0.2, B * 0.64, 0.85);
  lifeboats(g, x0 - len * 0.38, x0 + len * 0.1, D + 5.8, B - 3.0);
  funnel(g, x0 - len * 0.12, D + 5.6, 12.5, 2.6, 3.6, F, 0.12);
  g.cyl(0.45, 0.55, 2.6, x0 + len * 0.1, D + 6.8, B * 0.25, topCol, 8);
  g.cyl(0.45, 0.55, 2.6, x0 + len * 0.1, D + 6.8, -B * 0.25, topCol, 8);
  // Hatches, derricks, winches, kingposts, rigging
  for (const hx of [0.29, 0.18]) hatch(g, hx * L, hq.yDeck(hx * L), 9, B * 0.42);
  for (const hx of [-0.22, -0.31]) hatch(g, hx * L, hq.yDeck(hx * L), 9, B * 0.42);
  derricks(g, 0.235 * L, hq.yDeck(0.235 * L), B, 26, 1);
  derricks(g, -0.265 * L, hq.yDeck(-0.265 * L), B, 24, -1);
  // Fore & main stays
  g.spar([0.235 * L, D + 24.5, 0], [L * 0.47, hq.yDeck(L * 0.47) + 2.5, 0], 0.045, RIG, 3);
  g.spar([0.235 * L, D + 24.5, 0], [-0.265 * L, D + 22.5, 0], 0.045, RIG, 3);
  g.spar([-0.265 * L, D + 22.5, 0], [-L * 0.46, hq.yDeck(-L * 0.46) + 2.3, 0], 0.045, RIG, 3);
  g.box(1, 9, 1, 0.12 * L, D + 4.5, B * 0.3, MAST);
  g.box(1, 9, 1, 0.12 * L, D + 4.5, -B * 0.3, MAST);
  // Anchors, jackstaff, Red Ensign
  anchorsAndHawse(g, L, B, hq.yDeck(0.43 * L) + 2.5, 0.43);
  g.cyl(0.11, 0.12, 6, L * 0.485, hq.yDeck(L * 0.485) + 4.2, 0, MAST, 4, 0, -0.35);
  ensign(g, -L * 0.485, hq.yDeck(-L * 0.485) + 2.3, 0, 3.2);
  return g.build();
}

export function makeTramp(L = 105, B = 15, F = FUNNELS[2], superC = 0x8a6a4a) {
  const g = new GB(), D = 6.2, T = 7;
  const hq = loftHull(g, {
    L, B, T, D, side: HULLBLACK, deck: DECK, under: RED, boot: BOOT,
    bowStart: 0.2, sternStart: -0.37, sheerBow: 1.6, sheerStern: 0.75,
    bulwark: 0.85, foc: [0.85, 2.3], poop: [0.13, 2.1], nx: 26,
  });
  const x0 = -0.04 * L, len = 0.2 * L;
  g.box(len, 2.6, B - 0.7, x0, D + 1.3, 0, HULLBLACK);
  g.box(len * 0.7, 2.6, B - 3, x0, D + 3.9, 0, superC);
  const bx = x0 + len * 0.18, by = D + 6.4;
  g.box(len * 0.4, 2.4, B * 0.66, bx, by, 0, WHITE);
  g.box(len * 0.42, 0.35, B * 0.76, bx, D + 7.78, 0, 0x5a4a3a);
  bridgeWindows(g, bx, by, len * 0.4, 2.4, B * 0.66, 0.7);
  deckRailsRect(g, x0, D + 5.2, len * 0.7, B - 3.1, 0.85);
  deckRailsRect(g, bx, D + 7.95, len * 0.4, B * 0.7, 0.8);
  lifeboats(g, x0 - len * 0.4, x0 + len * 0.05, D + 5.2, B - 3.0, 5.8);
  funnel(g, x0 - len * 0.2, D + 4.8, 11, 1.6, 1.9, F, 0.08);
  for (const hx of [0.27, 0.15, -0.2, -0.3]) hatch(g, hx * L, hq.yDeck(hx * L), 7, B * 0.45);
  derricks(g, 0.21 * L, hq.yDeck(0.21 * L), B, 22, 1);
  derricks(g, -0.25 * L, hq.yDeck(-0.25 * L), B, 20, -1);
  g.spar([0.21 * L, D + 20.5, 0], [L * 0.47, hq.yDeck(L * 0.47) + 2.3, 0], 0.04, RIG, 3);
  g.spar([0.21 * L, D + 20.5, 0], [-0.25 * L, D + 18.5, 0], 0.04, RIG, 3);
  anchorsAndHawse(g, L, B, hq.yDeck(0.43 * L) + 2.3, 0.43);
  ensign(g, -L * 0.485, hq.yDeck(-L * 0.485) + 2.1, 0, 2.6);
  return g.build();
}

export function makeCoaster(L = 62, B = 10, F = FUNNELS[2]) {
  const g = new GB(), D = 3.8, T = 4.4;
  const hq = loftHull(g, {
    L, B, T, D, side: HULLBLACK, deck: DECK, under: RED, boot: BOOT,
    bowStart: 0.22, sternStart: -0.38, sheerBow: 1.35, sheerStern: 0.65,
    bulwark: 0.75, foc: [0.85, 1.9], poop: [0.24, 2.1], nx: 22,
  });
  const xa = -0.32 * L, ya = hq.yDeck(xa) + 2.1;
  g.box(0.12 * L, 2.3, B * 0.62, xa + 1, ya + 1.15, 0, 0x8a6a4a);
  g.box(0.08 * L, 2.0, B * 0.68, xa + 2.4, ya + 3.3, 0, WHITE);
  g.box(0.085 * L, 0.24, B * 0.74, xa + 2.4, ya + 4.42, 0, 0x4a3a2a);
  bridgeWindows(g, xa + 2.4, ya + 3.3, 0.08 * L, 2.0, B * 0.68, 0.6);
  deckRailsRect(g, xa + 1, ya + 2.3, 0.12 * L, B * 0.62, 0.75);
  lifeboats(g, xa - 0.5, xa + 2.5, ya + 2.3, B * 0.62, 4.2);
  funnel(g, xa - 3, ya + 1.5, 7.5, 0.95, 1.1, F, 0.1);
  hatch(g, 0.18 * L, hq.yDeck(0.18 * L), 9, B * 0.5);
  hatch(g, -0.02 * L, hq.yDeck(-0.02 * L), 9, B * 0.5);
  derricks(g, 0.3 * L, hq.yDeck(0.3 * L), B, 15, -1);
  derricks(g, -0.15 * L, hq.yDeck(-0.15 * L), B, 13, 1);
  g.spar([0.3 * L, D + 14.5, 0], [L * 0.47, hq.yDeck(L * 0.47) + 1.9, 0], 0.035, RIG, 3);
  anchorsAndHawse(g, L, B, hq.yDeck(0.43 * L) + 1.9, 0.43);
  ensign(g, -L * 0.48, hq.yDeck(-L * 0.48) + 2.1, 0, 2.2);
  return g.build();
}

export function makeCollier(L = 85, B = 12.5, F = FUNNELS[1]) {
  const g = new GB(), D = 5, T = 6;
  const hq = loftHull(g, {
    L, B, T, D, side: HULLBLACK, deck: DECK, under: RED, boot: BOOT,
    bowStart: 0.2, sternStart: -0.38, sheerBow: 1.5, sheerStern: 0.7,
    bulwark: 0.85, foc: [0.87, 2.1], poop: [0.23, 2.3], nx: 24,
  });
  const ya = hq.yDeck(-0.3 * L) + 2.3;
  g.box(0.1 * L, 2.5, B * 0.6, -0.3 * L, ya + 1.25, 0, 0x7a5a3e);
  g.box(0.06 * L, 2.2, B * 0.7, -0.28 * L, ya + 3.6, 0, WHITE);
  g.box(0.066 * L, 0.28, B * 0.76, -0.28 * L, ya + 4.82, 0, 0x4a3a2a);
  bridgeWindows(g, -0.28 * L, ya + 3.6, 0.06 * L, 2.2, B * 0.7, 0.65);
  deckRailsRect(g, -0.3 * L, ya + 2.5, 0.1 * L, B * 0.6, 0.8);
  lifeboats(g, -0.33 * L, -0.27 * L, ya + 2.5, B * 0.6, 5.0);
  funnel(g, -0.38 * L, ya + 1.3, 10, 1.25, 1.4, F, 0.06);
  for (const hx of [0.28, 0.12, -0.04, -0.17]) hatch(g, hx * L, hq.yDeck(hx * L), 8, B * 0.52);
  derricks(g, 0.2 * L, hq.yDeck(0.2 * L), B, 18, 1);
  derricks(g, -0.1 * L, hq.yDeck(-0.1 * L), B, 16, -1);
  g.spar([0.2 * L, D + 17.5, 0], [L * 0.47, hq.yDeck(L * 0.47) + 2.1, 0], 0.038, RIG, 3);
  g.spar([0.2 * L, D + 17.5, 0], [-0.1 * L, D + 15.5, 0], 0.038, RIG, 3);
  anchorsAndHawse(g, L, B, hq.yDeck(0.43 * L) + 2.1, 0.43);
  ensign(g, -L * 0.48, hq.yDeck(-L * 0.48) + 2.3, 0, 2.4);
  return g.build();
}

export function makeBarque(L = 85, B = 12.5) {
  const g = new GB(), D = 5.5, T = 6.5;
  const hq = loftHull(g, {
    L, B, T, D, side: 0x222222, deck: DECK, under: 0x5a6a4a, boot: 0x1c1c1e, stripe: 0xd8d0bc, stripeH: 1.05,
    bowStart: 0.18, sternStart: -0.36, sheerBow: 1.6, sheerStern: 0.85,
    bulwark: 0.9, foc: [0.87, 1.7], poop: [0.13, 1.7], nx: 24,
  });
  g.box(8, 2.2, B * 0.5, 0.0, D + 1.1, 0, 0xc8c0b0);
  g.spar([L * 0.46, hq.yDeck(L * 0.46) + 1.5, 0], [L * 0.62, hq.yDeck(L * 0.46) + 6, 0], 0.36, MAST, 5); // bowsprit
  const masts = [0.3, 0.08, -0.14, -0.33];
  masts.forEach((mx, i) => {
    const h = i === 3 ? 30 : 44 - i * 1.5, x = mx * L, y0 = hq.yDeck(x);
    g.cyl(0.35, 0.6, h, x, y0 + h / 2, 0, MAST, 6);
    for (const s of [-1, 1]) {
      g.spar([x, y0 + h * 0.7, 0], [x - 2.5, y0 + 0.4, s * B * 0.42], 0.045, RIG, 3);
    }
    if (i < 3) {
      for (let k = 0; k < 5; k++) {
        const y = y0 + 10 + k * 6.4, w = B * (1.35 - k * 0.18);
        g.cyl(0.25, 0.25, w, x, y, 0, 0x3a3020, 5, Math.PI / 2);
        g.cyl(0.6, 0.6, w * 0.92, x + 0.3, y + 0.55, 0, 0xd8ccb0, 6, Math.PI / 2);
      }
    } else {
      g.spar([x, y0 + 4, 0], [x - 14, y0 + 5.5, 0], 0.25, 0x3a3020);
      g.spar([x, y0 + 18, 0], [x - 12, y0 + 15, 0], 0.22, 0x3a3020);
    }
  });
  g.spar([0.3 * L, D + 42, 0], [L * 0.6, D + 7.2, 0], 0.04, RIG, 3); // jibstay
  ensign(g, -L * 0.48, hq.yDeck(-L * 0.48) + 1.7, 0, 2.5);
  return g.build();
}

export function makeSchooner(L = 40, B = 8.5) {
  const g = new GB(), D = 2.8, T = 3.4;
  const hq = loftHull(g, {
    L, B, T, D, side: 0x2a3a4a, deck: DECK, under: 0x4a5a40, boot: BOOT, stripe: 0xc8c0a8, stripeH: 0.4,
    bowStart: 0.15, sternStart: -0.35, sheerBow: 0.95, sheerStern: 0.45, bulwark: 0.65, nx: 18,
  });
  g.spar([L * 0.47, hq.yDeck(L * 0.47) + 0.8, 0], [L * 0.7, hq.yDeck(L * 0.47) + 3, 0], 0.24, MAST, 5);
  [0.22, -0.02, -0.25].forEach((mx, i) => {
    const h = 24 - i, x = mx * L, y0 = hq.yDeck(x);
    g.cyl(0.22, 0.35, h, x, y0 + h / 2, 0, MAST, 6);
    g.spar([x, y0 + 2.5, 0], [x - L * 0.21, y0 + 3.2, 0], 0.18, MAST);
    g.cyl(0.45, 0.45, L * 0.2, x - L * 0.1, y0 + 3.3, 0, 0xd8ccb0, 6, 0, Math.PI / 2);
    for (const s of [-1, 1]) g.spar([x, y0 + h * 0.75, 0], [x - 1.2, y0 + 0.3, s * B * 0.42], 0.035, RIG, 3);
  });
  g.spar([0.22 * L, D + 22, 0], [L * 0.68, D + 3.8, 0], 0.035, RIG, 3);
  g.box(4, 1.6, 3.5, -L * 0.36, hq.yDeck(-L * 0.36) + 0.8, 0, 0x6a5040);
  ensign(g, -L * 0.48, hq.yDeck(-L * 0.48) + 0.3, 0, 2.0);
  return g.build();
}

const SAIL = 0x9a3e22, SAIL2 = 0x8a3a20;
export function makeSailingBarge(set = false, L = 26, B = 6.2) {
  const g = new GB(), D = 1.4, T = 1.8;
  const hq = loftHull(g, {
    L, B, T, D, side: 0x2a2620, deck: 0x5a4a38, under: 0x2a2620, boot: 0x1c1a16, stripe: 0xa8905e, stripeH: 0.32,
    isBarge: true, bargeRake: 0.08, sheerBow: 0.45, sheerStern: 0.28, bulwark: 0.35, nx: 14,
  });
  g.box(L * 0.52, 0.55, B * 0.54, 0.06 * L, D + 0.28, 0, 0x3a3226); // hatch tarpaulin
  g.box(L * 0.5, 0.12, B * 0.5, 0.06 * L, D + 0.6, 0, 0x4c4032);
  for (const s of [-1, 1]) g.add(new THREE.CylinderGeometry(2.2, 2.2, 0.2, 10), 0x2a2620, [0.12 * L, -0.3, s * (B / 2 + 0.12)], [Math.PI / 2, 0, 0], [0.6, 1, 1]); // leeboards
  const mx = 0.14 * L, mh = 21, my = hq.yDeck(mx);
  g.cyl(0.2, 0.28, mh, mx, my + mh / 2, 0, MAST, 6);
  g.cyl(0.1, 0.13, 8, -0.45 * L, hq.yDeck(-0.45 * L) + 4, 0, MAST, 5);
  // Shrouds & forestay
  for (const s of [-1, 1]) g.spar([mx, my + 14.5, 0], [mx - 1.2, my + 0.2, s * B * 0.44], 0.03, RIG, 3);
  g.spar([mx, my + 16, 0], [L * 0.48, hq.yDeck(L * 0.48) + 0.4, 0], 0.035, RIG, 3);
  if (set) {
    g.spar([mx, my + 1.5, 0], [mx - 15, my + 18, 0], 0.15, MAST);
    g.spar([mx - 15, my + 18, 0], [mx - 11, my + 2.2, 0], 0.028, RIG, 3); // vang
    g.tri([[mx, my + 2, 0], [mx, my + 16, 0], [mx - 15, my + 17.6, 0], [mx - 11, my + 2.2, 0]], SAIL);
    g.tri([[mx, my + 16.4, 0], [mx, my + 21, 0], [mx - 7, my + 17.3, 0]], SAIL2);
    g.tri([[mx + 0.2, my + 1.8, 0], [mx + 0.2, my + 14, 0], [L * 0.47, hq.yDeck(L * 0.47) + 0.8, 0]], SAIL);
    g.tri([[-0.45 * L, hq.yDeck(-0.45 * L) + 1, 0], [-0.45 * L, hq.yDeck(-0.45 * L) + 7.5, 0], [-0.5 * L - 3, hq.yDeck(-0.45 * L) + 1.2, 0]], SAIL);
  } else {
    g.spar([mx, my + 1.5, 0], [mx - 15, my + 18, 0], 0.15, MAST);
    g.add(new THREE.CylinderGeometry(0.55, 0.4, 14, 6), SAIL, [mx - 0.5, my + 9, 0], [0, 0, 0.02]);
  }
  g.box(2.5, 1.1, 2.4, -0.38 * L, hq.yDeck(-0.38 * L) + 0.55, 0, 0x5a4030);
  ensign(g, -L * 0.48, hq.yDeck(-L * 0.48) + 0.2, 0, 1.7);
  return g.build();
}

export function makeSailingBargeRigged(mat, L = 25.5, B = 6) {
  const group = new THREE.Group();
  const g = new GB(), D = 1.4, T = 1.8;
  const hq = loftHull(g, {
    L, B, T, D, side: 0x2a2620, deck: 0x5a4a38, under: 0x2a2620, boot: 0x1c1a16, stripe: 0xa8905e, stripeH: 0.32,
    isBarge: true, bargeRake: 0.08, sheerBow: 0.45, sheerStern: 0.28, bulwark: 0.35, nx: 14,
  });
  g.box(L * 0.52, 0.55, B * 0.54, 0.06 * L, D + 0.28, 0, 0x3a3226); // hatch tarpaulin
  g.box(L * 0.5, 0.12, B * 0.5, 0.06 * L, D + 0.6, 0, 0x4c4032);
  for (const s of [-1, 1]) g.add(new THREE.CylinderGeometry(2.2, 2.2, 0.2, 10), 0x2a2620, [0.12 * L, -0.3, s * (B / 2 + 0.12)], [Math.PI / 2, 0, 0], [0.6, 1, 1]); // leeboards
  const mx = 0.14 * L, mh = 21, my = hq.yDeck(mx);
  // Tabernacle cheeks & aft mast crutch on deck
  for (const s of [-1, 1]) g.box(0.55, 1.15, 0.14, mx, my + 0.58, s * 0.36, 0x3a2e22);
  g.box(0.25, 1.6, 1.1, -0.34 * L, hq.yDeck(-0.34 * L) + 1.25, 0, 0x3a2e22);
  g.box(2.5, 1.1, 2.4, -0.38 * L, hq.yDeck(-0.38 * L) + 0.55, 0, 0x5a4030);
  ensign(g, -L * 0.48, hq.yDeck(-L * 0.48) + 0.2, 0, 1.7);
  const hull = new THREE.Mesh(g.build(), mat);
  hull.castShadow = true; hull.receiveShadow = true;
  group.add(hull);

  // Pivoted mainmast rig at tabernacle
  const mainRig = new THREE.Group();
  mainRig.position.set(mx, my + 0.5, 0);
  group.add(mainRig);

  const mg = new GB();
  mg.cyl(0.2, 0.28, mh, 0, mh / 2, 0, MAST, 6);
  for (const s of [-1, 1]) mg.spar([0, 14.5, 0], [-1.0, 0.2, s * B * 0.4], 0.03, RIG, 3);
  const mastMesh = new THREE.Mesh(mg.build(), mat);
  mastMesh.castShadow = true;
  mainRig.add(mastMesh);

  const bowDx = L * 0.47 - mx, bowDy = hq.yDeck(L * 0.47) + 0.8 - (my + 0.5);
  const sgSet = new GB();
  sgSet.spar([0, 1.5, 0], [-15, 18, 0], 0.15, MAST);
  sgSet.spar([-15, 18, 0], [-11, 2.2, 0], 0.028, RIG, 3);
  sgSet.spar([0, 16, 0], [bowDx, bowDy, 0], 0.035, RIG, 3);
  sgSet.tri([[0, 2, 0], [0, 16, 0], [-15, 17.6, 0], [-11, 2.2, 0]], SAIL);
  sgSet.tri([[0, 16.4, 0], [0, 21, 0], [-7, 17.3, 0]], SAIL2);
  sgSet.tri([[0.2, 1.8, 0], [0.2, 14, 0], [bowDx, bowDy, 0]], SAIL);
  const sailsSet = new THREE.Mesh(sgSet.build(), mat);
  sailsSet.castShadow = true;
  mainRig.add(sailsSet);

  const sgBrail = new GB();
  sgBrail.spar([0, 1.2, 0], [-0.9, 17.4, 0], 0.15, MAST);
  sgBrail.add(new THREE.CylinderGeometry(0.48, 0.36, 14, 6), SAIL, [-0.45, 8.8, 0], [0, 0, 0.04]);
  const sailsBrailed = new THREE.Mesh(sgBrail.build(), mat);
  sailsBrailed.castShadow = true;
  sailsBrailed.visible = false;
  mainRig.add(sailsBrailed);

  // Pivoted mizzen rig at stern
  const mizRig = new THREE.Group();
  const mzx = -0.45 * L, mzy = hq.yDeck(mzx);
  mizRig.position.set(mzx, mzy + 0.3, 0);
  group.add(mizRig);

  const mzg = new GB();
  mzg.cyl(0.1, 0.13, 8, 0, 4, 0, MAST, 5);
  const mizMast = new THREE.Mesh(mzg.build(), mat);
  mizMast.castShadow = true;
  mizRig.add(mizMast);

  const mzsSet = new GB();
  mzsSet.tri([[0, 0.8, 0], [0, 7.3, 0], [-0.05 * L - 3, 1.0, 0]], SAIL);
  const mizzenSet = new THREE.Mesh(mzsSet.build(), mat);
  mizzenSet.castShadow = true;
  mizRig.add(mizzenSet);

  const mzsBrail = new GB();
  mzsBrail.add(new THREE.CylinderGeometry(0.22, 0.18, 6.2, 5), SAIL, [-0.15, 3.8, 0]);
  const mizzenBrailed = new THREE.Mesh(mzsBrail.build(), mat);
  mizzenBrailed.visible = false;
  mizRig.add(mizzenBrailed);

  return { group, mainRig, mizRig, sailsSet, sailsBrailed, mizzenSet, mizzenBrailed };
}

export function setBargeMastLower(rig, frac) {
  const f = clamp(frac, 0, 1);
  const brailed = f >= 0.22;
  rig.sailsSet.visible = !brailed;
  rig.sailsBrailed.visible = brailed;
  rig.mizzenSet.visible = !brailed;
  rig.mizzenBrailed.visible = brailed;
  const tilt = sstep(0.18, 1.0, f);
  rig.mainRig.rotation.z = 1.44 * tilt;
  rig.mizRig.rotation.z = -1.35 * tilt;
}

export function makeLighter(covered = false, L = 25, B = 6.5) {
  const g = new GB(), D = 1.3, T = 1.8;
  loftHull(g, {
    L, B, T, D, side: 0x1e1c1a, deck: 0x3a342c, under: 0x1e1c1a, boot: 0x171513,
    isBarge: true, bargeRake: 0.1, sheerBow: 0.25, sheerStern: 0.2, bulwark: 0.35, nx: 12,
  });
  if (covered) g.box(L * 0.78, 1.2, B * 0.76, 0, D + 0.6, 0, 0x4a5040);
  else { g.box(L * 0.78, 0.14, B * 0.76, 0, D + 0.05, 0, 0x14110e); if (Math.random() < 0.5) g.box(L * 0.5, 0.9, B * 0.58, -1, D + 0.4, 0, 0x8a6a48); }
  // Fore & aft towing bitts
  for (const sx of [-0.455, 0.455]) {
    const bx = sx * L;
    g.cyl(0.14, 0.16, 0.75, bx, D + 0.38, 0, 0x262422, 6);
    g.box(0.22, 0.14, 0.9, bx, D + 0.62, 0, 0x262422);
  }
  return g.build();
}

const TOWLINE_MAT = new THREE.MeshStandardMaterial({ color: 0x5c4a34, roughness: 0.92 });
export function makeTowlineMesh(seg = 8) {
  const rings = seg + 1;
  const pos = new Float32Array(rings * 4 * 3);
  const idx = [];
  for (let i = 0; i < seg; i++) {
    const a = i * 4, b = (i + 1) * 4;
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) & 3;
      idx.push(a + k, b + k, b + k2, a + k, b + k2, a + k2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(rings * 4 * 3), 3));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, TOWLINE_MAT);
  mesh.frustumCulled = false;
  mesh.userData.seg = seg;
  return mesh;
}

export function updateTowlineMesh(mesh, ax, ay, az, bx, by, bz, ropeLen, waterY) {
  const seg = mesh.userData.seg || 8;
  const attr = mesh.geometry.attributes.position;
  const arr = attr.array;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const dist = Math.hypot(dx, dy, dz);
  const hd = Math.hypot(dx, dz) || 1;
  const rx = (-dz / hd) * 0.085, rz = (dx / hd) * 0.085;
  const sag = Math.min(1.5, 0.16 + 0.42 * Math.sqrt(Math.max(0, ropeLen * ropeLen - dist * dist)));
  const minY = (waterY ?? 0) + 0.08;
  for (let i = 0; i <= seg; i++) {
    const f = i / seg;
    const cx = ax + dx * f;
    const cz = az + dz * f;
    const cy = Math.max(minY, ay + dy * f - 4 * f * (1 - f) * sag);
    const o = i * 12;
    // 4-sided diamond cross-section
    arr[o] = cx; arr[o + 1] = cy + 0.085; arr[o + 2] = cz;
    arr[o + 3] = cx + rx; arr[o + 4] = cy; arr[o + 5] = cz + rz;
    arr[o + 6] = cx; arr[o + 7] = cy - 0.085; arr[o + 8] = cz;
    arr[o + 9] = cx - rx; arr[o + 10] = cy; arr[o + 11] = cz - rz;
  }
  attr.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
}

export function makeTug(L = 30, B = 7.5, F = FUNNELS[2]) {
  const g = new GB(), D = 2.4, T = 3.4;
  const hq = loftHull(g, {
    L, B, T, D, side: HULLBLACK, deck: DECK, under: RED, boot: BOOT, stripe: 0x5a4030, stripeH: 0.38,
    bowStart: 0.12, sternStart: -0.32, sheerBow: 1.05, sheerStern: 0.38, bulwark: 0.65, foc: [0.82, 0.8], nx: 20,
  });
  // Engine casing & raised wheelhouse
  g.box(L * 0.42, 2.0, B * 0.6, 0.02 * L, D + 1.0, 0, 0xb89a6a);
  g.box(L * 0.16, 2.1, B * 0.54, 0.17 * L, D + 3.0, 0, 0xd8cfbd);
  g.box(L * 0.17, 0.25, B * 0.6, 0.17 * L, D + 4.1, 0, 0x4a3a2a);
  bridgeWindows(g, 0.17 * L, D + 3.0, L * 0.16, 2.1, B * 0.54, 0.7);
  deckRailsRect(g, 0.02 * L, D + 2.0, L * 0.42, B * 0.6, 0.68, true);
  // Funnel + mast + stays
  funnel(g, -0.06 * L, D + 2, 6.2, 0.95, 1.15, F, 0.08);
  g.cyl(0.14, 0.18, 9, 0.26 * L, D + 4.5, 0, MAST, 5);
  for (const s of [-1, 1]) g.spar([0.26 * L, D + 7.5, 0], [0.22 * L, D + 2.1, s * B * 0.3], 0.03, RIG, 3);
  g.spar([0.26 * L, D + 8.5, 0], [L * 0.46, hq.yDeck(L * 0.46) + 0.85, 0], 0.03, RIG, 3);
  // Towing hook, towing rails aft, heavy timber/rope fendering, anchors, Red Ensign
  g.box(0.6, 0.6, 0.6, -0.33 * L, hq.yDeck(-0.33 * L) + 0.8, 0, 0x2a2a2a);
  g.box(0.25, 0.2, B * 0.64, -0.32 * L, hq.yDeck(-0.32 * L) + 1.05, 0, DARK); // towing beam
  for (const s of [-1, 1]) g.box(L * 0.76, 0.45, 0.35, 0, D - 0.15, s * (B / 2 + 0.05), 0x3a2a1e);
  anchorsAndHawse(g, L, B, hq.yDeck(0.43 * L) + 0.8, 0.42);
  ensign(g, -L * 0.47, hq.yDeck(-L * 0.47), 0, 1.9);
  return g.build();
}

const VEHICLE_GEOS = {};
export function makePeriodVehicle(kind = 'lorry', variant = 0) {
  const key = `${kind}|${variant}`;
  if (VEHICLE_GEOS[key]) return VEHICLE_GEOS[key];
  const g = new GB();
  const WHEEL = 0x1e1d1b, SPOKE = 0x5c422c, TYRE = 0x222224;
  const wheel = (x, y, z, r, w = 0.24) => {
    g.cyl(r, r, w, x, y + r, z, TYRE, 10, Math.PI / 2);
    g.cyl(r * 0.55, r * 0.55, w + 0.03, x, y + r, z, SPOKE, 8, Math.PI / 2);
  };
  if (kind === 'cart') {
    const bedCol = variant % 2 ? 0x6e5438 : 0x5c4a36;
    const loadCol = variant % 2 ? 0x8c7048 : 0x4e4234;
    // 1930s flatbed dray / coster cart (~4.2 x 1.8 x 1.8 m)
    g.box(2.7, 0.22, 1.65, -0.35, 0.72, 0, bedCol);
    g.box(2.7, 0.42, 0.10, -0.35, 1.02, 0.78, bedCol);
    g.box(2.7, 0.42, 0.10, -0.35, 1.02, -0.78, bedCol);
    g.box(0.10, 0.42, 1.65, -1.65, 1.02, 0, bedCol);
    // cargo: wooden crates & barrels
    g.box(1.0, 0.65, 1.15, -0.85, 1.15, 0, loadCol);
    g.cyl(0.32, 0.30, 0.82, 0.25, 1.24, -0.34, 0x765032, 8);
    g.cyl(0.32, 0.30, 0.82, 0.25, 1.24, 0.34, 0x6c482c, 8);
    // shafts forward
    for (const s of [-1, 1]) {
      g.spar([0.95, 0.72, s * 0.48], [2.25, 0.82, s * 0.44], 0.05, bedCol, 4);
      wheel(-0.95, 0, s * 0.86, 0.54, 0.16);
      wheel(0.55, 0, s * 0.86, 0.44, 0.16);
    }
  } else if (kind === 'van') {
    const bodyCol = [0x3c2224, 0x24364a, 0x2b3d2c][variant % 3];
    // 1930s delivery van / saloon (~4.5 x 1.8 x 2.05 m)
    g.box(2.6, 1.32, 1.72, -0.65, 1.18, 0, bodyCol);
    g.box(2.65, 0.12, 1.78, -0.65, 1.88, 0, 0x2a2a28);
    g.box(1.05, 1.12, 1.56, 0.95, 1.08, 0, bodyCol);
    g.box(0.92, 0.68, 1.18, 1.78, 0.86, 0, bodyCol);
    g.box(0.08, 0.42, 1.42, 1.48, 1.32, 0, WIN);
    g.box(0.10, 0.56, 0.88, 2.25, 0.84, 0, 0x8e9296); // radiator grille
    for (const s of [-1, 1]) {
      wheel(-1.25, 0, s * 0.82, 0.38, 0.22);
      wheel(1.42, 0, s * 0.82, 0.38, 0.22);
    }
  } else {
    const cabCol = [0x2e4234, 0x3a4654, 0x5c3828][variant % 3];
    const tiltCol = variant % 2 ? 0x8d826c : 0x6f6552;
    // 1930s bonneted drop-side Bedford/Morris lorry (~5.8 x 2.1 x 2.45 m)
    g.box(3.35, 0.28, 2.05, -0.85, 0.82, 0, 0x564636);
    if (variant % 2 === 0) {
      // canvas hoop tilt over cargo bed
      g.box(3.25, 1.38, 1.98, -0.85, 1.64, 0, tiltCol);
      g.cyl(0.99, 0.99, 3.25, -0.85, 2.10, 0, tiltCol, 8, 0, Math.PI / 2, 0.42);
    } else {
      // open drop-sides with stacked crates
      for (const s of [-1, 1]) g.box(3.3, 0.58, 0.12, -0.85, 1.24, s * 0.96, 0x66523c);
      g.box(0.12, 0.58, 2.04, -2.48, 1.24, 0, 0x66523c);
      g.box(1.3, 0.95, 1.45, -1.45, 1.42, -0.1, 0x9b7e54);
      g.box(1.2, 0.78, 1.35, -0.1, 1.34, 0.12, 0x7a5c3c);
    }
    // cab + bonnet
    g.box(1.12, 1.38, 1.82, 1.38, 1.44, 0, cabCol);
    g.box(1.05, 0.86, 1.28, 2.28, 1.12, 0, cabCol);
    g.box(0.08, 0.48, 1.62, 1.94, 1.72, 0, WIN);
    g.box(0.12, 0.68, 0.96, 2.82, 1.08, 0, 0x8e9296); // radiator
    for (const s of [-1, 1]) {
      g.box(0.75, 0.25, 0.35, 2.25, 0.86, s * 0.85, DARK); // mudguards
      wheel(-1.55, 0, s * 0.94, 0.46, 0.28);
      wheel(2.15, 0, s * 0.92, 0.44, 0.24);
    }
  }
  const built = g.build();
  VEHICLE_GEOS[key] = built;
  return built;
}

function buildFerryHullAndDeck(g, L = 50, B = 11) {
  const D = 2.2, T = 1.8;
  const hq = loftHull(g, {
    L, B, T, D, side: HULLBLACK, deck: 0x5a5248, under: RED, boot: BOOT, stripe: 0xe8e4d8, stripeH: 0.34,
    isBarge: true, bargeRake: 0.14, sheerBow: 0.2, sheerStern: 0.2, bulwark: 0, nx: 14,
  });
  // Fore & aft bulwarks leaving open side loading bays at |x| in [7.8, 13.8]
  for (const s of [-1, 1]) {
    for (const [x0, x1] of [[-24.2, -13.8], [13.8, 24.2]]) {
      const n = 4;
      for (let i = 0; i < n; i++) {
        const xa = x0 + (x1 - x0) * (i / n), xb = x0 + (x1 - x0) * ((i + 1) / n), xm = (xa + xb) * 0.5;
        const za = hq.hbDeck(xa), zb = hq.hbDeck(xb), zm = (za + zb) * 0.5;
        const ya = hq.yDeck(xa), yb = hq.yDeck(xb), ym = (ya + yb) * 0.5;
        const len = Math.hypot(xb - xa, zb - za), ry = -Math.atan2(s * (zb - za), xb - xa);
        g.box(len, 0.55, 0.22, xm, ym + 0.28, s * (zm - 0.11), 0xe8e4d8, ry);
        g.box(len, 0.08, 0.28, xm, ym + 0.58, s * (zm - 0.11), 0x5a4632, ry);
      }
    }
  }
  // Keep central vehicle deck clear; bulwarks only fore/aft outside side loading bays (|x| in [7.2, 14.5] open)
  const spL = 22.5, spW = 2.35;
  for (const s of [-1, 1]) {
    // Wide overhanging sponson wing & heavy timber rubbing strake
    g.box(spL, 0.42, spW, 0, D - 0.16, s * (B / 2 + spW * 0.5 - 0.15), HULLBLACK);
    g.box(spL + 0.4, 0.32, 0.32, 0, D - 0.05, s * (B / 2 + spW - 0.08), 0x3a2a1e);
    g.box(spL - 0.6, 0.12, spW - 0.2, 0, D + 0.08, s * (B / 2 + spW * 0.5 - 0.15), 0x685c4e);
    // Diagonal steel sponson struts under overhang
    for (const sx of [-9.5, -5.8, 5.8, 9.5]) {
      g.spar([sx, 0.45, s * (B / 2 - 0.2)], [sx, D - 0.25, s * (B / 2 + spW - 0.25)], 0.11, DARK, 4);
    }
    // Arched semi-circular paddle box (open fan lower half so turning paddle floats are clearly visible)
    const pz = s * (B / 2 + 1.15);
    const pr = 3.05, pw = 2.15;
    // Fore & aft end bulkheads of paddle box (tucked cleanly under arch shoulders)
    for (const ex of [-1, 1]) {
      g.box(0.28, 1.45, pw, ex * (pr - 0.12), D + 0.65, pz, 0xe4dcc8);
    }
    // Arch segments forming the semi-circular paddle box roof & louvered outer fascia
    const nSeg = 9;
    for (let i = 0; i < nSeg; i++) {
      const a0 = (i / nSeg) * Math.PI, a1 = ((i + 1) / nSeg) * Math.PI;
      const am = (a0 + a1) * 0.5;
      const segLen = 2 * pr * Math.sin(Math.PI / (2 * nSeg)) + 0.12;
      const ax = Math.cos(am) * pr, ay = 1.05 + Math.sin(am) * pr;
      if (ay < D - 0.2) continue;
      g.box(segLen, 0.22, pw, ax, ay, pz, 0xe4dcc8, 0, 0, am - Math.PI / 2);
      // Outer decorative crescent fascia & dark louvered ventilation panel
      const oz = s * (B / 2 + 2.15);
      if (i >= 1 && i <= nSeg - 2) {
        g.box(segLen * 0.9, 0.65, 0.12, Math.cos(am) * (pr * 0.82), 1.05 + Math.sin(am) * (pr * 0.82), oz, 0x2c2824, 0, 0, am - Math.PI / 2);
      }
      g.box(segLen, 0.36, 0.14, Math.cos(am) * (pr - 0.08), 1.05 + Math.sin(am) * (pr - 0.08), oz + s * 0.04, 0xd8d0be, 0, 0, am - Math.PI / 2);
    }
    // Nameboard flush against paddle box crown
    g.box(3.8, 0.38, 0.14, 0, 1.05 + pr * 0.94, s * (B / 2 + 2.22), 0x1c2836);
    // Side machinery casings beneath promenade deck (leaving central vehicle lanes z in [-3.4, 3.4] clear!)
    g.box(12.5, 3.4, 1.45, 0, D + 1.7, s * (B / 2 - 0.9), 0xd4ccb8);
    for (const sx of [-11.5, -8.0, 8.0, 11.5]) {
      g.cyl(0.11, 0.13, 3.45, sx, D + 1.72, s * (B / 2 - 0.55), DARK, 6);
    }
  }
  // Vehicle deck lane divider stripes
  g.box(L * 0.76, 0.04, 0.14, 0, D + 0.04, 0, 0xd8cfb8);
  for (const s of [-1, 1]) g.box(L * 0.72, 0.04, 0.10, 0, D + 0.04, s * 3.55, 0xb8ae98);

  // Elevated midships promenade / passenger deck spanning above the vehicle deck (clear headroom 3.4m)
  const promL = L * 0.54, promW = B + 1.2, promY = D + 3.4;
  g.box(promL, 0.28, promW, 0, promY, 0, 0x7c6a54);
  g.box(promL + 0.3, 0.18, promW + 0.3, 0, promY - 0.18, 0, WHITE);
  deckRailsRect(g, 0, promY + 0.14, promL, promW - 0.15, 0.9);
  // Passenger deckhouses/shelters flanking the funnel/casing sides
  for (const s of [-1, 1]) {
    g.box(9.5, 1.75, 1.9, 0, promY + 1.0, s * (B / 2 - 1.1), 0xe0d8c6);
    g.box(9.8, 0.18, 2.1, 0, promY + 1.92, s * (B / 2 - 1.1), 0x4c443a);
    for (let k = -3; k <= 3; k++) g.box(0.75, 0.65, 0.08, k * 1.2, promY + 1.15, s * (B / 2 - 0.13), WIN);
  }
  // Lifeboats on davits on promenade wings
  lifeboats(g, -promL * 0.36, -promL * 0.14, promY + 0.14, B + 0.8, 4.8);
  // Athwartships navigating bridge high over promenade
  const brY = D + 5.75, brW = B + 3.4, brL = 3.2;
  g.box(brL, 0.24, brW, 1.2, brY - 0.95, 0, WHITE);
  g.box(brL * 0.85, 1.05, brW * 0.96, 1.2, brY - 0.32, 0, 0xd8d0be); // bridge dodgers
  g.box(2.6, 1.9, 3.8, 1.2, brY + 0.1, 0, 0xe4dcc8); // central wheelhouse
  g.box(2.8, 0.22, 4.1, 1.2, brY + 1.15, 0, 0x4a3c2c);
  bridgeWindows(g, 1.2, brY + 0.1, 2.6, 1.9, 3.8, 0.6);
  // Bridge wing stanchions & telegraphs
  for (const s of [-1, 1]) {
    g.spar([1.2, promY + 0.14, s * (B / 2 - 0.2)], [1.2, brY - 0.95, s * (B / 2 + 1.2)], 0.09, DARK, 4);
    g.cyl(0.14, 0.16, 0.9, 1.5, brY - 0.4, s * (brW * 0.43), 0x9c7c38, 6);
  }
  // Twin tall raked LCC funnels side by side (buff body, black top)
  const lccFunnel = { body: 0xd4a44e, top: 0x151515, band: null };
  const fx = -2.6, fy0 = promY + 0.14, fh = 7.6, fRake = 0.08;
  const fz = B / 2 - 1.15;
  funnel(g, fx, fy0, fh, 0.72, 0.82, lccFunnel, fRake, -fz);
  funnel(g, fx, fy0, fh, 0.72, 0.82, lccFunnel, fRake, fz);
  // Light signal mast forward of bridge
  g.cyl(0.11, 0.15, 6.2, 4.2, brY + 1.0, 0, MAST, 5);
  g.box(0.08, 0.08, 2.2, 4.2, brY + 3.2, 0, MAST);
  // Red Ensign aft
  ensign(g, -L * 0.46, D + 0.2, 0, 2.0);
  return {
    D,
    funnels: [
      { x: fx - Math.sin(fRake) * fh, y: fy0 + Math.cos(fRake) * fh, z: -fz },
      { x: fx - Math.sin(fRake) * fh, y: fy0 + Math.cos(fRake) * fh, z: fz },
    ],
  };
}

function makePaddleWheelGeo(r = 2.55, width = 1.65, nFloats = 10) {
  const wg = new GB();
  wg.cyl(0.36, 0.36, width + 0.25, 0, 0, 0, DARK, 8, Math.PI / 2);
  // Twin concentric iron rims on outer and inner faces
  for (const s of [-1, 1]) {
    const z = s * (width * 0.44);
    for (const rr of [r * 0.56, r * 0.92]) {
      for (let i = 0; i < nFloats; i++) {
        const a0 = (i / nFloats) * Math.PI * 2, a1 = ((i + 1) / nFloats) * Math.PI * 2;
        wg.spar([Math.cos(a0) * rr, Math.sin(a0) * rr, z], [Math.cos(a1) * rr, Math.sin(a1) * rr, z], 0.055, 0x262628, 4);
      }
    }
  }
  // Radial spokes + wide crimson/ochre wooden paddle floats
  for (let i = 0; i < nFloats; i++) {
    const a = (i / nFloats) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    for (const s of [-1, 1]) {
      wg.spar([0, 0, s * width * 0.44], [ca * r * 0.96, sa * r * 0.96, s * width * 0.44], 0.055, 0x262628, 4);
    }
    wg.box(0.14, 0.58, width, ca * (r * 0.84), sa * (r * 0.84), 0, 0xb83a24, 0, 0, a - Math.PI / 2);
  }
  return wg.build();
}

export function makeFerry(L = 50, B = 11) { // Woolwich paddle ferry (merged fallback)
  const g = new GB();
  buildFerryHullAndDeck(g, L, B);
  return g.build();
}

export function makeFerryRigged(mat, L = 50, B = 11) {
  const group = new THREE.Group();
  const g = new GB();
  const info = buildFerryHullAndDeck(g, L, B);
  const hull = new THREE.Mesh(g.build(), mat);
  hull.castShadow = true;
  hull.receiveShadow = true;
  group.add(hull);

  // Two animated side paddle wheels
  const wheelGeo = makePaddleWheelGeo(2.55, 1.65, 10);
  const wheels = [];
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(wheelGeo, mat);
    w.position.set(0, 1.05, s * (B / 2 + 1.05));
    w.castShadow = true;
    group.add(w);
    wheels.push(w);
  }

  // Hinged side gangway gates at the forward & aft loading bays
  const makeGateGroup = sideSign => {
    const gg = new THREE.Group();
    const panels = [];
    for (const bx of [10.8, -10.8]) {
      const pg = new GB();
      pg.box(5.6, 0.65, 0.14, 2.8, 0.32, 0, 0x3a3228);
      pg.box(5.6, 0.10, 0.18, 2.8, 0.68, 0, WHITE);
      const pm = new THREE.Mesh(pg.build(), mat);
      pm.position.set(bx - 2.8, info.D + 0.05, sideSign * (B / 2 - 0.18));
      pm.castShadow = true;
      gg.add(pm);
      panels.push(pm);
    }
    group.add(gg);
    return { group: gg, panels, sideSign };
  };
  const gates = { port: makeGateGroup(-1), stbd: makeGateGroup(1) };

  // Six period vehicles (lorries, carts, delivery vans) in two deck lanes
  const kinds = ['lorry', 'cart', 'van', 'lorry', 'van', 'cart'];
  const vehicles = [];
  const laneX = [12.5, 0, -12.5];
  for (let i = 0; i < 6; i++) {
    const lane = i < 3 ? -1 : 1;
    const slot = i % 3;
    const kind = kinds[i];
    const m = new THREE.Mesh(makePeriodVehicle(kind, i), mat);
    m.castShadow = true;
    m.receiveShadow = true;
    const x = laneX[slot];
    const z = lane * 1.95;
    m.position.set(x, info.D + 0.08, z);
    group.add(m);
    vehicles.push({ mesh: m, kind, lane, slot, homeX: x, homeZ: z, deckY: info.D + 0.08 });
  }

  return { group, wheels, funnels: info.funnels, vehicles, gates, D: info.D };
}

export function makeMTB(L = 20.7, B = 4.6) {
  const g = new GB();
  const NAVGREY = 0x7a848c, NAVDARK = 0x4b5358, COAMING = 0x68727a, ANTIFOUL = 0x5a2520, BOOTTOP = 0x1e2226;
  const pos = [], nrm = [], col = [];
  const cTmp = new THREE.Color();
  const flatTri = (a, b, c, hex) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-7) return;
    nx /= len; ny /= len; nz /= len;
    cTmp.setHex(hex);
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    nrm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    col.push(cTmp.r, cTmp.g, cTmp.b, cTmp.r, cTmp.g, cTmp.b, cTmp.r, cTmp.g, cTmp.b);
  };
  const flatQuad = (a, b, c, d, hex) => { flatTri(a, b, c, hex); flatTri(a, c, d, hex); };
  const mirP = p => [p[0], p[1], -p[2]];
  const lerp3 = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];

  const yKeelAt = t => {
    if (t < 0.45) { const u = (0.45 - t) / 0.45; return -0.92 + 0.24 * u * u; }
    const u = (t - 0.45) / 0.55;
    return -0.92 + 1.17 * Math.pow(u, 1.9);
  };
  const yChineAt = t => -0.08 + 0.22 * Math.sin(Math.min(1, t / 0.65) * Math.PI * 0.5) + 0.78 * Math.pow(Math.max(0, (t - 0.35) / 0.65), 1.6);
  const yDeckAt = t => 1.22 + 0.10 * clamp(t / 0.45, 0, 1) + 0.63 * Math.pow(Math.max(0, (t - 0.4) / 0.6), 1.5);
  const bDeckAt = t => {
    if (t <= 0.45) { const u = 1 - t / 0.45; return (B / 2) * (1 - 0.22 * u * u); }
    const u = (t - 0.45) / 0.55;
    return Math.max(0.025, (B / 2) * (1 - Math.pow(u, 1.55)));
  };
  const bChineAt = t => Math.max(0.02, bDeckAt(t) * (0.74 + 0.20 * (1 - t)));
  const xAt = (t, level) => -L / 2 + t * L + (t > 0.72 ? Math.pow((t - 0.72) / 0.28, 1.5) * (level === 'deck' ? 0.48 : level === 'chine' ? 0.22 : 0) : 0);

  const nx = 20, yLo = -0.15, yHi = 0.08;
  const stns = [];
  for (let i = 0; i <= nx; i++) {
    const t = i / nx;
    const pk = [xAt(t, 'keel'), yKeelAt(t), 0];
    const pc = [xAt(t, 'chine'), yChineAt(t), bChineAt(t)];
    const pd = [xAt(t, 'deck'), yDeckAt(t), bDeckAt(t)];
    const fLo = clamp((yLo - pk[1]) / Math.max(1e-4, pc[1] - pk[1]), 0, 1);
    const fHi = clamp((yHi - pk[1]) / Math.max(1e-4, pc[1] - pk[1]), 0, 1);
    const gHi = clamp((yHi - pc[1]) / Math.max(1e-4, pd[1] - pc[1]), 0, 1);
    const cam = 0.12 * Math.sin(clamp(pd[2] / (B / 2), 0, 1) * Math.PI * 0.5);
    stns.push({
      bot: [pk, lerp3(pk, pc, fLo), lerp3(pk, pc, fHi), pc],
      side: [pc, lerp3(pc, pd, gHi), pd],
      pd, cam,
    });
  }

  const botCols = [ANTIFOUL, BOOTTOP, NAVGREY];
  const sideCols = [BOOTTOP, NAVGREY];
  for (let i = 0; i < nx; i++) {
    const A = stns[i], C = stns[i + 1];
    for (let j = 0; j < 3; j++) {
      const q0 = A.bot[j], q1 = A.bot[j + 1], r0 = C.bot[j], r1 = C.bot[j + 1];
      flatQuad(q0, r0, r1, q1, botCols[j]);
      flatQuad(mirP(q0), mirP(q1), mirP(r1), mirP(r0), botCols[j]);
    }
    for (let j = 0; j < 2; j++) {
      const q0 = A.side[j], q1 = A.side[j + 1], r0 = C.side[j], r1 = C.side[j + 1];
      flatQuad(q0, r0, r1, q1, sideCols[j]);
      flatQuad(mirP(q0), mirP(q1), mirP(r1), mirP(r0), sideCols[j]);
    }
    // Cambered non-slip dark grey deck + low gunwale coaming
    const c0 = [A.pd[0], A.pd[1] + A.cam, 0], c1 = [C.pd[0], C.pd[1] + C.cam, 0];
    flatQuad(mirP(A.pd), c0, c1, mirP(C.pd), NAVDARK);
    flatQuad(c0, A.pd, C.pd, c1, NAVDARK);
    const lip0 = [A.pd[0], A.pd[1] + 0.08, A.pd[2]], lip1 = [C.pd[0], C.pd[1] + 0.08, C.pd[2]];
    flatQuad(A.pd, C.pd, lip1, lip0, COAMING);
    flatQuad(mirP(A.pd), mirP(lip0), mirP(lip1), mirP(C.pd), COAMING);
  }

  // Flat transom closure at i = 0
  const T0 = stns[0];
  flatTri(T0.bot[0], T0.bot[1], mirP(T0.bot[1]), ANTIFOUL);
  for (let j = 1; j < 3; j++) flatQuad(mirP(T0.bot[j]), T0.bot[j], T0.bot[j + 1], mirP(T0.bot[j + 1]), botCols[j]);
  for (let j = 0; j < 2; j++) flatQuad(mirP(T0.side[j]), T0.side[j], T0.side[j + 1], mirP(T0.side[j + 1]), sideCols[j]);
  flatTri(mirP(T0.pd), T0.pd, [T0.pd[0], T0.pd[1] + T0.cam, 0], NAVGREY);

  g.raw(pos, nrm, col);

  // Underbody skeg, twin shafts, bronze propellers, twin rudders, transom exhausts
  g.box(0.45 * L, 0.56, 0.14, -0.12 * L, -1.16, 0, ANTIFOUL);
  for (const s of [-1, 1]) {
    g.spar([-0.14 * L, -0.78, s * 0.42], [-0.40 * L, -1.18, s * 0.58], 0.045, 0x4a4e52, 6);
    g.spar([-0.37 * L, -0.66, s * 0.58], [-0.40 * L, -1.18, s * 0.58], 0.035, 0x3a3e42, 4);
    g.cyl(0.08, 0.08, 0.22, -0.41 * L, -1.19, s * 0.59, 0x9a7b42, 6, 0, Math.PI / 2);
    g.box(0.55, 0.58, 0.08, -0.45 * L, -0.95, s * 0.58, ANTIFOUL);
    g.cyl(0.11, 0.11, 0.25, -0.50 * L - 0.06, 0.58, s * 0.65, 0x242628, 8, 0, Math.PI / 2);
  }

  // Forward trunk cabin & low open wheelhouse
  g.box(0.10 * L, 0.62, 0.36 * B, 0.12 * L, 1.72, 0, 0x727c84);
  g.box(0.105 * L, 0.10, 0.38 * B, 0.12 * L, 2.06, 0, COAMING);
  for (const s of [-1, 1]) {
    g.box(0.115 * L, 0.78, 0.12, 0.018 * L, 1.78, s * 0.19 * B, 0x727c84);
  }
  g.box(0.14, 0.78, 0.38 * B, 0.075 * L, 1.78, 0, 0x727c84);
  g.box(0.06, 0.42, 0.37 * B, 0.072 * L, 2.34, 0, WIN, 0, 0, 0.35);
  g.box(0.08, 0.06, 0.38 * B, 0.065 * L, 2.54, 0, COAMING);
  // Interior binnacle, helm wheel, searchlight, pelorus
  g.cyl(0.12, 0.16, 0.65, 0.048 * L, 1.75, 0, 0x3a3228, 6);
  g.cyl(0.24, 0.24, 0.06, 0.040 * L, 2.04, 0, 0x6a4e32, 8, 0, Math.PI / 2 - 0.3);
  g.cyl(0.12, 0.12, 0.22, 0.05 * L, 2.24, -0.21 * B, 0x2d3238, 8, 0, Math.PI / 2);
  g.cyl(0.08, 0.10, 0.28, 0.05 * L, 2.24, 0.21 * B, 0x6a6048, 6);

  // Aft engine-room hatch & muffled cowl vents (no funnel)
  g.box(0.14 * L, 0.36, 0.34 * B, -0.12 * L, 1.54, 0, COAMING);
  for (const sx of [-0.075 * L, -0.165 * L]) {
    for (const s of [-1, 1]) g.cyl(0.12, 0.14, 0.32, sx, 1.82, s * 0.12 * B, 0x5d656d, 6);
  }

  // Angled port & starboard 21-inch torpedo tubes
  for (const s of [-1, 1]) {
    g.spar([-0.04 * L, 1.70, s * 1.25], [0.24 * L, 1.86, s * 1.42], 0.24, 0x667078, 10);
    g.spar([0.238 * L, 1.86, s * 1.418], [0.252 * L, 1.868, s * 1.427], 0.20, 0x22262a, 10);
    g.box(0.28, 0.26, 0.38, 0.04 * L, 1.54, s * 1.30, 0x3e444a);
    g.box(0.28, 0.28, 0.38, 0.16 * L, 1.64, s * 1.37, 0x3e444a);
  }

  // Foredeck gun mount with splinter shield & angled barrel
  g.cyl(0.46, 0.48, 0.42, 0.34 * L, 1.98, 0, 0x667078, 10);
  g.box(0.38, 0.24, 0.22, 0.33 * L, 2.22, 0, 0x2c3034);
  g.spar([0.34 * L, 2.26, 0], [0.43 * L, 2.50, 0], 0.045, 0x22262a, 6);

  // Raked signal mast, yardarm & radio aerials up to y = 5.5 m
  g.spar([-0.06 * L, 1.45, 0], [-0.09 * L, 5.25, 0], 0.065, MAST, 6);
  g.spar([-0.082 * L, 4.25, -0.88], [-0.082 * L, 4.25, 0.88], 0.032, MAST, 5);
  g.spar([-0.09 * L, 5.20, 0], [-0.095 * L, 5.50, 0], 0.018, RIG, 4);
  for (const s of [-1, 1]) {
    g.spar([-0.082 * L, 4.25, s * 0.82], [-0.092 * L, 5.45, s * 0.72], 0.014, RIG, 4);
    g.spar([-0.082 * L, 4.20, 0], [-0.06 * L, 1.45, s * 0.22 * B], 0.018, RIG, 3);
  }

  whiteEnsign(g, -L * 0.47, 1.24, 0, 1.6);
  return g.build();
}
export function makeByType(t, variant = 0, dims, opts) {
  const F = FUNNELS[variant % FUNNELS.length];
  switch (t) {
    case 'liner': return makeLiner({ L: dims?.L ?? 142, B: dims?.B ?? 18.5 }, variant, opts);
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
    case 'mtb': return makeMTB(dims?.L ?? 20.7, dims?.B ?? 4.6);
  }
}
export const NOMINAL = { liner: [142, 18.5], tramp: [102, 14.5], coaster: [58, 9.5], collier: [82, 12.5], barque: [85, 12.5], schooner: [40, 8.5], sbarge: [25.5, 6], lighter: [25, 6.5], tug: [29, 7.4], mtb: [20.7, 4.6] };
export const DRAFT = { liner: 8.5, tramp: 7, coaster: 4.4, collier: 6, barque: 6.5, schooner: 3.4, sbarge: 1.8, lighter: 1.8, tug: 3.4, mtb: 1.5 };
