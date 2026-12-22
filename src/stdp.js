/**
 * SynapseTrace - STDP (Spike-Timing-Dependent Plasticity) Simulator
 *
 * Implements the classic Bi & Poo (1998) asymmetric exponential window:
 *
 *   dW = A+ * exp(dt / tau+)   if dt > 0  (pre before post -> LTP)
 *   dW = A- * exp(dt / tau-)   if dt < 0  (post before pre -> LTD)
 *
 * where dt = t_post - t_pre (ms).
 *
 * Also supports paired spike-train weight evolution with nearest-neighbor
 * or all-to-all spike pairing schemes.
 */

export const STDP_DEFAULTS = Object.freeze({
  Aplus: 0.005,   // LTP amplitude (max potentiation per pairing)
  Aminus: 0.00525,// LTD amplitude (max depression per pairing, typically slightly larger)
  tauPlus: 17,    // ms, LTP time constant (Bi & Poo: ~17 ms)
  tauMinus: 34,   // ms, LTD time constant (Bi & Poo: ~34 ms)
  wMin: 0,
  wMax: 1,
  wInitial: 0.5,
  dt: 0.1,        // ms simulation time step
});

/**
 * Classic Bi & Poo STDP weight change for a single pre-post spike pair.
 *
 * @param {number} dt  t_post - t_pre in ms (positive = pre before post = LTP)
 * @param {object} p   { Aplus, Aminus, tauPlus, tauMinus }
 * @returns {number} weight change (positive = potentiation, negative = depression)
 */
export function stdpWindow(dt, p = {}) {
  const {
    Aplus = STDP_DEFAULTS.Aplus,
    Aminus = STDP_DEFAULTS.Aminus,
    tauPlus = STDP_DEFAULTS.tauPlus,
    tauMinus = STDP_DEFAULTS.tauMinus,
  } = p;

  if (dt > 0) {
    return Aplus * Math.exp(-dt / tauPlus);
  } else if (dt < 0) {
    return -Aminus * Math.exp(dt / tauMinus);
  }
  return 0;
}

/**
 * Generate the full STDP curve over a range of dt values.
 *
 * @param {object} opts
 * @param {number} [opts.dtMin=-100]  minimum dt (ms)
 * @param {number} [opts.dtMax=100]   maximum dt (ms)
 * @param {number} [opts.dtStep=1]    step size (ms)
 * @param {object} [opts.params]      STDP parameters
 * @returns {{dt:number[], dW:number[]}}
 */
export function stdpCurve(opts = {}) {
  const { dtMin = -100, dtMax = 100, dtStep = 1, params = {} } = opts;
  const dt = [];
  const dW = [];
  for (let d = dtMin; d <= dtMax; d += dtStep) {
    dt.push(d);
    dW.push(stdpWindow(d, params));
  }
  return { dt, dW };
}

/**
 * Simulate weight evolution under paired pre/post spike trains.
 *
 * @param {object} opts
 * @param {number[]} opts.preTimes   array of presynaptic spike times (ms)
 * @param {number[]} opts.postTimes  array of postsynaptic spike times (ms)
 * @param {object} [opts.params]     STDP parameters
 * @param {string} [opts.scheme='nearest'] 'nearest' or 'all' pairing scheme
 * @param {number} [opts.wInitial]   initial synaptic weight
 * @returns {{weightTrace:number[], timeTrace:number[], finalWeight:number, totalChange:number}}
 */
export function simulateSTDP(opts = {}) {
  const {
    preTimes = [],
    postTimes = [],
    params = {},
    scheme = 'nearest',
    wInitial = STDP_DEFAULTS.wInitial,
  } = opts;

  const p = { ...STDP_DEFAULTS, ...params };
  const { wMin, wMax } = p;

  let weight = wInitial;
  const weightTrace = [weight];
  const timeTrace = [0];

  // Collect all spike events
  const events = [];
  for (const t of preTimes) events.push({ time: t, type: 'pre' });
  for (const t of postTimes) events.push({ time: t, type: 'post' });
  events.sort((a, b) => a.time - b.time);

  if (scheme === 'all') {
    // All-to-all: every pre pairs with every post
    for (const pre of preTimes) {
      for (const post of postTimes) {
        const dt = post - pre;
        const dW = stdpWindow(dt, p);
        weight = Math.min(wMax, Math.max(wMin, weight + dW));
        weightTrace.push(weight);
        timeTrace.push(Math.max(pre, post));
      }
    }
  } else {
    // Nearest-neighbor: each spike pairs with nearest opposite-type spike
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'pre') {
        // Find nearest post spike
        let nearestDt = Infinity;
        for (const post of postTimes) {
          const dt = post - ev.time;
          if (Math.abs(dt) < Math.abs(nearestDt)) nearestDt = dt;
        }
        if (nearestDt !== Infinity) {
          const dW = stdpWindow(nearestDt, p);
          weight = Math.min(wMax, Math.max(wMin, weight + dW));
          weightTrace.push(weight);
          timeTrace.push(ev.time);
        }
      }
    }
  }

  // Sort by time for a clean trace
  const combined = weightTrace.map((w, i) => ({ w, t: timeTrace[i] }));
  combined.sort((a, b) => a.t - b.t);

  return {
    weightTrace: combined.map((c) => c.w),
    timeTrace: combined.map((c) => c.t),
    finalWeight: weight,
    totalChange: weight - wInitial,
  };
}

/**
 * Simulate a periodic pre/post pairing protocol at fixed dt.
 * Common experimental paradigm: 60 pairings at 1 Hz or similar.
 *
 * @param {object} opts
 * @param {number} opts.pairingDt   fixed dt between pre and post (ms)
 * @param {number} [opts.numPairings=60] number of pairings
 * @param {number} [opts.pairingInterval=1000] ms between pairing onsets
 * @param {object} [opts.params]    STDP parameters
 * @param {number} [opts.wInitial]  initial weight
 * @returns {{weightTrace:number[], pairingIndex:number[], finalWeight:number, totalChange:number}}
 */
export function simulatePairingProtocol(opts = {}) {
  const {
    pairingDt,
    numPairings = 60,
    pairingInterval = 1000,
    params = {},
    wInitial = STDP_DEFAULTS.wInitial,
  } = opts;

  const p = { ...STDP_DEFAULTS, ...params };
  const { wMin, wMax } = p;

  let weight = wInitial;
  const weightTrace = [weight];
  const pairingIndex = [0];

  for (let i = 0; i < numPairings; i++) {
    const dW = stdpWindow(pairingDt, p);
    weight = Math.min(wMax, Math.max(wMin, weight + dW));
    weightTrace.push(weight);
    pairingIndex.push(i + 1);
  }

  return {
    weightTrace,
    pairingIndex,
    finalWeight: weight,
    totalChange: weight - wInitial,
  };
}

/**
 * Compute the equilibrium weight for a given pairing dt under
 * additive STDP with hard bounds. Useful for predicting
 * the stable fixed point of repeated pairing.
 */
export function equilibriumWeight(pairingDt, opts = {}) {
  const p = { ...STDP_DEFAULTS, ...opts };
  const dW = stdpWindow(pairingDt, p);
  if (dW > 0) return p.wMax;
  if (dW < 0) return p.wMin;
  return p.wInitial;
}

/**
 * Generate Poisson-distributed spike times for realistic train simulation.
 * Uses a deterministic seeded PRNG for reproducibility.
 */
export function generatePoissonSpikes(opts = {}) {
  const {
    rate = 10,        // Hz
    duration = 1000,  // ms
    seed = 12345,
  } = opts;

  // Simple LCG for determinism
  let state = seed >>> 0;
  const rand = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };

  const spikes = [];
  const meanISI = 1000 / rate; // ms
  let t = 0;
  while (t < duration) {
    // Exponential ISI via inverse transform
    const isi = -meanISI * Math.log(1 - rand());
    t += isi;
    if (t < duration) spikes.push(t);
  }
  return spikes;
}
