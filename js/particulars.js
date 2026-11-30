// Shared vessel particulars, hydrodynamic constants, and force-and-inertia model.
// Distances are in world metres; simulation-space speeds are MOVE_SCALE * v_real,
// and simulation-space accelerations scale by MOVE_SCALE^2 so stopping, coasting,
// and acceleration distances in metres match real-world 1938 ship trials.

export const MOVE_SCALE = 3.0;
export const KN_TO_MS = 0.5144;
export const G = 9.80665;
export const HP_TO_W = 745.7;
export const ADDED_MASS = 1.05;           // 5% longitudinal surge added mass
export const LIGHTER_DISP = 280;          // tonnes per towed Thames lighter

// Engine-room telegraph power fraction (-1..1) for orders -3..+3
export const TELEGRAPH_POWER = [-1.0, -0.45, -0.15, 0, 0.08, 0.30, 1.0];

export const SHALLOW_DEPTH_RATIO = 3.0;   // depth < 3 * T triggers shallow-water effects
export const SHALLOW_DRAG_MAX = 1.55;
export const SHALLOW_TURN_MIN = 0.75;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smoothstep = (t) => { const c = clamp(t, 0, 1); return c * c * (3 - 2 * c); };

export const PLAYER_PARTICULARS = {
  tug: {
    L: 30, B: 7.5, T: 3.4, air: 8.2, kn: 11,
    disp: 420, ihp: 700, bollard: 7.0, eta: 0.54,
    lag: 4, revLagFactor: 1.5, asternRatio: 0.60,
    propWalk: 0.075, turnRate: 0.34, yawTau: 2.4,
    screwRace: 0.45, rudderIndDrag: 0.25, yawIndDrag: 0.45,
  },
  coaster: {
    L: 68, B: 10.8, T: 4.6, air: 24, kn: 10,
    disp: 2400, ihp: 800, bollard: 10.0, eta: 0.53,
    lag: 14, revLagFactor: 1.5, asternRatio: 0.60,
    propWalk: 0.038, turnRate: 0.16, yawTau: 6.0,
    screwRace: 0.45, rudderIndDrag: 0.25, yawIndDrag: 0.45,
  },
  liner: {
    L: 152, B: 19.2, T: 8.8, air: 40, kn: 12,
    disp: 18400, ihp: 4500, bollard: 48.0, eta: 0.55,
    lag: 30, revLagFactor: 1.5, asternRatio: 0.60,
    propWalk: 0.020, turnRate: 0.082, yawTau: 12.0,
    screwRace: 0.45, rudderIndDrag: 0.25, yawIndDrag: 0.45,
  },
  mtb: {
    L: 20.7, B: 4.6, T: 1.5, air: 5.5, kn: 40,
    disp: 32, ihp: 3000, bollard: 9.0, eta: 0.56,
    lag: 1.5, revLagFactor: 1.4, asternRatio: 0.45,
    propWalk: 0.015, turnRate: 0.75, yawTau: 1.2,
    screwRace: 0.55, rudderIndDrag: 0.25, yawIndDrag: 0.35,
  },
};

export const AI_PARTICULARS = {
  barge: {
    L: 25.5, B: 6, T: 1.8, air: 23, vmax: 3.8, disp: 220,
    acc: 0.22, brakeAcc: 0.22, turn: 0.16,
    steam: false, sail: true, cls: 0, geo: 'sbarge_set', pitch: 1,
  },
  tow: {
    L: 29, B: 7.4, T: 3.0, air: 11, vmax: 3.6, disp: 360,
    ihp: 550, bollard: 6.5, asternRatio: 0.60,
    acc: 0.28, brakeAcc: 0.35, turn: 0.15,
    steam: true, cls: 1, geo: 'tug', pitch: 1.1,
  },
  coaster: {
    L: 58, B: 9.5, T: 4.2, air: 17, vmax: 5.8, disp: 1650,
    ihp: 700, bollard: 8.0, asternRatio: 0.60,
    acc: 0.20, brakeAcc: 0.26, turn: 0.12,
    steam: true, cls: 2, geo: 'coaster', pitch: 0.86,
  },
  collier: {
    L: 82, B: 12.5, T: 5.4, air: 19, vmax: 5.4, disp: 4000,
    ihp: 1100, bollard: 13.0, asternRatio: 0.60,
    acc: 0.15, brakeAcc: 0.20, turn: 0.09,
    steam: true, cls: 3, geo: 'collier', pitch: 0.74,
  },
  ferry: {
    L: 50, B: 11, T: 2.2, air: 13, vmax: 3.6, disp: 750,
    ihp: 600, bollard: 6.5, asternRatio: 0.60,
    acc: 0.30, brakeAcc: 0.38, turn: 0.18,
    steam: true, cls: 1, geo: 'ferry', pitch: 0.95,
  },
};

/**
 * Derive full physical particulars for a playable vessel or AI craft.
 * Pass `{ ai: true }` for AI craft (disambiguates `coaster`), or a world.json
 * vessel entry `{ L, B, T, air, kn }` for playable vessels.
 */
export function particularsFor(type, opts = null) {
  const isAi = Boolean(opts && opts.ai) || (!PLAYER_PARTICULARS[type] && Boolean(AI_PARTICULARS[type]));
  if (isAi) {
    const base = AI_PARTICULARS[type];
    if (!base) throw new Error(`Unknown AI vessel type: ${type}`);
    const mass = base.disp * ADDED_MASS;
    return {
      ...base,
      mass,
      massKg: mass * 1000,
      vmaxReal: base.vmax / MOVE_SCALE,
    };
  }
  const base = PLAYER_PARTICULARS[type];
  if (!base) throw new Error(`Unknown player vessel type: ${type}`);
  const p = opts ? {
    ...base,
    L: opts.L ?? base.L,
    B: opts.B ?? base.B,
    T: opts.T ?? base.T,
    air: opts.air ?? base.air,
    kn: opts.kn ?? base.kn,
  } : { ...base };

  const mass = p.disp * ADDED_MASS;
  const massKg = mass * 1000;
  const vmaxReal = p.kn * KN_TO_MS;
  const vmax = vmaxReal * MOVE_SCALE;
  const bollardN = p.bollard * 1000 * G;
  const thrustMaxN = (p.eta * p.ihp * HP_TO_W) / vmaxReal;
  const dragK = thrustMaxN / (vmaxReal * vmaxReal);
  const rudderArea = p.L * p.T * (type === 'tug' || type === 'mtb' ? 0.032 : 0.018);
  const yawInertia = massKg * (p.L * p.L + p.B * p.B) / 12 * 1.8;
  const yawDamping = yawInertia / p.yawTau;
  const rudderTorqueMax = yawDamping * (p.turnRate / MOVE_SCALE);

  return {
    ...p,
    mass,
    massKg,
    vmaxReal,
    vmax,
    bollardN,
    thrustMaxN,
    dragK,
    rudderArea,
    yawInertia,
    yawDamping,
    rudderTorqueMax,
  };
}

/** Map integer telegraph order (-3..3) to ordered engine-room power (-1..1). */
export function telegraphTarget(order) {
  return TELEGRAPH_POWER[clamp(Math.round(order) + 3, 0, TELEGRAPH_POWER.length - 1)];
}

/** Map continuous engine power (-1..1) back to telegraph sector units (-3..3) for HUD needles. */
export function engToSector(eng) {
  const e = clamp(eng, -1, 1);
  for (let i = 0; i < TELEGRAPH_POWER.length - 1; i++) {
    const a = TELEGRAPH_POWER[i], b = TELEGRAPH_POWER[i + 1];
    if (e <= b || i === TELEGRAPH_POWER.length - 2) {
      const t = (e - a) / Math.max(1e-6, b - a);
      return (i - 3) + clamp(t, 0, 1);
    }
  }
  return 0;
}

/** Compute shallow-water drag multiplier (>=1) and turn-authority factor (<=1). */
export function shallowFactors(depth, draught) {
  if (depth === null || depth === undefined || !Number.isFinite(depth) || depth >= SHALLOW_DEPTH_RATIO * draught) {
    return { drag: 1.0, turn: 1.0 };
  }
  const s = smoothstep((SHALLOW_DEPTH_RATIO * draught - depth) / (2 * draught));
  return {
    drag: 1.0 + (SHALLOW_DRAG_MAX - 1.0) * s,
    turn: 1.0 - (1.0 - SHALLOW_TURN_MIN) * s,
  };
}

/**
 * Advance longitudinal speed, engine telegraph lag, and yaw rate by `dt` simulation seconds.
 * Mutates `state.eng`, `state.speed`, and `state.yawRate` in place (zero allocations).
 */
export function stepVesselPhysics(state, P, dt, depth = null) {
  if (dt <= 0) return;

  // 1. Engine-room telegraph lag (real time scales by MOVE_SCALE relative to sim time)
  const targetEng = telegraphTarget(state.telegraph);
  const reversing = targetEng * state.eng < -1e-4;
  const tauEng = P.lag * (reversing ? P.revLagFactor : 1.0);
  state.eng += (targetEng - state.eng) * (1 - Math.exp(-(dt * MOVE_SCALE) / tauEng));
  if (targetEng === 0 && Math.abs(state.eng) < 1e-4) state.eng = 0;

  // 2. Shallow-water effect
  let shallowDrag = 1.0;
  let shallowTurn = 1.0;
  if (depth !== null && depth !== undefined && Number.isFinite(depth) && depth < SHALLOW_DEPTH_RATIO * P.T) {
    const s = smoothstep((SHALLOW_DEPTH_RATIO * P.T - depth) / (2 * P.T));
    shallowDrag = 1.0 + (SHALLOW_DRAG_MAX - 1.0) * s;
    shallowTurn = 1.0 - (1.0 - SHALLOW_TURN_MIN) * s;
  }

  // 3. Propeller thrust & quadratic hull drag (+ turn-induced drag)
  const vr = state.speed / MOVE_SCALE;
  const eng = Math.abs(state.eng) < 1e-4 ? 0 : state.eng;
  let thrustN = 0;
  if (eng > 0) {
    const tAhead = P.bollardN + (P.thrustMaxN - P.bollardN) * clamp(vr / P.vmaxReal, 0, 1);
    thrustN = eng * tAhead;
  } else if (eng < 0) {
    const tAstern = P.asternRatio * (P.bollardN + (P.thrustMaxN - P.bollardN) * clamp(-vr / P.vmaxReal, 0, 1));
    thrustN = eng * tAstern;
  }

  const yawRatio = state.yawRate / P.turnRate;
  const induced = 1.0 + P.rudderIndDrag * state.rudder * state.rudder + P.yawIndDrag * yawRatio * yawRatio;
  const dragN = P.dragK * vr * Math.abs(vr) * shallowDrag * induced;

  const aSim = ((thrustN - dragN) / P.massKg) * MOVE_SCALE * MOVE_SCALE;
  state.speed += aSim * dt;

  // 4. Rudder flow, prop walk, and yaw inertia/damping
  const race = eng > 0 ? eng * P.screwRace * P.vmaxReal : 0;
  const vFlow = vr + race;
  const flowDenom = P.vmaxReal * (1 + P.screwRace);
  const flowNorm = vFlow >= 0
    ? Math.min(1.2, vFlow / flowDenom)
    : Math.max(-0.6, 0.6 * vFlow / flowDenom);

  const tauRudder = state.rudder * flowNorm * shallowTurn * P.rudderTorqueMax;
  const lowSpeed = 1 / (1 + (Math.abs(vr) / (0.35 * P.vmaxReal)) ** 2);
  const tauWalk = eng < -0.05 ? P.yawDamping * (P.propWalk / MOVE_SCALE) * (-eng) * lowSpeed : 0;
  const yawTarget = ((tauRudder + tauWalk) / P.yawDamping) * MOVE_SCALE;

  state.yawRate = yawTarget + (state.yawRate - yawTarget) * Math.exp(-(dt * MOVE_SCALE) / P.yawTau);
}

/**
 * Estimate crash-stop distance in metres from current speed and engine state.
 * Integrates the shared force-and-lag equations with full opposite engine ordered.
 */
export function stoppingDist(state, P, depth = null) {
  const v0 = state.speed;
  if (Math.abs(v0) < 0.05) return 0;

  const dir = Math.sign(v0);
  const targetEng = dir > 0 ? -1 : 1;
  let eng = state.eng ?? 0;
  let v = v0;
  let dist = 0;

  let shallowDrag = 1.0;
  if (depth !== null && depth !== undefined && Number.isFinite(depth) && depth < SHALLOW_DEPTH_RATIO * P.T) {
    const s = smoothstep((SHALLOW_DEPTH_RATIO * P.T - depth) / (2 * P.T));
    shallowDrag = 1.0 + (SHALLOW_DRAG_MAX - 1.0) * s;
  }

  const dt = 0.25;
  for (let i = 0; i < 600; i++) {
    const rev = targetEng * eng < -1e-4;
    const tauEng = P.lag * (rev ? P.revLagFactor : 1.0);
    eng += (targetEng - eng) * (1 - Math.exp(-(dt * MOVE_SCALE) / tauEng));

    const vr = v / MOVE_SCALE;
    let thrustN = 0;
    if (eng > 0) {
      thrustN = eng * (P.bollardN + (P.thrustMaxN - P.bollardN) * clamp(vr / P.vmaxReal, 0, 1));
    } else if (eng < 0) {
      thrustN = eng * P.asternRatio * (P.bollardN + (P.thrustMaxN - P.bollardN) * clamp(-vr / P.vmaxReal, 0, 1));
    }
    const dragN = P.dragK * vr * Math.abs(vr) * shallowDrag;
    const aSim = ((thrustN - dragN) / P.massKg) * MOVE_SCALE * MOVE_SCALE;
    const vNext = v + aSim * dt;
    if (vNext * dir <= 0) {
      const f = Math.abs(v) / Math.max(1e-6, Math.abs(v - vNext));
      dist += Math.abs(v) * 0.5 * f * dt;
      break;
    }
    dist += Math.abs(v + vNext) * 0.5 * dt;
    v = vNext;
  }
  return dist;
}
