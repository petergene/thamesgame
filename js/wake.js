// Dynamic Kelvin V-wake (~19.5 deg diverging arms) and persistent stern wash on the water surface.
import * as THREE from 'three';

const KELVIN_TAN = Math.tan(19.47122 * Math.PI / 180); // ~0.35355 = tan(arcsin(1/3))
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class WakeSystem {
  constructor(scene, maxQuads = 6000) {
    this.maxQuads = maxQuads;
    this.trails = new Map();
    const nv = maxQuads * 4;
    this.pos = new Float32Array(nv * 3);
    this.uv = new Float32Array(nv * 2);
    this.alpha = new Float32Array(nv);
    this.kind = new Float32Array(nv);

    const idx = new Uint32Array(maxQuads * 6);
    for (let q = 0; q < maxQuads; q++) {
      const v = q * 4, i = q * 6;
      idx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], i);
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aUv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aKind', new THREE.BufferAttribute(this.kind, 1).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setDrawRange(0, 0);
    this.geo = g;

    this.mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uTime: { value: 0 },
        uLight: { value: 1 },
      }]),
      fog: true,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `
        attribute vec2 aUv;
        attribute float aAlpha;
        attribute float aKind;
        varying vec2 vUv;
        varying float vAlpha;
        varying float vKind;
        varying vec2 vW;
        #include <fog_pars_vertex>
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vW = w.xz;
          vUv = aUv;
          vAlpha = aAlpha;
          vKind = aKind;
          vec4 mv = viewMatrix * w;
          gl_Position = projectionMatrix * mv;
          #ifdef USE_FOG
          vFogDepth = -mv.z;
          #endif
        }`,
      fragmentShader: `
        uniform float uTime;
        uniform float uLight;
        varying vec2 vUv;
        varying float vAlpha;
        varying float vKind;
        varying vec2 vW;
        #include <fog_pars_fragment>
        float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n2(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x),
                     mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
        }
        void main() {
          float cross = exp(-vUv.x * vUv.x * 3.4);
          float foam;
          if (vKind < 0.5) {
            // Diverging Kelvin wave crest: feathered echelon ripples + broken whitewater
            float n = n2(vW * 0.28 + vec2(uTime * 0.18, -uTime * 0.12));
            float ripple = 0.72 + 0.28 * sin(vUv.y * 26.0 - uTime * 2.2 + vUv.x * 3.0);
            foam = cross * mix(0.6, 1.15, n) * ripple;
          } else {
            // Stern propeller & hull wash: turbulent aerated foam trail
            float nA = n2(vW * 0.35 + vec2(-uTime * 0.14, uTime * 0.1));
            float nB = n2(vW * 0.85 - vec2(uTime * 0.22, uTime * 0.18));
            foam = cross * (0.48 + 0.52 * nA * 0.7 + 0.3 * nB);
          }
          float a = clamp(vAlpha * foam, 0.0, 0.78);
          if (a < 0.005) discard;
          vec3 dayCol = vKind < 0.5 ? vec3(0.93, 0.94, 0.90) : vec3(0.88, 0.90, 0.86);
          vec3 nightCol = vec3(0.32, 0.38, 0.44);
          vec3 col = mix(nightCol, dayCol, clamp(uLight, 0.0, 1.0));
          gl_FragColor = vec4(col, a);
          #include <fog_fragment>
        }`,
    });

    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
  }

  clear(id) {
    if (id !== undefined) this.trails.delete(id);
    else this.trails.clear();
  }

  update(dt, vessels, waterY, timeSec = 0) {
    this.mat.uniforms.uTime.value = timeSec;

    // 1. Age existing nodes when simulation time advances
    if (dt > 0) {
      for (const [id, list] of this.trails) {
        for (let i = list.length - 1; i >= 0; i--) {
          list[i].age += dt;
          if (list[i].age >= list[i].life) list.splice(i, 1);
        }
        if (list.length === 0) this.trails.delete(id);
      }

      // 2. Emit new wake nodes for moving vessels
      for (const v of vessels) {
        const absSpd = Math.abs(v.speed);
        if (absSpd < 0.28) continue;
        const wy = waterY(v.x, v.z);
        if (wy === null) continue;

        let list = this.trails.get(v.id);
        if (!list) { list = []; this.trails.set(v.id, list); }

        const stepDist = clamp(v.B * 0.45, 2.8, 7.5);
        const last = list.length ? list[list.length - 1] : null;
        if (!last || Math.hypot(v.x - last.x, v.z - last.z) >= stepDist) {
          const dir = v.speed >= 0 ? 1 : -1;
          const ch = Math.cos(v.h), sh = Math.sin(v.h);
          const nx = -sh, nz = ch;
          const bx = v.x + ch * v.L * 0.34 * dir;
          const bz = v.z + sh * v.L * 0.34 * dir;
          const sx = v.x - ch * v.L * 0.48 * dir;
          const sz = v.z - sh * v.L * 0.48 * dir;
          const spdNorm = clamp((absSpd - 0.25) / 3.8, 0, 1);
          const sizeK = clamp(v.B / 10, 0.5, 1.35);
          const alpha = clamp(0.18 + 0.46 * spdNorm * sizeK, 0, 0.65);
          const life = clamp(6.5 + v.B * 0.55 + absSpd * 0.85, 7, 20);
          list.push({
            x: v.x, z: v.z,
            bx, bz, sx, sz,
            nx, nz, wy,
            speed: absSpd,
            beam: v.B,
            alpha,
            life,
            age: 0,
            dist: last ? last.dist + Math.hypot(v.x - last.x, v.z - last.z) : 0,
          });
          if (list.length > 56) list.shift();
        }
      }
    }

    // 3. Emit dynamic quads into vertex buffers
    let q = 0;
    const P = this.pos, UV = this.uv, A = this.alpha, K = this.kind;
    const pushQuad = (ax0, ay0, az0, ax1, ay1, az1, bx0, by0, bz0, bx1, by1, bz1, va, vb, aa, ab, kind) => {
      if (q >= this.maxQuads) return;
      const v = q * 4;
      P.set([
        ax0, ay0, az0,
        ax1, ay1, az1,
        bx0, by0, bz0,
        bx1, by1, bz1,
      ], v * 3);
      UV.set([-1, va, 1, va, -1, vb, 1, vb], v * 2);
      A.set([aa, aa, ab, ab], v);
      K.set([kind, kind, kind, kind], v);
      q++;
    };

    for (const list of this.trails.values()) {
      const n = list.length;
      if (n < 2) continue;

      for (let i = 0; i < n - 1 && q + 3 <= this.maxQuads; i++) {
        const a = list[i], b = list[i + 1];
        if (Math.hypot(b.x - a.x, b.z - a.z) > 85) continue; // skip teleport / large jumps

        const ta = a.age / a.life, tb = b.age / b.life;
        const fadeA = a.alpha * Math.min(1, a.age * 3.5 + 0.08) * Math.pow(Math.max(0, 1 - ta), 1.4);
        const fadeB = b.alpha * Math.min(1, b.age * 3.5 + 0.08) * Math.pow(Math.max(0, 1 - tb), 1.4);
        if (fadeA < 0.01 && fadeB < 0.01) continue;

        const ya = a.wy + 0.08, yb = b.wy + 0.08;

        // Diverging Kelvin arms (port s = -1, starboard s = +1)
        const latA = a.beam * 0.34 + a.speed * a.age * KELVIN_TAN;
        const latB = b.beam * 0.34 + b.speed * b.age * KELVIN_TAN;
        const hwA = clamp(a.beam * 0.14 + a.age * 0.24, 0.9, a.beam * 0.78);
        const hwB = clamp(b.beam * 0.14 + b.age * 0.24, 0.9, b.beam * 0.78);

        for (const s of [-1, 1]) {
          const cax = a.bx + a.nx * s * latA, caz = a.bz + a.nz * s * latA;
          const cbx = b.bx + b.nx * s * latB, cbz = b.bz + b.nz * s * latB;
          const wA = waterY(cax, caz) !== null ? fadeA : 0;
          const wB = waterY(cbx, cbz) !== null ? fadeB : 0;
          if (wA < 0.01 && wB < 0.01) continue;
          pushQuad(
            cax - a.nx * hwA, ya, caz - a.nz * hwA,
            cax + a.nx * hwA, ya, caz + a.nz * hwA,
            cbx - b.nx * hwB, yb, cbz - b.nz * hwB,
            cbx + b.nx * hwB, yb, cbz + b.nz * hwB,
            a.dist * 0.05, b.dist * 0.05, wA, wB, 0
          );
        }

        // Persistent stern wash
        const shwA = a.beam * 0.24 + a.age * 0.22;
        const shwB = b.beam * 0.24 + b.age * 0.22;
        const saA = fadeA * 0.68, saB = fadeB * 0.68;
        pushQuad(
          a.sx - a.nx * shwA, ya + 0.01, a.sz - a.nz * shwA,
          a.sx + a.nx * shwA, ya + 0.01, a.sz + a.nz * shwA,
          b.sx - b.nx * shwB, yb + 0.01, b.sz - b.nz * shwB,
          b.sx + b.nx * shwB, yb + 0.01, b.sz + b.nz * shwB,
          a.dist * 0.05, b.dist * 0.05, saA, saB, 1
        );
      }
    }

    this.geo.setDrawRange(0, q * 6);
    if (q > 0) {
      this.geo.attributes.position.needsUpdate = true;
      this.geo.attributes.aUv.needsUpdate = true;
      this.geo.attributes.aAlpha.needsUpdate = true;
      this.geo.attributes.aKind.needsUpdate = true;
    }
  }
}
