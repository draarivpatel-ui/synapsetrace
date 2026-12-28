/**
 * SynapseTrace - STDP Simulator Tests
 * Deterministic tests for Bi & Poo STDP window, weight evolution,
 * LTP/LTD direction, and pairing protocols.
 */

import { test } from 'node:test';
import assert from 'node:assert';
import {
  stdpWindow, stdpCurve, simulateSTDP, simulatePairingProtocol,
  equilibriumWeight, generatePoissonSpikes, STDP_DEFAULTS,
} from '../src/stdp.js';

// ---------- STDP window math tests ----------

test('stdpWindow at dt=0 returns 0', () => {
  assert.strictEqual(stdpWindow(0), 0);
});

test('stdpWindow at dt>0 returns positive value (LTP)', () => {
  assert.ok(stdpWindow(10) > 0);
});

test('stdpWindow at dt<0 returns negative value (LTD)', () => {
  assert.ok(stdpWindow(-10) < 0);
});

test('stdpWindow LTP at dt=0+ equals Aplus', () => {
  const p = { Aplus: 0.01, Aminus: 0.01, tauPlus: 17, tauMinus: 34 };
  const val = stdpWindow(0.0001, p);
  assert.ok(Math.abs(val - 0.01) < 0.0001);
});

test('stdpWindow LTD at dt=0- equals -Aminus', () => {
  const p = { Aplus: 0.01, Aminus: 0.01, tauPlus: 17, tauMinus: 34 };
  const val = stdpWindow(-0.0001, p);
  assert.ok(Math.abs(val - (-0.01)) < 0.0001);
});

test('stdpWindow LTP decays exponentially with dt', () => {
  const p = { Aplus: 0.01, Aminus: 0.01, tauPlus: 17, tauMinus: 34 };
  const v10 = stdpWindow(10, p);
  const v20 = stdpWindow(20, p);
  const expectedRatio = Math.exp(-10 / 17);
  assert.ok(Math.abs(v20 / v10 - expectedRatio) < 1e-10);
});

test('stdpWindow LTD decays exponentially with |dt|', () => {
  const p = { Aplus: 0.01, Aminus: 0.01, tauPlus: 17, tauMinus: 34 };
  const v10 = stdpWindow(-10, p);
  const v20 = stdpWindow(-20, p);
  const expectedRatio = Math.exp(-10 / 34);
  assert.ok(Math.abs(v20 / v10 - expectedRatio) < 1e-10);
});

test('stdpWindow exact value at dt=10 with defaults', () => {
  const expected = 0.005 * Math.exp(-10 / 17);
  const val = stdpWindow(10);
  assert.ok(Math.abs(val - expected) < 1e-15);
});

test('stdpWindow exact value at dt=-10 with defaults', () => {
  const expected = -0.00525 * Math.exp(-10 / 34);
  const val = stdpWindow(-10);
  assert.ok(Math.abs(val - expected) < 1e-15);
});

test('stdpWindow exact value at dt=17 (tau+)', () => {
  const expected = 0.005 * Math.exp(-1);
  const val = stdpWindow(17);
  assert.ok(Math.abs(val - expected) < 1e-15);
});

test('stdpWindow exact value at dt=-34 (tau-)', () => {
  const expected = -0.00525 * Math.exp(-1);
  const val = stdpWindow(-34);
  assert.ok(Math.abs(val - expected) < 1e-15);
});

test('stdpWindow is asymmetric: |LTD at -dt| != LTP at +dt (A- > A+)', () => {
  const ltp = stdpWindow(10);
  const ltd = stdpWindow(-10);
  assert.ok(Math.abs(ltd) > ltp, `LTP=${ltp}, |LTD|=${Math.abs(ltd)}`);
});

test('stdpWindow with custom Aplus scales linearly', () => {
  const v1 = stdpWindow(10, { Aplus: 0.005 });
  const v2 = stdpWindow(10, { Aplus: 0.010 });
  assert.ok(Math.abs(v2 - 2 * v1) < 1e-15);
});

test('stdpWindow with custom Aminus scales linearly', () => {
  const v1 = stdpWindow(-10, { Aminus: 0.005 });
  const v2 = stdpWindow(-10, { Aminus: 0.010 });
  assert.ok(Math.abs(v2 - 2 * v1) < 1e-15);
});

test('stdpWindow with larger tauPlus decays slower', () => {
  const v1 = stdpWindow(20, { tauPlus: 10 });
  const v2 = stdpWindow(20, { tauPlus: 40 });
  assert.ok(v2 > v1);
});

test('stdpWindow with larger tauMinus decays slower', () => {
  const v1 = stdpWindow(-20, { tauMinus: 10 });
  const v2 = stdpWindow(-20, { tauMinus: 40 });
  assert.ok(Math.abs(v2) > Math.abs(v1));
});

test('stdpWindow at large positive dt approaches 0', () => {
  const val = stdpWindow(500);
  assert.ok(Math.abs(val) < 1e-10);
});

test('stdpWindow at large negative dt approaches 0', () => {
  const val = stdpWindow(-500);
  assert.ok(Math.abs(val) < 1e-6);
});

test('stdpWindow is deterministic', () => {
  assert.strictEqual(stdpWindow(10), stdpWindow(10));
  assert.strictEqual(stdpWindow(-10), stdpWindow(-10));
});

// ---------- STDP curve tests ----------

test('stdpCurve returns correct number of points', () => {
  const curve = stdpCurve({ dtMin: -50, dtMax: 50, dtStep: 1 });
  assert.strictEqual(curve.dt.length, 101);
  assert.strictEqual(curve.dW.length, 101);
});

test('stdpCurve dt array is correct', () => {
  const curve = stdpCurve({ dtMin: -5, dtMax: 5, dtStep: 1 });
  assert.deepStrictEqual(curve.dt, [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5]);
});

test('stdpCurve dW is positive for dt>0', () => {
  const curve = stdpCurve({ dtMin: -100, dtMax: 100, dtStep: 1 });
  for (let i = 0; i < curve.dt.length; i++) {
    if (curve.dt[i] > 0) assert.ok(curve.dW[i] > 0);
  }
});

test('stdpCurve dW is negative for dt<0', () => {
  const curve = stdpCurve({ dtMin: -100, dtMax: 100, dtStep: 1 });
  for (let i = 0; i < curve.dt.length; i++) {
    if (curve.dt[i] < 0) assert.ok(curve.dW[i] < 0);
  }
});

test('stdpCurve dW is zero at dt=0', () => {
  const curve = stdpCurve({ dtMin: -10, dtMax: 10, dtStep: 1 });
  const zeroIdx = curve.dt.indexOf(0);
  assert.strictEqual(curve.dW[zeroIdx], 0);
});

test('stdpCurve is deterministic', () => {
  const c1 = stdpCurve({ dtMin: -50, dtMax: 50, dtStep: 1 });
  const c2 = stdpCurve({ dtMin: -50, dtMax: 50, dtStep: 1 });
  assert.deepStrictEqual(c1.dt, c2.dt);
  assert.deepStrictEqual(c1.dW, c2.dW);
});

// ---------- Pairing protocol tests ----------

test('simulatePairingProtocol with dt>0 causes LTP (weight increases)', () => {
  const r = simulatePairingProtocol({ pairingDt: 10, numPairings: 60 });
  assert.ok(r.finalWeight > r.weightTrace[0]);
  assert.ok(r.totalChange > 0);
});

test('simulatePairingProtocol with dt<0 causes LTD (weight decreases)', () => {
  const r = simulatePairingProtocol({ pairingDt: -10, numPairings: 60 });
  assert.ok(r.finalWeight < r.weightTrace[0]);
  assert.ok(r.totalChange < 0);
});

test('simulatePairingProtocol with dt=0 causes no change', () => {
  const r = simulatePairingProtocol({ pairingDt: 0, numPairings: 60 });
  assert.ok(Math.abs(r.totalChange) < 1e-15);
});

test('BENCHMARK P1-2: simulatePairingProtocol({pairingDt:10, numPairings:60, wInitial:0.5}).totalChange matches +0.166592 within 1e-5', () => {
  const r = simulatePairingProtocol({ pairingDt: 10, numPairings: 60, wInitial: 0.5 });
  assert.ok(
    Math.abs(r.totalChange - 0.166592) < 1e-5,
    `totalChange = ${r.totalChange}, expected +0.166592 within 1e-5`
  );
});

test('simulatePairingProtocol weight trace has correct length', () => {
  const r = simulatePairingProtocol({ pairingDt: 10, numPairings: 60 });
  assert.strictEqual(r.weightTrace.length, 61); // initial + 60 pairings
  assert.strictEqual(r.pairingIndex.length, 61);
});

test('simulatePairingProtocol weight stays within [wMin, wMax]', () => {
  const r = simulatePairingProtocol({
    pairingDt: 5, numPairings: 500,
    params: { wMin: 0, wMax: 1 },
  });
  for (const w of r.weightTrace) {
    assert.ok(w >= 0 && w <= 1, `Weight out of bounds: ${w}`);
  }
});

test('simulatePairingProtocol LTP saturates at wMax', () => {
  const r = simulatePairingProtocol({
    pairingDt: 1, numPairings: 10000,
    params: { wMin: 0, wMax: 1, Aplus: 0.01 },
    wInitial: 0.5,
  });
  assert.ok(Math.abs(r.finalWeight - 1.0) < 1e-10);
});

test('simulatePairingProtocol LTD saturates at wMin', () => {
  const r = simulatePairingProtocol({
    pairingDt: -1, numPairings: 10000,
    params: { wMin: 0, wMax: 1, Aminus: 0.01 },
    wInitial: 0.5,
  });
  assert.ok(Math.abs(r.finalWeight - 0.0) < 1e-10);
});

test('simulatePairingProtocol is deterministic', () => {
  const r1 = simulatePairingProtocol({ pairingDt: 10, numPairings: 60 });
  const r2 = simulatePairingProtocol({ pairingDt: 10, numPairings: 60 });
  assert.deepStrictEqual(r1.weightTrace, r2.weightTrace);
});

test('simulatePairingProtocol larger |dt| gives smaller change per pairing', () => {
  const r1 = simulatePairingProtocol({ pairingDt: 5, numPairings: 1 });
  const r2 = simulatePairingProtocol({ pairingDt: 50, numPairings: 1 });
  assert.ok(Math.abs(r1.totalChange) > Math.abs(r2.totalChange));
});

test('simulatePairingProtocol initial weight is respected', () => {
  const r = simulatePairingProtocol({ pairingDt: 10, numPairings: 10, wInitial: 0.3 });
  assert.strictEqual(r.weightTrace[0], 0.3);
});

test('simulatePairingProtocol pairingIndex is correct', () => {
  const r = simulatePairingProtocol({ pairingDt: 10, numPairings: 5 });
  assert.deepStrictEqual(r.pairingIndex, [0, 1, 2, 3, 4, 5]);
});

// ---------- Spike train STDP tests ----------

test('simulateSTDP with pre-before-post causes LTP', () => {
  const r = simulateSTDP({
    preTimes: [10, 30, 50],
    postTimes: [15, 35, 55],
    wInitial: 0.5,
  });
  assert.ok(r.finalWeight > 0.5);
});

test('simulateSTDP with post-before-pre causes LTD', () => {
  const r = simulateSTDP({
    preTimes: [15, 35, 55],
    postTimes: [10, 30, 50],
    wInitial: 0.5,
  });
  assert.ok(r.finalWeight < 0.5);
});

test('simulateSTDP weight stays in bounds', () => {
  const r = simulateSTDP({
    preTimes: Array.from({ length: 100 }, (_, i) => i * 10),
    postTimes: Array.from({ length: 100 }, (_, i) => i * 10 + 5),
    params: { wMin: 0, wMax: 1 },
    wInitial: 0.5,
  });
  for (const w of r.weightTrace) {
    assert.ok(w >= 0 && w <= 1);
  }
});

test('simulateSTDP is deterministic', () => {
  const opts = {
    preTimes: [10, 30, 50],
    postTimes: [15, 35, 55],
    wInitial: 0.5,
  };
  const r1 = simulateSTDP(opts);
  const r2 = simulateSTDP(opts);
  assert.deepStrictEqual(r1.weightTrace, r2.weightTrace);
});

test('simulateSTDP all-to-all scheme differs from nearest', () => {
  const opts = {
    preTimes: [10, 20, 30],
    postTimes: [15, 25, 35],
    wInitial: 0.5,
  };
  const rNearest = simulateSTDP({ ...opts, scheme: 'nearest' });
  const rAll = simulateSTDP({ ...opts, scheme: 'all' });
  // All-to-all considers more pairs, so total change should differ
  assert.notStrictEqual(rNearest.totalChange, rAll.totalChange);
});

test('simulateSTDP with empty spike trains causes no change', () => {
  const r = simulateSTDP({ preTimes: [], postTimes: [], wInitial: 0.5 });
  assert.strictEqual(r.finalWeight, 0.5);
  assert.strictEqual(r.totalChange, 0);
});

// ---------- Equilibrium weight tests ----------

test('equilibriumWeight for dt>0 returns wMax', () => {
  const w = equilibriumWeight(10, { wMax: 1 });
  assert.strictEqual(w, 1);
});

test('equilibriumWeight for dt<0 returns wMin', () => {
  const w = equilibriumWeight(-10, { wMin: 0 });
  assert.strictEqual(w, 0);
});

test('equilibriumWeight for dt=0 returns wInitial', () => {
  const w = equilibriumWeight(0, { wInitial: 0.5 });
  assert.strictEqual(w, 0.5);
});

// ---------- Poisson spike generation tests ----------

test('generatePoissonSpikes is deterministic with same seed', () => {
  const s1 = generatePoissonSpikes({ rate: 10, duration: 1000, seed: 42 });
  const s2 = generatePoissonSpikes({ rate: 10, duration: 1000, seed: 42 });
  assert.deepStrictEqual(s1, s2);
});

test('generatePoissonSpikes different seeds give different results', () => {
  const s1 = generatePoissonSpikes({ rate: 10, duration: 1000, seed: 42 });
  const s2 = generatePoissonSpikes({ rate: 10, duration: 1000, seed: 99 });
  assert.notDeepStrictEqual(s1, s2);
});

test('generatePoissonSpikes all spikes within duration', () => {
  const spikes = generatePoissonSpikes({ rate: 20, duration: 500, seed: 123 });
  for (const t of spikes) {
    assert.ok(t >= 0 && t < 500);
  }
});

test('generatePoissonSpikes spike times are sorted', () => {
  const spikes = generatePoissonSpikes({ rate: 20, duration: 1000, seed: 123 });
  for (let i = 1; i < spikes.length; i++) {
    assert.ok(spikes[i] > spikes[i - 1]);
  }
});

test('generatePoissonSpikes higher rate gives more spikes on average', () => {
  const low = generatePoissonSpikes({ rate: 5, duration: 5000, seed: 42 });
  const high = generatePoissonSpikes({ rate: 50, duration: 5000, seed: 42 });
  assert.ok(high.length > low.length);
});

test('generatePoissonSpikes approximate rate matches expected', () => {
  const spikes = generatePoissonSpikes({ rate: 20, duration: 10000, seed: 42 });
  const actualRate = spikes.length / 10; // spikes per second
  assert.ok(actualRate > 15 && actualRate < 25, `Rate = ${actualRate} Hz`);
});

// ---------- Defaults tests ----------

test('STDP_DEFAULTS has correct Aplus', () => {
  assert.strictEqual(STDP_DEFAULTS.Aplus, 0.005);
});

test('STDP_DEFAULTS has correct Aminus', () => {
  assert.strictEqual(STDP_DEFAULTS.Aminus, 0.00525);
});

test('STDP_DEFAULTS has correct tauPlus', () => {
  assert.strictEqual(STDP_DEFAULTS.tauPlus, 17);
});

test('STDP_DEFAULTS has correct tauMinus', () => {
  assert.strictEqual(STDP_DEFAULTS.tauMinus, 34);
});

test('STDP_DEFAULTS has wMin=0 and wMax=1', () => {
  assert.strictEqual(STDP_DEFAULTS.wMin, 0);
  assert.strictEqual(STDP_DEFAULTS.wMax, 1);
});

// ---------- Bi & Poo specific values ----------

test('Bi & Poo: LTP max at dt->0+ is Aplus', () => {
  const val = stdpWindow(0.001, STDP_DEFAULTS);
  assert.ok(Math.abs(val - STDP_DEFAULTS.Aplus) < 0.0001);
});

test('Bi & Poo: LTD max at dt->0- is -Aminus', () => {
  const val = stdpWindow(-0.001, STDP_DEFAULTS);
  assert.ok(Math.abs(val - (-STDP_DEFAULTS.Aminus)) < 0.0001);
});

test('Bi & Poo: window crosses zero at dt=0', () => {
  const pos = stdpWindow(0.001);
  const neg = stdpWindow(-0.001);
  assert.ok(pos > 0);
  assert.ok(neg < 0);
});

test('Bi & Poo: tau- > tau+ (LTD window is wider)', () => {
  assert.ok(STDP_DEFAULTS.tauMinus > STDP_DEFAULTS.tauPlus);
});

test('Bi & Poo: at dt=+50ms LTP is small but positive', () => {
  const val = stdpWindow(50);
  assert.ok(val > 0 && val < 0.001);
});

test('Bi & Poo: at dt=-50ms LTD is small but negative', () => {
  const val = stdpWindow(-50);
  assert.ok(val < 0 && val > -0.005);
});

// ---------- LTP/LTD flip test (key demo) ----------

test('LTP/LTD flip: dt=+10 gives LTP, dt=-10 gives LTD', () => {
  const ltp = simulatePairingProtocol({ pairingDt: 10, numPairings: 60 });
  const ltd = simulatePairingProtocol({ pairingDt: -10, numPairings: 60 });
  assert.ok(ltp.totalChange > 0, 'dt=+10 should cause LTP');
  assert.ok(ltd.totalChange < 0, 'dt=-10 should cause LTD');
});

test('LTP/LTD flip: magnitude of change depends on |dt|', () => {
  const near = simulatePairingProtocol({ pairingDt: 5, numPairings: 10 });
  const far = simulatePairingProtocol({ pairingDt: 50, numPairings: 10 });
  assert.ok(Math.abs(near.totalChange) > Math.abs(far.totalChange));
});
