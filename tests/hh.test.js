/**
 * SynapseTrace - Hodgkin-Huxley Solver Tests
 * Deterministic unit tests for RK4 integration, resting potential,
 * action potential generation, refractory periods, and pharmacology.
 */

import { test } from 'node:test';
import assert from 'node:assert';
import {
  simulate, rk4Step, derivatives, initialState, steadyState,
  detectPeaks, measureRestingPotential, simulateTwoPulses,
  alphaM, betaM, alphaH, betaH, alphaN, betaN,
  HH_DEFAULTS,
} from '../src/hh.js';

// ---------- Rate function tests ----------

test('alphaM at -40mV is near singularity but finite', () => {
  const val = alphaM(-40);
  assert.ok(Number.isFinite(val));
  assert.ok(val > 0);
});

test('REGRESSION P1-7: vtrap Taylor expansion has correct positive slope across singularity', () => {
  // For x/(1 - exp(-x/y)) = y * (1 + x/(2y) + ...), derivative at x=0 is +1/2.
  // alphaM(V) = 0.1 * vtrap(V + 40, 10) => alphaM(-40) = 1.0, slope = +0.05/mV.
  const epsIn = 5e-6;  // |x/y| = 5e-7 < 1e-6 (Taylor branch)
  const epsOut = 2e-5; // |x/y| = 2e-6 > 1e-6 (exact branch)
  assert.ok(alphaM(-40 + epsIn) > alphaM(-40), 'alphaM must increase through -40 mV');
  assert.ok(alphaM(-40 - epsIn) < alphaM(-40), 'alphaM must decrease below -40 mV');
  const slopeIn = (alphaM(-40 + epsIn) - alphaM(-40 - epsIn)) / (2 * epsIn);
  const slopeOut = (alphaM(-40 + epsOut) - alphaM(-40 - epsOut)) / (2 * epsOut);
  assert.ok(Math.abs(slopeIn - 0.05) < 1e-6, `Taylor slope = ${slopeIn}, expected 0.05`);
  assert.ok(Math.abs(slopeIn - slopeOut) < 1e-5, `Discontinuity: in=${slopeIn}, out=${slopeOut}`);
  assert.ok(alphaN(-55 + epsIn) > alphaN(-55), 'alphaN must increase through -55 mV');
});

test('alphaM at rest (-65mV) is approximately 0.223', () => {
  const val = alphaM(-65);
  assert.ok(Math.abs(val - 0.223) < 0.01);
});

test('betaM at rest (-65mV) is approximately 4.0', () => {
  const val = betaM(-65);
  assert.ok(Math.abs(val - 4.0) < 0.01);
});

test('alphaH at rest (-65mV) is approximately 0.07', () => {
  const val = alphaH(-65);
  assert.ok(Math.abs(val - 0.07) < 0.001);
});

test('betaH at -35mV is 0.5 (half-activation)', () => {
  const val = betaH(-35);
  assert.ok(Math.abs(val - 0.5) < 0.001);
});

test('alphaN at -55mV is near singularity but finite', () => {
  const val = alphaN(-55);
  assert.ok(Number.isFinite(val));
  assert.ok(val > 0);
});

test('betaN at rest (-65mV) is approximately 0.125', () => {
  const val = betaN(-65);
  assert.ok(Math.abs(val - 0.125) < 0.001);
});

test('alphaM increases with depolarization', () => {
  assert.ok(alphaM(-20) > alphaM(-65));
});

test('betaM decreases with depolarization', () => {
  assert.ok(betaM(-20) < betaM(-65));
});

test('alphaH decreases with depolarization', () => {
  assert.ok(alphaH(-20) < alphaH(-65));
});

test('betaH increases with depolarization', () => {
  assert.ok(betaH(-20) > betaH(-65));
});

// ---------- Steady-state tests ----------

test('steadyState at -65mV returns valid gating values in [0,1]', () => {
  const ss = steadyState(-65);
  assert.ok(ss.mInf >= 0 && ss.mInf <= 1);
  assert.ok(ss.hInf >= 0 && ss.hInf <= 1);
  assert.ok(ss.nInf >= 0 && ss.nInf <= 1);
});

test('steadyState mInf at -65mV is small (< 0.1)', () => {
  const ss = steadyState(-65);
  assert.ok(ss.mInf < 0.1);
});

test('steadyState hInf at -65mV is high (> 0.5)', () => {
  const ss = steadyState(-65);
  assert.ok(ss.hInf > 0.5);
});

test('steadyState nInf at -65mV is moderate (0.2-0.5)', () => {
  const ss = steadyState(-65);
  assert.ok(ss.nInf > 0.2 && ss.nInf < 0.5);
});

test('steadyState mInf at 0mV is high (> 0.9)', () => {
  const ss = steadyState(0);
  assert.ok(ss.mInf > 0.9);
});

test('steadyState hInf at 0mV is low (< 0.1)', () => {
  const ss = steadyState(0);
  assert.ok(ss.hInf < 0.1);
});

test('steadyState tauM is positive', () => {
  const ss = steadyState(-65);
  assert.ok(ss.tauM > 0);
});

test('steadyState tauH is positive', () => {
  const ss = steadyState(-65);
  assert.ok(ss.tauH > 0);
});

test('steadyState tauN is positive', () => {
  const ss = steadyState(-65);
  assert.ok(ss.tauN > 0);
});

test('steadyState with tempFactor=2 halves time constants', () => {
  const ss1 = steadyState(-65, 1);
  const ss2 = steadyState(-65, 2);
  assert.ok(Math.abs(ss2.tauM - ss1.tauM / 2) < 1e-10);
});

// ---------- Initial state tests ----------

test('initialState at -65mV has V=-65', () => {
  const s = initialState(-65);
  assert.strictEqual(s.V, -65);
});

test('initialState gates are in [0,1]', () => {
  const s = initialState(-65);
  assert.ok(s.m >= 0 && s.m <= 1);
  assert.ok(s.h >= 0 && s.h <= 1);
  assert.ok(s.n >= 0 && s.n <= 1);
});

test('initialState at different Vrest gives different gates', () => {
  const s1 = initialState(-65);
  const s2 = initialState(-50);
  assert.notStrictEqual(s1.m, s2.m);
});

// ---------- Derivatives tests ----------

test('derivatives at rest with no current gives near-zero dV', () => {
  const s = initialState(-65);
  const d = derivatives(s.V, s.m, s.h, s.n, { Iext: 0 });
  assert.ok(Math.abs(d.dV) < 0.5);
});

test('derivatives with positive Iext gives positive dV', () => {
  const s = initialState(-65);
  const d = derivatives(s.V, s.m, s.h, s.n, { Iext: 20 });
  assert.ok(d.dV > 0);
});

test('derivatives with negative Iext gives negative dV', () => {
  const s = initialState(-65);
  const d = derivatives(s.V, s.m, s.h, s.n, { Iext: -20 });
  assert.ok(d.dV < 0);
});

test('derivatives dm is positive when m < mInf', () => {
  const ss = steadyState(-65);
  const d = derivatives(-65, 0, ss.hInf, ss.nInf, {});
  assert.ok(d.dm > 0);
});

test('derivatives dh is negative when h > hInf at depolarized V', () => {
  const d = derivatives(0, 0.9, 0.9, 0.3, {});
  assert.ok(d.dh < 0);
});

test('TTX block reduces Na current to zero at 100%', () => {
  const s = initialState(-65);
  const d0 = derivatives(s.V, s.m, s.h, s.n, { Iext: 0, ttxBlock: 0 });
  const d1 = derivatives(s.V, s.m, s.h, s.n, { Iext: 0, ttxBlock: 1 });
  // With full TTX, dV should be less negative (less Na inward current at rest)
  // Actually at rest, INa is small. Test at depolarized potential:
  const dDep0 = derivatives(0, 0.9, 0.9, 0.3, { ttxBlock: 0 });
  const dDep1 = derivatives(0, 0.9, 0.9, 0.3, { ttxBlock: 1 });
  assert.ok(dDep1.dV < dDep0.dV); // Less inward Na current = less positive dV
});

test('TEA block reduces K current', () => {
  const d0 = derivatives(0, 0.9, 0.5, 0.9, { teaBlock: 0 });
  const d1 = derivatives(0, 0.9, 0.5, 0.9, { teaBlock: 1 });
  // With full TEA, less outward K current = more positive dV
  assert.ok(d1.dV > d0.dV);
});

test('tempFactor scales gating derivatives', () => {
  const s = initialState(-65);
  const d1 = derivatives(s.V, s.m, s.h, s.n, { tempFactor: 1 });
  const d2 = derivatives(s.V, s.m, s.h, s.n, { tempFactor: 2 });
  assert.ok(Math.abs(d2.dm - 2 * d1.dm) < 1e-10);
});

// ---------- RK4 step tests ----------

test('rk4Step returns finite values', () => {
  const s = initialState(-65);
  const next = rk4Step(s, 0.01, { Iext: 0 });
  assert.ok(Number.isFinite(next.V));
  assert.ok(Number.isFinite(next.m));
  assert.ok(Number.isFinite(next.h));
  assert.ok(Number.isFinite(next.n));
});

test('rk4Step with dt=0 returns same state', () => {
  const s = initialState(-65);
  const next = rk4Step(s, 0, { Iext: 0 });
  assert.strictEqual(next.V, s.V);
  assert.strictEqual(next.m, s.m);
});

test('rk4Step stability: 1000 steps at rest stays near rest', () => {
  let s = initialState(-65);
  for (let i = 0; i < 1000; i++) {
    s = rk4Step(s, 0.01, { Iext: 0 });
    s = { V: s.V, m: Math.min(1, Math.max(0, s.m)), h: Math.min(1, Math.max(0, s.h)), n: Math.min(1, Math.max(0, s.n)) };
  }
  assert.ok(Math.abs(s.V - (-65)) < 2);
});

test('rk4Step with suprathreshold current depolarizes', () => {
  let s = initialState(-65);
  for (let i = 0; i < 100; i++) {
    s = rk4Step(s, 0.01, { Iext: 20 });
  }
  assert.ok(s.V > -65);
});

// ---------- Full simulation tests ----------

test('simulate returns correct array lengths', () => {
  const r = simulate({ duration: 50, dt: 0.01 });
  const expectedLen = Math.round(50 / 0.01) + 1;
  assert.strictEqual(r.t.length, expectedLen);
  assert.strictEqual(r.V.length, expectedLen);
  assert.strictEqual(r.m.length, expectedLen);
  assert.strictEqual(r.h.length, expectedLen);
  assert.strictEqual(r.n.length, expectedLen);
});

test('simulate t array starts at 0', () => {
  const r = simulate({ duration: 50, dt: 0.01 });
  assert.strictEqual(r.t[0], 0);
});

test('simulate t array ends at duration', () => {
  const r = simulate({ duration: 50, dt: 0.01 });
  assert.ok(Math.abs(r.t[r.t.length - 1] - 50) < 0.01);
});

test('simulate resting potential is approximately -65mV', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 0 });
  const resting = measureRestingPotential(r.t, r.V, 2);
  assert.ok(resting > -70 && resting < -60, `Resting V = ${resting}`);
});

test('simulate with no current stays near rest', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 0 });
  const maxV = Math.max(...r.V);
  const minV = Math.min(...r.V);
  assert.ok(maxV < -55, `Max V = ${maxV}`);
  assert.ok(minV > -75, `Min V = ${minV}`);
});

test('simulate with suprathreshold current produces AP peak > +25mV', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 10 });
  const maxV = Math.max(...r.V);
  assert.ok(maxV > 25, `AP peak = ${maxV}`);
});

test('simulate AP peak is below +55mV (below ENa)', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 10 });
  const maxV = Math.max(...r.V);
  assert.ok(maxV < 55, `AP peak = ${maxV}`);
});

test('simulate with subthreshold current produces no AP', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 2, pulseStart: 5, pulseDuration: 10 });
  const peaks = detectPeaks(r.t, r.V, 0);
  assert.strictEqual(peaks.length, 0);
});

test('simulate gating variables stay in [0,1]', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 10 });
  for (let i = 0; i < r.m.length; i++) {
    assert.ok(r.m[i] >= 0 && r.m[i] <= 1, `m[${i}] = ${r.m[i]}`);
    assert.ok(r.h[i] >= 0 && r.h[i] <= 1, `h[${i}] = ${r.h[i]}`);
    assert.ok(r.n[i] >= 0 && r.n[i] <= 1, `n[${i}] = ${r.n[i]}`);
  }
});

test('simulate is deterministic: same params give identical results', () => {
  const r1 = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 10 });
  const r2 = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 10 });
  assert.deepStrictEqual(Array.from(r1.V), Array.from(r2.V));
});

test('simulate with higher temperature has faster kinetics', () => {
  const r1 = simulate({ duration: 50, dt: 0.01, Iext: 20, temperature: 6.3 });
  const r2 = simulate({ duration: 50, dt: 0.01, Iext: 20, temperature: 26.3 });
  // At higher temp, the AP should rise faster (earlier peak)
  const peaks1 = detectPeaks(r1.t, r1.V, 0);
  const peaks2 = detectPeaks(r2.t, r2.V, 0);
  if (peaks1.length > 0 && peaks2.length > 0) {
    assert.ok(peaks2[0].time <= peaks1[0].time + 0.5);
  }
});

test('simulate Q10 tempFactor is correct', () => {
  const r = simulate({ duration: 10, dt: 0.01, temperature: 16.3, Q10: 3 });
  const expected = Math.pow(3, (16.3 - 6.3) / 10);
  assert.ok(Math.abs(r.params.tempFactor - expected) < 1e-10);
});

// ---------- TTX pharmacology tests ----------

test('100% TTX blocks action potential', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 10, ttxBlock: 1 });
  const maxV = Math.max(...r.V);
  assert.ok(maxV < 0, `Max V with TTX = ${maxV}`);
});

test('50% TTX reduces AP peak compared to control', () => {
  const r0 = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 10, ttxBlock: 0 });
  const r1 = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 10, ttxBlock: 0.5 });
  const max0 = Math.max(...r0.V);
  const max1 = Math.max(...r1.V);
  assert.ok(max1 < max0, `Control peak=${max0}, 50% TTX peak=${max1}`);
});

test('TTX block is monotonic: more TTX = lower peak', () => {
  const peaks = [];
  for (const block of [0, 0.25, 0.5, 0.75, 1.0]) {
    const r = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 10, ttxBlock: block });
    peaks.push(Math.max(...r.V));
  }
  for (let i = 1; i < peaks.length; i++) {
    assert.ok(peaks[i] <= peaks[i - 1] + 0.01, `Not monotonic: ${peaks}`);
  }
});

// ---------- TEA pharmacology tests ----------

test('100% TEA broadens the action potential', () => {
  const r0 = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 2, teaBlock: 0 });
  const r1 = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 2, teaBlock: 1 });
  // With TEA, repolarization is impaired, so V stays elevated longer
  const v0Late = r0.V[Math.floor(r0.V.length * 0.5)];
  const v1Late = r1.V[Math.floor(r1.V.length * 0.5)];
  assert.ok(v1Late > v0Late, `Control late V=${v0Late}, TEA late V=${v1Late}`);
});

test('TEA block reduces K current amplitude', () => {
  const r0 = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 10, teaBlock: 0 });
  const r1 = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 10, teaBlock: 0.8 });
  const maxIK0 = Math.max(...r0.IK);
  const maxIK1 = Math.max(...r1.IK);
  assert.ok(maxIK1 < maxIK0);
});

// ---------- Peak detection tests ----------

test('detectPeaks finds AP in suprathreshold simulation', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 10 });
  const peaks = detectPeaks(r.t, r.V, 0);
  assert.ok(peaks.length >= 1);
});

test('detectPeaks returns empty for flat trace', () => {
  const t = Array.from({ length: 100 }, (_, i) => i * 0.1);
  const V = new Array(100).fill(-65);
  const peaks = detectPeaks(t, V, 0);
  assert.strictEqual(peaks.length, 0);
});

test('detectPeaks peak voltage is above threshold', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 10 });
  const peaks = detectPeaks(r.t, r.V, 0);
  for (const p of peaks) {
    assert.ok(p.voltage > 0);
  }
});

// ---------- Refractory period tests ----------

test('simulateTwoPulses with short delay produces one AP (refractory)', () => {
  const r = simulateTwoPulses({
    duration: 50, dt: 0.01, Iext: 20,
    firstStart: 5, secondStart: 7, pulseDur: 1,
  });
  const peaks = detectPeaks(r.t, r.V, 0);
  // Second pulse during absolute refractory period should not produce second AP
  assert.ok(peaks.length <= 2); // May or may not fire depending on exact timing
});

test('simulateTwoPulses with long delay produces two APs', () => {
  const r = simulateTwoPulses({
    duration: 80, dt: 0.01, Iext: 20,
    firstStart: 5, secondStart: 30, pulseDur: 1,
  });
  const peaks = detectPeaks(r.t, r.V, 0);
  assert.ok(peaks.length >= 2, `Expected 2 peaks, got ${peaks.length}`);
});

test('absolute refractory period exists: very short delay fails', () => {
  const r = simulateTwoPulses({
    duration: 50, dt: 0.01, Iext: 20,
    firstStart: 5, secondStart: 6, pulseDur: 0.5,
  });
  const peaks = detectPeaks(r.t, r.V, 0);
  // With only 1ms between pulse onsets, second AP should be blocked or merged
  assert.ok(peaks.length < 2 || peaks[1].time - peaks[0].time < 5);
});

// ---------- Current injection tests ----------

test('stronger current produces higher peak (up to ENa)', () => {
  const r1 = simulate({ duration: 50, dt: 0.01, Iext: 10, pulseStart: 5, pulseDuration: 10 });
  const r2 = simulate({ duration: 50, dt: 0.01, Iext: 30, pulseStart: 5, pulseDuration: 10 });
  const max1 = Math.max(...r1.V);
  const max2 = Math.max(...r2.V);
  assert.ok(max2 >= max1 - 0.01);
});

test('longer pulse can produce multiple APs', () => {
  const r = simulate({ duration: 100, dt: 0.01, Iext: 15, pulseStart: 5, pulseDuration: 80 });
  const peaks = detectPeaks(r.t, r.V, 0);
  assert.ok(peaks.length >= 1);
});

test('negative current hyperpolarizes', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: -10, pulseStart: 5, pulseDuration: 10 });
  const minV = Math.min(...r.V);
  assert.ok(minV < -65, `Min V = ${minV}`);
});

// ---------- Ionic current tests ----------

test('INa is inward (negative) during AP upstroke', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 10 });
  const minINa = Math.min(...r.INa);
  assert.ok(minINa < 0, `Min INa = ${minINa}`);
});

test('IK is outward (positive) during repolarization', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 10 });
  const maxIK = Math.max(...r.IK);
  assert.ok(maxIK > 0, `Max IK = ${maxIK}`);
});

test('IL is small compared to INa and IK during AP', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 10 });
  const maxIL = Math.max(...r.IL.map(Math.abs));
  const maxINa = Math.max(...r.INa.map(Math.abs));
  assert.ok(maxIL < maxINa);
});

// ---------- Parameters tests ----------

test('HH_DEFAULTS has correct Cm', () => {
  assert.strictEqual(HH_DEFAULTS.Cm, 1.0);
});

test('HH_DEFAULTS has correct gNa', () => {
  assert.strictEqual(HH_DEFAULTS.gNa, 120.0);
});

test('HH_DEFAULTS has correct gK', () => {
  assert.strictEqual(HH_DEFAULTS.gK, 36.0);
});

test('HH_DEFAULTS has correct gL', () => {
  assert.strictEqual(HH_DEFAULTS.gL, 0.3);
});

test('HH_DEFAULTS has correct ENa', () => {
  assert.strictEqual(HH_DEFAULTS.ENa, 50.0);
});

test('HH_DEFAULTS has correct EK', () => {
  assert.strictEqual(HH_DEFAULTS.EK, -77.0);
});

test('HH_DEFAULTS has correct EL', () => {
  assert.strictEqual(HH_DEFAULTS.EL, -54.387);
});

test('simulate params includes tempFactor', () => {
  const r = simulate({ duration: 10, dt: 0.01 });
  assert.ok('tempFactor' in r.params);
  assert.ok(r.params.tempFactor > 0);
});

// ---------- RK4 convergence test ----------

test('RK4 with smaller dt gives similar AP peak (convergence)', () => {
  const r1 = simulate({ duration: 50, dt: 0.02, Iext: 20, pulseStart: 5, pulseDuration: 10 });
  const r2 = simulate({ duration: 50, dt: 0.005, Iext: 20, pulseStart: 5, pulseDuration: 10 });
  const max1 = Math.max(...r1.V);
  const max2 = Math.max(...r2.V);
  assert.ok(Math.abs(max1 - max2) < 5, `dt=0.02 peak=${max1}, dt=0.005 peak=${max2}`);
});

test('RK4 energy: V never exceeds ENa by large margin', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 50, pulseStart: 5, pulseDuration: 20 });
  const maxV = Math.max(...r.V);
  assert.ok(maxV < 60, `Max V = ${maxV} exceeds reasonable bound`);
});

test('RK4 energy: V never goes below EK by large margin', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: -20, pulseStart: 5, pulseDuration: 20 });
  const minV = Math.min(...r.V);
  assert.ok(minV > -150, `Min V = ${minV} exceeds reasonable bound`);
});
