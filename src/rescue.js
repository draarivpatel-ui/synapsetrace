// The workbench owns the baseline. Each intervention starts from that same run.
import { simulateAxon, computeSafetyFactor, AP_THRESHOLD } from './axon.js';
import { initialState, rk4Step } from './hh.js';

// Duration of the first excursion above 0 mV. Interpolate both crossings
// in the same way the cable solver measures activation.
function spikeDuration(t, v, onset) {
  for (let j = 1; j < v.length; j++) {
    if (v[j - 1] > AP_THRESHOLD && v[j] <= AP_THRESHOLD) {
      const fraction = (v[j - 1] - AP_THRESHOLD) / (v[j - 1] - v[j]);
      return t[j - 1] + fraction * (t[j] - t[j - 1]) - onset;
    }
  }
  return null;
}

export function compareCable(baseline, preset) {
  const p = baseline.params;
  let run = baseline;
  if (preset === '4ap') run = simulateAxon({ ...p, gKNode: p.gKNode * 0.6 });
  else if (preset === 'heat') run = simulateAxon({ ...p, temperature: p.temperature + 2 });
  else if (preset !== 'baseline') throw new RangeError('Unknown cable preset');

  const sf = computeSafetyFactor(run);
  const baseSF = computeSafetyFactor(baseline);
  const gained = [], lost = [];
  const nodes = run.nodeVoltages.map((v, i) => {
    const fired = run.activationTimes[i] >= 0;
    if (fired && baseline.activationTimes[i] < 0) gained.push(i);
    if (!fired && baseline.activationTimes[i] >= 0) lost.push(i);
    const peak = Math.max(...v);
    const step = v.indexOf(peak);
    return { fired, peak, step, width: fired ? spikeDuration(run.t, v, run.activationTimes[i]) : null };
  });
  return { run, nodes, sf, baseSF, delta: sf - baseSF, gained, lost };
}

// Replay only the probed node's ionic step. The implicit axial solve changes
// voltage alone, so the next recorded voltage plus the three RK4 gates is the
// exact next state. Using steady-state gates at each sample would lose history.
export function probeCurrents(run, index) {
  const { t, params: p, compartments, nodeVoltages } = run;
  const c = compartments[2 * index];
  const voltage = nodeVoltages[index];
  const params = {
    Cm: c.Cm, gNa: c.gNa, gK: c.gK, gL: c.gLeak, EL: c.EL, ENa: p.ENa, EK: p.EK,
    tempFactor: p.Q10 ** ((p.temperature - 6.3) / 10),
    ttxBlock: p.ttxBlock || 0, teaBlock: p.teaBlock || 0,
  };
  const sodium = new Float64Array(t.length);
  const potassium = new Float64Array(t.length);
  let state = initialState(p.Vrest, params.tempFactor);
  const clamp = x => Math.max(0, Math.min(1, x));
  for (let j = 0; j < t.length; j++) {
    const V = voltage[j];
    sodium[j] = c.gNa * (1 - params.ttxBlock) * state.m ** 3 * state.h * (V - p.ENa);
    potassium[j] = c.gK * (1 - params.teaBlock) * state.n ** 4 * (V - p.EK);
    if (j === t.length - 1) break;
    params.Iext = index === p.stimulusNode && t[j] >= p.stimulusStart &&
      t[j] < p.stimulusStart + p.stimulusDuration ? p.stimulusCurrent : 0;
    const next = rk4Step({ ...state, V }, p.dt, params);
    state = { m: clamp(next.m), h: clamp(next.h), n: clamp(next.n) };
  }
  return { sodium, potassium };
}

// Relative to the model's detection threshold, not a second firing criterion.
export function voltageColor(v) {
  const cold = [39, 128, 201], warm = [241, 157, 20], hot = [203, 24, 68];
  const rising = v < AP_THRESHOLD;
  const f = rising ? Math.max(0, (v + 65) / 65) : Math.min(1, v / 25);
  const a = rising ? cold : warm, b = rising ? warm : hot;
  return 'rgb(' + a.map((x, i) => Math.round(x + (b[i] - x) * f)).join(',') + ')';
}
