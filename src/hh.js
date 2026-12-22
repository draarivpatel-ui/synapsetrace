/**
 * SynapseTrace - Hodgkin-Huxley Solver
 * Pure-JS deterministic RK4 integrator for the classic squid giant axon model.
 *
 * Model (Hodgkin & Huxley, 1952):
 *   Cm dV/dt = I_ext - gNa*m^3*h*(V-ENa) - gK*n^4*(V-EK) - gL*(V-EL)
 *   dm/dt = alpha_m(V)*(1-m) - beta_m(V)*m
 *   dh/dt = alpha_h(V)*(1-h) - beta_h(V)*h
 *   dn/dt = alpha_n(V)*(1-n) - beta_n(V)*n
 *
 * Standard parameters (squid giant axon, 6.3 degC):
 *   Cm = 1 uF/cm^2, gNa = 120, gK = 36, gL = 0.3 mS/cm^2
 *   ENa = 50, EK = -77, EL = -54.387 mV
 *
 * Temperature scaling via Q10 = 3:  rate_factor = Q10^((T - 6.3)/10)
 * Pharmacology: TTX blocks gNa, TEA blocks gK (multiplicative 0..1 scale).
 */

export const HH_DEFAULTS = Object.freeze({
  Cm: 1.0,        // uF/cm^2
  gNa: 120.0,     // mS/cm^2
  gK: 36.0,       // mS/cm^2
  gL: 0.3,        // mS/cm^2
  ENa: 50.0,      // mV
  EK: -77.0,      // mV
  EL: -54.387,    // mV
  T: 6.3,         // degC (standard HH temperature)
  Q10: 3.0,       // temperature coefficient for gating kinetics
  Vrest: -65.0,   // mV, conventional resting potential
});

/**
 * Rate functions alpha_m, beta_m, alpha_h, beta_h, alpha_n, beta_n (ms^-1, mV)
 * Original HH equations. VTrap avoids division by zero near singularities.
 */
function vtrap(x, y) {
  return Math.abs(x / y) < 1e-6 ? y * (1 - x / y / 2) : x / (1 - Math.exp(-x / y));
}

export function alphaM(V) { return 0.1 * vtrap(V + 40, 10); }
export function betaM(V)  { return 4 * Math.exp(-(V + 65) / 18); }
export function alphaH(V) { return 0.07 * Math.exp(-(V + 65) / 20); }
export function betaH(V)  { return 1 / (1 + Math.exp(-(V + 35) / 10)); }
export function alphaN(V) { return 0.01 * vtrap(V + 55, 10); }
export function betaN(V)  { return 0.125 * Math.exp(-(V + 65) / 80); }

/**
 * Steady-state gating values and time constants at voltage V (mV).
 * Returns { mInf, hInf, nInf, tauM, tauH, tauN } with taus in ms.
 */
export function steadyState(V, tempFactor = 1) {
  const am = alphaM(V), bm = betaM(V);
  const ah = alphaH(V), bh = betaH(V);
  const an = alphaN(V), bn = betaN(V);
  return {
    mInf: am / (am + bm),
    hInf: ah / (ah + bh),
    nInf: an / (an + bn),
    tauM: 1 / ((am + bm) * tempFactor),
    tauH: 1 / ((ah + bh) * tempFactor),
    tauN: 1 / ((an + bn) * tempFactor),
  };
}

/**
 * Compute derivatives for the 4-dimensional state [V, m, h, n].
 *
 * @param {number} V  membrane potential (mV)
 * @param {number} m  Na activation gate
 * @param {number} h  Na inactivation gate
 * @param {number} n  K activation gate
 * @param {object} p  parameters { Cm,gNa,gK,gL,ENa,EK,EL, tempFactor, ttxBlock, teaBlock, Iext }
 * @returns {{dV:number, dm:number, dh:number, dn:number}}
 */
export function derivatives(V, m, h, n, p) {
  const {
    Cm = 1, gNa = 120, gK = 36, gL = 0.3,
    ENa = 50, EK = -77, EL = -54.387,
    tempFactor = 1,
    ttxBlock = 0,   // 0 = no block, 1 = full block of Na channels
    teaBlock = 0,   // 0 = no block, 1 = full block of K channels
    Iext = 0,       // uA/cm^2 injected current
  } = p;

  const gNaEff = gNa * (1 - ttxBlock);
  const gKEff  = gK  * (1 - teaBlock);

  const iNa = gNaEff * m * m * m * h * (V - ENa);
  const iK  = gKEff  * n * n * n * n * (V - EK);
  const iL  = gL * (V - EL);

  const dV = (Iext - iNa - iK - iL) / Cm;

  const am = alphaM(V), bm = betaM(V);
  const ah = alphaH(V), bh = betaH(V);
  const an = alphaN(V), bn = betaN(V);

  const dm = tempFactor * (am * (1 - m) - bm * m);
  const dh = tempFactor * (ah * (1 - h) - bh * h);
  const dn = tempFactor * (an * (1 - n) - bn * n);

  return { dV, dm, dh, dn };
}

/**
 * Single RK4 integration step for the HH system.
 *
 * @param {{V:number,m:number,h:number,n:number}} state
 * @param {number} dt  time step (ms)
 * @param {object} p   parameters (see derivatives)
 * @returns {{V:number,m:number,h:number,n:number}} new state
 */
export function rk4Step(state, dt, p) {
  const { V, m, h, n } = state;

  const k1 = derivatives(V, m, h, n, p);

  const k2 = derivatives(
    V + 0.5 * dt * k1.dV,
    m + 0.5 * dt * k1.dm,
    h + 0.5 * dt * k1.dh,
    n + 0.5 * dt * k1.dn,
    p
  );

  const k3 = derivatives(
    V + 0.5 * dt * k2.dV,
    m + 0.5 * dt * k2.dm,
    h + 0.5 * dt * k2.dh,
    n + 0.5 * dt * k2.dn,
    p
  );

  const k4 = derivatives(
    V + dt * k3.dV,
    m + dt * k3.dm,
    h + dt * k3.dh,
    n + dt * k3.dn,
    p
  );

  return {
    V: V + (dt / 6) * (k1.dV + 2 * k2.dV + 2 * k3.dV + k4.dV),
    m: m + (dt / 6) * (k1.dm + 2 * k2.dm + 2 * k3.dm + k4.dm),
    h: h + (dt / 6) * (k1.dh + 2 * k2.dh + 2 * k3.dh + k4.dh),
    n: n + (dt / 6) * (k1.dn + 2 * k2.dn + 2 * k3.dn + k4.dn),
  };
}

/**
 * Clamp gating variables to physically meaningful [0,1] range.
 * RK4 can overshoot slightly near steep voltage changes.
 */
function clampGates(s) {
  return {
    V: s.V,
    m: Math.min(1, Math.max(0, s.m)),
    h: Math.min(1, Math.max(0, s.h)),
    n: Math.min(1, Math.max(0, s.n)),
  };
}

/**
 * Initialize state at steady-state for a given resting voltage.
 */
export function initialState(Vrest = -65, tempFactor = 1) {
  const ss = steadyState(Vrest, tempFactor);
  return { V: Vrest, m: ss.mInf, h: ss.hInf, n: ss.nInf };
}

/**
 * Run a full HH simulation with a current pulse protocol.
 *
 * @param {object} opts
 * @param {number} [opts.duration=50]      total simulation time (ms)
 * @param {number} [opts.dt=0.01]          integration time step (ms)
 * @param {number} [opts.Iext=0]           injected current amplitude (uA/cm^2)
 * @param {number} [opts.pulseStart=5]     pulse onset (ms)
 * @param {number} [opts.pulseDuration=10] pulse duration (ms)
 * @param {number} [opts.Vrest=-65]        initial/resting potential (mV)
 * @param {number} [opts.temperature=6.3]  temperature (degC)
 * @param {number} [opts.Q10=3]            Q10 coefficient
 * @param {number} [opts.ttxBlock=0]       TTX block fraction (0..1)
 * @param {number} [opts.teaBlock=0]       TEA block fraction (0..1)
 * @param {object} [opts.channelParams]    override gNa/gK/gL/ENa/EK/EL/Cm
 * @returns {{t:Float64Array, V:Float64Array, m:Float64Array, h:Float64Array, n:Float64Array,
 *            INa:Float64Array, IK:Float64Array, IL:Float64Array, params:object}}
 */
export function simulate(opts = {}) {
  const {
    duration = 50,
    dt = 0.01,
    Iext = 0,
    pulseStart = 5,
    pulseDuration = 10,
    Vrest = -65,
    temperature = 6.3,
    Q10 = 3,
    ttxBlock = 0,
    teaBlock = 0,
    channelParams = {},
  } = opts;

  const tempFactor = Math.pow(Q10, (temperature - 6.3) / 10);

  const base = {
    Cm: 1, gNa: 120, gK: 36, gL: 0.3,
    ENa: 50, EK: -77, EL: -54.387,
    ...channelParams,
    tempFactor,
    ttxBlock,
    teaBlock,
  };

  const steps = Math.round(duration / dt);
  const t = new Float64Array(steps + 1);
  const V = new Float64Array(steps + 1);
  const m = new Float64Array(steps + 1);
  const h = new Float64Array(steps + 1);
  const n = new Float64Array(steps + 1);
  const INa = new Float64Array(steps + 1);
  const IK = new Float64Array(steps + 1);
  const IL = new Float64Array(steps + 1);

  let state = initialState(Vrest, tempFactor);

  for (let i = 0; i <= steps; i++) {
    const time = i * dt;
    const inPulse = time >= pulseStart && time < pulseStart + pulseDuration;
    const p = { ...base, Iext: inPulse ? Iext : 0 };

    t[i] = time;
    V[i] = state.V;
    m[i] = state.m;
    h[i] = state.h;
    n[i] = state.n;

    // Record ionic currents for visualization
    const gNaEff = base.gNa * (1 - ttxBlock);
    const gKEff  = base.gK  * (1 - teaBlock);
    INa[i] = gNaEff * state.m ** 3 * state.h * (state.V - base.ENa);
    IK[i]  = gKEff  * state.n ** 4 * (state.V - base.EK);
    IL[i]  = base.gL * (state.V - base.EL);

    if (i < steps) {
      state = clampGates(rk4Step(state, dt, p));
    }
  }

  return {
    t, V, m, h, n, INa, IK, IL,
    params: { duration, dt, Iext, pulseStart, pulseDuration, Vrest, temperature, Q10, ttxBlock, teaBlock, tempFactor, ...base },
  };
}

/**
 * Detect action potential peaks in a voltage trace.
 * Returns array of { index, time, voltage } for local maxima above threshold.
 */
export function detectPeaks(t, V, threshold = 0) {
  const peaks = [];
  for (let i = 1; i < V.length - 1; i++) {
    if (V[i] > threshold && V[i] >= V[i - 1] && V[i] > V[i + 1]) {
      // Avoid double-counting plateaus
      if (peaks.length === 0 || t[i] - peaks[peaks.length - 1].time > 1) {
        peaks.push({ index: i, time: t[i], voltage: V[i] });
      }
    }
  }
  return peaks;
}

/**
 * Measure resting potential as the mean V over the first 2 ms (before any pulse).
 */
export function measureRestingPotential(t, V, windowMs = 2) {
  let sum = 0, count = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] < windowMs) { sum += V[i]; count++; }
    else break;
  }
  return count > 0 ? sum / count : V[0];
}

/**
 * Measure the absolute refractory period: minimum inter-spike interval
 * when a second suprathreshold stimulus is delivered at varying delays.
 * Returns the minimum delay (ms) at which a second AP can be elicited.
 */
export function measureRefractoryPeriod(opts = {}) {
  const {
    conditionDelay = 10,   // ms after first pulse to test second pulse
    testDelays = [],       // array of delays to test
    ...baseOpts
  } = opts;

  const delays = testDelays.length > 0
    ? testDelays
    : Array.from({ length: 40 }, (_, i) => 1 + i * 0.5); // 1..20.5 ms

  const results = [];
  for (const delay of delays) {
    // First pulse
    const r1 = simulate({ ...baseOpts, pulseStart: 5, pulseDuration: 1, Iext: 20 });
    const peaks1 = detectPeaks(r1.t, r1.V, 0);
    if (peaks1.length === 0) { results.push({ delay, secondAP: false }); continue; }

    // Second pulse at delay after first pulse end
    const secondStart = 5 + 1 + delay;
    const r2 = simulate({
      ...baseOpts,
      pulseStart: 5,
      pulseDuration: 1,
      Iext: 20,
      duration: secondStart + 20,
    });
    // Manually add second pulse by re-simulating with two pulses
    // Simpler: simulate with extended protocol
    const rTwo = simulateTwoPulses({ ...baseOpts, firstStart: 5, secondStart, pulseDur: 1, Iext: 20 });
    const peaks2 = detectPeaks(rTwo.t, rTwo.V, 0);
    results.push({ delay, secondAP: peaks2.length >= 2, peakCount: peaks2.length });
  }
  return results;
}

/**
 * Simulate two current pulses (for refractory period measurement).
 */
export function simulateTwoPulses(opts = {}) {
  const {
    duration = 50,
    dt = 0.01,
    Iext = 20,
    firstStart = 5,
    secondStart = 15,
    pulseDur = 1,
    Vrest = -65,
    temperature = 6.3,
    Q10 = 3,
    ttxBlock = 0,
    teaBlock = 0,
    channelParams = {},
  } = opts;

  const tempFactor = Math.pow(Q10, (temperature - 6.3) / 10);
  const base = {
    Cm: 1, gNa: 120, gK: 36, gL: 0.3,
    ENa: 50, EK: -77, EL: -54.387,
    ...channelParams,
    tempFactor, ttxBlock, teaBlock,
  };

  const steps = Math.round(duration / dt);
  const t = new Float64Array(steps + 1);
  const V = new Float64Array(steps + 1);

  let state = initialState(Vrest, tempFactor);

  for (let i = 0; i <= steps; i++) {
    const time = i * dt;
    const inFirst = time >= firstStart && time < firstStart + pulseDur;
    const inSecond = time >= secondStart && time < secondStart + pulseDur;
    const p = { ...base, Iext: (inFirst || inSecond) ? Iext : 0 };

    t[i] = time;
    V[i] = state.V;

    if (i < steps) {
      state = clampGates(rk4Step(state, dt, p));
    }
  }

  return { t, V };
}
