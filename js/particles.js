// Soft billboard particles: funnel & chimney smoke, sluice foam, wakes.
import * as THREE from 'three';

export class Particles {
  constructor(scene, max = 3000) {
    this.max = max; this.n = 0; this.cursor = 0;
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3);
    this.size = new Float32Array(max); this.grow = new Float32Array(max); this.age = new Float32Array(max); this.life = new Float32Array(max).fill(0);
    this.alpha0 = new Float32Array(max); this.alpha = new Float32Array(max); this.col = new Float32Array(max * 3); this.kind = new Uint8Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 800 }, uLight: { value: new THREE.Color(1, 1, 1) } }]),
      fog: true, transparent: true, depthWrite: false,
      vertexShader: `attribute float aSize; attribute float aAlpha; attribute vec3 aColor; uniform float uScale; varying float vA; varying vec3 vC;
        #include <fog_pars_vertex>
        void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv; gl_PointSize = min(512.0, aSize*uScale/max(1.0,-mv.z)); vA=aAlpha; vC=aColor;
        #ifdef USE_FOG
        vFogDepth = -mv.z;
        #endif
        }`,
      fragmentShader: `uniform vec3 uLight; varying float vA; varying vec3 vC;
        #include <fog_pars_fragment>
        void main(){ vec2 d = gl_PointCoord-0.5; float r = dot(d,d)*4.0; if(r>1.0) discard; float a = pow(1.0-r,1.6)*vA;
          gl_FragColor = vec4(vC*uLight, a);
          #include <fog_fragment>
        }`,
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; scene.add(this.points);
  }
  emit(x, y, z, vx, vy, vz, size, grow, life, r, gC, b, alpha, kind = 0) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3); this.size[i] = size; this.grow[i] = grow;
    this.age[i] = 0; this.life[i] = life; this.alpha0[i] = alpha; this.col.set([r, gC, b], i * 3); this.kind[i] = kind;
  }
  smoke(x, y, z, scale = 1, dark = 0.3, vx = 0, vy = 0, vz = 0) {
    const c = 0.30 + (1 - dark) * 0.36 + Math.random() * 0.05;
    this.emit(x + (Math.random() - 0.5) * scale, y, z + (Math.random() - 0.5) * scale,
      vx + (Math.random() - 0.5) * 0.6, vy + 2.2 + Math.random() * 1.2, vz + (Math.random() - 0.5) * 0.6,
      3.5 * scale, 2.2 * scale, 14 + Math.random() * 8, c, c * 0.97, c * 0.92, 0.55, 0);
  }
  foam(x, y, z, size = 2, life = 3.5, alpha = 0.55, vx = 0, vz = 0) {
    this.emit(x, y + 0.15, z, vx, 0, vz, size, size * 0.55, life, 0.9, 0.92, 0.88, alpha, 1);
  }
  spray(x, y, z, vx = 0, vy = 1.6, vz = 0, size = 1.4, life = 1.1, alpha = 0.62) {
    this.emit(x, y + 0.2, z, vx, vy, vz, size, size * 0.8, life, 0.95, 0.96, 0.93, alpha, 2);
  }
  update(dt, wind, waterY) {
    const P = this.pos, V = this.vel;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      this.age[i] += dt; const t = this.age[i] / this.life[i];
      if (t >= 1) { this.life[i] = 0; this.alpha[i] = 0; continue; }
      const k = this.kind[i];
      if (k === 0) { V[i * 3] += (wind[0] - V[i * 3]) * dt * 0.3; V[i * 3 + 2] += (wind[1] - V[i * 3 + 2]) * dt * 0.3; V[i * 3 + 1] *= (1 - dt * 0.08); }
      else if (k === 2) { V[i * 3 + 1] -= 7.5 * dt; V[i * 3] *= (1 - dt * 1.4); V[i * 3 + 2] *= (1 - dt * 1.4); }
      P[i * 3] += V[i * 3] * dt; P[i * 3 + 1] += V[i * 3 + 1] * dt; P[i * 3 + 2] += V[i * 3 + 2] * dt;
      if ((k === 1 || k === 2) && waterY) {
        const wy = waterY(P[i * 3], P[i * 3 + 2]);
        if (wy !== null && (k === 1 || P[i * 3 + 1] <= wy + 0.14)) { P[i * 3 + 1] = wy + (k === 1 ? 0.18 : 0.14); if (k === 2) V[i * 3 + 1] = 0; }
      }
      this.size[i] += this.grow[i] * dt;
      this.alpha[i] = this.alpha0[i] * Math.min(1, t * 8) * (1 - t) * (1 - t * 0.3);
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.aSize.needsUpdate = true; this.geo.attributes.aAlpha.needsUpdate = true; this.geo.attributes.aColor.needsUpdate = true;
  }
}
