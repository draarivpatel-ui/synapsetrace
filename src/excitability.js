/**
 * SynapseTrace - F-I curve and double-pulse refractory analysis (v11).
 * Every number comes from the RK4 solver in hh.js. Nothing here is tabulated.
 * The two sweeps are generators, so the page can compute them in short slices.
 */
import { simulate, detectPeaks, derivatives, initialState, rk4Step } from './hh.js';

// ---------- Frequency-current curve ----------

// Mild doses. At EK = -60 mV rest is unstable and the model fires with no input.
// At 50% TTX it never fires repetitively up to 30 uA/cm^2. Neither has a
// rheobase to plot.
export const MEMBRANES = Object.freeze([
  { id: 'normal', label: 'Normal', options: {} },
  { id: 'potassium', label: 'Hyperkalemia', options: { channelParams: { EK: -70 } } },
  { id: 'ttx', label: 'Partial TTX', options: { ttxBlock: 0.2 } },
]);

export const FI = Object.freeze({ min: 0, max: 30, step: 0.5, start: 5, pulse: 1000, dt: 0.05 });

// Voltage where the net ionic current is zero with every gate at steady state.
// Starting there keeps the settling transient out of the spike count.
export function restingVoltage({ ttxBlock = 0, channelParams = {} } = {}) {
  let low = -90, high = -40;
  for (let i = 0; i < 60; i++) {
    const V = (low + high) / 2;
    const { m, h, n } = initialState(V);
    if (derivatives(V, m, h, n, { ...channelParams, ttxBlock }).dV > 0) low = V;
    else high = V;
  }
  return (low + high) / 2;
}

export function currentStep(membrane, current, protocol = FI) {
  const { start, pulse, dt } = protocol;
  return simulate({
    ...membrane.options, Vrest: restingVoltage(membrane.options),
    Iext: current, pulseStart: start, pulseDuration: pulse, duration: start + pulse, dt,
  });
}

// Mean rate over the second half of the step. A train that dies out before the
// step ends is a transient, not repetitive firing, and counts as 0 Hz.
export function measureRate(run) {
  const { pulseStart, pulseDuration } = run.params;
  const end = pulseStart + pulseDuration;
  const spikes = detectPeaks(run.t, run.V, 0).filter(p => p.time >= pulseStart);
  const late = spikes.filter(p => p.time >= pulseStart + pulseDuration / 2);
  if (late.length < 3) return { spikes: spikes.length, hz: 0 };
  const period = (late.at(-1).time - late[0].time) / (late.length - 1);
  return { spikes: spikes.length, hz: end - late.at(-1).time < 1.5 * period ? 1000 / period : 0 };
}

export function rateAt(membrane, current, protocol = FI) {
  return { current, ...measureRate(currentStep(membrane, current, protocol)) };
}

// Yields each grid point, then returns the curve with both thresholds refined.
export function* sweepFI(membrane, protocol = FI) {
  const { min, max, step } = protocol;
  const points = [];
  for (let i = 0; i <= Math.round((max - min) / step); i++) {
    points.push(rateAt(membrane, min + i * step, protocol));
    yield points;
  }
  function* refine(passes) {
    const i = points.findIndex(passes);
    if (i < 0) return null;
    let high = points[i];
    let low = i ? points[i - 1].current : high.current;
    while (high.current - low > 0.001) {
      const middle = rateAt(membrane, (low + high.current) / 2, protocol);
      if (passes(middle)) high = middle;
      else low = middle.current;
      yield points;
    }
    return high;
  }
  const first = yield* refine(p => p.spikes > 0);
  const onset = yield* refine(p => p.hz > 0);
  return {
    points,
    firstSpike: first && first.current,
    rheobase: onset && onset.current,
    jump: onset && onset.hz,
    peak: Math.max(...points.map(p => p.hz)),
  };
}

// ---------- Double-pulse refractory period ----------

export const PAIR = Object.freeze({
  dt: 0.01, width: 0.5, min: 2, max: 20, step: 0.25,
  same: 2,        // first pulse, in multiples of the resting threshold
  margin: 1.2,    // stronger pulse, relative to what the interval requires
  cap: 50,        // strongest second pulse tried
  window: 12,     // ms searched for a response
});

const clamp = x => Math.min(1, Math.max(0, x));
function advance(state, current) {
  const next = rk4Step(state, PAIR.dt, { Iext: current });
  return { V: next.V, m: clamp(next.m), h: clamp(next.h), n: clamp(next.n) };
}
const WIDTH_STEPS = Math.round(PAIR.width / PAIR.dt);

// A large pulse can drag V past 0 mV with no spike behind it. Count a spike only
// if the membrane climbs above 0 mV and above its own voltage at pulse release.
function respond(state, current) {
  let peak = -Infinity, release;
  for (let i = 0; i <= Math.round(PAIR.window / PAIR.dt); i++) {
    if (i === WIDTH_STEPS) release = state.V;
    if (i >= WIDTH_STEPS) peak = Math.max(peak, state.V);
    state = advance(state, i < WIDTH_STEPS ? current : 0);
  }
  return { fired: peak > 0 && peak > release + 1e-9, peak, release };
}

export function createPairedPulse() {
  const rest = initialState(restingVoltage());
  let low = 0, threshold = 100;
  while (threshold - low > 1e-4) {
    const middle = (low + threshold) / 2;
    if (respond(rest, middle).fired) threshold = middle;
    else low = middle;
  }

  // States after the first pulse. Each second pulse branches from this record.
  const after = [rest];
  for (let i = 0; i < Math.round(PAIR.max / PAIR.dt); i++) {
    after.push(advance(after[i], i < WIDTH_STEPS ? PAIR.same * threshold : 0));
  }
  const firstPeak = Math.max(...after.map(s => s.V));
  const at = gap => after[Math.round(gap / PAIR.dt)];
  const test = (gap, multiple) => respond(at(gap), multiple * threshold);

  // Smallest multiple of the resting threshold that fires, or null up to the cap.
  // Firing is not monotonic in strength, so scan up before bisecting.
  function required(gap, ratio = 1.08) {
    let below = 0;
    for (let k = 0.5; k <= PAIR.cap; k *= ratio) {
      if (test(gap, k).fired) {
        let high = k;
        while (high - below > 0.002) {
          const middle = (below + high) / 2;
          if (test(gap, middle).fired) high = middle;
          else below = middle;
        }
        return high;
      }
      below = k;
    }
    return null;
  }

  const height = result => (result.fired ? result.peak - rest.V : 0);
  const cache = new Map();
  function measure(gap) {
    const key = Math.round(gap / PAIR.dt);
    if (!cache.has(key)) {
      const need = required(gap);
      let strong = need && Math.max(PAIR.same, PAIR.margin * need);
      // Just after the absolute period the margin alone can push past the spike.
      if (strong && !test(gap, strong).fired) strong = need;
      cache.set(key, {
        gap, need, strong,
        phase: need == null ? 'absolute' : need > 1 ? 'relative' : 'recovered',
        same: height(test(gap, PAIR.same)),
        strongest: strong ? height(test(gap, strong)) : 0,
        h: at(gap).h, n: at(gap).n,
      });
    }
    return cache.get(key);
  }

  function* sweep() {
    const points = [];
    for (let i = 0; i <= Math.round((PAIR.max - PAIR.min) / PAIR.step); i++) {
      points.push(measure(PAIR.min + i * PAIR.step));
      yield points;
    }
    function* boundary(coarse, passes) {
      const i = points.findIndex(coarse);
      let start = Math.round(points[i - 1].gap / PAIR.dt);
      let end = Math.round(points[i].gap / PAIR.dt);
      while (end - start > 1) {
        const middle = Math.round((start + end) / 2);
        if (passes(middle * PAIR.dt)) end = middle;
        else start = middle;
        yield points;
      }
      return end * PAIR.dt;
    }
    return {
      points,
      absolute: yield* boundary(p => p.need != null, gap => required(gap, 1.02) != null),
      same: yield* boundary(p => p.same > 0, gap => test(gap, PAIR.same).fired),
      relative: yield* boundary(p => p.phase === 'recovered', gap => test(gap, 1).fired),
    };
  }

  // Full recording for display. Second pulse strength is a multiple of threshold.
  function record(gap, multiple, duration = 40) {
    const steps = Math.round(duration / PAIR.dt);
    const second = Math.round(gap / PAIR.dt);
    const t = new Float64Array(steps + 1), V = new Float64Array(steps + 1), h = new Float64Array(steps + 1);
    let state = rest;
    for (let i = 0; i <= steps; i++) {
      t[i] = i * PAIR.dt; V[i] = state.V; h[i] = state.h;
      const current = (i < WIDTH_STEPS ? PAIR.same : 0) +
        (i >= second && i < second + WIDTH_STEPS ? multiple : 0);
      state = advance(state, current * threshold);
    }
    return { t, V, h };
  }

  return { rest, threshold, firstHeight: firstPeak - rest.V, test, required, measure, sweep, record };
}

export function finish(generator) {
  let step = generator.next();
  while (!step.done) step = generator.next();
  return step.value;
}
