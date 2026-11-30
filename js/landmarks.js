// Landmarks of the 1938 river: Tower Bridge (animated), London Bridge, the Tower, St Paul's, Greenwich, chimneys...
import * as THREE from 'three';
import { GB } from './ships.js';
import { QUAY } from './world.js';

const STONE = 0xd2cbb8, STONE2 = 0xbdb5a2, SLATE = 0x4b4f55, LEAD = 0x6f7476, BROWN = 0x4e3427, BRICK = 0x7e5240, BRICK2 = 0x8f6b50, GOLD = 0xc9a24a, GRASS = 0x5d6b3e;

export function riverAngleAt(W, x, z) {
  const P = W.centerline.p; let bi = 0, bd = 1e18;
  for (let i = 0; i < P.length; i++) { const d = (P[i][0] - x) ** 2 + (P[i][1] - z) ** 2; if (d < bd) { bd = d; bi = i; } }
  const a = P[Math.max(0, bi - 2)], b = P[Math.min(P.length - 1, bi + 2)];
  return { ang: Math.atan2(b[1] - a[1], b[0] - a[0]), i: bi, w: P[bi][2], cx: P[bi][0], cz: P[bi][1] };
}

function place(mesh, x, z, ang, y = QUAY) { mesh.position.set(x, y, z); mesh.rotation.y = -ang; return mesh; }
function cone4(g, w, h, x, y, z, color, ry = Math.PI / 4) { g.add(new THREE.ConeGeometry(w, h, 4), color, [x, y + h / 2, z], [0, ry, 0]); }
function turret(g, r, h, x, y, z, color, capH, capColor, seg = 8) {
  g.cyl(r, r, h, x, y + h / 2, z, color, seg);
  g.add(new THREE.ConeGeometry(r * 1.15, capH, seg), capColor, [x, y + h + capH / 2, z]);
}

// ------------------------------------------------------------------ Woolwich Free Ferry floating piers
export function buildWoolwichPiers(W, scene, grid, mat) {
  const [nx0, nz0] = W.landmarks.woolwich_n, [sx0, sz0] = W.landmarks.woolwich_s;
  const mx = (nx0 + sx0) / 2, mz = (nz0 + sz0) / 2;
  const ra = riverAngleAt(W, mx, mz);
  const tx = Math.cos(ra.ang), tz = Math.sin(ra.ang);
  const nx = -tz, nz = tx;
  const sSouth = Math.sign((sx0 - ra.cx) * nx + (sz0 - ra.cz) * nz) || 1;
  const sNorth = -sSouth;

  const bankDist = s => {
    for (let d = 40; d < 360; d += 2) {
      if (grid.regionAt(ra.cx + nx * s * d, ra.cz + nz * s * d) === 0) return d;
    }
    return 210;
  };

  const pontoons = [];
  const brows = [];
  const berths = [{}, {}];
  const W2 = (ox, oz, lx, lz) => [ox + tx * lx - tz * lz, oz + tz * lx + tx * lz];

  for (const [sideKey, s] of [['n', sNorth], ['s', sSouth]]) {
    const bd = bankDist(s);
    const bx = ra.cx + nx * s * bd, bz = ra.cz + nz * s * bd;
    const px = bx - nx * s * 22, pz = bz - nz * s * 22;

    // Fixed shore abutment, approach road, waiting shed, and timber guide dolphins
    const fg = new GB();
    const roadZ = s * 10;
    fg.box(74, 2.2, 24, 0, QUAY - 0.9, roadZ, 0x6c6256);
    fg.box(74, 0.35, 1.2, 0, QUAY + 0.2, -s * 1.4, 0x3a2a1e);
    // Shore ferry waiting house & toll kiosk
    fg.box(16, 4.4, 9, 0, QUAY + 2.2, s * 14, 0x7c6a56);
    fg.box(17.2, 0.6, 10.2, 0, QUAY + 4.6, s * 14, SLATE);
    fg.box(6.5, 3.4, 5.5, -16, QUAY + 1.7, s * 6, 0x8a7a64);
    fg.box(7.2, 0.5, 6.2, -16, QUAY + 3.55, s * 6, SLATE);
    // Guide dolphin piles fixed in riverbed at ends of the floating pontoon
    for (const dx of [-55, -28, 28, 55]) {
      for (const dz of [-6.9, 6.9]) {
        fg.cyl(0.45, 0.55, 16, dx, QUAY - 2.5, -s * 22 + dz, 0x2e261e, 7);
      }
    }
    const fixedMesh = new THREE.Mesh(fg.build(), mat);
    fixedMesh.position.set(bx, 0, bz);
    fixedMesh.rotation.y = -ra.ang;
    fixedMesh.castShadow = true;
    fixedMesh.receiveShadow = true;
    scene.add(fixedMesh);

    // Floating pontoon landing stage (112 m x 13 m, deck at y = tide + 2.15 m)
    const pg = new GB();
    const pLen = 112, pWid = 13, deckY = 2.15;
    pg.box(pLen, 3.2, pWid, 0, 0.55, 0, 0x25282c);          // steel pontoon hull
    pg.box(pLen + 0.4, 0.25, pWid + 0.4, 0, deckY, 0, 0x5c5044); // timber/cobble deck
    for (const fz of [-1, 1]) {
      pg.box(pLen + 0.6, 0.45, 0.35, 0, deckY - 0.2, fz * (pWid / 2 + 0.15), 0x3a2a1e); // fenders
    }
    // Passenger shelter & overhead gantry on pontoon
    pg.box(22, 3.2, 4.2, 0, deckY + 1.6, s * 2.2, 0xd8d0be);
    pg.box(23.5, 0.35, 5.2, 0, deckY + 3.35, s * 2.2, SLATE);
    for (let bxk = -48; bxk <= 48; bxk += 16) {
      pg.cyl(0.24, 0.26, 0.85, bxk, deckY + 0.45, -s * (pWid / 2 - 0.8), 0x222224, 6);
    }
    const pontoon = new THREE.Mesh(pg.build(), mat);
    pontoon.position.set(px, 0, pz);
    pontoon.rotation.y = -ra.ang;
    pontoon.castShadow = true;
    pontoon.receiveShadow = true;
    scene.add(pontoon);
    pontoons.push(pontoon);

    // Two hinged steel-truss approach brows connecting abutment to floating pontoon
    for (const kx of [-24, 24]) {
      const bg = new GB();
      const span = 16.5;
      // Built in local coordinates from hinge at shore (0,0,0) toward river (-s * span along Z)
      bg.box(5.4, 0.3, span, 0, 0, -s * span / 2, 0x5a5044);
      for (const rx of [-2.6, 2.6]) {
        bg.box(0.22, 1.3, span, rx, 0.75, -s * span / 2, 0x3a4046);
        for (let k = 0; k < 4; k++) {
          const z0 = -s * (k * span / 4), z1 = -s * ((k + 1) * span / 4);
          bg.spar([rx, 0.2, z0], [rx, 1.35, z1], 0.08, 0x3a4046, 4);
        }
      }
      const brow = new THREE.Mesh(bg.build(), mat);
      brow.position.set(bx + tx * kx, QUAY + 0.25, bz + tz * kx);
      brow.rotation.order = 'YXZ';
      brow.rotation.y = -ra.ang;
      brow.castShadow = true;
      scene.add(brow);
      brows.push({ mesh: brow, s, span });
    }

    // Rasterize pontoon into collision grid so vessels cannot clip through it
    grid.poly([
      W2(px, pz, -pLen / 2, -pWid / 2),
      W2(px, pz, pLen / 2, -pWid / 2),
      W2(px, pz, pLen / 2, pWid / 2),
      W2(px, pz, -pLen / 2, pWid / 2),
    ], k => { grid.block[k] = 1; });

    // Two riverward ferry berths alongside the pontoon
    const berthOff = pWid / 2 + 5.5 + 2.6;
    [0, 1].forEach(idx => {
      const kx = (idx === 0 ? -1 : 1) * 34;
      const pbx = px + tx * kx, pbz = pz + tz * kx;
      berths[idx][sideKey] = {
        name: sideKey === 'n' ? 'North Woolwich pier' : 'Woolwich pier',
        x: pbx - nx * s * berthOff,
        z: pbz - nz * s * berthOff,
        pontoonX: pbx,
        pontoonZ: pbz,
        ang: ra.ang,
      };
    });
  }

  const update = tide => {
    for (const p of pontoons) p.position.y = tide;
    for (const b of brows) {
      const dy = (tide + 2.15) - (QUAY + 0.25);
      b.mesh.rotation.x = b.s * Math.atan2(dy, b.span);
    }
  };
  update(0);
  return { berths, update };
}

// ------------------------------------------------------------------ Tower Bridge
export function buildTowerBridge(W, scene, grid, mat) {
  const [x, z] = W.landmarks.tower_bridge;
  const ra = riverAngleAt(W, x, z);
  const axisAng = ra.ang + Math.PI / 2;           // bridge runs across the river
  const ax = Math.cos(axisAng), az = Math.sin(axisAng);
  // find banks along axis
  const bank = s => { for (let d = 20; d < 300; d += 2) if (grid.regionAt(x + ax * d * s, z + az * d * s) === 0) return d; return 140; };
  const nb = bank(1), sb = bank(-1);
  const cx = x + ax * (nb - sb) / 2, cz = z + az * (nb - sb) / 2, half = (nb + sb) / 2;
  const root = new THREE.Group(); root.position.set(cx, 0, cz); root.rotation.y = -axisAng; scene.add(root);
  // local: X across river (axis), Z along river
  const deckY = 8.8, towerX = 41, pierHalfX = 10.5, inner = 30.5;
  const g = new GB();
  // piers (boat shaped) and towers
  for (const s of [-1, 1]) {
    const px = s * towerX;
    const sh = new THREE.Shape(); const L = 31, B = pierHalfX;
    sh.moveTo(-B, -L + 8); sh.lineTo(0, -L - 4); sh.lineTo(B, -L + 8); sh.lineTo(B, L - 8); sh.lineTo(0, L + 4); sh.lineTo(-B, L - 8); sh.closePath();
    const pg = new THREE.ExtrudeGeometry(sh, { depth: 15, bevelEnabled: false }); pg.rotateX(-Math.PI / 2); pg.translate(px, -13, 0);
    g.add(pg, 0x9d978a);
    // tower body
    const tw = 19, td = 22, top = 50;
    g.box(tw, top - 2, td, px, 2 + (top - 2) / 2, 0, STONE);
    // road arch through tower
    g.box(tw + 0.4, 9, 10, px, deckY + 4.5, 0, 0x2d2a26);
    // windows (dark gothic slits) on all faces
    for (const yy of [20, 27, 34, 41]) for (const zz of [-6, 0, 6]) {
      g.box(tw + 0.3, 3.2, 1.4, px, yy, zz, 0x34322e);
    }
    for (const yy of [20, 27, 34, 41]) for (const xx of [-5, 0, 5]) g.box(1.4, 3.2, td + 0.3, px + xx, yy, 0, 0x34322e);
    // corner turrets
    for (const [tx, tz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      turret(g, 2.4, 14, px + tx * (tw / 2 - 1), 40, tz * (td / 2 - 1), STONE2, 8, SLATE, 8);
      g.cyl(0.2, 0.2, 3, px + tx * (tw / 2 - 1), 63.5, tz * (td / 2 - 1), GOLD, 4);
    }
    // central pyramid roof + spirelet
    cone4(g, 11.5, 13, px, top, 0, SLATE);
    g.cyl(0.35, 0.35, 6, px, top + 15, 0, GOLD, 4);
    // parapet band
    g.box(tw + 1, 1.2, td + 1, px, top, 0, STONE2);
    // shore (abutment) towers
    const sx = s * (half + 6);
    g.box(13, 22, 17, sx, QUAY + 11 - 1, 0, STONE);
    g.box(13.4, 7, 6, sx, deckY + 1.5, 0, 0x2d2a26);
    for (const [tx, tz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) turret(g, 1.6, 6, sx + tx * 5.6, 19, tz * 7.5, STONE2, 5, SLATE, 8);
    cone4(g, 8, 7, sx, 21, 0, SLATE);
    // side span deck
    const a0 = s * (towerX + tw / 2), a1 = s * (half + 1);
    const dl = Math.abs(a1 - a0);
    g.box(dl, 1.6, 17, (a0 + a1) / 2, deckY, 0, BROWN);
    g.box(dl, 1.2, 0.6, (a0 + a1) / 2, deckY + 1.2, 8.3, 0x3d2a20); g.box(dl, 1.2, 0.6, (a0 + a1) / 2, deckY + 1.2, -8.3, 0x3d2a20);
    // approach ramp on land
    const r0 = s * (half + 12), r1 = s * (half + 90);
    const ramp = new THREE.BoxGeometry(Math.abs(r1 - r0), 1.4, 17);
    const rampMesh = g.add(ramp, 0x5a534a, [(r0 + r1) / 2, (deckY + QUAY + 1) / 2, 0], [0, 0, s * Math.atan2(deckY - QUAY - 1, Math.abs(r1 - r0)) * -1]);
    // suspension chains (two) as segmented lattice
    for (const zz of [-8.5, 8.5]) {
      const P0 = new THREE.Vector3(s * (towerX + tw / 2 - 1), 42, zz), P1 = new THREE.Vector3(s * (half - 8), 8, zz), P2 = new THREE.Vector3(s * (half + 4), 22, zz);
      const curve = new THREE.QuadraticBezierCurve3(P0, P1, P2);
      const pts = curve.getPoints(16);
      for (let k = 0; k < pts.length - 1; k++) g.spar([pts[k].x, pts[k].y, pts[k].z], [pts[k + 1].x, pts[k + 1].y, pts[k + 1].z], 0.75, BROWN, 6);
      for (let k = 1; k < pts.length - 1; k++) if (pts[k].y > deckY + 1.5) g.box(0.25, pts[k].y - deckY, 0.25, pts[k].x, (pts[k].y + deckY) / 2, zz, 0x3d2a20);
    }
  }
  // high-level walkways
  for (const zz of [-7.5, 7.5]) {
    g.box(2 * inner + 2, 4.6, 3.0, 0, 43.4, zz, 0x5a3c2c);
    g.box(2 * inner + 2, 0.6, 3.6, 0, 46.0, zz, 0x45403a);
    g.box(2 * inner + 2, 0.8, 3.4, 0, 41.0, zz, BROWN);
    for (let k = -6; k <= 6; k++) {
      const xx = k * 5;
      g.spar([xx - 2.5, 41.8, zz + 1.65 * Math.sign(zz)], [xx + 2.5, 45.3, zz + 1.65 * Math.sign(zz)], 0.18, BROWN, 4);
      g.spar([xx + 2.5, 41.8, zz + 1.65 * Math.sign(zz)], [xx - 2.5, 45.3, zz + 1.65 * Math.sign(zz)], 0.18, BROWN, 4);
    }
    // cantilever brackets
    for (const s of [-1, 1]) g.box(6, 3, 3.2, s * (inner - 2), 40, zz, BROWN);
  }
  const mesh = new THREE.Mesh(g.build(), mat); mesh.castShadow = true; mesh.receiveShadow = true; root.add(mesh);

  // bascule leaves (pivot groups)
  const leafGeo = (() => { const lg = new GB();
    lg.box(inner, 1.8, 15, inner / 2, 0, 0, BROWN);
    lg.box(inner, 1.3, 0.5, inner / 2, 1.4, 7.3, 0x3d2a20); lg.box(inner, 1.3, 0.5, inner / 2, 1.4, -7.3, 0x3d2a20);
    lg.box(inner, 0.12, 14, inner / 2, 0.95, 0, 0x45403a);
    for (let k = 0; k < 6; k++) lg.box(0.4, 2.6, 15.2, 2 + k * 5, -1.6, 0, 0x3a281e);
    return lg.build(); })();
  const leaves = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(s * inner, deckY, 0);
    const lm = new THREE.Mesh(leafGeo, mat); lm.castShadow = true;
    if (s > 0) lm.rotation.y = Math.PI;
    pivot.add(lm); root.add(pivot); leaves.push({ pivot, s });
  }
  // static obstacles: piers
  const toW = (lx, lz) => [cx + ax * lx - az * lz * -1 * -1, cz + az * lx + ax * lz];
  // local Z axis in world = perpendicular to axis: (-az, ax)
  const W2 = (lx, lz) => [cx + ax * lx - az * lz, cz + az * lx + ax * lz];
  for (const s of [-1, 1]) grid.poly([W2(s * towerX - 11, -36), W2(s * towerX + 11, -36), W2(s * towerX + 11, 36), W2(s * towerX - 11, 36)], k => { grid.block[k] = 1; });
  const tb = {
    root, leaves, deckY, inner,
    barrierMain: [W2(-inner, 0), W2(inner, 0)],
    barrierSides: [[W2(-(towerX + 9.5), 0), W2(-(half + 2), 0)], [W2(towerX + 9.5, 0), W2(half + 2, 0)]],
    center: [cx, cz], axis: [ax, az], along: [-az, ax], half, W2,
    angle: 0, phase: 'down', t: 0,
    playerReq: false, aiReqs: new Set(), playerPassed: false, playerSideAtRaise: undefined, gateFrac: 0,
  };
  // Road-traffic stop barriers outside the towers + riverward tower signal lamps
  const gatePostGeo = (() => { const gg = new GB(); gg.box(0.45, 1.4, 0.45, 0, 0.7, 0, 0x2a2a2a); return gg.build(); })();
  const gateArmGeo = (() => {
    const ag = new GB();
    for (let k = 0; k < 6; k++) ag.box(0.16, 1.0, 0.14, 0, 0.5 + k * 1.0, 0, k % 2 ? 0xe8e4d8 : 0xb8261c);
    return ag.build();
  })();
  tb.roadGates = [];
  for (const s of [-1, 1]) {
    for (const lane of [-1, 1]) {
      const gx = s * (inner + 21), gz = lane * 6.8;
      const post = new THREE.Mesh(gatePostGeo, mat);
      post.position.set(gx, deckY + 0.8, gz);
      root.add(post);
      const arm = new THREE.Mesh(gateArmGeo, mat);
      arm.position.set(gx, deckY + 1.9, gz);
      arm.castShadow = true;
      root.add(arm);
      tb.roadGates.push({ arm, lane });
    }
  }
  const lampGeo = new THREE.SphereGeometry(0.9, 8, 8);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0x2e8a4a });
  tb.signalLamps = [];
  tb.signalMat = lampMat;
  for (const s of [-1, 1]) {
    for (const sideZ of [-11.3, 11.3]) {
      const lm = new THREE.Mesh(lampGeo, lampMat);
      lm.position.set(s * (towerX - 8), deckY + 8.5, sideZ);
      root.add(lm);
      tb.signalLamps.push(lm);
    }
  }
  // traffic on the bridge (vehicles)
  const vg = new GB(); vg.box(9, 3.8, 2.5, 0, 1.9, 0, 0x9a2a22); vg.box(8.6, 0.4, 2.6, 0, 2.3, 0, 0xd8d0c0);
  const bus = vg.build();
  const cg = new GB(); cg.box(5, 2.2, 2.0, 0, 1.1, 0, 0x2a2a2a); const car = cg.build();
  const lg = new GB(); lg.box(6.5, 2.8, 2.3, 0, 1.4, 0, 0x5a4a32); const lorry = lg.build();
  const vgeos = [bus, car, lorry];
  tb.vehicles = [];
  for (let k = 0; k < 10; k++) {
    const m = new THREE.Mesh(vgeos[k % 3], mat); m.castShadow = true; root.add(m);
    tb.vehicles.push({ m, s: -half - 60 + k * 30, lane: k % 2 ? 1 : -1, v: 7 + (k % 3) });
  }
  return tb;
}

// ------------------------------------------------------------------ London Bridge (Rennie, 1831)
export function buildLondonBridge(W, scene, grid, mat) {
  const [x, z] = W.landmarks.london_bridge;
  const ra = riverAngleAt(W, x, z);
  const axisAng = ra.ang + Math.PI / 2, ax = Math.cos(axisAng), az = Math.sin(axisAng);
  const bank = s => { for (let d = 20; d < 300; d += 2) if (grid.regionAt(x + ax * d * s, z + az * d * s) === 0) return d; return 130; };
  const nb = bank(1), sb = bank(-1); const half = (nb + sb) / 2 + 8;
  const cx = x + ax * (nb - sb) / 2, cz = z + az * (nb - sb) / 2;
  const spans = [39.6, 42.7, 46.3, 42.7, 39.6], pier = (2 * half - spans.reduce((a, b) => a + b, 0)) / 4;
  const deck = 12.5, bottom = -12;
  const sh = new THREE.Shape();
  sh.moveTo(-half, deck); sh.lineTo(half, deck); sh.lineTo(half, bottom);
  let xx = half;
  for (let k = spans.length - 1; k >= 0; k--) {
    const sp = spans[k], x1 = xx, x0 = xx - sp, mid = (x0 + x1) / 2, rise = 7 + sp * 0.05;
    sh.lineTo(x1, bottom); sh.lineTo(x1, -1.5);
    for (let a = 0; a <= 16; a++) { const t = a / 16 * Math.PI; sh.lineTo(mid + Math.cos(t) * sp / 2, -1.5 + Math.sin(t) * rise); }
    sh.lineTo(x0, bottom);
    xx = x0 - pier;
    if (k > 0) sh.lineTo(xx, bottom);
  }
  sh.lineTo(-half, bottom); sh.closePath();
  const geo = new THREE.ExtrudeGeometry(sh, { depth: 16, bevelEnabled: false }); geo.translate(0, 0, -8);
  const g = new GB(); g.add(geo, 0xa49d90);
  g.box(2 * half, 1.4, 0.8, 0, deck + 0.7, 7.8, 0x8f887a); g.box(2 * half, 1.4, 0.8, 0, deck + 0.7, -7.8, 0x8f887a);
  // cutwaters
  let px = -half;
  for (let k = 0; k < 4; k++) { px += spans[k]; const c = px + pier / 2; for (const s of [-1, 1]) g.add(new THREE.CylinderGeometry(pier / 2, pier / 2, 14, 3), 0x9d968a, [c, -5, s * 8.5], [0, s > 0 ? Math.PI / 2 : -Math.PI / 2, 0]); px += pier; }
  const mesh = new THREE.Mesh(g.build(), mat); mesh.position.set(cx, 0, cz); mesh.rotation.y = -axisAng; mesh.castShadow = true; mesh.receiveShadow = true; scene.add(mesh);
  const W2 = (lx, lz) => [cx + ax * lx - az * lz, cz + az * lx + ax * lz];
  return { barrier: [W2(-half, 12), W2(half, 12)], center: [cx, cz] };
}

// ------------------------------------------------------------------ other landmarks (merged per building)
export function buildLandmarks(W, scene, mat) {
  const LM = W.landmarks, chimneys = [];
  const add = (g, k, ang = null, dx = 0, dz = 0) => {
    const [x, z] = LM[k]; const a = ang === null ? riverAngleAt(W, x, z).ang : ang;
    const m = new THREE.Mesh(g.build(), mat); place(m, x + dx, z + dz, a); m.castShadow = true; m.receiveShadow = true; scene.add(m); return { m, a, x: x + dx, z: z + dz };
  };
  const chim = (o, lx, lz, top) => { const ca = Math.cos(o.a), sa = Math.sin(o.a); chimneys.push([o.x + ca * lx - sa * lz, QUAY + top, o.z + sa * lx + ca * lz]); };

  // Tower of London
  { const g = new GB(); const s = 1;
    g.box(36, 27, 32, 0, 13.5, 0, 0xd9d2bf);
    for (const [tx, tz, round] of [[-1, -1, 0], [1, -1, 0], [1, 1, 1], [-1, 1, 0]]) {
      const px = tx * 17, pz = tz * 15;
      if (round) g.cyl(4.2, 4.2, 33, px, 16.5, pz, 0xd2cab6, 12); else g.box(7, 33, 7, px, 16.5, pz, 0xd2cab6);
      g.add(new THREE.SphereGeometry(3.6, 10, 8), LEAD, [px, 34.5, pz], [0, 0, 0], [1, 1.25, 1]);
      g.cyl(0.15, 0.15, 4, px, 39, pz, GOLD, 4);
    }
    // curtain walls
    const R = 100;
    for (const [x0, z0, x1, z1] of [[-R, -R, R, -R], [R, -R, R, R], [R, R, -R, R], [-R, R, -R, -R]]) {
      const L = Math.hypot(x1 - x0, z1 - z0); g.box(x1 === x0 ? 5 : L, 11, z1 === z0 ? 5 : L, (x0 + x1) / 2, 5.5, (z0 + z1) / 2, 0xc8c0aa);
    }
    for (const [tx, tz] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 1], [0, -1], [1, 0], [-1, 0]]) g.cyl(7, 7, 15, tx * R, 7.5, tz * R, 0xc4bca6, 12);
    for (const [x0, z0, x1, z1] of [[-70, -70, 70, -70], [70, -70, 70, 70], [70, 70, -70, 70], [-70, 70, -70, -70]]) {
      const L = Math.hypot(x1 - x0, z1 - z0); g.box(x1 === x0 ? 4 : L, 14, z1 === z0 ? 4 : L, (x0 + x1) / 2, 7, (z0 + z1) / 2, 0xcfc7b1);
    }
    g.box(2 * R + 40, 0.3, 2 * R + 40, 0, 0.15, 0, GRASS);
    add(g, 'white_tower');
  }
  // St Paul's
  { const g = new GB();
    g.box(150, 30, 36, 0, 15, 0, STONE); g.box(40, 30, 76, 5, 15, 0, STONE);
    g.box(152, 4, 38, 0, 31, 0, LEAD);
    g.cyl(19, 19, 14, 5, 36, 0, 0xd8d1bf, 24); g.cyl(16, 16, 9, 5, 47, 0, STONE, 24);
    g.add(new THREE.SphereGeometry(16.5, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), 0x6b7072, [5, 51, 0], [0, 0, 0], [1, 1.35, 1]);
    g.cyl(3.2, 3.6, 12, 5, 78, 0, STONE, 10); g.add(new THREE.SphereGeometry(1.6, 8, 6), GOLD, [5, 86, 0]); g.cyl(0.25, 0.25, 6, 5, 89, 0, GOLD, 4);
    for (const s of [-1, 1]) { g.box(12, 52, 12, -70, 26, s * 13, STONE); g.add(new THREE.SphereGeometry(4.5, 8, 6), LEAD, [-70, 55, s * 13], [0, 0, 0], [1, 1.4, 1]); g.cyl(0.3, 0.3, 6, -70, 61, s * 13, GOLD, 4); }
    g.box(10, 18, 30, -80, 9, 0, 0xddd6c4);
    add(g, 'st_pauls', 0);
  }
  // Monument
  { const g = new GB(); g.box(8, 12, 8, 0, 6, 0, STONE); g.cyl(2.4, 2.8, 44, 0, 34, 0, STONE, 12); g.box(5, 2, 5, 0, 57, 0, 0x2a2a2a); g.add(new THREE.SphereGeometry(2, 8, 8), GOLD, [0, 60, 0], [0, 0, 0], [1, 1.4, 1]); add(g, 'monument', 0); }
  // Custom House
  { const g = new GB(); g.box(150, 22, 30, 0, 11, 0, 0xd6cfbe); g.box(40, 26, 32, 0, 13, 0, 0xddd6c6); for (let k = -6; k <= 6; k++) g.cyl(0.9, 0.9, 14, k * 3, 8, 16.5, 0xe4ddcd, 8); g.box(150, 2, 31, 0, 22.5, 0, LEAD); add(g, 'custom_house'); }
  // PLA headquarters (1922) — tower on Trinity Square
  { const g = new GB(); g.box(70, 26, 60, 0, 13, 0, 0xd8d1c0); g.box(18, 44, 18, 0, 22, -26, 0xdcd5c4); g.box(14, 10, 14, 0, 47, -26, 0xd2cab8); g.box(9, 8, 9, 0, 55, -26, 0xd2cab8); cone4(g, 6, 5, 0, 59, -26, LEAD); add(g, 'pla_hq', 0); }
  // Hawksmoor's St Anne's Limehouse
  { const g = new GB(); g.box(36, 18, 24, 0, 9, 0, STONE); g.box(10, 30, 10, -22, 15, 0, STONE); g.box(8, 8, 8, -22, 34, 0, STONE2); g.cyl(2.6, 3.4, 6, -22, 41, 0, STONE2, 8); add(g, 'st_annes', 0); }
  // St Mary Rotherhithe
  { const g = new GB(); g.box(30, 12, 16, 0, 6, 0, BRICK2); g.box(7, 20, 7, -18, 10, 0, STONE2); g.add(new THREE.ConeGeometry(3, 18, 8), STONE2, [-18, 29, 0]); add(g, 'rotherhithe_church', 0); }

  // Greenwich: Royal Naval College twin domes
  { const g = new GB();
    for (const s of [-1, 1]) {
      g.box(26, 18, 90, s * 46, 9, -60, 0xddd7c8);     // riverfront courts
      g.box(30, 18, 100, s * 47, 9, 45, 0xd8d1c0);     // rear courts
      g.cyl(7.5, 7.5, 8, s * 30, 22, 0, 0xe0dacb, 16); g.cyl(8.6, 8.6, 9, s * 30, 13, 0, 0xddd6c6, 16);
      g.add(new THREE.SphereGeometry(7, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0x8a8f8f, [s * 30, 26, 0], [0, 0, 0], [1, 1.2, 1]);
      g.cyl(1.6, 1.8, 7, s * 30, 37, 0, 0xe0dacb, 8); g.add(new THREE.SphereGeometry(1, 6, 6), GOLD, [s * 30, 41.5, 0]);
      for (let k = -4; k <= 4; k++) g.cyl(0.8, 0.8, 12, s * 30.5 - s * 9, 6, k * 3.4, 0xe8e2d4, 6);
    }
    g.box(100, 0.25, 40, 0, 0.12, -115, GRASS);
    const o = add(g, 'ornc', null);
    o.m.rotation.y = -(o.a) + 0; // align with river
  }
  { const g = new GB(); g.box(36, 13, 36, 0, 6.5, 0, 0xece6d8); g.box(37, 1, 37, 0, 13, 0, 0x9a9588); add(g, 'queens_house', 0); }
  // power stations & industry (with chimneys -> smoke emitters)
  { const g = new GB(); g.box(80, 34, 34, 0, 17, 0, BRICK); for (const [cx, cz] of [[-25, 0], [-8, 0], [8, 0], [25, 0]]) g.cyl(2.8, 3.6, 68, cx, 34, cz, 0x6a4a3a, 10);
    const o = add(g, 'greenwich_ps'); for (const [cx, cz] of [[-25, 0], [-8, 0], [8, 0], [25, 0]]) chim(o, cx, cz, 68); }
  { const g = new GB(); g.box(110, 42, 46, 0, 21, 0, 0x8a5a42); g.box(50, 30, 30, -40, 15, 30, BRICK2); for (const cx of [-22, 22]) g.cyl(4.2, 5.4, 92, cx, 46, -12, 0x6a4a3a, 12);
    const o = add(g, 'deptford_ps'); for (const cx of [-22, 22]) chim(o, cx, -12, 92); }
  { const g = new GB(); g.box(60, 26, 32, 0, 13, 0, BRICK); for (const cx of [-12, 12]) g.cyl(2.8, 3.4, 62, cx, 31, 0, 0x6a4a3a, 10);
    const o = add(g, 'stepney_ps', 0); for (const cx of [-12, 12]) chim(o, cx, 0, 62); }
  { const g = new GB(); const R = 44;
    g.cyl(R - 1.5, R - 1.5, 34, 0, 17, 0, 0x55594e, 32); g.cyl(R - 1.8, R - 1.8, 0.6, 0, 34.3, 0, 0x4a4e44, 32);
    for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; g.cyl(0.8, 1.0, 58, Math.cos(a) * R, 29, Math.sin(a) * R, 0x6a5e52, 6); }
    for (const yy of [14, 28, 42, 57]) g.add(new THREE.TorusGeometry(R, 0.55, 4, 48), 0x6a5e52, [0, yy, 0], [Math.PI / 2, 0, 0]);
    add(g, 'gasholder', 0); }
  { const g = new GB(); g.box(70, 38, 40, 0, 19, 0, 0x8c6a52); g.box(40, 46, 30, -45, 23, 10, 0x9a7a5e); g.box(50, 22, 30, 40, 11, 15, 0x7a5a48); g.cyl(2.6, 3.2, 70, 20, 35, -15, 0x5a4034, 10);
    const o = add(g, 'tate_lyle'); chim(o, 20, -15, 70); }
  { const g = new GB(); g.box(60, 30, 36, 0, 15, 0, 0x8a6a50); g.cyl(2.4, 3, 55, 22, 27, 0, 0x5a4034, 10); const o = add(g, 'lyles'); chim(o, 22, 0, 55); }
  { const g = new GB(); g.box(64, 36, 28, 0, 18, 0, 0xe2ddd0); g.box(22, 46, 24, 18, 23, 0, 0xe8e3d6); g.box(64, 1.2, 29, 0, 36.6, 0, 0x8a8a84); add(g, 'millennium_mills'); }
  { const g = new GB(); g.cyl(2.6, 3.4, 12, 0, 6, 0, BRICK2, 8); g.cyl(2.2, 2.2, 3, 0, 13.5, 0, 0xe8e0c0, 8); g.add(new THREE.SphereGeometry(2.4, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0x2a2a2a, [0, 15, 0]); g.box(14, 7, 9, 9, 3.5, 0, BRICK); add(g, 'trinity_buoy'); }
  { const g = new GB(); g.box(96, 32, 26, 0, 16, 0, 0xa8946e); g.box(98, 1.5, 27, 0, 32.5, 0, 0x7a6a52); add(g, 'granary', Math.PI / 2); }
  { const g = new GB(); for (let k = 0; k < 4; k++) g.box(70, 14, 16, 0, 7, -40 + k * 26, BRICK); g.cyl(2.2, 2.8, 40, 30, 20, 0, 0x5a4034, 8); const o = add(g, 'arsenal'); chim(o, 30, 0, 40); }
  for (const k of ['woolwich_n', 'woolwich_s']) { const g = new GB(); g.box(14, 5, 10, 0, 2.5, 0, 0x6a5a48); g.box(8, 6, 8, -6, 3, 0, 0x8a7a64); add(g, k); }
  return { chimneys };
}

// ------------------------------------------------------------------ Greenwich Park hill, Observatory and trees
export function buildGreenwichPark(W, scene, mat) {
  const poly = W.greenwich_park; const xs = poly.map(p => p[0]), zs = poly.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const N = 48, geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0, N, N); geo.rotateX(-Math.PI / 2);
  const P = geo.attributes.position; const col = new Float32Array(P.count * 3);
  const [ox, oz] = W.landmarks.observatory;
  const H = (x, z) => {
    const fz = THREE.MathUtils.smoothstep(z, z0 + 30, oz - 20);
    const fx = Math.min(THREE.MathUtils.smoothstep(x, x0, x0 + 90), 1 - THREE.MathUtils.smoothstep(x, x1 - 90, x1));
    const fs = 1 - THREE.MathUtils.smoothstep(z, z1 - 80, z1);
    return 43 * fz * fx * Math.max(fs, 0.0) + 0.3;
  };
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i) + (x0 + x1) / 2, z = P.getZ(i) + (z0 + z1) / 2; P.setY(i, H(x, z));
    const v = 0.85 + Math.random() * 0.15; col.set([0.33 * v, 0.40 * v, 0.22 * v], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals();
  const hill = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  hill.position.set((x0 + x1) / 2, QUAY, (z0 + z1) / 2); hill.receiveShadow = true; scene.add(hill);
  // observatory
  const g = new GB(); g.box(22, 10, 10, 0, 5, 0, 0x8a4a38); g.cyl(2.2, 2.2, 6, -9, 12, 0, 0x8a4a38, 8); g.cyl(2.2, 2.2, 6, 9, 12, 0, 0x8a4a38, 8);
  g.add(new THREE.SphereGeometry(4, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0x3a3a3a, [14, 10, 6]); g.cyl(4, 4, 4, 14, 8, 6, 0xd8d0c0, 10);
  g.cyl(0.2, 0.2, 6, 0, 13, 0, 0x2a2a2a, 4); g.add(new THREE.SphereGeometry(0.8, 6, 6), 0xa02a22, [0, 15.5, 0]); // time ball
  const obs = new THREE.Mesh(g.build(), mat); obs.position.set(ox, QUAY + H(ox, oz), oz); obs.castShadow = true; scene.add(obs);
  // trees
  const tg = new GB(); tg.cyl(0.5, 0.7, 5, 0, 2.5, 0, 0x4a3a2a, 5); tg.add(new THREE.SphereGeometry(5, 8, 6), 0x3f5a2c, [0, 8, 0], [0, 0, 0], [1, 0.85, 1]);
  const tgeo = tg.build(); const trees = [];
  for (let k = 0; k < 600 && trees.length < 260; k++) {
    const x = x0 + Math.random() * (x1 - x0), z = z0 + Math.random() * (z1 - z0);
    if (Math.hypot(x - ox, z - oz) < 40) continue;
    if (Math.random() < 0.4 && Math.abs(x - (x0 + x1) / 2) < 30) continue;
    trees.push([x, QUAY + H(x, z) - 0.5, z, 0.7 + Math.random() * 0.6]);
  }
  const im = new THREE.InstancedMesh(tgeo, mat, trees.length); const m4 = new THREE.Matrix4();
  trees.forEach((t, i) => { m4.makeScale(t[3], t[3], t[3]); m4.setPosition(t[0], t[1], t[2]); im.setMatrixAt(i, m4); });
  im.castShadow = true; scene.add(im);
}
