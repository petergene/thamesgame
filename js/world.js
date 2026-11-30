// Static world construction: land, quay walls, river bed, water, buildings, cranes, moored shipping.
import * as THREE from 'three';
import { GB, makeByType, NOMINAL, DRAFT, ROYAL_DOCKS_LIVERIES } from './ships.js';
import { mergeGeometries } from './BufferGeometryUtils.js';

export const QUAY = 1.8;        // quay coping height above THW (m)
export const DOCK_LEVEL = 0.0;  // impounded level ≈ Trinity High Water

// ---------------------------------------------------------------- raster grids
export class Grid {
  constructor(x0, z0, x1, z1, res) {
    this.x0 = x0; this.z0 = z0; this.res = res;
    this.w = Math.ceil((x1 - x0) / res); this.h = Math.ceil((z1 - z0) / res);
    this.region = new Uint8Array(this.w * this.h);   // 0 land, 1 river, 2 dock, 10+i lock chamber i
    this.block = new Uint8Array(this.w * this.h);    // 1 = static obstacle (moored ship etc.)
    this.bed = new Int16Array(this.w * this.h).fill(-120); // decimetres
  }
  idx(x, z) { const i = Math.floor((x - this.x0) / this.res), j = Math.floor((z - this.z0) / this.res); if (i < 0 || j < 0 || i >= this.w || j >= this.h) return -1; return j * this.w + i; }
  regionAt(x, z) { const k = this.idx(x, z); return k < 0 ? 0 : this.region[k]; }
  bedAt(x, z) { const k = this.idx(x, z); return k < 0 ? -12 : this.bed[k] / 10; }
  blocked(x, z) { const k = this.idx(x, z); return k < 0 || this.region[k] === 0 || this.block[k] === 1; }
  // rasterise a triangle; cb(k, w0, w1, w2)
  tri(ax, az, bx, bz, cx, cz, cb) {
    const r = this.res;
    const minx = Math.max(0, Math.floor((Math.min(ax, bx, cx) - this.x0) / r)), maxx = Math.min(this.w - 1, Math.ceil((Math.max(ax, bx, cx) - this.x0) / r));
    const minz = Math.max(0, Math.floor((Math.min(az, bz, cz) - this.z0) / r)), maxz = Math.min(this.h - 1, Math.ceil((Math.max(az, bz, cz) - this.z0) / r));
    const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (Math.abs(area) < 1e-6) return;
    for (let j = minz; j <= maxz; j++) {
      const pz = this.z0 + (j + 0.5) * r;
      for (let i = minx; i <= maxx; i++) {
        const px = this.x0 + (i + 0.5) * r;
        const w0 = ((bx - px) * (cz - pz) - (bz - pz) * (cx - px)) / area;
        const w1 = ((cx - px) * (az - pz) - (cz - pz) * (ax - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 >= -1e-4 && w1 >= -1e-4 && w2 >= -1e-4) cb(j * this.w + i, w0, w1, w2);
      }
    }
  }
  quad(pts, cb) { this.tri(pts[0][0], pts[0][1], pts[1][0], pts[1][1], pts[2][0], pts[2][1], cb); this.tri(pts[0][0], pts[0][1], pts[2][0], pts[2][1], pts[3][0], pts[3][1], cb); }
  poly(pts, cb) { for (let i = 1; i < pts.length - 1; i++) this.tri(pts[0][0], pts[0][1], pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], cb); }
}

export function rectPts(cx, cz, L, B, ang, pad = 0) {
  const ca = Math.cos(ang), sa = Math.sin(ang), hl = L / 2 + pad, hb = B / 2 + pad;
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => [cx + ca * hl * sx - sa * hb * sz, cz + sa * hl * sx + ca * hb * sz]);
}
export function segRect(a, b, w) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, nx = -uz * w / 2, nz = ux * w / 2;
  return [[a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], [b[0] - nx, b[1] - nz], [a[0] - nx, a[1] - nz]];
}
function pointInPoly(x, z, poly) {
  let ins = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) ins = !ins;
  }
  return ins;
}

// ---------------------------------------------------------------- textures
function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 8; return t;
}
function rnd(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

function groundTexture() {
  return canvasTex(1024, 1024, (g, w, h) => {
    const R = rnd(7);
    g.fillStyle = '#5a5249'; g.fillRect(0, 0, w, h);
    // setts / soot patches
    for (let i = 0; i < 2600; i++) {
      const x = R() * w, y = R() * h, s = 6 + R() * 40;
      const v = 70 + R() * 40 | 0; g.fillStyle = `rgba(${v + 10},${v + 2},${v - 8},0.25)`; g.fillRect(x, y, s, s * (0.3 + R()));
    }
    // streets
    g.strokeStyle = 'rgba(70,64,56,0.35)';
    for (let i = 0; i < 9; i++) { g.lineWidth = 6 + R() * 10; const y = R() * h; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + (R() - 0.5) * 80); g.stroke(); }
    for (let i = 0; i < 9; i++) { g.lineWidth = 5 + R() * 9; const x = R() * w; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (R() - 0.5) * 80, h); g.stroke(); }
    // rail lines
    g.strokeStyle = 'rgba(30,28,26,0.6)'; g.lineWidth = 1.5;
    for (let i = 0; i < 5; i++) { const y = R() * h; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); g.beginPath(); g.moveTo(0, y + 4); g.lineTo(w, y + 4); g.stroke(); }
  });
}
function wallTexture() {
  // v: 0 at y=-14, 1 at y=QUAY; u repeats every 8 m
  return canvasTex(256, 512, (g, w, h) => {
    const yOf = y => h - (y + 16) / (16 + QUAY) * h;
    const R = rnd(3);
    g.fillStyle = '#1d211a'; g.fillRect(0, 0, w, h);
    // stock-brick / granite face above mean tide level
    const top = yOf(QUAY), mid = yOf(-0.6);
    const grd = g.createLinearGradient(0, top, 0, mid); grd.addColorStop(0, '#8b7d66'); grd.addColorStop(1, '#5c5446');
    g.fillStyle = grd; g.fillRect(0, top, w, mid - top);
    for (let y = top; y < mid; y += 5) for (let x = (y / 5 % 2) * 9; x < w; x += 18) { g.fillStyle = `rgba(${60 + R() * 50 | 0},${50 + R() * 40 | 0},${40 + R() * 30 | 0},0.35)`; g.fillRect(x, y, 16, 4); }
    // green weed band and dark slime below
    const g2 = g.createLinearGradient(0, mid, 0, yOf(-4)); g2.addColorStop(0, '#3b4a2a'); g2.addColorStop(1, '#22281c');
    g.fillStyle = g2; g.fillRect(0, mid, w, yOf(-4) - mid);
    // granite coping
    g.fillStyle = '#b5ad9c'; g.fillRect(0, top, w, 7);
    g.fillStyle = 'rgba(0,0,0,0.25)'; for (let x = 0; x < w; x += 32) g.fillRect(x, top, 1.5, 7);
  });
}

// ---------------------------------------------------------------- water material
export function makeWaterMaterial() {
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uTime: { value: 0 }, uSun: { value: new THREE.Vector3(0.3, 0.6, -0.2) }, uSunCol: { value: new THREE.Color(1, 0.95, 0.85) },
    uSky: { value: new THREE.Color(0.62, 0.66, 0.68) }, uHorizon: { value: new THREE.Color(0.8, 0.76, 0.68) },
    uDeep: { value: new THREE.Color(0.10, 0.13, 0.11) }, uShallow: { value: new THREE.Color(0.2, 0.21, 0.16) },
    uChop: { value: 1.0 }, uNight: { value: 0 },
  }]);
  return new THREE.ShaderMaterial({
    uniforms, fog: true, side: THREE.DoubleSide,
    vertexShader: `
      varying vec3 vW;
      #include <fog_pars_vertex>
      void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; vec4 mv = viewMatrix*w; gl_Position = projectionMatrix*mv;
        #ifdef USE_FOG
        vFogDepth = -mv.z;
        #endif
      }`,
    fragmentShader: `
      uniform float uTime; uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uSky; uniform vec3 uHorizon; uniform vec3 uDeep; uniform vec3 uShallow; uniform float uChop; uniform float uNight;
      varying vec3 vW;
      #include <fog_pars_fragment>
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float n2(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
        return mix(mix(h21(i),h21(i+vec2(1,0)),u.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),u.x), u.y); }
      float hgt(vec2 p){ float t=uTime;
        float h = n2(p*0.08 + vec2(t*0.05, t*0.03))*0.6 + n2(p*0.22 - vec2(t*0.09, -t*0.06))*0.3 + n2(p*0.6 + vec2(t*0.21,t*0.13))*0.12;
        return h*uChop; }
      void main(){
        vec2 p = vW.xz; float e = 0.6;
        float h0 = hgt(p); vec3 n = normalize(vec3(-(hgt(p+vec2(e,0.))-h0)/e*0.9, 1.0, -(hgt(p+vec2(0.,e))-h0)/e*0.9));
        vec3 V = normalize(cameraPosition - vW);
        vec3 R = reflect(-V, n);
        float fres = 0.04 + 0.96*pow(1.0 - max(dot(n, V), 0.0), 5.0);
        vec3 sky = mix(uHorizon, uSky, clamp(R.y*1.6, 0.0, 1.0));
        vec3 base = mix(uDeep, uShallow, 0.35 + 0.3*n2(p*0.01));
        float diff = max(dot(n, normalize(uSun)), 0.0);
        vec3 col = base*(0.55 + 0.45*diff)*mix(vec3(1.0), uSunCol, 0.5);
        col = mix(col, sky*0.92, fres*0.62);
        float spec = pow(max(dot(R, normalize(uSun)), 0.0), 480.0) * (1.0-uNight);
        col += uSunCol*spec*0.55;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

// ---------------------------------------------------------------- building material with procedural windows
export function makeBuildingMaterial(state) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: false, roughness: 0.92, metalness: 0.0 });
  m.onBeforeCompile = sh => {
    sh.uniforms.uNight = state.uNight;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute float aKind; varying vec3 vLP; varying vec3 vON; varying float vKind; varying float vH; varying float vSeed;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vSeed = fract(instanceMatrix[3].x*0.137 + instanceMatrix[3].z*0.071);
      #else
        vec3 sc = vec3(1.0); vSeed = 0.3;
      #endif
      vLP = position*sc; vON = normal; vKind = aKind; vH = sc.y;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uNight; varying vec3 vLP; varying vec3 vON; varying float vKind; varying float vH; varying float vSeed;
      float hh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1)))*15731.7); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      float side = step(abs(vON.y), 0.5);
      float u = abs(vON.x) > 0.5 ? vLP.z : vLP.x;
      float win = 0.0; vec2 cid = vec2(0.0);
      if (vKind < 0.5) {           // warehouse: rows of small windows / loophole doors
        vec2 c = vec2(u/3.4, (vLP.y-0.8)/3.5); cid = floor(c); vec2 f = fract(c);
        win = step(0.32,f.x)*step(f.x,0.68)*step(0.22,f.y)*step(f.y,0.72)*step(1.5,vLP.y)*step(vLP.y, vH-1.2);
        float door = step(abs(fract(u/22.0)-0.5), 0.045)*step(1.0, vLP.y)*step(vLP.y, vH-1.0);
        win = max(win, door);
      } else if (vKind < 1.5) {    // terraced houses
        vec2 c = vec2(u/2.7, (vLP.y-0.5)/2.9); cid = floor(c); vec2 f = fract(c);
        win = step(0.35,f.x)*step(f.x,0.65)*step(0.25,f.y)*step(f.y,0.7)*step(0.6,vLP.y)*step(vLP.y, vH-0.6);
      } else if (vKind < 2.5) {    // transit shed: clerestory band + doors
        vec2 c = vec2(u/6.0, 1.0); cid = floor(c); vec2 f = fract(c);
        win = step(vH-2.2, vLP.y)*step(vLP.y, vH-0.9)*step(0.1,f.x)*step(f.x,0.9);
        win = max(win, step(abs(fract(u/14.0)-0.5), 0.17)*step(vLP.y, 4.5));
      } else if (vKind < 3.5) {    // industrial
        vec2 c = vec2(u/5.0, (vLP.y-1.0)/4.2); cid = floor(c); vec2 f = fract(c);
        win = step(0.18,f.x)*step(f.x,0.82)*step(0.2,f.y)*step(f.y,0.75)*step(2.0,vLP.y)*step(vLP.y, vH-1.0);
      } else if (vKind < 4.5) {    // timber stack: plank lines
        float pl = step(0.82, fract(vLP.y/0.32)); diffuseColor.rgb *= 1.0 - pl*0.35*side;
        float ends = step(0.9, fract(u/2.8)); diffuseColor.rgb *= 1.0 - ends*0.15*side;
      } else {                     // deal shed: open sides
        float gap = step(0.25, fract(u/5.5))*step(0.6, vLP.y)*step(vLP.y, vH-1.0);
        win = gap*0.9;
      }
      float soot = smoothstep(0.0, 6.0, vLP.y);
      diffuseColor.rgb *= mix(0.78, 1.0, soot);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05,0.05,0.055), win*side*0.88);
      float lit = step(0.72, hh(cid + vSeed*91.0)) * win * side * uNight;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += vec3(1.0, 0.68, 0.32)*lit*1.4;`);
  };
  return m;
}

// ---------------------------------------------------------------- crane & lamp templates
function craneGeometry(luff = 0.75) {
  const g = new GB(), C = 0x34312d, C2 = 0x4a4540;
  for (const [x, z] of [[-3, -3], [3, -3], [3, 3], [-3, 3]]) g.box(0.6, 8, 0.6, x, 4, z, C);
  g.box(7, 0.8, 0.8, 0, 7.6, -3, C); g.box(7, 0.8, 0.8, 0, 7.6, 3, C); g.box(0.8, 0.8, 7, -3, 7.6, 0, C); g.box(0.8, 0.8, 7, 3, 7.6, 0, C);
  g.cyl(1.6, 1.6, 0.8, 0, 8.4, 0, C, 10);
  g.box(5.5, 4, 3.6, -0.5, 10.8, 0, C2);
  g.box(2.5, 2.2, 3.8, -3.8, 9.9, 0, 0x2a2826);
  g.box(0.6, 6, 0.6, 1.2, 15.5, -1, C); g.box(0.6, 6, 0.6, 1.2, 15.5, 1, C);
  const L = 26, tx = 2.2 + Math.cos(luff) * L, ty = 10 + Math.sin(luff) * L;
  g.spar([2.2, 10, -1.0], [tx, ty, 0], 0.32, C, 4); g.spar([2.2, 10, 1.0], [tx, ty, 0], 0.32, C, 4);
  g.spar([1.2, 18.4, 0], [tx, ty, 0], 0.08, C, 3);
  g.spar([tx, ty, 0], [tx, Math.max(4, ty - 16), 0], 0.05, 0x222222, 3);
  g.box(0.6, 0.8, 0.6, tx, Math.max(4, ty - 16), 0, 0x222222);
  return g.build();
}

const LAMP_LANTERN_Y = 4.81;
const RIDE_HEIGHT = { liner: 26, tramp: 20, collier: 17, coaster: 14, barque: 24, schooner: 15, tug: 9, sbarge: 13, lighter: 3 };

function lampGeometry() {
  const g = new GB(), IRON = 0x1e2124, GLASS = 0xd8ceb0;
  g.cyl(0.22, 0.28, 0.7, 0, 0.35, 0, IRON, 6);
  g.cyl(0.08, 0.13, 3.6, 0, 2.5, 0, IRON, 6);
  g.box(0.7, 0.06, 0.06, 0, 3.9, 0, IRON);
  g.cyl(0.24, 0.12, 0.24, 0, 4.42, 0, IRON, 6);
  g.cyl(0.26, 0.18, 0.54, 0, LAMP_LANTERN_Y, 0, GLASS, 4);
  g.cyl(0.05, 0.30, 0.26, 0, 5.21, 0, IRON, 4);
  g.cyl(0.02, 0.04, 0.16, 0, 5.42, 0, IRON, 4);
  return g.build();
}

function makeGlowPoints(positions, state, size, coreCol, haloCol, dynamic = false) {
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  if (dynamic) posAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uScale: { value: 800 },
    uSize: { value: size },
    uNight: { value: 0 },
    uCore: { value: new THREE.Color(coreCol) },
    uHalo: { value: new THREE.Color(haloCol) },
  }]);
  const mat = new THREE.ShaderMaterial({
    uniforms, fog: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      uniform float uScale; uniform float uSize; uniform float uNight;
      varying float vFade;
      #include <fog_pars_vertex>
      void main() {
        if (uNight <= 0.01) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          vFade = 0.0;
          #ifdef USE_FOG
          vFogDepth = 0.0;
          #endif
          return;
        }
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float px = uSize * uScale / max(1.0, -mv.z);
        gl_PointSize = clamp(px, 2.2, 180.0);
        vFade = smoothstep(0.01, 0.45, uNight) * clamp(px / 2.2, 0.25, 1.0);
        #ifdef USE_FOG
        vFogDepth = -mv.z;
        #endif
      }`,
    fragmentShader: `
      uniform float uNight; uniform vec3 uCore; uniform vec3 uHalo;
      varying float vFade;
      #include <fog_pars_fragment>
      void main() {
        if (uNight <= 0.01) discard;
        vec2 d = gl_PointCoord - 0.5;
        float r2 = dot(d, d) * 4.0;
        if (r2 > 1.0) discard;
        float r = sqrt(r2);
        float core = exp(-r2 * 10.0);
        float halo = pow(1.0 - r, 2.2) * 0.48;
        float fogAtten = 1.0;
        #ifdef USE_FOG
          #ifdef FOG_EXP2
            float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          #else
            float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
          #endif
          fogAtten = 1.0 - fogFactor;
        #endif
        float alpha = (core + halo) * vFade * fogAtten;
        vec3 col = mix(uHalo, uCore, core);
        gl_FragColor = vec4(col, alpha);
      }`,
  });
  mat.uniforms.uNight = state.uNight;
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  const sz = new THREE.Vector2();
  pts.onBeforeRender = (renderer, _sc, camera) => {
    if (!camera.isPerspectiveCamera) return;
    renderer.getDrawingBufferSize(sz);
    mat.uniforms.uScale.value = sz.y * 0.5 / Math.tan(camera.fov * Math.PI / 360);
  };
  return pts;
}

function sampleGasLamps(W, grid, buildings) {
  const inBuilding = (x, z) => {
    for (const b of buildings) {
      const dx = x - b.x, dz = z - b.z;
      if (Math.abs(dx) > b.L + b.D || Math.abs(dz) > b.L + b.D) continue;
      const ca = Math.cos(b.a), sa = Math.sin(b.a);
      if (Math.abs(dx * ca + dz * sa) < b.L / 2 + 0.5 && Math.abs(-dx * sa + dz * ca) < b.D / 2 + 0.5) return true;
    }
    return false;
  };
  const raw = [];
  const off = 2.5;
  const tryAdd = (x, z, ang) => { if (grid.regionAt(x, z) === 0 && !inBuilding(x, z)) raw.push({ x, z, ang }); };

  // 1. locks (both banks, staggered so narrow locks keep lamps on both sides)
  for (const Lk of W.locks) {
    const a = Lk.start, b = Lk.end;
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
    if (L < 10) continue;
    const ux = dx / L, uz = dz / L, nx = -uz, nz = ux, ang = Math.atan2(uz, ux);
    const lOff = Lk.width / 2 + off, n = Math.max(2, Math.round(L / 52));
    for (const sgn of [-1, 1]) {
      const shift = sgn > 0 ? 0.25 : 0.75;
      for (let k = 0; k < n; k++) {
        const t = (k + shift) * L / n;
        if (t < 4 || t > L - 4) continue;
        tryAdd(a[0] + ux * t + nx * lOff * sgn, a[1] + uz * t + nz * lOff * sgn, ang);
      }
    }
  }
  // 2. docks quay edges
  for (const d of W.docks) {
    const poly = d.poly;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
      if (L < 18) continue;
      const ux = dx / L, uz = dz / L, nx = -uz, nz = ux, ang = Math.atan2(uz, ux);
      const n = Math.max(1, Math.round(L / 60));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) * L / n, bx = a[0] + ux * t, bz = a[1] + uz * t;
        const rP = grid.regionAt(bx + nx * off, bz + nz * off), rM = grid.regionAt(bx - nx * off, bz - nz * off);
        const rPf = grid.regionAt(bx + nx * 6, bz + nz * 6), rMf = grid.regionAt(bx - nx * 6, bz - nz * 6);
        if (rP === 0 && rM !== 0) tryAdd(bx + nx * off, bz + nz * off, ang);
        else if (rM === 0 && rP !== 0) tryAdd(bx - nx * off, bz - nz * off, ang);
        else if (rPf === 0 && rMf !== 0) tryAdd(bx + nx * off, bz + nz * off, ang);
        else if (rMf === 0 && rPf !== 0) tryAdd(bx - nx * off, bz - nz * off, ang);
      }
    }
  }
  // 3. riverfront buildings edges
  for (const b of W.buildings) {
    const [cx, cz, L, D, , a] = b;
    const pts = rectPts(cx, cz, L, D, a, 0);
    for (let i = 0; i < 4; i++) {
      const p1 = pts[i], p2 = pts[(i + 1) % 4];
      const dx = p2[0] - p1[0], dz = p2[1] - p1[1], el = Math.hypot(dx, dz);
      if (el < 24) continue;
      const ux = dx / el, uz = dz / el, ang = Math.atan2(uz, ux);
      let nx = -uz, nz = ux;
      const mx = (p1[0] + p2[0]) / 2, mz = (p1[1] + p2[1]) / 2;
      if ((mx - cx) * nx + (mz - cz) * nz < 0) { nx = -nx; nz = -nz; }
      if (grid.regionAt(mx + nx * 12, mz + nz * 12) !== 1 && grid.regionAt(mx + nx * 24, mz + nz * 24) !== 1) continue;
      const n = Math.max(1, Math.round(el / 60));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) * el / n;
        tryAdd(p1[0] + ux * t + nx * off, p1[1] + uz * t + nz * off, ang);
      }
    }
  }
  // spatial hash deduplication (~30 m min spacing)
  const minDist = 30, d2 = minDist * minDist, buckets = new Map(), kept = [];
  for (const p of raw) {
    const gx = Math.floor(p.x / minDist), gz = Math.floor(p.z / minDist);
    let ok = true;
    for (let ix = gx - 1; ix <= gx + 1 && ok; ix++) {
      for (let iz = gz - 1; iz <= gz + 1 && ok; iz++) {
        const arr = buckets.get(`${ix},${iz}`);
        if (!arr) continue;
        for (const q of arr) if ((p.x - q.x) ** 2 + (p.z - q.z) ** 2 < d2) { ok = false; break; }
      }
    }
    if (ok) {
      kept.push(p);
      const key = `${gx},${gz}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(p);
    }
  }
  return kept;
}

// ---------------------------------------------------------------- main build
export function buildWorld(W, scene, state) {
  const out = { meshes: {} };
  const shadowObjs = [];

  // land
  const groundTex = groundTexture();
  const landMat = new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.97, color: 0xb8ab98 });
  const landGeos = [];
  for (const rings of W.land_rings) {
    const sh = new THREE.Shape(rings[0].map(p => new THREE.Vector2(p[0], -p[1])));
    for (let k = 1; k < rings.length; k++) sh.holes.push(new THREE.Path(rings[k].map(p => new THREE.Vector2(p[0], -p[1]))));
    const g = new THREE.ShapeGeometry(sh); g.rotateX(-Math.PI / 2); landGeos.push(g);
  }
  const landGeo = mergeGeometries(landGeos);
  { const P = landGeo.attributes.position, uv = new Float32Array(P.count * 2);
    for (let i = 0; i < P.count; i++) { uv[i * 2] = P.getX(i) / 180; uv[i * 2 + 1] = P.getZ(i) / 180; }
    landGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }
  const land = new THREE.Mesh(landGeo, landMat); land.position.y = QUAY; land.receiveShadow = true; scene.add(land);

  // quay walls
  const wv = [], wuv = [], wi = [];
  for (const rings of W.land_rings) for (const r of rings) {
    let acc = 0;
    for (let k = 0; k < r.length; k++) {
      const a = r[k], b = r[(k + 1) % r.length];
      if ((Math.abs(a[0]) > 20900 || Math.abs(a[1]) > 14900) && (Math.abs(b[0]) > 20900 || Math.abs(b[1]) > 14900)) continue;
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const base = wv.length / 3;
      wv.push(a[0], -16, a[1], b[0], -16, b[1], b[0], QUAY, b[1], a[0], QUAY, a[1]);
      wuv.push(acc / 8, 0, (acc + L) / 8, 0, (acc + L) / 8, 1, acc / 8, 1); acc += L;
      wi.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wv, 3)); wallGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wuv, 2)); wallGeo.setIndex(wi); wallGeo.computeVertexNormals();
  const walls = new THREE.Mesh(wallGeo, new THREE.MeshStandardMaterial({ map: wallTexture(), roughness: 0.95, side: THREE.DoubleSide }));
  walls.receiveShadow = true; scene.add(walls);

  // river bed
  const bv = W.bed.v, bedGeo = new THREE.BufferGeometry();
  bedGeo.setAttribute('position', new THREE.Float32BufferAttribute(bv, 3)); bedGeo.setIndex(W.bed.i); bedGeo.computeVertexNormals();
  { const n = bv.length / 3, col = new Float32Array(n * 3), c = new THREE.Color();
    for (let i = 0; i < n; i++) { const y = bv[i * 3 + 1]; c.setRGB(0.24 + 0.08 * Math.max(0, (y + 6) / 5), 0.21 + 0.06 * Math.max(0, (y + 6) / 5), 0.16); col.set([c.r, c.g, c.b], i * 3); }
    bedGeo.setAttribute('color', new THREE.BufferAttribute(col, 3)); }
  const bed = new THREE.Mesh(bedGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.0 }));
  bed.receiveShadow = true; scene.add(bed);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80000, 80000), new THREE.MeshStandardMaterial({ color: 0x2a261f, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -16; scene.add(floor);

  // water
  const waterMat = makeWaterMaterial(); out.waterMat = waterMat;
  const flat = m => { const v = m.v, p = new Float32Array(v.length / 2 * 3); for (let i = 0; i < v.length / 2; i++) { p[i * 3] = v[i * 2]; p[i * 3 + 1] = 0; p[i * 3 + 2] = v[i * 2 + 1]; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setIndex(m.i); g.computeBoundingSphere(); return g; };
  const riverWater = new THREE.Mesh(flat(W.river_water), waterMat); scene.add(riverWater); out.riverWater = riverWater;
  const dockWater = new THREE.Mesh(flat(W.dock_water), waterMat); dockWater.position.y = DOCK_LEVEL; scene.add(dockWater);

  // ------------------------------------------------ grids
  const grid = new Grid(-7000, -2600, 8200, 2700, 3.5);
  const setR = v => k => { grid.region[k] = v; };
  const rasterMesh = (m, v) => { const V = m.v, I = m.i; for (let t = 0; t < I.length; t += 3) grid.tri(V[I[t] * 2], V[I[t] * 2 + 1], V[I[t + 1] * 2], V[I[t + 1] * 2 + 1], V[I[t + 2] * 2], V[I[t + 2] * 2 + 1], setR(v)); };
  rasterMesh(W.river_water, 1); rasterMesh(W.dock_water, 2);
  W.locks.forEach((L, i) => grid.quad(segRect(L.g1, L.g2, L.width), setR(10 + i)));
  // bed heights
  { const V = W.bed.v, I = W.bed.i;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      grid.tri(V[a], V[a + 2], V[b], V[b + 2], V[c], V[c + 2], (k, w0, w1, w2) => { grid.bed[k] = Math.round((V[a + 1] * w0 + V[b + 1] * w1 + V[c + 1] * w2) * 10); });
    } }
  out.grid = grid;

  // ------------------------------------------------ buildings (instanced boxes + roofs)
  const bmat = makeBuildingMaterial(state);
  const boxGeo = new THREE.BoxGeometry(1, 1, 1); boxGeo.translate(0, 0.5, 0);
  const roofGeo = (() => { const s = new THREE.Shape([new THREE.Vector2(-0.5, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 1)]);
    const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }); g.translate(0, 0, -0.5); g.rotateY(Math.PI / 2); return g; })();
  const all = [];
  const KIND = { wh: 0, house: 1, shed: 2, ind: 3, timber: 4, deal: 5 };
  const R = rnd(11);
  for (const b of W.buildings) all.push({ x: b[0], z: b[1], L: b[2], D: b[3], h: b[4], a: b[5], k: KIND[b[6]] });
  for (const b of W.houses) all.push({ x: b[0], z: b[1], L: b[2], D: b[3], h: b[4], a: b[5], k: 1 });
  for (const b of W.timber) all.push({ x: b[0], z: b[1], L: b[2], D: b[3], h: b[4], a: b[5], k: 4 });
  const bodies = new THREE.InstancedMesh(boxGeo, bmat, all.length);
  const kindAttr = new Float32Array(all.length);
  const roofsList = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  const brick = [0x8a6f55, 0x7d6450, 0x95775a, 0x6e5a48, 0x9a8466, 0x86553f, 0x7a4a38];
  const houseC = [0x6e5a4a, 0x7a6450, 0x5e5044, 0x806652, 0x6a4e40];
  all.forEach((b, i) => {
    q.setFromAxisAngle(up, -b.a);
    m4.compose(new THREE.Vector3(b.x, QUAY, b.z), q, new THREE.Vector3(b.L, b.h, b.D));
    bodies.setMatrixAt(i, m4); kindAttr[i] = b.k;
    if (b.k === 0) col.setHex(brick[(R() * brick.length) | 0]);
    else if (b.k === 1) col.setHex(houseC[(R() * houseC.length) | 0]);
    else if (b.k === 2) col.setHex(R() < 0.5 ? 0x8d8a82 : 0x9c968a);
    else if (b.k === 3) col.setHex(R() < 0.5 ? 0x6b5d50 : 0x7a7064);
    else if (b.k === 4) col.setRGB(0.78 + R() * 0.1, 0.66 + R() * 0.08, 0.46 + R() * 0.08);
    else col.setHex(0x6e5a44);
    col.multiplyScalar(0.92 + R() * 0.16);
    bodies.setColorAt(i, col);
    if (b.k !== 4) roofsList.push(b);
  });
  boxGeo.setAttribute('aKind', new THREE.InstancedBufferAttribute(kindAttr, 1));
  bodies.castShadow = true; bodies.receiveShadow = true; scene.add(bodies);
  const roofs = new THREE.InstancedMesh(roofGeo, new THREE.MeshStandardMaterial({ roughness: 0.85 }), roofsList.length);
  roofsList.forEach((b, i) => {
    const rh = b.k === 1 ? 2.8 : b.k === 0 ? (b.D > 34 ? 0.01 : 3.5) : b.k === 2 ? 2.2 : b.k === 5 ? 3.5 : 1.6;
    q.setFromAxisAngle(up, -b.a);
    m4.compose(new THREE.Vector3(b.x, QUAY + b.h, b.z), q, new THREE.Vector3(b.L, rh, b.D));
    roofs.setMatrixAt(i, m4);
    col.setHex(b.k === 2 ? 0x8a8a86 : b.k === 5 ? 0x5a5048 : (R() < 0.5 ? 0x4a4c50 : 0x575250));
    roofs.setColorAt(i, col);
  });
  roofs.castShadow = true; roofs.receiveShadow = true; scene.add(roofs);
  out.buildings = all;

  // cranes
  const cgeo = [craneGeometry(0.85), craneGeometry(0.55)];
  const cmat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.2 });
  cgeo.forEach((g, gi) => {
    const list = W.cranes.filter((c, i) => i % 2 === gi);
    const im = new THREE.InstancedMesh(g, cmat, list.length);
    list.forEach((c, i) => { q.setFromAxisAngle(up, -c[2]); m4.compose(new THREE.Vector3(c[0], QUAY, c[1]), q, new THREE.Vector3(1, 1, 1)); im.setMatrixAt(i, m4); });
    im.castShadow = true; scene.add(im);
  });

  // quay & lock gas lamps
  const lamps = sampleGasLamps(W, grid, all);
  const lampMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.3 });
  lampMat.onBeforeCompile = sh => {
    sh.uniforms.uNight = state.uNight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vLantern;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLantern = step(4.55, position.y) * step(position.y, 5.07);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying float vLantern;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.72, 0.30) * vLantern * smoothstep(0.01, 0.45, uNight) * 2.0;');
  };
  const lampMesh = new THREE.InstancedMesh(lampGeometry(), lampMat, lamps.length);
  const lampPos = new Float32Array(lamps.length * 3);
  lamps.forEach((p, i) => {
    q.setFromAxisAngle(up, -p.ang);
    m4.compose(new THREE.Vector3(p.x, QUAY, p.z), q, new THREE.Vector3(1, 1, 1));
    lampMesh.setMatrixAt(i, m4);
    lampPos[i * 3] = p.x;
    lampPos[i * 3 + 1] = QUAY + LAMP_LANTERN_Y;
    lampPos[i * 3 + 2] = p.z;
  });
  scene.add(lampMesh);
  const lampGlow = makeGlowPoints(lampPos, state, 6.5, 0xffe8a0, 0xffa638);
  scene.add(lampGlow);
  out.lamps = lampMesh; out.lampGlow = lampGlow;

  // moored shipping
  const shipMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
  out.shipMat = shipMat;
  const royPolys = (W.docks || []).filter(d => d.sys === 'roy').map(d => d.poly);
  const inRoyalDocks = (x, z) => royPolys.some(poly => pointInPoly(x, z, poly));
  const groups = new Map();
  const VAR = { liner: 5, tramp: 4, coaster: 3, collier: 2, lighter: 3, tug: 3 };
  let royLinerIdx = 0;
  W.ships.forEach((s, i) => {
    const t = s[3], where = s[6];
    let key, v = (i * 7 + 3) % (VAR[t] || 1), livery = null;
    if (t === 'liner' && ROYAL_DOCKS_LIVERIES?.length && inRoyalDocks(s[0], s[1])) {
      const livIdx = royLinerIdx++ % ROYAL_DOCKS_LIVERIES.length;
      livery = ROYAL_DOCKS_LIVERIES[livIdx];
      const liveryKey = livery.key ?? livery.id ?? livIdx;
      key = `liner|roy|${liveryKey}|${where}`;
    } else {
      key = `${t}|${v}|${where}`;
    }
    if (!groups.has(key)) groups.set(key, { t, v, where, livery, list: [] });
    groups.get(key).list.push(s);
    // static obstacle
    grid.poly(rectPts(s[0], s[1], s[4], s[5], s[2], 0.5), k => { grid.block[k] = 1; });
  });
  out.riverShips = [];
  for (const { t, v, where, livery, list } of groups.values()) {
    const geo = livery ? makeByType(t, 0, null, { livery }) : makeByType(t, v);
    const im = new THREE.InstancedMesh(geo, shipMat, list.length);
    const [L0, B0] = NOMINAL[t];
    list.forEach((s, i) => {
      q.setFromAxisAngle(up, -s[2]);
      m4.compose(new THREE.Vector3(s[0], DOCK_LEVEL, s[1]), q, new THREE.Vector3(s[4] / L0, 1, s[5] / B0));
      im.setMatrixAt(i, m4);
    });
    im.castShadow = true; im.receiveShadow = true; scene.add(im);
    if (where === 'r') out.riverShips.push({ im, list, draft: DRAFT[t], L0, B0 });
  }
  // moored-vessel riding lights
  const ridePos = new Float32Array(W.ships.length * 3);
  const riverLights = [];
  W.ships.forEach((s, i) => {
    const h = RIDE_HEIGHT[s[3]] ?? 12;
    ridePos[i * 3] = s[0];
    ridePos[i * 3 + 1] = DOCK_LEVEL + h;
    ridePos[i * 3 + 2] = s[1];
    if (s[6] === 'r') riverLights.push({ idx: i, x: s[0], z: s[1], draft: DRAFT[s[3]] ?? 4, h });
  });
  const rideGlow = makeGlowPoints(ridePos, state, 4.5, 0xfff8e4, 0xffdfa0, true);
  scene.add(rideGlow);
  out.ridingLights = rideGlow;

  // floating timber rafts
  const raftGeo = new THREE.BoxGeometry(1, 0.7, 1);
  const rafts = new THREE.InstancedMesh(raftGeo, new THREE.MeshStandardMaterial({ color: 0x9a7c55, roughness: 0.9 }), W.rafts.length);
  W.rafts.forEach((r, i) => { q.setFromAxisAngle(up, -r[2]); m4.compose(new THREE.Vector3(r[0], DOCK_LEVEL + 0.1, r[1]), q, new THREE.Vector3(r[3], 1, r[4])); rafts.setMatrixAt(i, m4); });
  scene.add(rafts);

  out.updateRiverShips = (tide) => {
    for (const g of out.riverShips) {
      g.list.forEach((s, i) => {
        const bedY = grid.bedAt(s[0], s[1]);
        const y = Math.max(tide, bedY + g.draft * 0.85);
        q.setFromAxisAngle(up, -s[2]);
        m4.compose(new THREE.Vector3(s[0], y, s[1]), q, new THREE.Vector3(s[4] / g.L0, 1, s[5] / g.B0));
        g.im.setMatrixAt(i, m4);
      });
      g.im.instanceMatrix.needsUpdate = true;
    }
    for (const rl of riverLights) {
      const bedY = grid.bedAt(rl.x, rl.z);
      ridePos[rl.idx * 3 + 1] = Math.max(tide, bedY + rl.draft * 0.85) + rl.h;
    }
    rideGlow.geometry.attributes.position.needsUpdate = true;
  };
  return out;
}
