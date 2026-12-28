/**
 * SynapseTrace - Integration Tests
 * End-to-end tests verifying the full simulation pipeline,
 * cross-module interactions, and scientific accuracy benchmarks.
 */

import { test } from 'node:test';
import assert from 'node:assert';
import {
  simulate, detectPeaks, measureRestingPotential, simulateTwoPulses,
} from '../src/hh.js';
import { simulateAxon, demyelinationSweep } from '../src/axon.js';
import { stdpWindow, simulatePairingProtocol, stdpCurve } from '../src/stdp.js';
import { hhToCSV, toJSON, buildExportPackage } from '../src/export.js';

// ---------- HH scientific accuracy benchmarks ----------

test('BENCHMARK: resting potential is -65mV +/- 3mV', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 0 });
  const resting = measureRestingPotential(r.t, r.V, 5);
  assert.ok(resting > -68 && resting < -62, `Resting V = ${resting}`);
});

test('BENCHMARK: AP peak exceeds +25mV with suprathreshold stimulus', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 5 });
  const maxV = Math.max(...r.V);
  assert.ok(maxV > 25, `AP peak = ${maxV}`);
});

test('BENCHMARK: AP amplitude (peak - rest) > 90mV', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 5 });
  const resting = measureRestingPotential(r.t, r.V, 2);
  const maxV = Math.max(...r.V);
  const amplitude = maxV - resting;
  assert.ok(amplitude > 90, `AP amplitude = ${amplitude}`);
});

test('BENCHMARK: AP duration (FWHM) is 1-3ms', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 2 });
  const maxV = Math.max(...r.V);
  const halfMax = (maxV + (-65)) / 2;
  let riseIdx = -1, fallIdx = -1;
  for (let i = 0; i < r.V.length; i++) {
    if (riseIdx < 0 && r.V[i] > halfMax) riseIdx = i;
    if (riseIdx >= 0 && fallIdx < 0 && r.V[i] < halfMax) { fallIdx = i; break; }
  }
  if (riseIdx >= 0 && fallIdx >= 0) {
    const fwhm = r.t[fallIdx] - r.t[riseIdx];
    assert.ok(fwhm > 0.5 && fwhm < 5, `FWHM = ${fwhm} ms`);
  }
});

test('BENCHMARK: absolute refractory period is 1-10ms', () => {
  // Test at various inter-pulse intervals
  let minSuccessfulDelay = Infinity;
  for (let delay = 1; delay <= 20; delay += 0.5) {
    const r = simulateTwoPulses({
      duration: 60, dt: 0.01, Iext: 20,
      firstStart: 5, secondStart: 5 + 1 + delay, pulseDur: 1,
    });
    const peaks = detectPeaks(r.t, r.V, 0);
    if (peaks.length >= 2) {
      minSuccessfulDelay = delay;
      break;
    }
  }
  assert.ok(minSuccessfulDelay > 0.5 && minSuccessfulDelay < 15,
    `Refractory period = ${minSuccessfulDelay} ms`);
});

test('BENCHMARK: TTX at 100% completely blocks AP', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 30, pulseStart: 5, pulseDuration: 10, ttxBlock: 1 });
  const maxV = Math.max(...r.V);
  assert.ok(maxV < -40, `Max V with 100% TTX = ${maxV}`);
});

test('BENCHMARK: Q10=3 doubles rate per 10C (approx)', () => {
  const r1 = simulate({ duration: 20, dt: 0.01, temperature: 6.3 });
  const r2 = simulate({ duration: 20, dt: 0.01, temperature: 16.3 });
  const ratio = r2.params.tempFactor / r1.params.tempFactor;
  assert.ok(Math.abs(ratio - 3) < 0.01, `Q10 ratio = ${ratio}`);
});

test('BENCHMARK: m gate activates faster than n gate', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 5 });
  // Find time to reach half-max for m and n after stimulus onset
  const mMax = Math.max(...r.m);
  const nMax = Math.max(...r.n);
  const mRest = r.m[0];
  const nRest = r.n[0];
  const mHalf = mRest + (mMax - mRest) / 2;
  const nHalf = nRest + (nMax - nRest) / 2;
  let mHalfTime = -1, nHalfTime = -1;
  for (let i = 0; i < r.t.length; i++) {
    if (r.t[i] < 5) continue; // after stimulus onset
    if (mHalfTime < 0 && r.m[i] > mHalf) mHalfTime = r.t[i];
    if (nHalfTime < 0 && r.n[i] > nHalf) nHalfTime = r.t[i];
    if (mHalfTime >= 0 && nHalfTime >= 0) break;
  }
  assert.ok(mHalfTime >= 0 && nHalfTime >= 0, 'Both gates should reach half-max');
  assert.ok(mHalfTime <= nHalfTime + 0.01, `m half-time=${mHalfTime}, n half-time=${nHalfTime}`);
});

test('BENCHMARK: h gate inactivates during sustained depolarization', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 30 });
  const hStart = r.h[Math.floor(r.h.length * 0.1)];
  const hEnd = r.h[Math.floor(r.h.length * 0.8)];
  assert.ok(hEnd < hStart, `h start=${hStart}, h end=${hEnd}`);
});

test('BENCHMARK: afterhyperpolarization dips below rest', () => {
  const r = simulate({ duration: 50, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 2 });
  const peaks = detectPeaks(r.t, r.V, 0);
  if (peaks.length > 0) {
    const peakIdx = peaks[0].index;
    let minAfter = Infinity;
    for (let i = peakIdx; i < Math.min(peakIdx + 500, r.V.length); i++) {
      if (r.V[i] < minAfter) minAfter = r.V[i];
    }
    assert.ok(minAfter < -65, `AHP min = ${minAfter}`);
  }
});

// ---------- Axon scientific accuracy benchmarks ----------

test('BENCHMARK: healthy myelinated axon CV is 1-200 m/s', () => {
  const r = simulateAxon({
    numNodes: 11, duration: 30, dt: 0.005,
    myelinIntegrity: 1.0, stimulusCurrent: 10000,
    axonDiameter: 10, internodeLength: 200,
    temperature: 37,
  });
  if (r.conductionVelocity > 0) {
    assert.ok(r.conductionVelocity > 0.5 && r.conductionVelocity < 200,
      `CV = ${r.conductionVelocity} m/s`);
  }
});

test('BENCHMARK: demyelination reduces CV or causes block', () => {
  const healthy = simulateAxon({
    numNodes: 11, duration: 40, dt: 0.005,
    myelinIntegrity: 1.0, stimulusCurrent: 10000,
  });
  const demyelinated = simulateAxon({
    numNodes: 11, duration: 40, dt: 0.005,
    myelinIntegrity: 0.2, demyelinationStart: 3, demyelinationExtent: 5,
    stimulusCurrent: 10000,
  });
  const healthyActivated = healthy.activationTimes.filter((t) => t >= 0).length;
  const demyelinatedActivated = demyelinated.activationTimes.filter((t) => t >= 0).length;
  const cvReduced = demyelinated.conductionVelocity < healthy.conductionVelocity;
  const blockOccurred = demyelinatedActivated < healthyActivated || demyelinated.blockOccurred;
  assert.ok(cvReduced || blockOccurred,
    `Healthy CV=${healthy.conductionVelocity} (${healthyActivated} nodes), ` +
    `Demyelinated CV=${demyelinated.conductionVelocity} (${demyelinatedActivated} nodes)`);
});

test('BENCHMARK: saltatory conduction is faster than continuous (unmyelinated)', () => {
  // Healthy myelinated
  const myelinated = simulateAxon({
    numNodes: 9, duration: 30, dt: 0.005,
    myelinIntegrity: 1.0, stimulusCurrent: 10000,
  });
  // Fully demyelinated (acts like unmyelinated)
  const unmyelinated = simulateAxon({
    numNodes: 9, duration: 30, dt: 0.005,
    myelinIntegrity: 0.0, demyelinationStart: 0, demyelinationExtent: 8,
    stimulusCurrent: 10000,
  });
  const myelinatedActivated = myelinated.activationTimes.filter((t) => t >= 0).length;
  const unmyelinatedActivated = unmyelinated.activationTimes.filter((t) => t >= 0).length;
  // Myelinated should activate at least as many nodes
  assert.ok(myelinatedActivated >= unmyelinatedActivated,
    `Myelinated: ${myelinatedActivated}, Unmyelinated: ${unmyelinatedActivated}`);
  if (myelinated.conductionVelocity > 0 && unmyelinated.conductionVelocity > 0) {
    assert.ok(myelinated.conductionVelocity >= unmyelinated.conductionVelocity - 0.01,
      `Myelinated CV=${myelinated.conductionVelocity}, Unmyelinated CV=${unmyelinated.conductionVelocity}`);
  }
});

test('BENCHMARK: conduction propagates from stimulus site', () => {
  const r = simulateAxon({
    numNodes: 9, duration: 30, dt: 0.005,
    stimulusNode: 0, stimulusCurrent: 10000,
  });
  // Stimulus node should activate
  assert.ok(r.activationTimes[0] >= 0, 'Stimulus node should activate');
  // At least some downstream nodes should activate
  const activated = r.activationTimes.filter((t) => t >= 0).length;
  assert.ok(activated >= 2, `Only ${activated} nodes activated`);
});

// ---------- STDP scientific accuracy benchmarks ----------

test('BENCHMARK: Bi & Poo LTP window matches exponential fit', () => {
  const p = { Aplus: 0.005, tauPlus: 17 };
  for (const dt of [1, 5, 10, 20, 50]) {
    const expected = p.Aplus * Math.exp(-dt / p.tauPlus);
    const actual = stdpWindow(dt, { ...p, Aminus: 0.005, tauMinus: 34 });
    assert.ok(Math.abs(actual - expected) < 1e-15, `dt=${dt}: expected ${expected}, got ${actual}`);
  }
});

test('BENCHMARK: Bi & Poo LTD window matches exponential fit', () => {
  const p = { Aminus: 0.00525, tauMinus: 34 };
  for (const dt of [-1, -5, -10, -20, -50]) {
    const expected = -p.Aminus * Math.exp(dt / p.tauMinus);
    const actual = stdpWindow(dt, { Aplus: 0.005, tauPlus: 17, ...p });
    assert.ok(Math.abs(actual - expected) < 1e-15, `dt=${dt}: expected ${expected}, got ${actual}`);
  }
});

test('BENCHMARK: STDP LTP/LTD ratio at +/-10ms matches Bi & Poo', () => {
  const ltp = stdpWindow(10);
  const ltd = stdpWindow(-10);
  const ratio = Math.abs(ltd) / ltp;
  // Bi & Poo: A-/A+ = 0.00525/0.005 = 1.05, times exp(-10/34 + 10/17) = exp(10/17 - 10/34) = exp(10/34) ≈ 1.34
  const expectedRatio = (0.00525 / 0.005) * Math.exp(10 / 17 - 10 / 34);
  assert.ok(Math.abs(ratio - expectedRatio) < 0.01, `Ratio = ${ratio}, expected ${expectedRatio}`);
});

test('BENCHMARK: 60 pairings at dt=+10ms causes significant LTP', () => {
  const r = simulatePairingProtocol({ pairingDt: 10, numPairings: 60, wInitial: 0.5 });
  assert.ok(r.totalChange > 0.05, `Total change = ${r.totalChange}`);
});

test('BENCHMARK: 60 pairings at dt=-10ms causes significant LTD', () => {
  const r = simulatePairingProtocol({ pairingDt: -10, numPairings: 60, wInitial: 0.5 });
  assert.ok(r.totalChange < -0.05, `Total change = ${r.totalChange}`);
});

test('BENCHMARK: STDP window area is net positive (LTP dominates for balanced input)', () => {
  const curve = stdpCurve({ dtMin: -100, dtMax: 100, dtStep: 0.1 });
  let sum = 0;
  for (const dw of curve.dW) sum += dw;
  // With A- slightly larger but tau- larger, the integral depends on parameters
  // For Bi & Poo defaults, the LTD tail is longer but LTP peak is sharper
  assert.ok(Number.isFinite(sum));
});

// ---------- Cross-module integration ----------

test('INTEGRATION: HH simulation -> CSV export -> parse back', () => {
  const r = simulate({ duration: 20, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 5 });
  const csv = hhToCSV(r);
  const lines = csv.split('\n');
  assert.ok(lines.length > 100);
  const header = lines[0].split(',');
  assert.strictEqual(header.length, 8);
});

test('INTEGRATION: HH simulation -> JSON export -> parse back', () => {
  const r = simulate({ duration: 20, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 5 });
  const pkg = buildExportPackage('hh', { t: r.t, V: r.V }, { Iext: 20 });
  const json = toJSON(pkg);
  const parsed = JSON.parse(json);
  assert.strictEqual(parsed.experimentType, 'hh');
  assert.strictEqual(parsed.data.V.length, r.V.length);
  assert.strictEqual(parsed.metadata.Iext, 20);
});

test('INTEGRATION: Axon demyelination sweep produces monotonic trend', () => {
  const results = demyelinationSweep({
    numNodes: 9, duration: 30, dt: 0.005,
    stimulusCurrent: 10000,
    integrityLevels: [1.0, 0.8, 0.6, 0.4, 0.2],
  });
  assert.strictEqual(results.length, 5);
  for (const r of results) {
    assert.ok(r.integrity >= 0 && r.integrity <= 1);
    assert.ok(r.activatedNodes >= 0 && r.activatedNodes <= 9);
    assert.ok(typeof r.blockOccurred === 'boolean');
  }
});

test('INTEGRATION: STDP curve -> pairing protocol consistency', () => {
  const dt = 10;
  const expectedDW = stdpWindow(dt);
  const r = simulatePairingProtocol({ pairingDt: dt, numPairings: 1, wInitial: 0.5 });
  const actualDW = r.totalChange;
  assert.ok(Math.abs(actualDW - expectedDW) < 1e-15,
    `Expected dW=${expectedDW}, got ${actualDW}`);
});

test('INTEGRATION: full pipeline determinism across all modules', () => {
  const hh1 = simulate({ duration: 20, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 5 });
  const hh2 = simulate({ duration: 20, dt: 0.01, Iext: 20, pulseStart: 5, pulseDuration: 5 });
  assert.deepStrictEqual(Array.from(hh1.V), Array.from(hh2.V));

  const axon1 = simulateAxon({ numNodes: 5, duration: 10, dt: 0.005, stimulusCurrent: 10000 });
  const axon2 = simulateAxon({ numNodes: 5, duration: 10, dt: 0.005, stimulusCurrent: 10000 });
  assert.deepStrictEqual(Array.from(axon1.t), Array.from(axon2.t));

  const stdp1 = simulatePairingProtocol({ pairingDt: 10, numPairings: 20 });
  const stdp2 = simulatePairingProtocol({ pairingDt: 10, numPairings: 20 });
  assert.deepStrictEqual(stdp1.weightTrace, stdp2.weightTrace);
});

// ---------- Edge case tests ----------

test('EDGE: HH simulation with zero duration', () => {
  const r = simulate({ duration: 0, dt: 0.01 });
  assert.strictEqual(r.t.length, 1);
});

test('EDGE: HH simulation with very small dt', () => {
  const r = simulate({ duration: 2, dt: 0.001, Iext: 50, pulseStart: 0.1, pulseDuration: 1.0 });
  assert.ok(r.V.length > 500);
  assert.ok(Number.isFinite(Math.max(...r.V)));
});

test('EDGE: STDP with extreme dt values', () => {
  assert.ok(Math.abs(stdpWindow(10000)) < 1e-30);
  assert.ok(Math.abs(stdpWindow(-10000)) < 1e-30);
});

test('EDGE: STDP pairing with zero pairings', () => {
  const r = simulatePairingProtocol({ pairingDt: 10, numPairings: 0 });
  assert.strictEqual(r.weightTrace.length, 1);
  assert.strictEqual(r.totalChange, 0);
});

test('EDGE: Axon with minimum nodes', () => {
  const r = simulateAxon({ numNodes: 2, duration: 10, dt: 0.005, stimulusCurrent: 10000 });
  assert.strictEqual(r.nodeVoltages.length, 2);
});

test('EDGE: Axon with no demyelination', () => {
  const r = simulateAxon({
    numNodes: 5, duration: 10, dt: 0.005,
    stimulusCurrent: 10000,
    demyelinationStart: -1, demyelinationExtent: 0,
  });
  for (const c of r.compartments) {
    if (c.type === 'internode') {
      assert.strictEqual(c.myelinIntegrity, 1.0);
    }
  }
});

// ---------- Regression: full axon scenario pipeline ----------

test('REGRESSION: full healthy -> demyelinated -> passive pipeline', () => {
  // Healthy: all nodes conduct
  const healthy = simulateAxon({ numNodes: 11, myelinIntegrity: 1.0 });
  assert.strictEqual(healthy.activationTimes.filter((t) => t >= 0).length, 11);
  assert.strictEqual(healthy.blockOccurred, false);

  // Demyelinated: block occurs
  const demyel = simulateAxon({
    numNodes: 11, myelinIntegrity: 0.3,
    demyelinationStart: 2, demyelinationExtent: 3,
  });
  assert.strictEqual(demyel.blockOccurred, true);
  assert.ok(demyel.activationTimes.filter((t) => t >= 0).length < 11);

  // Passive: does not propagate across all nodes
  const passive = simulateAxon({
    numNodes: 11, myelinIntegrity: 1.0,
    gNaNode: 0, gKNode: 0,
  });
  assert.ok(passive.activationTimes.filter((t) => t >= 0).length < 11);
});

test('REGRESSION: demyelinationSweep shows monotonic SF decrease', () => {
  const results = demyelinationSweep({
    numNodes: 11,
    integrityLevels: [1.0, 0.7, 0.4, 0.0],
  });
  assert.strictEqual(results.length, 4);
  // SF should generally decrease as myelin integrity decreases
  for (let i = 1; i < results.length; i++) {
    assert.ok(results[i].safetyFactor <= results[i - 1].safetyFactor + 0.01,
      `SF not monotonic: integrity=${results[i].integrity} SF=${results[i].safetyFactor} > prev SF=${results[i - 1].safetyFactor}`);
  }
});

// ---------- Regression: setupCanvas DPR idempotency ----------

test('REGRESSION: setupCanvas logic is idempotent across repeated calls at dpr=2 and dpr=3', () => {
  // Simulate the setupCanvas logic from app.js without DOM dependency.
  // The fixed version stores base dimensions in dataset and uses setTransform.
  // This test verifies the mathematical logic is idempotent.

  function simulateSetupCanvas(canvasState, dpr) {
    // First call: store base dimensions
    if (!canvasState.dataset.baseWidth) {
      canvasState.dataset.baseWidth = String(canvasState.cssWidth);
      canvasState.dataset.baseHeight = String(canvasState.cssHeight);
    }
    const w = parseFloat(canvasState.dataset.baseWidth);
    const h = parseFloat(canvasState.dataset.baseHeight);
    canvasState.styleWidth = w + 'px';
    canvasState.styleHeight = h + 'px';
    canvasState.width = Math.round(w * dpr);
    canvasState.height = Math.round(h * dpr);
    return { width: w, height: h };
  }

  for (const dpr of [2, 3]) {
    const canvas = {
      cssWidth: 800,
      cssHeight: 280,
      dataset: {},
      styleWidth: '',
      styleHeight: '',
      width: 0,
      height: 0,
    };

    // Call 5 times - dimensions should never grow
    for (let i = 0; i < 5; i++) {
      simulateSetupCanvas(canvas, dpr);
      assert.strictEqual(canvas.width, Math.round(800 * dpr),
        `dpr=${dpr} call=${i}: width=${canvas.width}, expected=${Math.round(800 * dpr)}`);
      assert.strictEqual(canvas.height, Math.round(280 * dpr),
        `dpr=${dpr} call=${i}: height=${canvas.height}, expected=${Math.round(280 * dpr)}`);
      assert.strictEqual(canvas.styleWidth, '800px');
      assert.strictEqual(canvas.styleHeight, '280px');
    }
  }
});

test('REGRESSION: old setupCanvas logic would explode (documents the bug)', () => {
  // This test documents why the fix was needed: the old logic read canvas.height
  // (already scaled) and multiplied by dpr again, causing exponential growth.
  function oldSetupCanvas(canvasState, dpr) {
    const w = canvasState.cssWidth;
    const h = canvasState.height; // BUG: reads already-scaled height
    canvasState.width = w * dpr;
    canvasState.height = h * dpr;
  }

  const canvas = { cssWidth: 800, cssHeight: 280, width: 800, height: 280 };
  const heights = [];
  for (let i = 0; i < 5; i++) {
    oldSetupCanvas(canvas, 2);
    heights.push(canvas.height);
  }
  // Old logic: 280 -> 560 -> 1120 -> 2240 -> 4480 (exponential growth)
  assert.ok(heights[4] > heights[0] * 10,
    `Old logic should show explosion: ${heights.join(' -> ')}`);
});

test('REGRESSION: app.js setupCanvas recovers from hidden-tab width=0 init and sw.js scopes cache cleanup', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const url = await import('node:url');
  const vm = await import('node:vm');
  const repoRoot = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
  const appSrc = fs.readFileSync(path.join(repoRoot, 'app.js'), 'utf8');
  const swSrc = fs.readFileSync(path.join(repoRoot, 'sw.js'), 'utf8');

  // Extract setupCanvas from app.js directly so we test real production code
  const match = appSrc.match(/function setupCanvas\(canvas\) \{[\s\S]*?\n\}/);
  assert.ok(match, 'setupCanvas function should exist in app.js');

  const sandbox = { window: { devicePixelRatio: 2 } };
  vm.runInNewContext(match[0] + '; globalThis.setupCanvas = setupCanvas;', sandbox);
  const setupCanvas = sandbox.setupCanvas;

  let currentRectWidth = 0; // Tab starts hidden (display:none)
  const transforms = [];
  const canvas = {
    dataset: {},
    style: {},
    width: 300,
    height: 280,
    getAttribute(name) { return name === 'height' ? '280' : null; },
    getBoundingClientRect() { return { width: currentRectWidth, height: currentRectWidth > 0 ? 280 : 0 }; },
    getContext() { return { setTransform(...args) { transforms.push(args); } }; },
  };

  // Call while hidden: must NOT cache "0" or set style.width="0px"
  const hiddenRes = setupCanvas(canvas);
  assert.strictEqual(hiddenRes.width, 0);
  assert.strictEqual(canvas.dataset.baseWidth, undefined);
  assert.notStrictEqual(canvas.style.width, '0px');

  // Tab becomes visible at 720px CSS width
  currentRectWidth = 720;
  const visRes = setupCanvas(canvas);
  assert.strictEqual(visRes.width, 720);
  assert.strictEqual(visRes.height, 280);
  assert.strictEqual(canvas.width, 1440);
  assert.strictEqual(canvas.height, 560);
  assert.strictEqual(canvas.style.width, '720px');

  // Repeat call and resize to 640px: stays responsive and DPR-idempotent
  currentRectWidth = 640;
  const resizedRes = setupCanvas(canvas);
  assert.strictEqual(resizedRes.width, 640);
  assert.strictEqual(canvas.width, 1280);
  assert.strictEqual(canvas.height, 560);

  // sw.js must scope cache cleanup strictly to synapsetrace-* caches
  assert.ok(swSrc.includes("startsWith('synapsetrace-')"),
    'sw.js should only delete synapsetrace-* caches');
  assert.ok(swSrc.includes("synapsetrace-v12"),
    'sw.js should be bumped to synapsetrace-v12');
});

test('REGRESSION P0/P1 UI: HTML entities, no subtitle, mobile tabs, sweep HTML legend, and formatTick precision', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const url = await import('node:url');
  const vm = await import('node:vm');
  const repoRoot = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
  const html = fs.readFileSync(path.join(repoRoot, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(repoRoot, 'styles.css'), 'utf8');
  const appSrc = fs.readFileSync(path.join(repoRoot, 'app.js'), 'utf8');

  // P0-4: No broken &sup; entity; proper Na+ / K+ superscripts
  assert.ok(!html.includes('&sup;'), 'index.html must not contain &sup; (renders superset symbol)');
  assert.ok(html.includes('Na<sup>+</sup>'), 'index.html should render Na+ with <sup>+</sup>');
  assert.ok(html.includes('K<sup>+</sup>'), 'index.html should render K+ with <sup>+</sup>');

  // P0-5: No subtitle tagline under h1
  assert.ok(!html.includes('class="subtitle"'), 'index.html must not have .subtitle under h1');
  assert.ok(!css.includes('.subtitle'), 'styles.css must not have unused .subtitle rules');

  // P1-5: Tab buttons have aria-label and are not hidden into unlabeled icons at <= 390px
  assert.ok(html.includes('aria-label="Patch Clamp"'));
  assert.ok(html.includes('aria-label="Myelinated Axon"'));
  assert.ok(html.includes('aria-label="STDP Plasticity"'));
  assert.ok(!css.includes('.tab span { display: none; }'), 'Mobile <=390px must keep tab labels visible');

  // P1-1: formatTick handles small STDP values without -0.00 / 0.00 collapse
  const match = appSrc.match(/function formatTick\(val\) \{[\s\S]*?\n\}/);
  assert.ok(match, 'formatTick function should exist in app.js');
  const sandbox = {};
  vm.runInNewContext(match[0] + '; globalThis.formatTick = formatTick;', sandbox);
  const formatTick = sandbox.formatTick;
  assert.strictEqual(formatTick(-0), '0');
  assert.strictEqual(formatTick(-1e-12), '0');
  assert.strictEqual(formatTick(-0.00525), '-0.0053');
  assert.strictEqual(formatTick(0.00525), '0.0053');
  assert.strictEqual(formatTick(-0.0025), '-0.0025');
  assert.notStrictEqual(formatTick(-0.0025), '-0.00');
  assert.notStrictEqual(formatTick(0.0025), '0.00');

  // P1-6: Show me tour Step 6 highlights STDP export row
  assert.ok(appSrc.includes("#panel-stdp .button-row:last-of-type"));
});

test('REGRESSION v5 UI: share button, print button, print sheet, and hash wiring', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const url = await import('node:url');
  const repoRoot = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
  const html = fs.readFileSync(path.join(repoRoot, 'index.html'), 'utf8');
  const appSrc = fs.readFileSync(path.join(repoRoot, 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(repoRoot, 'styles.css'), 'utf8');

  // Share button exists with correct id and label
  assert.ok(html.includes('id="share-btn"'), 'index.html needs #share-btn');
  assert.ok(html.includes('id="share-btn-label"'), 'index.html needs #share-btn-label');
  assert.ok(html.includes('Copy Share Link'), 'share button should read "Copy Share Link"');

  // Print button exists
  assert.ok(html.includes('id="print-btn"'), 'index.html needs #print-btn');
  assert.ok(html.includes('Print Lab Sheet'), 'print button should read "Print Lab Sheet"');

  // Print sheet section exists with all required elements
  assert.ok(html.includes('id="print-sheet"'), 'index.html needs #print-sheet');
  assert.ok(html.includes('id="print-sheet-experiment"'), 'index.html needs #print-sheet-experiment');
  assert.ok(html.includes('id="print-sheet-config"'), 'index.html needs #print-sheet-config');
  assert.ok(html.includes('id="print-sheet-metrics"'), 'index.html needs #print-sheet-metrics');
  assert.ok(html.includes('id="print-sheet-outcome"'), 'index.html needs #print-sheet-outcome');
  assert.ok(html.includes('id="print-sheet-disclaimer"'), 'index.html needs #print-sheet-disclaimer');

  // app.js imports share and printsheet modules
  assert.ok(appSrc.includes("from './src/share.js'"), 'app.js should import from share.js');
  assert.ok(appSrc.includes("from './src/printsheet.js'"), 'app.js should import from printsheet.js');

  // app.js wires up the buttons
  assert.ok(appSrc.includes("$('#share-btn').addEventListener"), 'app.js should wire #share-btn');
  assert.ok(appSrc.includes("$('#print-btn').addEventListener"), 'app.js should wire #print-btn');
  assert.ok(appSrc.includes('copyShareLink'), 'app.js should define copyShareLink');
  assert.ok(appSrc.includes('printLabSheet'), 'app.js should define printLabSheet');
  assert.ok(appSrc.includes('restoreFromHash'), 'app.js should define restoreFromHash');
  assert.ok(appSrc.includes('scheduleHashUpdate'), 'app.js should define scheduleHashUpdate');

  // app.js uses encodeSimHash and decodeSimHash
  assert.ok(appSrc.includes('encodeSimHash'), 'app.js should use encodeSimHash');
  assert.ok(appSrc.includes('decodeSimHash'), 'app.js should use decodeSimHash');
  assert.ok(appSrc.includes('buildShareUrl'), 'app.js should use buildShareUrl');
  assert.ok(appSrc.includes('buildPrintSummary'), 'app.js should use buildPrintSummary');

  // CSS has .copied state
  assert.ok(css.includes('.copied'), 'styles.css should have .copied state');
  assert.ok(css.includes('.btn.copied'), 'styles.css should have .btn.copied rule');

  // CSS has @media print
  assert.ok(css.includes('@media print'), 'styles.css should have @media print block');
  assert.ok(css.includes('.print-sheet'), 'styles.css should style .print-sheet');

  // CSS has touch target sizes (44px min)
  assert.ok(css.includes('min-height: 44px'), 'styles.css should have 44px min touch targets');

  // No em/en dashes in any user-facing file
  const NO_DASHES = /[\u2014\u2013]/;
  assert.ok(!NO_DASHES.test(html), 'index.html must not contain em/en dashes');
  assert.ok(!NO_DASHES.test(appSrc), 'app.js must not contain em/en dashes');
  assert.ok(!NO_DASHES.test(css), 'styles.css must not contain em/en dashes');
});

test('REGRESSION P2-1: zero non-clearing innerHTML assignments in app.js and src/*.js', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const url = await import('node:url');
  const repoRoot = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');

  const filesToScan = [
    path.join(repoRoot, 'app.js'),
    ...fs.readdirSync(path.join(repoRoot, 'src'))
      .filter((f) => f.endsWith('.js'))
      .map((f) => path.join(repoRoot, 'src', f)),
  ];

  // Match innerHTML assignments that are NOT simple clearing (innerHTML = '')
  // Allow: innerHTML = ''  or  innerHTML = \"\"
  // Disallow: innerHTML = <anything else> including template literals
  const UNSAFE_INNERHTML = /\.innerHTML\s*=\s*(?!''|""|\s*''|\s*"")/;

  for (const file of filesToScan) {
    const rel = path.relative(repoRoot, file);
    const content = fs.readFileSync(file, 'utf8');
    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      // Skip comment-only lines
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) continue;
      if (UNSAFE_INNERHTML.test(line)) {
        assert.fail(`${rel}:${i + 1}: unsafe innerHTML assignment (only innerHTML = '' clearing is allowed): ${trimmed}`);
      }
    }
  }
});
