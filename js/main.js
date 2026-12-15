import * as THREE from 'three';
import { buildWorld, QUAY, DOCK_LEVEL } from './world.js';
import { buildTowerBridge, buildLondonBridge, buildLandmarks, buildGreenwichPark, buildWoolwichPiers } from './landmarks.js';
import { Sim, tideAt, fmtTime, breakTrack } from './sim.js';
import { TrackRibbons } from './tracks.js';
import { Captains } from './captains.js';
import { UI } from './ui.js';
import { Particles } from './particles.js';
import { WakeSystem } from './wake.js';
import { Audio } from './audio.js';

const $ = id => document.getElementById(id);
const setLoad = t => { const el = $('loadmsg'); if (el) el.textContent = t; };
const frame = () => new Promise(r => requestAnimationFrame(() => r()));

async function boot() {
  setLoad('charting the river…');
  const W = await (await fetch('./world.json')).json();
  await frame();

  const canvas = $('gl');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const small = matchMedia('(pointer: coarse)').matches || innerWidth < 820;
  renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 1.75));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xcfc3a8, 0.00022);
  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 1.5, 40000);

  // sky dome
  const skyU = { uTop: { value: new THREE.Color(0x8ea6b8) }, uHor: { value: new THREE.Color(0xd8ccb0) }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 0.9, 0.7) } };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(30000, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU,
    vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position = p.xyww; }`,
    fragmentShader: `uniform vec3 uTop; uniform vec3 uHor; uniform vec3 uSun; uniform vec3 uSunCol; varying vec3 vD;
      void main(){ float h = clamp(vD.y,0.0,1.0); vec3 c = mix(uHor, uTop, pow(h,0.55));
        float s = max(dot(normalize(vD), normalize(uSun)),0.0); c += uSunCol*(pow(s,600.0)*3.0 + pow(s,12.0)*0.25);
        if (vD.y < 0.0) c = uHor;
        gl_FragColor = vec4(c,1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
  sky.renderOrder = -1; scene.add(sky);

  const hemi = new THREE.HemisphereLight(0xc8d0d4, 0x5a4e40, 0.9); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
  sun.castShadow = true; sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
  const sc = sun.shadow.camera; sc.left = -380; sc.right = 380; sc.top = 380; sc.bottom = -380; sc.near = 50; sc.far = 4000;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.6;
  scene.add(sun); scene.add(sun.target);

  setLoad('raising the warehouses…'); await frame();
  const state = { uNight: { value: 0 } };
  const world = buildWorld(W, scene, state);
  const shipMat = world.shipMat;
  const lmMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  setLoad('building Tower Bridge…'); await frame();
  const tb = buildTowerBridge(W, scene, world.grid, lmMat);
  const lb = buildLondonBridge(W, scene, world.grid, lmMat);
  const wp = buildWoolwichPiers(W, scene, world.grid, lmMat);
  const { chimneys } = buildLandmarks(W, scene, lmMat);
  buildGreenwichPark(W, scene, lmMat);

  const audio = new Audio();
  const ui = new UI(W, audio);
  const _open = ui.open.bind(ui), _close = ui.closeOverlays.bind(ui);
  ui.open = id => { _open(id); audio.setPaused(ui.pausing); };
  ui.closeOverlays = () => { _close(); audio.setPaused(ui.pausing); };
  const sim = new Sim(W, world, scene, { water: world.waterMat, ship: shipMat }, tb, lb, ui);
  sim.woolwichPiers = wp;
  ui.sim(sim);
  const cap = new Captains(sim, scene, shipMat, ui);
  sim.cap = cap; sim.ai = cap.list;
  const parts = new Particles(scene, 3500);
  const wake = new WakeSystem(scene, 6000);
  const wakeVessels = [];
  const ribbons = new TrackRibbons(scene);
  const courses = new TrackRibbons(scene, 5000, 3);   // planned courses (dotted) and manoeuvres in hand (amber)
  let tracksOn = true;
  const setTracks = v => { tracksOn = v; ui.tracksOn = v; ribbons.mesh.visible = v; courses.mesh.visible = v; $('bTracks').classList.toggle('on', v); };
  const setRealtime = v => { sim.realtime = !!v; $('bRealtime').classList.toggle('on', !!v); $('bRealtime').setAttribute('aria-pressed', String(!!v)); $('rate').textContent = `×${sim.clockRate}`; };
  const trackCream = new THREE.Color(0.96, 0.93, 0.82), trackRed = new THREE.Color(0.86, 0.2, 0.12), trackFerry = new THREE.Color(0.8, 0.84, 0.86);
  const amber = new THREE.Color(1.0, 0.64, 0.16), redCol = new THREE.Color(0.9, 0.22, 0.14), planCol = new THREE.Color(0.66, 0.78, 0.86);
  const ALT = [amber, redCol];
  const headOf = o => { const tr = o.track; const last = tr && tr.length ? tr[tr.length - 1] : null; return [o.x, o.z, (o.odo || 0) + (last ? Math.hypot(o.x - last[0], o.z - last[1]) : 0)]; };
  setLoad('drawing the chart…'); await frame();
  ui.buildChart(W);

  // labels
  const LM = W.landmarks;
  const L3 = (t, k, y, d = 2200, big = false) => ui.addLabel(t, LM[k][0], y, LM[k][1], d, big);
  L3('Tower Bridge', 'tower_bridge', 70, 3500, true); L3('The Tower of London', 'white_tower', 42, 2500); L3("St Paul's Cathedral", 'st_pauls', 122, 6000, true);
  L3('London Bridge', 'london_bridge', 20, 2500); L3('The Monument', 'monument', 66, 1600); L3('Custom House', 'custom_house', 30, 1200); L3('Port of London Authority', 'pla_hq', 64, 1600);
  L3('Royal Naval College', 'ornc', 48, 2600, true); L3('Royal Observatory', 'observatory', 70, 2600); L3('Greenwich Power Station', 'greenwich_ps', 80, 1800);
  L3('Deptford Power Station', 'deptford_ps', 100, 2000); L3('East Greenwich Gasworks', 'gasholder', 66, 2200); L3('Tate & Lyle, Thames Refinery', 'tate_lyle', 76, 2000);
  L3('Millennium Mills', 'millennium_mills', 52, 1600); L3('Trinity Buoy Wharf', 'trinity_buoy', 22, 1200); L3('Woolwich Free Ferry', 'woolwich_s', 14, 1600);
  L3("St Anne's, Limehouse", 'st_anne' + 's', 50, 1500); L3('Royal Arsenal', 'arsenal', 30, 1800); L3('Central Granary', 'granary', 40, 1400);
  for (const L of W.locks) ui.addLabel(L.name, (L.g1[0] + L.g2[0]) / 2, 14, (L.g1[1] + L.g2[1]) / 2, 900);
  const sysCen = {};
  for (const d of W.docks) { if (d.kind === 'pond') continue; let x = 0, z = 0; for (const p of d.poly) { x += p[0]; z += p[1]; } x /= d.poly.length; z /= d.poly.length; ui.addLabel(d.name, x, 12, z, 1300); }

  // dock polygon lookup
  const docksPoly = W.docks.map(d => ({ d, poly: d.poly }));
  const pip = (x, z, poly) => { let ins = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) ins = !ins; } return ins; };
  const dockAt = (x, z) => { for (const e of docksPoly) if (pip(x, z, e.poly)) return e.d; let best = null, bd = 1e9; for (const p of W.passages) { const d = Math.hypot((p.a[0] + p.b[0]) / 2 - x, (p.a[1] + p.b[1]) / 2 - z); if (d < bd) { bd = d; best = p; } } return best ? { sys: best.sys, name: 'Passage' } : null; };

  // ------------------------------------------------ input
  const input = { left: false, right: false };
  const keys = {};
  const act = () => { if (ui.promptCb) ui.promptCb(); };
  addEventListener('keydown', e => {
    if (e.repeat && !['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight', 'KeyT'].includes(e.code)) return;
    keys[e.code] = true;
    const p = sim.player;
    if (e.code === 'Escape') { ui.closeOverlays(); return; }
    if (ui.pausing && !['KeyM', 'KeyL'].includes(e.code)) return;
    if (!p) return;
    if (e.code === 'KeyW' || e.code === 'ArrowUp') { p.telegraph = Math.min(3, p.telegraph + 1); telegraphBell(); }
    if (e.code === 'KeyS' || e.code === 'ArrowDown') { p.telegraph = Math.max(-3, p.telegraph - 1); telegraphBell(); }
    if (e.code === 'Space') { p.telegraph = 0; telegraphBell(); e.preventDefault(); }
    if (e.code === 'KeyE' || e.code === 'Enter') act();
    if (e.code === 'KeyH') { audio.whistle(); act(); }
    if (e.code === 'KeyM') { $('chart').style.display === 'flex' ? ui.closeOverlays() : ui.open('chart'); }
    if (e.code === 'KeyL') { $('log').style.display === 'flex' ? ui.closeOverlays() : ui.open('log'); }
    if (e.code === 'KeyC') cycleCam();
    if (e.code === 'KeyK') { setTracks(!tracksOn); ui.toast(tracksOn ? 'Tracks shown' : 'Tracks hidden', '', '', 1500); }
    if (e.code === 'KeyR' && !e.metaKey && !e.ctrlKey && !e.altKey) { setRealtime(!sim.realtime); ui.toast(sim.realtime ? 'Real-time mode (1×)' : 'Accelerated mode (20×)', '', '', 1500); }
    if (e.code === 'Slash' || e.key === '?') ui.open('help');
  });
  addEventListener('keyup', e => { keys[e.code] = false; });
  addEventListener('blur', () => {
    for (const k in keys) keys[k] = false;
    holdT = false;
    input.tl = false; input.tr = false; input.left = false; input.right = false;
    $('bTime').classList.remove('on');
  });
  const telegraphBell = () => { if (!audio.ctx || !audio.on) return; const c = audio.ctx, t = c.currentTime; for (let k = 0; k < 2; k++) { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = 1320; o.connect(g); g.connect(audio.master); g.gain.setValueAtTime(0.06, t + k * 0.16); g.gain.exponentialRampToValueAtTime(0.001, t + k * 0.16 + 0.35); o.start(t + k * 0.16); o.stop(t + k * 0.16 + 0.4); } };

  // buttons
  $('bChart').onclick = () => ui.open('chart'); $('bLog').onclick = () => ui.open('log'); $('bHelp').onclick = () => ui.open('help'); $('bUpdates').onclick = () => ui.open('updates');
  $('bCam').onclick = () => cycleCam();
  $('bTracks').onclick = () => setTracks(!tracksOn);
  $('bRealtime').onclick = () => { setRealtime(!sim.realtime); $('bRealtime').blur(); $('gl').focus(); };
  $('bSound').onclick = () => { audio.start(); audio.setOn(!audio.on); $('bSound').textContent = audio.on ? 'Sound on' : 'Sound off'; };
  let holdT = false; const bt = $('bTime');
  bt.onpointerdown = () => { holdT = true; bt.classList.add('on'); }; for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) bt.addEventListener(ev, () => { holdT = false; bt.classList.remove('on'); });
  $('mini').onclick = () => ui.open('chart');
  // touch
  const isTouch = matchMedia('(pointer: coarse)').matches;
  if (isTouch) $('touch').style.display = 'block';
  const hold = (id, k) => { const b = $(id); b.onpointerdown = e => { input[k] = true; e.preventDefault(); }; for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => { input[k] = false; }); };
  hold('tLeft', 'tl'); hold('tRight', 'tr');
  $('tUp').onclick = () => { if (sim.player) { sim.player.telegraph = Math.min(3, sim.player.telegraph + 1); telegraphBell(); } };
  $('tDown').onclick = () => { if (sim.player) { sim.player.telegraph = Math.max(-3, sim.player.telegraph - 1); telegraphBell(); } };
  $('tAct').onclick = act; $('tHorn').onclick = () => { audio.whistle(); act(); };

  // camera control
  const cam = { mode: 0, yaw: 0, pitch: 0.3, dist: 160, h: 0, tx: 0, ty: 0, tz: 0 };
  const MODES = ['Chase', 'High', 'Bridge'];
  const cycleCam = () => { cam.mode = (cam.mode + 1) % 3; cam.yaw = 0; if (cam.mode === 1) { cam.pitch = 0.95; } else if (cam.mode === 0) { cam.pitch = 0.3; } else cam.pitch = 0.0; ui.toast(`${MODES[cam.mode]} view`, '', '', 1500); };
  let drag = null; const pointers = new Map();
  canvas.addEventListener('pointerdown', e => { pointers.set(e.pointerId, [e.clientX, e.clientY]); drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()]; const d0 = Math.hypot(a[0] - b[0], a[1] - b[1]);
      pointers.set(e.pointerId, [e.clientX, e.clientY]); const [c, d] = [...pointers.values()]; const d1 = Math.hypot(c[0] - d[0], c[1] - d[1]);
      cam.dist = THREE.MathUtils.clamp(cam.dist * d0 / Math.max(1, d1), 20, 4000); return;
    }
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (!drag) return; const dx = e.clientX - drag[0], dy = e.clientY - drag[1]; drag = [e.clientX, e.clientY];
    cam.yaw -= dx * 0.005; cam.pitch = THREE.MathUtils.clamp(cam.pitch + dy * 0.004, cam.mode === 2 ? -0.4 : 0.03, 1.45);
  });
  const up = e => { pointers.delete(e.pointerId); if (!pointers.size) drag = null; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', e => { cam.dist = THREE.MathUtils.clamp(cam.dist * Math.pow(1.0015, e.deltaY), 20, 4000); e.preventDefault(); }, { passive: false });
  addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

  // ------------------------------------------------ intro & spawn
  let chosen = 'coaster';
  ui.vesselCards(k => { chosen = k; });
  const spawnAt = (name) => {
    const R = Object.fromEntries(W.centerline.reaches); const cl = W.centerline.p;
    const idx = { gallions: R['Gallions Reach'] + 20, greenwich: R['Greenwich Reach'] + 6, limehouse: R['Limehouse Reach'] + 14, pool: R['Lower Pool'] + 9 }[name];
    const p = cl[idx], a = cl[idx - 1], b = cl[idx + 1];
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI;
    const n = [-Math.sin(ang), Math.cos(ang)];
    return { x: p[0] + n[0] * p[2] * 0.12, z: p[1] + n[1] * p[2] * 0.12, h: ang };
  };
  const freeSpot = (s) => { const p = sim.player; for (let k = 0; k < 40; k++) { const x = s.x - Math.cos(s.h) * k * 15, z = s.z - Math.sin(s.h) * k * 15; if (!sim.poseBlocked(x, z, s.h, true)) return { x, z, h: s.h }; } return s; };
  const describeDeparture = () => {
    const departure = $('startSel').selectedOptions[0].textContent;
    $('go').setAttribute('aria-label', 'Cast off from ' + departure);
  };
  $('startSel').addEventListener('change', describeDeparture);
  describeDeparture();
  $('go').onclick = () => {
    audio.start();
    const s = spawnAt($('startSel').value);
    sim.spawnPlayer(chosen, s);
    const f = freeSpot(s); Object.assign(sim.player, { x: f.x, z: f.z, h: f.h });
    sim.player.telegraph = 1;
    $('vesselName').textContent = W.vessels[chosen].name.split(/\s{2,}/)[1];
    $('intro').style.display = 'none'; $('hud').style.display = 'block';
    cam.dist = sim.player.L * 1.6 + 70; cam.h = sim.player.h; cam.pitch = 0.28;
    ui.toast('Cast off', `${W.vessels[chosen].name.replace(/\s{2,}/, ' ')} is under way. Ring the telegraph with W and S, and steer with A and D. Make for any dock entrance and hail the lock-keeper with E. Press M for the chart.`, 'Midsummer 1938', 9000);
    canvas.focus();
  };
  ui.onTravel = d => {
    const p = sim.player; if (!p) return;
    const dist = Math.hypot(d.x - p.x, d.z - p.z) * 1.25; const secs = dist / (p.vmax / 3.0);
    let s = { x: d.x, z: d.z, h: d.h };
    if (d.lock) s = { x: d.x - d.lock.dir[0] * p.L * 0.6, z: d.z - d.lock.dir[1] * p.L * 0.6, h: d.h };
    // keep clear of the bank
    const f = (() => { for (let k = 0; k < 60; k++) for (const sgn of [1, -1]) { const nx = s.x + (-Math.sin(s.h)) * k * 6 * sgn, nz = s.z + Math.cos(s.h) * k * 6 * sgn; if (!sim.poseBlocked(nx, nz, s.h, true)) return { x: nx, z: nz, h: s.h }; } return s; })();
    breakTrack(p);
    wake.clear('player');
    Object.assign(p, { x: f.x, z: f.z, h: f.h, speed: 0, telegraph: 0, eng: 0, yawRate: 0, dx: 0, dz: 0, yr: 0 }); p.y = sim.waterLevelAt(f.x, f.z) ?? sim.tide; p.hint = -1;
    sim.t += secs; cam.h = f.h;
    ui.toast(`Passage made: ${d.name}`, `About ${Math.round(secs / 60)} minutes under way. It is now ${fmtTime(sim.t)}.`, '', 5000);
  };

  // ------------------------------------------------ smoke emitters
  const smokeEm = chimneys.map(c => ({ x: c[0], y: c[1], z: c[2], rate: 1.2 + Math.random() * 0.8, acc: Math.random(), scale: 2.2 }));
  for (const s of W.ships) if ((s[3] === 'tramp' || s[3] === 'liner' || s[3] === 'collier') && Math.random() < 0.12) smokeEm.push({ ship: s, rate: 0.4, acc: Math.random(), scale: 1.1 });

  // ------------------------------------------------ time of day
  const sunDir = new THREE.Vector3(); const col = new THREE.Color();
  const day = { fog: new THREE.Color(0xd4c5a2), top: new THREE.Color(0x7d9cbc) }, dusk = { fog: new THREE.Color(0xc79a72), top: new THREE.Color(0x5a6a88) }, night = { fog: new THREE.Color(0x1c2230), top: new THREE.Color(0x0b1020) };
  function lighting(t) {
    const hrs = ((t / 3600) % 24 + 24) % 24;
    const rise = 4.72, set = 21.35, noon = (rise + set) / 2;
    const f = (hrs - rise) / (set - rise);
    const elev = f > 0 && f < 1 ? Math.sin(Math.PI * f) * 62 * Math.PI / 180 : -0.25;
    const az = (50 + (hrs - rise) / (set - rise) * 260) * Math.PI / 180;
    sunDir.set(Math.sin(az) * Math.cos(Math.max(elev, 0.02)), Math.sin(Math.max(elev, 0.02)), -Math.cos(az) * Math.cos(Math.max(elev, 0.02))).normalize();
    const dayAmt = THREE.MathUtils.smoothstep(elev, -0.08, 0.22);
    const duskAmt = (1 - THREE.MathUtils.smoothstep(elev, 0.05, 0.35)) * THREE.MathUtils.smoothstep(elev, -0.15, 0.02);
    col.copy(night.fog).lerp(day.fog, dayAmt).lerp(dusk.fog, duskAmt * 0.7); scene.fog.color.copy(col); skyU.uHor.value.copy(col);
    renderer.setClearColor(col);
    skyU.uTop.value.copy(night.top).lerp(day.top, dayAmt).lerp(dusk.top, duskAmt * 0.5);
    skyU.uSun.value.copy(sunDir);
    const sunCol = new THREE.Color(1, 0.94, 0.84).lerp(new THREE.Color(1, 0.62, 0.35), duskAmt);
    skyU.uSunCol.value.copy(sunCol).multiplyScalar(dayAmt);
    sun.color.copy(sunCol); sun.intensity = 3.1 * dayAmt + 0.0;
    hemi.intensity = 0.25 + 0.75 * dayAmt; hemi.color.setRGB(0.55 + 0.25 * dayAmt, 0.6 + 0.22 * dayAmt, 0.72 + 0.1 * dayAmt);
    state.uNight.value = 1 - THREE.MathUtils.smoothstep(elev, -0.1, 0.12);
    const wm = world.waterMat.uniforms; wm.uSun.value.copy(sunDir); wm.uSunCol.value.copy(sunCol).multiplyScalar(0.25 + dayAmt);
    wm.uSky.value.copy(skyU.uTop.value); wm.uHorizon.value.copy(col); wm.uNight.value = state.uNight.value;
    wm.uDeep.value.setRGB(0.10 * (0.3 + 0.7 * dayAmt), 0.13 * (0.3 + 0.7 * dayAmt), 0.11 * (0.35 + 0.65 * dayAmt));
    wm.uShallow.value.setRGB(0.20 * (0.3 + 0.7 * dayAmt), 0.21 * (0.3 + 0.7 * dayAmt), 0.16 * (0.35 + 0.65 * dayAmt));
    parts.mat.uniforms.uLight.value.setScalar(0.25 + 0.75 * dayAmt);
    wake.mat.uniforms.uLight.value = dayAmt;
    ribbons.mat.uniforms.uLight.value = dayAmt; courses.mat.uniforms.uLight.value = dayAmt;
    const isNight = state.uNight.value > 0.4;
    if (sim.player) sim.player.lights.visible = isNight;
    for (const a of sim.ai) {
      if (a.lights) a.lights.visible = isNight && a.mode !== 'gone' && Math.abs(a.v) > 0.15 && Math.hypot(a.x - camera.position.x, a.z - camera.position.z) < 2800;
    }
    return { elev, dayAmt };
  }

  const sigFx = [];
  function collisionToast(ev) {
    const a = ev.v, c = ev.c, ch = Math.cos(a.h), sh = Math.sin(a.h);
    const along = (c.cx - a.x) * ch + (c.cz - a.z) * sh, lat = -(c.cx - a.x) * sh + (c.cz - a.z) * ch;
    const part = a.tows.length && along < -a.L / 2 ? 'one of her lighters' : `her ${lat >= 0 ? 'starboard' : 'port'} ${along > a.L * 0.2 ? 'bow' : along < -a.L * 0.2 ? 'quarter' : 'side'}`;
    const kn = ev.rel / 3 / 0.5144, pe = ev.pe;
    const why = !pe ? 'No rule of the road covers steering into another vessel; Art. 29 asks for the ordinary practice of seamen.'
      : pe.role === 'give' ? `She was the stand-on vessel: under ${pe.rule} it was for you to keep out of her way.`
      : pe.role === 'stand' ? `She should have kept clear of you (${pe.rule}), but Art. 21 also obliges the stand-on vessel to act when collision cannot be avoided by the other alone.`
      : 'Meeting end-on, Art. 18 required both of you to alter course to starboard.';
    const after = a.sail ? 'Her skipper lets fly the sheets and brings her to.' : a.steam && !a.tows.length ? 'She rings full astern (three short blasts) and takes the way off.' : 'The tug stops her engines and lets her tow fetch up.';
    ui.toast(`Collision with the ${a.title}`, `You struck ${part} at about ${kn.toFixed(1)} knots. ${why} ${after}`, 'Rule of the road', 10000);
    audio.thud(Math.min(1, 0.4 + kn / 6));
  }
  // ------------------------------------------------ main loop
  let last = performance.now(), hudT = 0, shipT = 0, labelT = 0, ambT = 5, chartT = 0, trackT = 0;
  const tmpV = new THREE.Vector3();
  const introOrbit = { a: 0 };
  $('loading').remove();
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    sim.hasten = (keys['KeyT'] || holdT) && !ui.pausing ? 12 : 1;
    audio.setPaused(ui.pausing);
    input.left = keys['KeyA'] || keys['ArrowLeft'] || input.tl; input.right = keys['KeyD'] || keys['ArrowRight'] || input.tr;
    cap.cam.x = camera.position.x; cap.cam.z = camera.position.z;
    sim.update(ui.pausing ? 0 : dt, input);
    // whistle signals from other craft, and collisions
    for (const sg of cap.signals.splice(0)) {
      ui.signal(sg); sigFx.push(sg);
      const d = Math.hypot(sg.v.x - camera.position.x, sg.v.z - camera.position.z), gain = Math.pow(Math.max(0, 1 - d / 1600), 1.5) * 0.9;
      if (gain > 0.03) {
        if (sg.kind === 'tower') audio.whistle(1.8, sg.v.pitch, gain, 0);
        else for (let k = 0; k < sg.n; k++) audio.whistle(1.0, sg.v.pitch, gain, k * 1.9);
      }
    }
    for (const ev of cap.events.splice(0)) if (ev.kind === 'collision') collisionToast(ev);
    const tide = sim.tide;
    world.riverWater.position.y = tide;
    wp.update(tide);
    world.waterMat.uniforms.uTime.value = now / 1000;
    const L = lighting(sim.t);
    if (!ui.pausing) { shipT -= dt; if (shipT <= 0) { world.updateRiverShips(tide); shipT = 0.5; } }
    const p = sim.player;

    // camera
    const wantNear = p && cam.mode === 2 && p.type === 'mtb' ? 0.35 : 1.5;
    if (camera.near !== wantNear) { camera.near = wantNear; camera.updateProjectionMatrix(); }
    if (p) {
      const dh = ((p.h - cam.h + Math.PI * 3) % (Math.PI * 2)) - Math.PI; cam.h += dh * Math.min(1, dt * 1.4);
      const tx = p.x, tz = p.z, ty = p.y + (cam.mode === 2 ? p.air * 0.45 : p.air * 0.35);
      cam.tx += (tx - cam.tx) * Math.min(1, dt * 6); cam.tz += (tz - cam.tz) * Math.min(1, dt * 6); cam.ty += (ty - cam.ty) * Math.min(1, dt * 4);
      if (Math.hypot(cam.tx - tx, cam.tz - tz) > 400) { cam.tx = tx; cam.tz = tz; cam.ty = ty; }
      const ang = cam.h + cam.yaw;
      if (cam.mode === 2) {
        const bc = { tug: [0.25, 7.2, 0], coaster: [-0.25, 11.6, 0.46], liner: [0.04, 19.8, 0.47], mtb: [-0.01, 3.05, 0] }[p.type];
        const wing = bc[2] * p.B;
        if (p.type === 'mtb') {
          p.mesh.updateMatrixWorld();
          p.mesh.localToWorld(tmpV.set(p.L * bc[0], bc[1], wing));
          camera.position.copy(tmpV);
        } else {
          const bx = p.x + Math.cos(p.h) * p.L * bc[0] - Math.sin(p.h) * wing, bz = p.z + Math.sin(p.h) * p.L * bc[0] + Math.cos(p.h) * wing;
          camera.position.set(bx, p.y + bc[1], bz);
        }
        const la = p.h + cam.yaw; tmpV.set(camera.position.x + Math.cos(la) * 100, camera.position.y - Math.tan(-cam.pitch + 0.08) * 100 - 6, camera.position.z + Math.sin(la) * 100); camera.lookAt(tmpV);
      } else {
        const d = cam.mode === 1 ? cam.dist * 2.4 : cam.dist;
        const pitch = cam.mode === 1 ? Math.max(cam.pitch, 0.6) : cam.pitch;
        camera.position.set(cam.tx - Math.cos(ang) * Math.cos(pitch) * d, cam.ty + Math.sin(pitch) * d, cam.tz - Math.sin(ang) * Math.cos(pitch) * d);
        const floorY = (sim.grid.regionAt(camera.position.x, camera.position.z) ? (sim.waterLevelAt(camera.position.x, camera.position.z) ?? tide) + 3 : QUAY + 8);
        if (camera.position.y < floorY) camera.position.y = floorY;
        camera.lookAt(cam.tx, cam.ty, cam.tz);
      }
    } else {
      introOrbit.a += dt * 0.03;
      const [cx, cz] = tb.center; camera.position.set(cx + Math.cos(introOrbit.a) * 620, 210, cz + Math.sin(introOrbit.a) * 620 + 150); camera.lookAt(cx, 30, cz);
    }
    // shadow follows view
    const focus = p ? tmpV.set(cam.tx, 0, cam.tz) : tmpV.set(tb.center[0], 0, tb.center[1]);
    sun.target.position.copy(focus); sun.position.copy(focus).addScaledVector(sunDir, 1800);
    parts.mat.uniforms.uScale.value = innerHeight * 0.5 / Math.tan(camera.fov * Math.PI / 360) * renderer.getPixelRatio();

    // particles
    if (!ui.pausing) {
      const wind = [2.2, -0.8];
      for (const e of smokeEm) {
        let x, y, z;
        if (e.ship) { const s = e.ship; x = s[0]; z = s[1]; y = (s[6] === 'r' ? tide : 0) + 20; if (Math.hypot(x - camera.position.x, z - camera.position.z) > 3000) continue; }
        else { x = e.x; y = e.y; z = e.z; }
        e.acc += dt * e.rate * (sim.hasten > 1 ? 1 : 1); while (e.acc > 1) { e.acc -= 1; parts.smoke(x, y, z, e.scale, 0.6); }
      }
      for (const a of sim.ai) {
        if (a.mode === 'gone') continue;
        const aFrac = Math.abs(a.v) / Math.max(0.1, a.vmax);
        const distCam = Math.hypot(a.x - camera.position.x, a.z - camera.position.z);
        const ch = Math.cos(a.h), sh = Math.sin(a.h);
        if (a.type === 'ferry' && a.ferryRig && distCam < 2200) {
          if (Math.random() < dt * (0.9 + aFrac * 3.0)) {
            const f = a.ferryRig.funnels[Math.random() < 0.5 ? 0 : 1];
            parts.smoke(a.x + ch * f.x - sh * f.z, tide + f.y, a.z + sh * f.x + ch * f.z, 0.72 + 0.32 * aFrac, 0.42 + 0.42 * aFrac);
          }
          if (distCam < 900 && Math.abs(a.v) > 0.25 && Math.random() < dt * 22 * Math.max(0.25, aFrac)) {
            const dir = Math.sign(a.v) || 1;
            for (const s of [-1, 1]) {
              const wx = a.x + ch * (-2.6 * dir) - sh * s * (a.B * 0.5 + 1.05);
              const wz = a.z + sh * (-2.6 * dir) + ch * s * (a.B * 0.5 + 1.05);
              parts.foam(wx, tide, wz, 1.8 + aFrac * 1.9, 3.4, 0.46 * Math.max(0.35, aFrac), -ch * dir * (1.8 + aFrac * 2.8), -sh * dir * (1.8 + aFrac * 2.8));
            }
          }
        } else if (a.type !== 'barge' && Math.random() < dt * (0.6 + aFrac * 2.2 + (a.cmd?.f < 0 ? 1.5 : 0))) {
          const off = a.type === 'steamer' ? -0.25 * a.L : -0.06 * a.L;
          parts.smoke(a.x + ch * off, tide + (a.type === 'steamer' ? 16 : 10), a.z + sh * off, 0.7 + 0.35 * aFrac, 0.45 + 0.45 * aFrac);
        }
        if (distCam < 900 && aFrac > 0.14 && Math.random() < dt * 16 * aFrac) {
          for (const s of [-1, 1]) {
            const bx = a.x + ch * a.L * 0.4 - sh * s * a.B * 0.38, bz = a.z + sh * a.L * 0.4 + ch * s * a.B * 0.38;
            parts.foam(bx, tide, bz, 1.4 + aFrac * 2.2, 3.2, 0.38 * aFrac, -sh * s * 1.1, ch * s * 1.1);
          }
          if (a.type !== 'barge') {
            parts.foam(a.x - ch * a.L * 0.5, tide, a.z - sh * a.L * 0.5, a.B * 0.42, 5.2, 0.38 * aFrac);
          }
        }
      }
      // whistle signals (Art. 28): a white puff of steam at the whistle for each short blast
      for (let i = sigFx.length - 1; i >= 0; i--) {
        const sg = sigFx[i], t = sim.rt - sg.t0, a = sg.v;
        if (t > sg.n * 1.9 + 1 || a.mode === 'gone') { sigFx.splice(i, 1); continue; }
        const k = Math.floor(t / 1.9);
        if (k < sg.n && t - k * 1.9 < 1.0 && Math.random() < dt * 30) {
          const off = a.type === 'steamer' ? -0.21 * a.L : a.type === 'ferry' ? 4 : -0.02 * a.L;
          parts.emit(a.x + Math.cos(a.h) * off, tide + a.air * 0.82, a.z + Math.sin(a.h) * off, (Math.random() - 0.5) * 0.8, 2.5, (Math.random() - 0.5) * 0.8, 1.1, 2.4, 2.2, 0.97, 0.97, 0.95, 0.8, 0);
        }
      }
      if (p) {
        const frac = Math.abs(p.speed) / p.vmax;
        const telOrders = [0.6, 0.4, 0.2, 0, 0.25, 0.55, 1.0];
        const tgtFrac = telOrders[p.telegraph + 3] ?? 0;
        const stoke = Math.max(frac, tgtFrac);
        const smokeRate = 1.1 + stoke * 6.5 + (Math.abs(tgtFrac - frac) > 0.15 ? 2.4 : 0);
        if (p.type !== 'mtb' && Math.random() < dt * smokeRate) {
          const k = p.type === 'tug' ? -0.06 : p.type === 'coaster' ? -0.38 : -0.12;
          const sc = (p.type === 'liner' ? 1.4 : 0.9) * (0.72 + 0.45 * stoke);
          parts.smoke(p.x + Math.cos(p.h) * p.L * k, p.y + p.air * (p.type === 'liner' ? 0.62 : 0.55), p.z + Math.sin(p.h) * p.L * k,
            sc, 0.36 + 0.54 * stoke, Math.cos(p.h) * p.speed * 0.12, 0.5 + stoke * 1.2, Math.sin(p.h) * p.speed * 0.12);
        }
        const ch = Math.cos(p.h), sh = Math.sin(p.h);
        const sprayRate = p.type === 'mtb' ? 32 + 58 * frac : 18 + 28 * frac;
        if (frac > 0.08 && Math.random() < dt * sprayRate) {
          if (p.speed > 0.25) {
            for (const s of [-1, 1]) {
              const bx = p.x + ch * p.L * 0.43 - sh * s * p.B * 0.36, bz = p.z + sh * p.L * 0.43 + ch * s * p.B * 0.36;
              const outX = -sh * s * (1.2 + frac * 1.8) - ch * p.speed * 0.15, outZ = ch * s * (1.2 + frac * 1.8) - sh * p.speed * 0.15;
              parts.foam(bx, p.y, bz, 1.8 + frac * 3.4, 3.8, 0.45 + 0.2 * frac, outX * 0.6, outZ * 0.6);
              if (frac > 0.25 && Math.random() < (p.type === 'mtb' ? 0.85 : 0.55)) {
                parts.spray(bx + ch * p.L * 0.03, p.y + 0.3, bz + sh * p.L * 0.03, outX, 0.9 + frac * (p.type === 'mtb' ? 2.4 : 1.7), outZ, 1.1 + frac * 1.5, 0.95, (p.type === 'mtb' ? 0.72 : 0.55) * frac);
              }
              if (p.type === 'mtb' && frac > 0.18) {
                const cx = p.x + ch * p.L * 0.15 - sh * s * p.B * 0.44, cz = p.z + sh * p.L * 0.15 + ch * s * p.B * 0.44;
                const cOutX = -sh * s * (1.8 + frac * 2.8) - ch * p.speed * 0.12, cOutZ = ch * s * (1.8 + frac * 2.8) - sh * p.speed * 0.12;
                parts.spray(cx, p.y + 0.25, cz, cOutX, 1.3 + frac * 2.5, cOutZ, 1.0 + frac * 1.4, 0.9, 0.65 * frac);
                parts.foam(cx, p.y, cz, 1.4 + frac * 2.6, 3.2, 0.42 + 0.2 * frac, cOutX * 0.45, cOutZ * 0.45);
              }
            }
          }
          const sx = p.x - ch * p.L * 0.5, sz = p.z - sh * p.L * 0.5;
          parts.foam(sx + (Math.random() - 0.5) * p.B * 0.3, p.y, sz + (Math.random() - 0.5) * p.B * 0.3, p.B * (0.38 + 0.24 * frac), 6.5, 0.45 + 0.18 * frac, -ch * p.speed * 0.22, -sh * p.speed * 0.22);
        } else if (p.telegraph < 0 && Math.random() < dt * 16) {
          const sx = p.x - ch * p.L * 0.48, sz = p.z - sh * p.L * 0.48;
          parts.foam(sx, p.y, sz, p.B * 0.42, 4.5, 0.48, ch * 1.5, sh * 1.5);
        }
        if (p.type === 'mtb' && p.speed > 2.5 && Math.random() < dt * (24 + 72 * frac)) {
          const rx = p.x - ch * p.L * 0.51 + (Math.random() - 0.5) * 0.7;
          const rz = p.z - sh * p.L * 0.51 + (Math.random() - 0.5) * 0.7;
          parts.spray(rx, p.y + 0.25, rz,
            -ch * (4 + frac * 9) + (Math.random() - 0.5) * 1.4,
            2.2 + frac * 4.4,
            -sh * (4 + frac * 9) + (Math.random() - 0.5) * 1.4,
            1.2 + frac * 1.4, 0.85 + frac * 0.45, 0.45 + 0.35 * frac);
        }
      }
      // Dynamic Kelvin V-wakes & stern wash for player and nearby moving AI craft
      wakeVessels.length = 0;
      if (p && Math.abs(p.speed) > 0.28) wakeVessels.push({ id: 'player', x: p.x, z: p.z, h: p.h, speed: p.speed, L: p.L, B: p.B });
      for (const a of sim.ai) {
        if (a.mode !== 'gone' && Math.abs(a.v) > 0.35 && Math.hypot(a.x - camera.position.x, a.z - camera.position.z) < 1600) {
          wakeVessels.push({ id: a.id, x: a.x, z: a.z, h: a.h, speed: a.v, L: a.L, B: a.B });
        }
      }
      wake.update(sim.sdt ?? 0, wakeVessels, (x, z) => sim.waterLevelAt(x, z), now / 1000);
      let sluiceNear = 0;
      for (const Lk of sim.locks) if (Lk.levelling) {
        const near = Lk.levelTarget && Math.abs(Lk.levelTarget() - Lk.level) > 0.03;
        if (!near) continue;
        const atInner = (Lk.levelling > 0) === (DOCK_LEVEL > sim.tide);
        const G = atInner ? Lk.g2 : Lk.g1; const inward = atInner ? -1 : 1;
        if (Math.random() < dt * 25) { const lat = (Math.random() - 0.5) * Lk.width * 0.8; parts.foam(G[0] + Lk.dir[0] * inward * 4 + Lk.n[0] * lat, Lk.level, G[1] + Lk.dir[1] * inward * 4 + Lk.n[1] * lat, 3, 3, 0.7, Lk.dir[0] * inward * 3, Lk.dir[1] * inward * 3); }
        if (p) sluiceNear = Math.max(sluiceNear, 1 - Math.min(1, Math.hypot(G[0] - p.x, G[1] - p.z) / 400));
      }
      parts.update(dt, wind, (x, z) => sim.waterLevelAt(x, z));
      trackT -= dt;
      if (tracksOn && trackT <= 0) {
        trackT = 0.3;
        const lists = [];
        const cx = camera.position.x, cz = camera.position.z;
        for (const a of sim.ai) if (a.track && a.mode !== 'gone') lists.push({ pts: a.track, head: headOf(a), width: a.type === 'ferry' ? 1.8 : 2.4, color: a.type === 'ferry' ? trackFerry : trackCream, max: a.type === 'ferry' ? 60 : 200, alt: ALT });
        if (p && p.track) lists.push({ pts: p.track, head: headOf(p), width: 3.2, color: trackRed, max: 260 });
        ribbons.update(lists, (x, z) => sim.waterLevelAt(x, z));
        // where each nearby craft means to go, and the manoeuvre she is making to keep clear
        const cl = [];
        for (const a of sim.ai) {
          if (a.mode !== 'underway' || !a.R || Math.hypot(a.x - cx, a.z - cz) > 1800) continue;
          const R = a.R, pts = [];
          for (let i = a.ri + 1; i < Math.min(R.n, a.ri + 80); i++) pts.push([R.x[i], R.z[i], R.c[i]]);
          cl.push({ pts, width: 1.7, color: planCol, max: 80, dash: [6, 0.32], fade: 0.6, lift: 0.4 });
          if (a.cmd.kind !== 'plan' && a.tr) {
            const T = a.tr.cur, q = []; let dd = 0, lx = a.x, lz = a.z; q.push([lx, lz, 0]);
            for (let j = 1; j < T.length / 4; j++) { const x = T[4 * j] - T[4 * j + 2] * a.cOff, z = T[4 * j + 1] - T[4 * j + 3] * a.cOff; dd += Math.hypot(x - lx, z - lz); lx = x; lz = z; q.push([x, z, dd]); }
            cl.push({ pts: q, width: 2.6, color: amber, max: 20, dash: [11, 0.62], fade: 0.9, lift: 0.5 });
          }
        }
        courses.update(cl, (x, z) => sim.waterLevelAt(x, z));
      }
      audio.sluiceLevel(sluiceNear);
      if (p) audio.engine(Math.abs(p.speed) / p.vmax, p.type);
      ambT -= dt; if (ambT < 0) { ambT = 6 + Math.random() * 14; Math.random() < 0.55 ? audio.gull() : audio.distantHorn(); }
    }

    // HUD & prompts
    hudT -= dt;
    if (hudT <= 0 && p) {
      hudT = 0.1;
      ui.hud(sim, p);
      // where are we
      const r = p.region;
      if (r === 1) { const i = sim.nearestCl(p.x, p.z, p.hint); ui.where(sim.reachName(i), 'River Thames · tidal'); }
      else if (r === 2) { const d = dockAt(p.x, p.z); if (d) { ui.where(d.name === 'Passage' ? W.systems[d.sys].name : d.name, d.name === 'Passage' ? 'Passage between docks · impounded' : `${W.systems[d.sys].name} · impounded at T.H.W.`); ui.visit(d.sys, sim); } }
      else if (r >= 10) { const Lk = sim.locks[r - 10]; ui.where(Lk.name, `In the chamber · ${Lk.dims || W.systems[Lk.sys].name}`); }
      // interactions
      let prompt = null, cb = null;
      const tbd = Math.hypot(p.x - tb.center[0], p.z - tb.center[1]);
      if (tbd < 650 && sim.towerBridgeNeed(p)) {
        if (tb.phase === 'down') {
          prompt = `Signal the Bridge Master: Tower Bridge must lift (headroom ${Math.round((tb.deckY - tide) / 0.3048)} ft, your masts ${Math.round(p.air / 0.3048)} ft)`;
          cb = () => { audio.whistle(1.2); setTimeout(() => audio.whistle(1.2), 1500); sim.hailTowerBridge(); };
        } else if (!tb.playerReq) {
          prompt = 'Tower Bridge is lifting for river traffic — press E to hoist your black ball and pass through';
          cb = () => { audio.whistle(1.2); sim.hailTowerBridge(); };
        }
      }
      const ln = sim.lockNear(p);
      if (!prompt && ln && ln.L.phase === 'idle' && ln.side !== 'chamber' && ln.d < 420) { prompt = `Hail the dockmaster at ${ln.L.name}`; cb = () => sim.hailLock(ln.L, ln.side); }
      if (!prompt && ln && ln.L.phase !== 'idle' && ui.panelLock !== ln.L) { prompt = `Show the ${ln.L.name} panel`; cb = () => ui.openLock(ln.L); }
      const bn = sim.bridgeNear(p);
      if (!prompt && bn && bn.b.target === 0 && bn.b.open < 0.5) { prompt = `Sound for ${bn.b.name}`; cb = () => { audio.whistle(0.9); sim.hailBridge(bn.b); }; }
      if (!prompt && Math.hypot(p.x - sim.lb.center[0], p.z - sim.lb.center[1]) < 260) { prompt = 'London Bridge: the limit of navigation for seagoing ships. Turn her round in the Upper Pool.'; cb = null; }
      ui.prompt(prompt, cb);
      ui.rule(cap.playerAdvice());
      if (ui.panelLock || ui.panelMode === 'tower') ui.drawXsec(sim);
      ui.drawMini(p, sim);
    }
    labelT -= dt; if (labelT <= 0) { labelT = 0.066; ui.updateLabels(camera); }
    if (ui.chartOpen) { chartT -= dt; if (chartT <= 0) { chartT = 0.25; ui.drawChart(); } }
    renderer.render(scene, camera);
  }
  requestAnimationFrame(loop);
  window.__sim = sim; window.__cam = cam; window.__ui = ui; window.__r = renderer; window.__cap = cap;
}
boot().catch(e => { console.error(e); const l = $('loading'); if (l) l.innerHTML = 'Something went wrong while building the port.<small>' + (e && e.message ? e.message : e) + '</small>'; });
