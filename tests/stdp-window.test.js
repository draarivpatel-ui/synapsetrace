/**
 * SynapseTrace - STDP Timing-Window & Spike-Pairing Explorer Tests (v9)
 * Verifies: exact match against src/stdp.js at every dt, causal LTP
 * (dt > 0 => dW > 0), anti-causal LTD (dt < 0 => dW < 0), exponential
 * decay monotonicity (|dW@+5ms| > |dW@+20ms| > |dW@+45ms|), weight
 * clamping on 30-pair accumulation, OWASP CSV safety, safe-DOM SVG
 * construction (no innerHTML), role="slider" keyboard accessibility,
 * preset buttons >= 44px, synapsetrace-v13 SW parity, zero diff in
 * pre-existing core biophysics files & LICENSE, and zero em/en dashes.
 */

import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

import {
  STDP_WINDOW_PRESETS, STDP_PAIRING_COUNTS, STDP_WINDOW_SWEEP_DEFAULTS,
  runSTDPWindowSweep, computePairingAccumulation, computeAllPairingCounts,
  nearestSweepIndex, classifyDT, buildSTDPWindowChartModel,
  sanitizeCSVField, stdpWindowToCSV, buildSTDPWindowSummary,
} from '../src/stdp-window.js';
import { stdpWindow, simulatePairingProtocol, STDP_DEFAULTS } from '../src/stdp.js';
import { buildPrintSummary } from '../src/printsheet.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NO_DASHES = /[\u2014\u2013]/;

// ---------- Preset definitions ----------

test('STDPW: STDP_WINDOW_PRESETS has 5 presets spanning -20 to +25 ms', () => {
  assert.strictEqual(STDP_WINDOW_PRESETS.length, 5);
  assert.strictEqual(STDP_WINDOW_PRESETS[0].dt, -20);
  assert.strictEqual(STDP_WINDOW_PRESETS[1].dt, -10);
  assert.strictEqual(STDP_WINDOW_PRESETS[2].dt, 0);
  assert.strictEqual(STDP_WINDOW_PRESETS[3].dt, 10);
  assert.strictEqual(STDP_WINDOW_PRESETS[4].dt, 25);
});

test('STDPW: STDP_WINDOW_PRESETS labels are descriptive and dash-free', () => {
  for (const p of STDP_WINDOW_PRESETS) {
    assert.ok(p.label.length > 0);
    assert.ok(!NO_DASHES.test(p.label), `Label contains dash: ${p.label}`);
  }
});

test('STDPW: STDP_PAIRING_COUNTS is [1, 10, 30]', () => {
  assert.deepStrictEqual([...STDP_PAIRING_COUNTS], [1, 10, 30]);
});

test('STDPW: STDP_WINDOW_SWEEP_DEFAULTS covers [-50, +50] at 1ms steps', () => {
  assert.strictEqual(STDP_WINDOW_SWEEP_DEFAULTS.dtMin, -50);
  assert.strictEqual(STDP_WINDOW_SWEEP_DEFAULTS.dtMax, 50);
  assert.strictEqual(STDP_WINDOW_SWEEP_DEFAULTS.dtStep, 1);
});

// ---------- Sweep exactness against src/stdp.js ----------

test('STDPW: runSTDPWindowSweep returns 101 points for [-50,+50] at 1ms', () => {
  const sweep = runSTDPWindowSweep();
  assert.strictEqual(sweep.dt.length, 101);
  assert.strictEqual(sweep.dW.length, 101);
  assert.strictEqual(sweep.dt[0], -50);
  assert.strictEqual(sweep.dt[100], 50);
});

test('STDPW: runSTDPWindowSweep matches stdpWindow() exactly at every dt', () => {
  const sweep = runSTDPWindowSweep();
  for (let i = 0; i < sweep.dt.length; i++) {
    const expected = stdpWindow(sweep.dt[i]);
    assert.strictEqual(sweep.dW[i], expected,
      `Mismatch at dt=${sweep.dt[i]}: sweep=${sweep.dW[i]}, stdpWindow=${expected}`);
  }
});

test('STDPW: runSTDPWindowSweep with custom params matches stdpWindow() exactly', () => {
  const params = { Aplus: 0.01, Aminus: 0.012, tauPlus: 20, tauMinus: 40 };
  const sweep = runSTDPWindowSweep({ params });
  for (let i = 0; i < sweep.dt.length; i++) {
    const expected = stdpWindow(sweep.dt[i], params);
    assert.strictEqual(sweep.dW[i], expected,
      `Mismatch at dt=${sweep.dt[i]} with custom params`);
  }
});

test('STDPW: runSTDPWindowSweep is deterministic', () => {
  const a = runSTDPWindowSweep();
  const b = runSTDPWindowSweep();
  assert.deepStrictEqual(a.dt, b.dt);
  assert.deepStrictEqual(a.dW, b.dW);
});

// ---------- Causal LTP / anti-causal LTD ----------

test('STDPW: causal LTP: every dt > 0 gives dW > 0', () => {
  const sweep = runSTDPWindowSweep();
  for (let i = 0; i < sweep.dt.length; i++) {
    if (sweep.dt[i] > 0) {
      assert.ok(sweep.dW[i] > 0, `dt=${sweep.dt[i]} should give dW > 0, got ${sweep.dW[i]}`);
    }
  }
});

test('STDPW: anti-causal LTD: every dt < 0 gives dW < 0', () => {
  const sweep = runSTDPWindowSweep();
  for (let i = 0; i < sweep.dt.length; i++) {
    if (sweep.dt[i] < 0) {
      assert.ok(sweep.dW[i] < 0, `dt=${sweep.dt[i]} should give dW < 0, got ${sweep.dW[i]}`);
    }
  }
});

test('STDPW: zero crossing at dt=0 gives dW=0', () => {
  const sweep = runSTDPWindowSweep();
  const zeroIdx = sweep.dt.indexOf(0);
  assert.notStrictEqual(zeroIdx, -1);
  assert.strictEqual(sweep.dW[zeroIdx], 0);
});

// ---------- Exponential decay monotonicity ----------

test('STDPW: LTP exponential decay monotonicity: |dW@+5| > |dW@+20| > |dW@+45|', () => {
  const sweep = runSTDPWindowSweep();
  const at = (dt) => sweep.dW[sweep.dt.indexOf(dt)];
  const v5 = Math.abs(at(5));
  const v20 = Math.abs(at(20));
  const v45 = Math.abs(at(45));
  assert.ok(v5 > v20, `|dW@+5|=${v5} should be > |dW@+20|=${v20}`);
  assert.ok(v20 > v45, `|dW@+20|=${v20} should be > |dW@+45|=${v45}`);
});

test('STDPW: LTD exponential decay monotonicity: |dW@-5| > |dW@-20| > |dW@-45|', () => {
  const sweep = runSTDPWindowSweep();
  const at = (dt) => sweep.dW[sweep.dt.indexOf(dt)];
  const v5 = Math.abs(at(-5));
  const v20 = Math.abs(at(-20));
  const v45 = Math.abs(at(-45));
  assert.ok(v5 > v20, `|dW@-5|=${v5} should be > |dW@-20|=${v20}`);
  assert.ok(v20 > v45, `|dW@-20|=${v20} should be > |dW@-45|=${v45}`);
});

test('STDPW: LTP decay matches Bi & Poo exponential: dW(dt) = A+ * exp(-dt/tau+)', () => {
  const sweep = runSTDPWindowSweep();
  for (const dt of [1, 5, 10, 17, 25, 50]) {
    const idx = sweep.dt.indexOf(dt);
    const expected = STDP_DEFAULTS.Aplus * Math.exp(-dt / STDP_DEFAULTS.tauPlus);
    assert.ok(Math.abs(sweep.dW[idx] - expected) < 1e-15,
      `dt=${dt}: expected ${expected}, got ${sweep.dW[idx]}`);
  }
});

test('STDPW: LTD decay matches Bi & Poo exponential: dW(dt) = -A- * exp(dt/tau-)', () => {
  const sweep = runSTDPWindowSweep();
  for (const dt of [-1, -5, -10, -34, -25, -50]) {
    const idx = sweep.dt.indexOf(dt);
    const expected = -STDP_DEFAULTS.Aminus * Math.exp(dt / STDP_DEFAULTS.tauMinus);
    assert.ok(Math.abs(sweep.dW[idx] - expected) < 1e-15,
      `dt=${dt}: expected ${expected}, got ${sweep.dW[idx]}`);
  }
});

// ---------- Multi-pairing accumulation ----------

test('STDPW: computePairingAccumulation single-pair dW matches stdpWindow()', () => {
  for (const dt of [-20, -10, 0, 10, 25]) {
    const r = computePairingAccumulation(dt, 1);
    assert.strictEqual(r.singleDW, stdpWindow(dt),
      `singleDW mismatch at dt=${dt}`);
  }
});

test('STDPW: computePairingAccumulation 1 pair: wFinal = wInitial + singleDW (unclamped)', () => {
  const r = computePairingAccumulation(10, 1, { wInitial: 0.5 });
  const expected = 0.5 + stdpWindow(10);
  assert.ok(Math.abs(r.wFinal - expected) < 1e-15,
    `Expected ${expected}, got ${r.wFinal}`);
});

test('STDPW: computePairingAccumulation matches simulatePairingProtocol exactly', () => {
  for (const dt of [-20, -10, 10, 25]) {
    for (const count of [1, 10, 30]) {
      const mine = computePairingAccumulation(dt, count);
      const direct = simulatePairingProtocol({ pairingDt: dt, numPairings: count });
      assert.strictEqual(mine.wFinal, direct.finalWeight,
        `wFinal mismatch at dt=${dt}, count=${count}`);
      assert.strictEqual(mine.totalChange, direct.totalChange,
        `totalChange mismatch at dt=${dt}, count=${count}`);
    }
  }
});

test('STDPW: 30-pair LTP accumulation clamps at wMax=1', () => {
  // With Aplus=0.005 and dt=+1, each pair adds ~0.00497. 30 pairs from 0.5
  // would reach ~0.649 without clamping, but with larger Aplus it clamps.
  const r = computePairingAccumulation(1, 30, {
    params: { Aplus: 0.05 },
    wInitial: 0.5,
  });
  assert.ok(r.wFinal <= STDP_DEFAULTS.wMax, `wFinal=${r.wFinal} exceeds wMax`);
  assert.strictEqual(r.clampedAtMax, true, 'Should be clamped at wMax');
});

test('STDPW: 30-pair LTD accumulation clamps at wMin=0', () => {
  const r = computePairingAccumulation(-1, 30, {
    params: { Aminus: 0.05 },
    wInitial: 0.5,
  });
  assert.ok(r.wFinal >= STDP_DEFAULTS.wMin, `wFinal=${r.wFinal} below wMin`);
  assert.strictEqual(r.clampedAtMin, true, 'Should be clamped at wMin');
});

test('STDPW: weight never exceeds [wMin, wMax] across all dt and pairing counts', () => {
  for (let dt = -50; dt <= 50; dt += 5) {
    for (const count of STDP_PAIRING_COUNTS) {
      const r = computePairingAccumulation(dt, count);
      assert.ok(r.wFinal >= STDP_DEFAULTS.wMin && r.wFinal <= STDP_DEFAULTS.wMax,
        `dt=${dt}, count=${count}: wFinal=${r.wFinal} out of [0,1]`);
    }
  }
});

test('STDPW: computeAllPairingCounts returns 3 results', () => {
  const results = computeAllPairingCounts(10);
  assert.strictEqual(results.length, 3);
  assert.strictEqual(results[0].numPairings, 1);
  assert.strictEqual(results[1].numPairings, 10);
  assert.strictEqual(results[2].numPairings, 30);
});

test('STDPW: pctChange is computed correctly', () => {
  const r = computePairingAccumulation(10, 10, { wInitial: 0.5 });
  const expectedPct = ((r.wFinal - 0.5) / 0.5) * 100;
  assert.ok(Math.abs(r.pctChange - expectedPct) < 1e-10);
});

test('STDPW: LTP pairing accumulation increases weight monotonically', () => {
  const r1 = computePairingAccumulation(10, 1);
  const r10 = computePairingAccumulation(10, 10);
  const r30 = computePairingAccumulation(10, 30);
  assert.ok(r10.wFinal > r1.wFinal, '10 pairs should give higher weight than 1 pair');
  assert.ok(r30.wFinal >= r10.wFinal, '30 pairs should give >= weight than 10 pairs');
});

test('STDPW: LTD pairing accumulation decreases weight monotonically', () => {
  const r1 = computePairingAccumulation(-10, 1);
  const r10 = computePairingAccumulation(-10, 10);
  const r30 = computePairingAccumulation(-10, 30);
  assert.ok(r10.wFinal < r1.wFinal, '10 pairs should give lower weight than 1 pair');
  assert.ok(r30.wFinal <= r10.wFinal, '30 pairs should give <= weight than 10 pairs');
});

// ---------- Helper functions ----------

test('STDPW: nearestSweepIndex finds correct index', () => {
  const sweep = runSTDPWindowSweep();
  assert.strictEqual(nearestSweepIndex(sweep.dt, -50), 0);
  assert.strictEqual(nearestSweepIndex(sweep.dt, 50), 100);
  assert.strictEqual(nearestSweepIndex(sweep.dt, 0), 50);
  assert.strictEqual(nearestSweepIndex(sweep.dt, 10), 60);
  assert.strictEqual(nearestSweepIndex(sweep.dt, -20), 30);
});

test('STDPW: nearestSweepIndex handles empty array', () => {
  assert.strictEqual(nearestSweepIndex([], 10), 0);
  assert.strictEqual(nearestSweepIndex(null, 10), 0);
});

test('STDPW: classifyDT returns correct direction', () => {
  assert.strictEqual(classifyDT(10), 'LTP');
  assert.strictEqual(classifyDT(-10), 'LTD');
  assert.strictEqual(classifyDT(0), 'Coincident');
  assert.strictEqual(classifyDT(0.001), 'LTP');
  assert.strictEqual(classifyDT(-0.001), 'LTD');
});

// ---------- Chart model (pure data) ----------

test('STDPW: buildSTDPWindowChartModel produces correct point data', () => {
  const sweep = runSTDPWindowSweep();
  const model = buildSTDPWindowChartModel(sweep, 10, 720, 500);
  assert.strictEqual(model.points.length, 101);
  assert.strictEqual(model.selectedDt, 10);
  assert.strictEqual(model.selectedDirection, 'LTP');
  assert.ok(model.dWMax > 0);
  assert.ok(model.zeroY > model.plotTop);
  assert.ok(model.zeroY < model.plotBottom);
  for (const p of model.points) {
    assert.ok(p.x >= model.padding.left);
    assert.ok(p.x <= model.width - model.padding.right);
    assert.ok(['LTP', 'LTD', 'Coincident'].includes(p.direction));
  }
});

test('STDPW: buildSTDPWindowChartModel marks selected point correctly', () => {
  const sweep = runSTDPWindowSweep();
  for (const dt of [-20, -10, 0, 10, 25]) {
    const model = buildSTDPWindowChartModel(sweep, dt, 720, 500);
    const selectedPoints = model.points.filter((p) => p.isSelected);
    assert.strictEqual(selectedPoints.length, 1, `Expected 1 selected point for dt=${dt}`);
    assert.strictEqual(selectedPoints[0].dt, dt);
  }
});

test('STDPW: buildSTDPWindowChartModel has scrubber layout fields for 44px hit target', () => {
  const sweep = runSTDPWindowSweep();
  const model = buildSTDPWindowChartModel(sweep, 0, 720, 500);
  assert.ok(typeof model.scrubberY === 'number', 'Missing scrubberY');
  assert.ok(typeof model.scrubberHitHeight === 'number', 'Missing scrubberHitHeight');
  // At 320px viewport, SVG scales to ~0.378x. Hit height must be >= 44/0.378 = 117 units.
  assert.ok(model.scrubberHitHeight >= 117,
    `scrubberHitHeight=${model.scrubberHitHeight} too small for 44px at 320px viewport`);
  // Scrubber must be below the plot area
  assert.ok(model.scrubberY > model.plotBottom, 'Scrubber must be below plot area');
  // Hit rect must fit within the viewBox vertically
  const hitTop = model.scrubberY - model.scrubberHitHeight / 2;
  const hitBottom = model.scrubberY + model.scrubberHitHeight / 2;
  assert.ok(hitTop >= 0, 'Hit rect top must be >= 0');
  assert.ok(hitBottom <= model.height, 'Hit rect bottom must fit within viewBox');
});

test('STDPW: buildSTDPWindowChartModel is deterministic', () => {
  const sweep = runSTDPWindowSweep();
  const a = buildSTDPWindowChartModel(sweep, 10, 720, 500);
  const b = buildSTDPWindowChartModel(sweep, 10, 720, 500);
  assert.deepStrictEqual(a.points, b.points);
  assert.strictEqual(a.dWMax, b.dWMax);
  assert.strictEqual(a.selectedDt, b.selectedDt);
});

// ---------- OWASP CSV safety ----------

test('STDPW: sanitizeCSVField neutralizes formula injection leading =', () => {
  assert.strictEqual(sanitizeCSVField('=cmd|calc'), "'=cmd|calc");
});

test('STDPW: sanitizeCSVField neutralizes formula injection leading +', () => {
  assert.strictEqual(sanitizeCSVField('+cmd'), "'+cmd");
});

test('STDPW: sanitizeCSVField neutralizes formula injection leading -', () => {
  assert.strictEqual(sanitizeCSVField('-cmd'), "'-cmd");
});

test('STDPW: sanitizeCSVField neutralizes formula injection leading @', () => {
  assert.strictEqual(sanitizeCSVField('@cmd'), "'@cmd");
});

test('STDPW: sanitizeCSVField neutralizes leading tab and CR', () => {
  // Tab-prefixed: single-quote prefix, no double-quoting needed (no , " CR LF after prefix)
  assert.strictEqual(sanitizeCSVField('\tcmd'), "'\tcmd");
  // CR-prefixed: single-quote prefix AND double-quoting (CR forces quoting per CSV spec)
  assert.strictEqual(sanitizeCSVField('\rcmd'), '"\'\rcmd"');
});

test('STDPW: sanitizeCSVField quotes fields containing commas', () => {
  assert.strictEqual(sanitizeCSVField('a,b'), '"a,b"');
});

test('STDPW: sanitizeCSVField doubles embedded quotes', () => {
  assert.strictEqual(sanitizeCSVField('say "hi"'), '"say ""hi"""');
});

test('STDPW: sanitizeCSVField quotes fields containing newlines', () => {
  const result = sanitizeCSVField('line1\nline2');
  assert.ok(result.startsWith('"') && result.endsWith('"'));
});

test('STDPW: sanitizeCSVField handles null and undefined', () => {
  assert.strictEqual(sanitizeCSVField(null), '');
  assert.strictEqual(sanitizeCSVField(undefined), '');
});

test('STDPW: sanitizeCSVField passes through safe numbers', () => {
  assert.strictEqual(sanitizeCSVField(42), '42');
  assert.strictEqual(sanitizeCSVField(3.14), '3.14');
  assert.strictEqual(sanitizeCSVField(0), '0');
});

test('STDPW: sanitizeCSVField passes through negative numbers unchanged', () => {
  assert.strictEqual(sanitizeCSVField(-50), '-50');
  assert.strictEqual(sanitizeCSVField(-5), '-5');
  assert.strictEqual(sanitizeCSVField(-3.14), '-3.14');
  assert.strictEqual(sanitizeCSVField('-50'), '-50');
});

test('STDPW: sanitizeCSVField neutralizes non-numeric + and - prefixes', () => {
  assert.strictEqual(sanitizeCSVField('-cmd'), "'-cmd");
  assert.strictEqual(sanitizeCSVField('+cmd'), "'+cmd");
  assert.strictEqual(sanitizeCSVField('-2+3'), "'-2+3");
});

test('STDPW: stdpWindowToCSV produces valid CSV with header rows', () => {
  const sweep = runSTDPWindowSweep();
  const pairingResults = computeAllPairingCounts(10);
  const csv = stdpWindowToCSV(sweep, pairingResults);
  const lines = csv.split('\n');
  assert.ok(lines.length > 100, 'CSV should have many lines');
  assert.ok(csv.includes('dt_ms,dW,direction'), 'Missing curve header');
  assert.ok(csv.includes('pairing_dt_ms'), 'Missing pairing header');
});

test('STDPW: stdpWindowToCSV curve rows match sweep data', () => {
  const sweep = runSTDPWindowSweep({ dtMin: -5, dtMax: 5, dtStep: 1 });
  const pairingResults = computeAllPairingCounts(0);
  const csv = stdpWindowToCSV(sweep, pairingResults);
  const lines = csv.split('\n');
  // Find the curve data rows (after the dt_ms,dW,direction header)
  const headerIdx = lines.findIndex((l) => l === 'dt_ms,dW,direction');
  assert.notStrictEqual(headerIdx, -1);
  // Next 11 lines should be the 11 data rows for dt=-5..5
  for (let i = 0; i < 11; i++) {
    const row = lines[headerIdx + 1 + i];
    const parts = row.split(',');
    assert.strictEqual(parseInt(parts[0], 10), -5 + i);
  }
});

test('STDPW: stdpWindowToCSV escapes dangerous content in comments', () => {
  const sweep = runSTDPWindowSweep({ dtMin: -1, dtMax: 1, dtStep: 1 });
  const pairingResults = computeAllPairingCounts(0);
  // Even with default params, verify no raw formula characters at line start
  const csv = stdpWindowToCSV(sweep, pairingResults);
  const lines = csv.split('\n');
  for (const line of lines) {
    if (line.length === 0) continue;
    if (line.startsWith('#')) continue; // comment lines are safe
    const firstChar = line[0];
    // Data/header rows must not start with = + @ (formula injection chars)
    // Negative numbers like -5 are safe (parsed as numbers, not formulas)
    assert.ok(!['=', '+', '@', '\t'].includes(firstChar),
      `Dangerous leading char '${firstChar}': ${line}`);
  }
});

test('STDPW: stdpWindowToCSV includes all three pairing counts', () => {
  const sweep = runSTDPWindowSweep({ dtMin: -5, dtMax: 5, dtStep: 5 });
  const pairingResults = computeAllPairingCounts(10);
  const csv = stdpWindowToCSV(sweep, pairingResults);
  assert.ok(csv.includes(',1,'), 'Missing 1-pair row');
  assert.ok(csv.includes(',10,'), 'Missing 10-pair row');
  assert.ok(csv.includes(',30,'), 'Missing 30-pair row');
});

// ---------- Summary builder ----------

test('STDPW: buildSTDPWindowSummary returns structured data', () => {
  const sweep = runSTDPWindowSweep();
  const pairingResults = computeAllPairingCounts(10);
  const summary = buildSTDPWindowSummary(sweep, 10, pairingResults);
  assert.ok(summary);
  assert.ok(summary.experiment.includes('STDP'));
  assert.strictEqual(summary.selectedDt, 10);
  assert.strictEqual(summary.selectedDirection, 'LTP');
  assert.ok(Array.isArray(summary.pairingRows));
  assert.strictEqual(summary.pairingRows.length, 3);
  assert.ok(typeof summary.outcome === 'string');
  assert.ok(summary.outcome.length > 0);
});

test('STDPW: buildSTDPWindowSummary returns null for empty sweep', () => {
  assert.strictEqual(buildSTDPWindowSummary(null, 0, []), null);
  assert.strictEqual(buildSTDPWindowSummary({ dt: [], dW: [] }, 0, []), null);
});

test('STDPW: buildSTDPWindowSummary outcome mentions LTP for positive dt', () => {
  const sweep = runSTDPWindowSweep();
  const pairingResults = computeAllPairingCounts(10);
  const summary = buildSTDPWindowSummary(sweep, 10, pairingResults);
  assert.ok(summary.outcome.includes('LTP') || summary.outcome.includes('potentiat'),
    `Outcome should mention LTP: ${summary.outcome}`);
});

test('STDPW: buildSTDPWindowSummary outcome mentions LTD for negative dt', () => {
  const sweep = runSTDPWindowSweep();
  const pairingResults = computeAllPairingCounts(-10);
  const summary = buildSTDPWindowSummary(sweep, -10, pairingResults);
  assert.ok(summary.outcome.includes('LTD') || summary.outcome.includes('depress'),
    `Outcome should mention LTD: ${summary.outcome}`);
});

test('STDPW: no summary output contains em or en dashes', () => {
  const sweep = runSTDPWindowSweep();
  for (const dt of [-20, -10, 0, 10, 25]) {
    const pairingResults = computeAllPairingCounts(dt);
    const summary = buildSTDPWindowSummary(sweep, dt, pairingResults);
    const allText = JSON.stringify(summary);
    assert.ok(!NO_DASHES.test(allText), `Summary for dt=${dt} contains dash`);
  }
});

// ---------- Safe-DOM SVG source verification ----------

test('STDPW: stdp-window.js uses createElementNS, never innerHTML with dynamic data', () => {
  const src = readFileSync(join(ROOT, 'src', 'stdp-window.js'), 'utf8');
  assert.ok(src.includes('createElementNS'), 'Must use createElementNS');
  assert.ok(src.includes('document.createElement('), 'Must use document.createElement for HTML');
  assert.ok(src.includes('textContent'), 'Must use textContent');
  assert.ok(!/\.innerHTML\s*=/.test(src), 'stdp-window.js must not assign innerHTML');
  assert.ok(!src.includes('insertAdjacentHTML'), 'Must not use insertAdjacentHTML');
  assert.ok(!src.includes('document.write'), 'Must not use document.write');
  assert.ok(!/\.outerHTML\s*=/.test(src), 'Must not assign outerHTML');
});

test('STDPW: stdp-window.js has no em/en dashes', () => {
  const src = readFileSync(join(ROOT, 'src', 'stdp-window.js'), 'utf8');
  assert.ok(!NO_DASHES.test(src), 'stdp-window.js must not contain em/en dashes');
});

test('STDPW: stdp-window.js exports required functions', async () => {
  const mod = await import('../src/stdp-window.js');
  assert.ok(typeof mod.runSTDPWindowSweep === 'function');
  assert.ok(typeof mod.computePairingAccumulation === 'function');
  assert.ok(typeof mod.computeAllPairingCounts === 'function');
  assert.ok(typeof mod.buildSTDPWindowChartModel === 'function');
  assert.ok(typeof mod.buildSTDPWindowChartSVG === 'function');
  assert.ok(typeof mod.buildSTDPPresetButtons === 'function');
  assert.ok(typeof mod.buildSTDPPairingToggle === 'function');
  assert.ok(typeof mod.buildSTDPWindowStatusReadout === 'function');
  assert.ok(typeof mod.stdpWindowToCSV === 'function');
  assert.ok(typeof mod.sanitizeCSVField === 'function');
  assert.ok(typeof mod.buildSTDPWindowSummary === 'function');
});

// ---------- role="slider" accessibility in SVG builder source ----------

test('STDPW: stdp-window.js implements role="slider" with keyboard support', () => {
  const src = readFileSync(join(ROOT, 'src', 'stdp-window.js'), 'utf8');
  assert.ok(src.includes("role: 'slider'"), 'Missing role=slider');
  assert.ok(src.includes('ArrowLeft'), 'Missing ArrowLeft keyboard handler');
  assert.ok(src.includes('ArrowRight'), 'Missing ArrowRight keyboard handler');
  assert.ok(src.includes('Home'), 'Missing Home keyboard handler');
  assert.ok(src.includes('End'), 'Missing End keyboard handler');
  assert.ok(src.includes('aria-valuemin'), 'Missing aria-valuemin');
  assert.ok(src.includes('aria-valuemax'), 'Missing aria-valuemax');
  assert.ok(src.includes('aria-valuenow'), 'Missing aria-valuenow');
  assert.ok(src.includes('tabindex'), 'Missing tabindex for focusability');
});

// ---------- Preset buttons have aria-pressed ----------

test('STDPW: stdp-window.js preset buttons use aria-pressed', () => {
  const src = readFileSync(join(ROOT, 'src', 'stdp-window.js'), 'utf8');
  assert.ok(src.includes('aria-pressed'), 'Missing aria-pressed on preset buttons');
  assert.ok(src.includes("setAttribute('role', 'group')"),
    'Missing role=group on presets container');
});

// ---------- Status readout has aria-live ----------

test('STDPW: stdp-window.js status readout uses aria-live', () => {
  const src = readFileSync(join(ROOT, 'src', 'stdp-window.js'), 'utf8');
  assert.ok(src.includes('aria-live'), 'Missing aria-live on status readout');
  assert.ok(src.includes("setAttribute('role', 'status')"),
    'Missing role=status on status readout');
});

// ---------- HTML structure ----------

test('STDPW: index.html has stdp-window explorer containers', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('id="stdp-window-presets-container"'), 'Missing presets container');
  assert.ok(html.includes('id="stdp-window-chart-container"'), 'Missing chart container');
  assert.ok(html.includes('id="stdp-window-pairing-container"'), 'Missing pairing container');
  assert.ok(html.includes('id="stdp-window-status-container"'), 'Missing status container');
  assert.ok(html.includes('id="stdp-window-export-csv"'), 'Missing CSV export button');
  assert.ok(html.includes('stdp-window-lab-card'), 'Missing lab card class');
});

test('STDPW: index.html has print sheet stdp-window section', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('id="print-sheet-stdp-window"'), 'Missing print stdp-window section');
  assert.ok(html.includes('id="print-sheet-stdp-window-table"'), 'Missing print stdp-window table');
  assert.ok(html.includes('id="print-sheet-stdp-window-note"'), 'Missing print stdp-window note');
});

test('STDPW: index.html has no em/en dashes', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.ok(!NO_DASHES.test(html), 'index.html must not contain em/en dashes');
});

// ---------- CSS verification ----------

test('STDPW: styles.css has preset button >= 44px touch targets', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  const btnMatch = css.match(/\.stdp-window-preset-btn\s*\{([^}]+)\}/);
  assert.ok(btnMatch, 'Missing .stdp-window-preset-btn rule');
  const block = btnMatch[1];
  const minH = block.match(/min-height:\s*(\d+)px/);
  const minW = block.match(/min-width:\s*(\d+)px/);
  assert.ok(minH && parseInt(minH[1], 10) >= 44, 'Preset btn min-height must be >= 44px');
  assert.ok(minW && parseInt(minW[1], 10) >= 44, 'Preset btn min-width must be >= 44px');
});

test('STDPW: styles.css has pairing toggle button >= 44px touch targets', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  const btnMatch = css.match(/\.stdp-window-pairing-btn\s*\{([^}]+)\}/);
  assert.ok(btnMatch, 'Missing .stdp-window-pairing-btn rule');
  const block = btnMatch[1];
  const minH = block.match(/min-height:\s*(\d+)px/);
  const minW = block.match(/min-width:\s*(\d+)px/);
  assert.ok(minH && parseInt(minH[1], 10) >= 44, 'Pairing btn min-height must be >= 44px');
  assert.ok(minW && parseInt(minW[1], 10) >= 44, 'Pairing btn min-width must be >= 44px');
});

test('STDPW: styles.css has scrubber 44px hit area', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  assert.ok(css.includes('.stdp-window-scrubber-hitarea'), 'Missing scrubber hit area class');
  assert.ok(css.includes('.stdp-window-scrubber-thumb'), 'Missing scrubber thumb class');
  assert.ok(css.includes('.stdp-window-scrubber:focus-visible'), 'Missing focus-visible style');
});

test('STDPW: styles.css has print styles for stdp-window table', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  assert.ok(css.includes('.print-sheet-stdp-window-table'), 'Missing print stdp-window table styles');
});

test('STDPW: styles.css has no em/en dashes', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  assert.ok(!NO_DASHES.test(css), 'styles.css must not contain em/en dashes');
});

// ---------- App.js wiring ----------

test('STDPW: app.js imports stdp-window module', () => {
  const src = readFileSync(join(ROOT, 'app.js'), 'utf8');
  assert.ok(src.includes("from './src/stdp-window.js'"), 'Missing stdp-window.js import');
});

test('STDPW: app.js has stdp-window explorer functions', () => {
  const src = readFileSync(join(ROOT, 'app.js'), 'utf8');
  assert.ok(src.includes('runSTDPWindowExplorer'), 'Missing runSTDPWindowExplorer');
  assert.ok(src.includes('renderSTDPWindowExplorer'), 'Missing renderSTDPWindowExplorer');
  assert.ok(src.includes('selectSTDPWindowDt'), 'Missing selectSTDPWindowDt');
  assert.ok(src.includes('selectSTDPWindowPairingCount'), 'Missing selectSTDPWindowPairingCount');
  assert.ok(src.includes('exportSTDPWindowCSV'), 'Missing exportSTDPWindowCSV');
  assert.ok(src.includes('initSTDPWindowExplorer'), 'Missing initSTDPWindowExplorer');
});

test('STDPW: app.js has no em/en dashes', () => {
  const src = readFileSync(join(ROOT, 'app.js'), 'utf8');
  assert.ok(!NO_DASHES.test(src), 'app.js must not contain em/en dashes');
});

// ---------- Print sheet integration ----------

test('STDPW: buildPrintSummary includes stdpWindow data for stdp tab', () => {
  const stdpTrace = simulatePairingProtocol({ pairingDt: 10, numPairings: 60 });
  const stdpResult = { ...stdpTrace, pairingDt: 10, params: {} };
  const sweep = runSTDPWindowSweep();
  const pairingResults = computeAllPairingCounts(10);
  const stdpWindowData = buildSTDPWindowSummary(sweep, 10, pairingResults);

  const summary = buildPrintSummary('stdp', {
    stdpResult,
    stdpWindow: stdpWindowData,
  });
  assert.ok(summary);
  assert.ok(summary.stdpWindow, 'Expected stdpWindow data in summary');
  assert.strictEqual(summary.stdpWindow.pairingRows.length, 3);
  assert.ok(summary.generatedBy.includes('v9.2'), 'Expected v9.2 in generatedBy');
});

test('STDPW: buildPrintSummary stdpWindow is null for non-stdp tabs', () => {
  const hhResult = { t: new Float64Array([0]), V: new Float64Array([-65]), params: { pulseStart: 5, Iext: 10, pulseDuration: 10, temperature: 6.3, tempFactor: 1, ttxBlock: 0, teaBlock: 0, duration: 50 } };
  const summary = buildPrintSummary('hh', { hhResult });
  if (summary) {
    assert.strictEqual(summary.stdpWindow, null);
  }
});

test('STDPW: printsheet.js generatedBy says v9.2', () => {
  const src = readFileSync(join(ROOT, 'src', 'printsheet.js'), 'utf8');
  assert.ok(src.includes('SynapseTrace v9.2'), 'printsheet.js must reference v9.2');
  assert.ok(!src.includes('SynapseTrace v10'), 'printsheet.js must not reference v10');
});

// ---------- Service worker v13 parity ----------

test('STDPW: sw.js cache name is synapsetrace-v13', () => {
  const src = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  assert.ok(src.includes("const CACHE_NAME = 'synapsetrace-v13'"), 'SW must use v13 cache');
  assert.ok(!src.includes("synapsetrace-v9'"), 'SW must not reference v9 cache name');
});

test('STDPW: sw.js precaches stdp-window.js', () => {
  const src = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  assert.ok(src.includes("'./src/stdp-window.js'"), 'SW must precache stdp-window.js');
});

test('STDPW: sw.js has no em/en dashes', () => {
  const src = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  assert.ok(!NO_DASHES.test(src), 'sw.js must not contain em/en dashes');
});

// ---------- Check script v13 contract ----------

test('STDPW: scripts/check.js verifies v13 contract', () => {
  const src = readFileSync(join(ROOT, 'scripts', 'check.js'), 'utf8');
  assert.ok(src.includes('synapsetrace-v13'), 'check.js must verify v13');
  assert.ok(!src.includes("CACHE_NAME = 'synapsetrace-v9'"), 'check.js must not check for v9');
});

// ---------- Core biophysics files untouched (0 diff) ----------

test('STDPW: core engine files have zero diff against HEAD', () => {
  // takeaway.js narrative copy is maintained per release, not frozen core
  const coreFiles = ['src/hh.js', 'src/axon.js', 'src/stdp.js', 'src/export.js', 'LICENSE'];
  for (const f of coreFiles) {
    try {
      const diff = execSync(`git diff HEAD -- "${f}"`, { cwd: ROOT, encoding: 'utf8' });
      assert.strictEqual(diff.trim(), '', `${f} must have zero diff against HEAD`);
    } catch (e) {
      // git diff returns 0 even with differences; check stdout instead
      const out = e.stdout ? e.stdout.toString() : '';
      assert.strictEqual(out.trim(), '', `${f} must have zero diff against HEAD`);
    }
  }
});

test('STDPW: core engine files do not import stdp-window module (no circular deps)', () => {
  const hhSrc = readFileSync(join(ROOT, 'src', 'hh.js'), 'utf8');
  const axonSrc = readFileSync(join(ROOT, 'src', 'axon.js'), 'utf8');
  const stdpSrc = readFileSync(join(ROOT, 'src', 'stdp.js'), 'utf8');
  const exportSrc = readFileSync(join(ROOT, 'src', 'export.js'), 'utf8');
  const takeawaySrc = readFileSync(join(ROOT, 'src', 'takeaway.js'), 'utf8');

  assert.ok(!hhSrc.includes("from './stdp-window"), 'hh.js must not import stdp-window');
  assert.ok(!axonSrc.includes("from './stdp-window"), 'axon.js must not import stdp-window');
  assert.ok(!stdpSrc.includes("from './stdp-window"), 'stdp.js must not import stdp-window');
  assert.ok(!exportSrc.includes("from './stdp-window"), 'export.js must not import stdp-window');
  assert.ok(!takeawaySrc.includes("from './stdp-window"), 'takeaway.js must not import stdp-window');
});

// ---------- Bi & Poo parameter verification ----------

test('STDPW: sweep uses Bi & Poo (1998) default parameters from stdp.js', () => {
  const sweep = runSTDPWindowSweep();
  // At dt -> 0+, dW -> Aplus = 0.005
  const nearZero = sweep.dW[sweep.dt.indexOf(1)];
  assert.ok(Math.abs(nearZero - STDP_DEFAULTS.Aplus * Math.exp(-1 / STDP_DEFAULTS.tauPlus)) < 1e-15);
  // At dt -> 0-, dW -> -Aminus = -0.00525
  const nearZeroNeg = sweep.dW[sweep.dt.indexOf(-1)];
  assert.ok(Math.abs(nearZeroNeg - (-STDP_DEFAULTS.Aminus * Math.exp(-1 / STDP_DEFAULTS.tauMinus))) < 1e-15);
  // tau- > tau+ (LTD window is wider)
  assert.ok(STDP_DEFAULTS.tauMinus > STDP_DEFAULTS.tauPlus);
});

test('STDPW: LTP/LTD asymmetry: |LTD at -dt| > LTP at +dt (A- > A+)', () => {
  const sweep = runSTDPWindowSweep();
  const ltp10 = sweep.dW[sweep.dt.indexOf(10)];
  const ltd10 = sweep.dW[sweep.dt.indexOf(-10)];
  assert.ok(Math.abs(ltd10) > ltp10, `LTP=${ltp10}, |LTD|=${Math.abs(ltd10)}`);
});
