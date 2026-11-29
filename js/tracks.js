// Dashed lines on the water, like lines plotted on a chart: past tracks, planned courses, avoiding manoeuvres.
import * as THREE from 'three';

export class TrackRibbons {
  constructor(scene, maxSeg = 7000, renderOrder = 2) {
    this.maxSeg = maxSeg;
    const nv = maxSeg * 4;
    this.pos = new Float32Array(nv * 3); this.dist = new Float32Array(nv); this.alpha = new Float32Array(nv); this.col = new Float32Array(nv * 3); this.dash = new Float32Array(nv * 2);
    const idx = new Uint32Array(maxSeg * 6);
    for (let s = 0; s < maxSeg; s++) { const v = s * 4, i = s * 6; idx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], i); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aDist', new THREE.BufferAttribute(this.dist, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aDash', new THREE.BufferAttribute(this.dash, 2).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1)); g.setDrawRange(0, 0);
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uLight: { value: 1 } }]),
      fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `attribute float aDist; attribute float aAlpha; attribute vec3 aColor; attribute vec2 aDash; varying float vD; varying float vA; varying vec3 vC; varying vec2 vS;
        #include <fog_pars_vertex>
        void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv; vD=aDist; vA=aAlpha; vC=aColor; vS=aDash;
        #ifdef USE_FOG
        vFogDepth = -mv.z;
        #endif
        }`,
      fragmentShader: `uniform float uLight; varying float vD; varying float vA; varying vec3 vC; varying vec2 vS;
        #include <fog_pars_fragment>
        void main(){ if (fract(vD / vS.x) > vS.y) discard; gl_FragColor = vec4(vC*mix(0.55,1.0,uLight), vA);
          #include <fog_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = renderOrder; scene.add(this.mesh);
  }
  // lists: [{ pts: [[x,z,dist,(flag)]|null...], head: [x,z,dist], width, color, max,
  //           dash: [period, duty] (default 18 m, 0.56), fade: true (older = fainter) or a fixed alpha,
  //           alt: [color for flag 1, color for flag 2] (segments recorded while manoeuvring) }]
  update(lists, waterY) {
    let s = 0; const P = this.pos, D = this.dist, A = this.alpha, C = this.col, S = this.dash;
    for (const L of lists) {
      const src = L.pts.length > L.max ? L.pts.slice(L.pts.length - L.max) : L.pts.slice();
      if (L.head) src.push(L.head);
      const n = src.length; if (n < 2) continue;
      const hw = L.width / 2, per = L.dash ? L.dash[0] : 18, duty = L.dash ? L.dash[1] : 0.56, fade = L.fade !== false;
      const lift = L.lift || 0.35;
      for (let i = 0; i < n - 1 && s < this.maxSeg; i++) {
        const a = src[i], b = src[i + 1]; if (!a || !b) continue;
        const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz); if (len < 0.5 || len > 80) continue;
        const nx = -dz / len * hw, nz = dx / len * hw;
        const ya = waterY(a[0], a[1]), yb = waterY(b[0], b[1]); if (ya === null || yb === null) continue;
        const v = s * 4;
        P.set([a[0] + nx, ya + lift, a[1] + nz, a[0] - nx, ya + lift, a[1] - nz, b[0] + nx, yb + lift, b[1] + nz, b[0] - nx, yb + lift, b[1] - nz], v * 3);
        D.set([a[2], a[2], b[2], b[2]], v);
        let fa, fb;
        if (fade) { fa = 0.15 + 0.7 * i / (n - 1); fb = 0.15 + 0.7 * (i + 1) / (n - 1); } else { fa = fb = typeof L.fade === 'number' ? L.fade : 0.7; }
        A.set([fa, fa, fb, fb], v);
        const col = L.alt && b[3] ? L.alt[b[3] - 1] || L.color : L.color;
        for (let k = 0; k < 4; k++) { C.set([col.r, col.g, col.b], (v + k) * 3); S.set([per, duty], (v + k) * 2); }
        s++;
      }
    }
    this.geo.setDrawRange(0, s * 6);
    for (const k of ['position', 'aDist', 'aAlpha', 'aColor', 'aDash']) this.geo.attributes[k].needsUpdate = true;
  }
}
