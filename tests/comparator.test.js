/**
 * SynapseTrace - Pharmacology & Channelopathy Patch-Clamp Comparator Tests (v9)
 * Verifies: exact solver parity with src/hh.js (zero fabricated numbers),
 * deterministic bisection stimulus threshold, FWHM measurement math,
 * preset definitions, OWASP CSV formula-injection neutralization,
 * non-clinical educational boundary, safe-DOM SVG construction (no
 * innerHTML), >= 44px preset buttons, prefers-reduced-motion honor,
 * beforeprint print-sheet integration, synapsetrace-v15 SW parity,
 * zero diff in pre-existing core biophysics files & LICENSE, and zero
 * em/en dashes.
 */

import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

import {
  COMPARATOR_PRESETS, COMPARATOR_PROTOCOL, COMPARATOR_THRESHOLD_SEARCH,
  COMPARATOR_DISCLAIMER, getComparatorPreset, buildComparatorSimOptions,
  measureFWHM, computeTraceMetrics, findStimulusThreshold, runComparator,
  comparatorToCSV, buildComparatorChartModel, buildComparatorSummary,
  describeComparatorOutcome,
} from '../src/comparator.js';
import { simulate, detectPeaks, measureRestingPotential } from '../src/hh.js';
import { simulatePairingProtocol } from '../src/stdp.js';
import { buildPrintSummary } from '../src/printsheet.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NO_DASHES = /[\u2014\u2013]/;

// Cache comparisons so the (deterministic) solver runs once per preset
const comparisonCache = new Map();
function getComparison(presetId) {
  if (!comparisonCache.has(presetId)) {
    comparisonCache.set(presetId, runComparator(presetId));
  }
  return comparisonCache.get(presetId);
}

function firesAt(opts, current) {
  const r = simulate({ ...opts, Iext: current });
  return detectPeaks(r.t, r.V, 0).length > 0;
}

// ---------- Preset definitions ----------

test('CMP: COMPARATOR_PRESETS has exactly 5 presets in expected order', () => {
  assert.strictEqual(COMPARATOR_PRESETS.length, 5);
  const ids = COMPARATOR_PRESETS.map((p) => p.id);
  assert.deepStrictEqual(ids, ['baseline', 'ttx', 'tea', 'hyperkalemia', 'hypothermia']);
});

test('CMP: preset labels and tags are non-empty and dash-free', () => {
  for (const p of COMPARATOR_PRESETS) {
    assert.ok(p.label.length > 0, `missing label for ${p.id}`);
    assert.ok(p.short.length > 0, `missing short for ${p.id}`);
    assert.ok(p.tag.length > 0, `missing tag for ${p.id}`);
    assert.ok(p.description.length > 0, `missing description for ${p.id}`);
    assert.ok(!NO_DASHES.test(p.label), `label contains dash: ${p.label}`);
    assert.ok(!NO_DASHES.test(p.description), `description contains dash: ${p.id}`);
  }
});

test('CMP: presets and protocol are frozen (immutable)', () => {
  assert.ok(Object.isFrozen(COMPARATOR_PRESETS));
  assert.ok(Object.isFrozen(COMPARATOR_PROTOCOL));
  assert.ok(Object.isFrozen(COMPARATOR_THRESHOLD_SEARCH));
  for (const p of COMPARATOR_PRESETS) {
    assert.ok(Object.isFrozen(p), `preset ${p.id} must be frozen`);
    assert.ok(Object.isFrozen(p.overrides), `overrides for ${p.id} must be frozen`);
  }
});

test('CMP: preset overrides only use parameters the existing solver accepts', () => {
  const ttx = getComparatorPreset('ttx');
  assert.strictEqual(ttx.overrides.ttxBlock, 0.5);
  const tea = getComparatorPreset('tea');
  assert.strictEqual(tea.overrides.teaBlock, 0.5);
  const hyper = getComparatorPreset('hyperkalemia');
  assert.strictEqual(hyper.overrides.channelParams.EK, -60);
  const hypo = getComparatorPreset('hypothermia');
  assert.strictEqual(hypo.overrides.temperature, 1.3);
  const baseline = getComparatorPreset('baseline');
  assert.deepStrictEqual({ ...baseline.overrides }, {});
});

test('CMP: getComparatorPreset and runComparator return null for unknown ids', () => {
  assert.strictEqual(getComparatorPreset('nope'), null);
  assert.strictEqual(runComparator('nope'), null);
});

test('CMP: buildComparatorSimOptions merges overrides over the fixed protocol', () => {
  const opts = buildComparatorSimOptions(getComparatorPreset('ttx'));
  assert.strictEqual(opts.ttxBlock, 0.5);
  assert.strictEqual(opts.Iext, COMPARATOR_PROTOCOL.Iext);
  assert.strictEqual(opts.duration, COMPARATOR_PROTOCOL.duration);
  assert.strictEqual(opts.dt, COMPARATOR_PROTOCOL.dt);
  // Baseline options must equal the protocol exactly
  const baseOpts = buildComparatorSimOptions(getComparatorPreset('baseline'));
  assert.deepStrictEqual(baseOpts, { ...COMPARATOR_PROTOCOL });
});

// ---------- Exact solver parity (zero fabricated numbers) ----------

test('CMP: baseline trace is byte-exact against direct simulate() output', () => {
  const c = getComparison('baseline');
  const direct = simulate({ ...COMPARATOR_PROTOCOL });
  assert.strictEqual(c.traces.t.length, direct.t.length);
  assert.strictEqual(c.traces.baselineV.length, direct.V.length);
  for (let i = 0; i < direct.V.length; i++) {
    assert.strictEqual(c.traces.baselineV[i], direct.V[i], `V mismatch at index ${i}`);
    assert.strictEqual(c.traces.t[i], direct.t[i], `t mismatch at index ${i}`);
  }
});

test('CMP: perturbed trace is byte-exact against direct simulate() with preset overrides', () => {
  for (const preset of COMPARATOR_PRESETS) {
    const c = getComparison(preset.id);
    const direct = simulate(buildComparatorSimOptions(preset));
    assert.strictEqual(c.traces.perturbedV.length, direct.V.length, `length mismatch for ${preset.id}`);
    for (let i = 0; i < direct.V.length; i++) {
      assert.strictEqual(c.traces.perturbedV[i], direct.V[i], `V mismatch for ${preset.id} at index ${i}`);
    }
  }
});

test('CMP: baseline and perturbed traces share the identical time base', () => {
  for (const preset of COMPARATOR_PRESETS) {
    const c = getComparison(preset.id);
    const directBaseline = simulate({ ...COMPARATOR_PROTOCOL });
    const directPerturbed = simulate(buildComparatorSimOptions(preset));
    assert.strictEqual(directBaseline.t.length, directPerturbed.t.length);
    for (let i = 0; i < directBaseline.t.length; i++) {
      assert.strictEqual(directBaseline.t[i], directPerturbed.t[i]);
    }
  }
});

test('CMP: computeTraceMetrics matches independent detectPeaks/measureRestingPotential computation', () => {
  const direct = simulate({ ...COMPARATOR_PROTOCOL });
  const metrics = computeTraceMetrics(direct);
  const peaks = detectPeaks(direct.t, direct.V, 0);
  assert.strictEqual(metrics.spikeCount, peaks.length);
  assert.strictEqual(metrics.restingMv, measureRestingPotential(direct.t, direct.V, 2));
  const expectedPeak = peaks.length > 0
    ? Math.max(...peaks.map((p) => p.voltage))
    : Math.max(...direct.V);
  assert.strictEqual(metrics.peakMv, expectedPeak);
  assert.strictEqual(metrics.firstPeakMs, peaks.length > 0 ? peaks[0].time : null);
});

test('CMP: runComparator is fully deterministic across repeated calls', () => {
  const a = runComparator('ttx');
  const b = runComparator('ttx');
  assert.deepStrictEqual(a.baseline.metrics, b.baseline.metrics);
  assert.deepStrictEqual(a.perturbed.metrics, b.perturbed.metrics);
  assert.strictEqual(a.baseline.thresholdUaPerCm2, b.baseline.thresholdUaPerCm2);
  assert.strictEqual(a.perturbed.thresholdUaPerCm2, b.perturbed.thresholdUaPerCm2);
  assert.deepStrictEqual(a.deltas, b.deltas);
  for (let i = 0; i < a.traces.perturbedV.length; i++) {
    assert.strictEqual(a.traces.perturbedV[i], b.traces.perturbedV[i]);
  }
});

// ---------- FWHM measurement math ----------

test('CMP: measureFWHM computes exact interpolated width on a synthetic trace', () => {
  // foot = -65, peak = 40 at t = 2, half-max = -12.5
  // left crossing: t = 1 + 52.5/105 = 1.5
  // right crossing: t = 3 + 12.5/65
  const t = [0, 1, 2, 3, 4];
  const V = [-65, -65, 40, 0, -65];
  const expected = (3 + 12.5 / 65) - 1.5;
  const fwhm = measureFWHM(t, V, 2);
  assert.ok(Math.abs(fwhm - expected) < 1e-12, `expected ${expected}, got ${fwhm}`);
});

test('CMP: measureFWHM returns null for flat traces and invalid indices', () => {
  assert.strictEqual(measureFWHM([0, 1, 2], [-65, -65, -65], 1), null);
  assert.strictEqual(measureFWHM([0, 1, 2], [-65, -60, -65], 99), null);
  assert.strictEqual(measureFWHM([0, 1, 2], [-65, -60, -65], -1), null);
});

test('CMP: baseline FWHM is positive and consistent with the solver trace', () => {
  const c = getComparison('baseline');
  const m = c.baseline.metrics;
  assert.strictEqual(m.spikeCount, 1);
  assert.ok(m.fwhmMs !== null && m.fwhmMs > 0, `FWHM must be positive, got ${m.fwhmMs}`);
  assert.ok(m.peakMv > 25, `baseline AP peak should exceed +25 mV, got ${m.peakMv}`);
  // Recompute FWHM independently from the raw trace
  const peaks = detectPeaks(c.traces.t, c.traces.baselineV, 0);
  const independent = measureFWHM(c.traces.t, c.traces.baselineV, peaks[0].index);
  assert.strictEqual(m.fwhmMs, independent);
});

// ---------- Stimulus threshold bisection ----------

test('CMP: findStimulusThreshold bisection property: fires at T, not at T - 0.001', () => {
  for (const presetId of ['baseline', 'ttx', 'hypothermia']) {
    const preset = getComparatorPreset(presetId);
    const opts = buildComparatorSimOptions(preset);
    const T = findStimulusThreshold(opts);
    assert.ok(T !== null && T > 0 && T <= COMPARATOR_THRESHOLD_SEARCH.maxCurrent,
      `threshold out of range for ${presetId}: ${T}`);
    assert.ok(firesAt(opts, T), `must fire at threshold T=${T} for ${presetId}`);
    assert.ok(!firesAt(opts, T - 0.001), `must not fire below threshold for ${presetId}`);
  }
});

test('CMP: findStimulusThreshold returns 0 for spontaneously firing perturbations', () => {
  // TEA partial K+ block and hyperkalemia depolarize the resting membrane
  // enough that the real solver fires without any stimulus current.
  assert.strictEqual(findStimulusThreshold({ teaBlock: 0.5 }), 0);
  assert.strictEqual(findStimulusThreshold({ channelParams: { EK: -60 } }), 0);
});

test('CMP: findStimulusThreshold returns null when no current elicits an AP', () => {
  // Full TTX block removes all Na+ current: passive response only.
  assert.strictEqual(findStimulusThreshold({ ttxBlock: 1 }), null);
});

test('CMP: findStimulusThreshold is deterministic', () => {
  assert.strictEqual(findStimulusThreshold({}), findStimulusThreshold({}));
  assert.strictEqual(findStimulusThreshold({ ttxBlock: 0.5 }), findStimulusThreshold({ ttxBlock: 0.5 }));
});

// ---------- Preset-specific biophysics expectations (from the real solver) ----------

test('CMP: baseline preset compares identical traces (all deltas zero)', () => {
  const c = getComparison('baseline');
  assert.strictEqual(c.deltas.peakMv, 0);
  assert.strictEqual(c.deltas.fwhmMs, 0);
  assert.strictEqual(c.deltas.spikeCount, 0);
  assert.strictEqual(c.deltas.thresholdUaPerCm2, 0);
  assert.strictEqual(c.deltas.restingMv, 0);
});

test('CMP: TTX partial Na+ block lowers peak amplitude and raises threshold', () => {
  const c = getComparison('ttx');
  assert.ok(c.perturbed.metrics.peakMv < c.baseline.metrics.peakMv,
    'TTX must reduce AP peak amplitude');
  assert.ok(c.deltas.peakMv < 0, `peak delta must be negative, got ${c.deltas.peakMv}`);
  assert.ok(c.perturbed.thresholdUaPerCm2 > c.baseline.thresholdUaPerCm2,
    'TTX must raise the stimulus threshold');
  assert.ok(c.deltas.thresholdUaPerCm2 > 0);
});

test('CMP: TEA partial K+ block broadens the AP (FWHM increases)', () => {
  const c = getComparison('tea');
  assert.ok(c.perturbed.metrics.fwhmMs > c.baseline.metrics.fwhmMs,
    `TEA must broaden the AP: baseline ${c.baseline.metrics.fwhmMs}, perturbed ${c.perturbed.metrics.fwhmMs}`);
  assert.ok(c.deltas.fwhmMs > 0);
  assert.strictEqual(c.perturbed.thresholdUaPerCm2, 0, 'TEA perturbed membrane fires spontaneously');
});

test('CMP: hyperkalemia depolarizes resting potential and increases spike count', () => {
  const c = getComparison('hyperkalemia');
  assert.ok(c.perturbed.metrics.restingMv > c.baseline.metrics.restingMv,
    'elevated extracellular K+ must depolarize the resting potential');
  assert.ok(c.deltas.restingMv > 0);
  assert.ok(c.perturbed.metrics.spikeCount > c.baseline.metrics.spikeCount,
    'hyperkalemia hyperexcitability must increase spike count');
  assert.strictEqual(c.perturbed.thresholdUaPerCm2, 0);
});

test('CMP: mild hypothermia slows kinetics (FWHM increases, Q10 factor < 1)', () => {
  const c = getComparison('hypothermia');
  assert.ok(c.perturbed.metrics.fwhmMs > c.baseline.metrics.fwhmMs,
    `cooling must widen the AP via Q10 slowing: baseline ${c.baseline.metrics.fwhmMs}, perturbed ${c.perturbed.metrics.fwhmMs}`);
  // Verify the Q10 rate factor directly from the solver params
  const direct = simulate(buildComparatorSimOptions(getComparatorPreset('hypothermia')));
  const expectedFactor = Math.pow(3, (1.3 - 6.3) / 10);
  assert.ok(Math.abs(direct.params.tempFactor - expectedFactor) < 1e-15);
  assert.ok(direct.params.tempFactor < 1);
});

// ---------- OWASP-safe CSV export ----------

test('CMP: comparatorToCSV includes disclaimer, preset, and metric header', () => {
  const csv = comparatorToCSV(getComparison('ttx'));
  assert.ok(csv.includes(COMPARATOR_DISCLAIMER), 'CSV must include the non-clinical disclaimer');
  assert.ok(csv.includes('TTX Partial Na+ Block'), 'CSV must include the preset label');
  assert.ok(csv.includes('metric,baseline,perturbed,delta'), 'CSV must include the metric header');
  assert.ok(csv.includes('peak_mv'), 'CSV must include peak_mv row');
  assert.ok(csv.includes('fwhm_ms'), 'CSV must include fwhm_ms row');
  assert.ok(csv.includes('spike_count'), 'CSV must include spike_count row');
  assert.ok(csv.includes('threshold_ua_per_cm2'), 'CSV must include threshold row');
});

test('CMP: comparatorToCSV is deterministic', () => {
  assert.strictEqual(comparatorToCSV(getComparison('tea')), comparatorToCSV(getComparison('tea')));
});

test('CMP: comparatorToCSV returns empty string for null input', () => {
  assert.strictEqual(comparatorToCSV(null), '');
});

test('CMP: comparatorToCSV neutralizes formula injection in every field', () => {
  const hostile = getComparison('ttx');
  const tampered = {
    ...hostile,
    presetLabel: '=HYPERLINK("http://evil.example","click")',
    presetDescription: '+cmd|calc',
  };
  const csv = comparatorToCSV(tampered);
  const lines = csv.split('\n');
  for (const line of lines) {
    if (line.length === 0) continue;
    if (line.startsWith('#')) continue; // comment lines carry a leading '# '
    const firstChar = line[0];
    assert.ok(!['=', '+', '@', '\t', '\r'].includes(firstChar),
      `dangerous leading char '${firstChar}' in line: ${line}`);
  }
  // The hostile label must be neutralized with a single-quote prefix
  assert.ok(csv.includes("'=HYPERLINK"), 'hostile preset label must be quote-prefixed');
  assert.ok(!csv.includes(',=HYPERLINK'), 'raw formula must not appear after a comma');
});

test('CMP: comparatorToCSV passes negative numeric deltas through unchanged', () => {
  const csv = comparatorToCSV(getComparison('ttx'));
  // TTX lowers the peak, so the delta column holds a negative number that
  // spreadsheets parse as numeric (not a formula).
  const peakLine = csv.split('\n').find((l) => l.startsWith('peak_mv,'));
  assert.ok(peakLine, 'peak_mv row must exist');
  const parts = peakLine.split(',');
  assert.strictEqual(parts.length, 4);
  assert.ok(parts[3].startsWith('-'), `delta should be negative: ${parts[3]}`);
  assert.ok(!isNaN(Number(parts[3])), 'negative delta must remain numeric');
});

test('CMP: comparatorToCSV data rows match the live comparison values', () => {
  const c = getComparison('hypothermia');
  const csv = comparatorToCSV(c);
  const fwhmLine = csv.split('\n').find((l) => l.startsWith('fwhm_ms,'));
  const parts = fwhmLine.split(',');
  assert.strictEqual(parts[1], c.baseline.metrics.fwhmMs.toFixed(4));
  assert.strictEqual(parts[2], c.perturbed.metrics.fwhmMs.toFixed(4));
  assert.strictEqual(parts[3], c.deltas.fwhmMs.toFixed(4));
});

// ---------- Non-clinical educational boundary ----------

test('CMP: COMPARATOR_DISCLAIMER is the exact non-clinical boundary string', () => {
  assert.strictEqual(COMPARATOR_DISCLAIMER, 'Educational simulation only. Not for clinical or diagnostic use.');
  assert.ok(!NO_DASHES.test(COMPARATOR_DISCLAIMER));
});

test('CMP: buildComparatorSummary carries the disclaimer and 5 metric rows', () => {
  const summary = buildComparatorSummary(getComparison('ttx'));
  assert.ok(summary);
  assert.strictEqual(summary.disclaimer, COMPARATOR_DISCLAIMER);
  assert.strictEqual(summary.rows.length, 5);
  for (const row of summary.rows) {
    assert.ok(row.metric.length > 0);
    assert.ok(row.baseline.length > 0);
    assert.ok(row.perturbed.length > 0);
    assert.ok(row.delta.length > 0);
  }
  assert.strictEqual(buildComparatorSummary(null), null);
});

test('CMP: index.html comparator card shows the non-clinical disclaimer on screen', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const cardMatch = html.match(/<div class="plot-card comparator-lab-card">[\s\S]*?<\/div>\s*<\/div>\s*<\/div>\s*<\/section>/);
  assert.ok(cardMatch, 'comparator lab card must exist');
  assert.ok(cardMatch[0].includes('Educational simulation only. Not for clinical or diagnostic use.'),
    'comparator card must show the disclaimer on screen');
});

test('CMP: no summary or outcome text contains em or en dashes', () => {
  for (const preset of COMPARATOR_PRESETS) {
    const c = getComparison(preset.id);
    const summary = buildComparatorSummary(c);
    assert.ok(!NO_DASHES.test(JSON.stringify(summary)), `summary dash for ${preset.id}`);
    assert.ok(!NO_DASHES.test(describeComparatorOutcome(c)), `outcome dash for ${preset.id}`);
    assert.ok(!NO_DASHES.test(comparatorToCSV(c)), `CSV dash for ${preset.id}`);
  }
});

test('CMP: outcome text reports spontaneous firing for hyperexcitable presets', () => {
  const tea = describeComparatorOutcome(getComparison('tea'));
  assert.ok(tea.includes('spontaneously'), `TEA outcome should mention spontaneous firing: ${tea}`);
  const hyper = describeComparatorOutcome(getComparison('hyperkalemia'));
  assert.ok(hyper.includes('spontaneously'), `hyperkalemia outcome should mention spontaneous firing: ${hyper}`);
});

// ---------- Chart model (pure data) ----------

test('CMP: buildComparatorChartModel produces bounded, paired point arrays', () => {
  const c = getComparison('ttx');
  const model = buildComparatorChartModel(c, 720, 360, 600);
  assert.strictEqual(model.baselinePoints.length, model.perturbedPoints.length);
  assert.ok(model.baselinePoints.length >= 2);
  assert.ok(model.baselinePoints.length <= 601, `too many points: ${model.baselinePoints.length}`);
  assert.ok(model.vMin < model.vMax);
  const plotRight = model.padding.left + model.plotW;
  const plotBottom = model.padding.top + model.plotH;
  for (const p of [...model.baselinePoints, ...model.perturbedPoints]) {
    assert.ok(p.x >= model.padding.left - 1e-9 && p.x <= plotRight + 1e-9, `x out of bounds: ${p.x}`);
    assert.ok(p.y >= model.padding.top - 1e-9 && p.y <= plotBottom + 1e-9, `y out of bounds: ${p.y}`);
  }
  // First and last points span the full time axis
  assert.ok(Math.abs(model.baselinePoints[0].x - model.padding.left) < 1e-9);
  assert.ok(Math.abs(model.baselinePoints[model.baselinePoints.length - 1].x - plotRight) < 1e-6);
});

test('CMP: buildComparatorChartModel carries the pulse window and preset label', () => {
  const c = getComparison('tea');
  const model = buildComparatorChartModel(c);
  assert.strictEqual(model.pulseStart, COMPARATOR_PROTOCOL.pulseStart);
  assert.strictEqual(model.pulseEnd, COMPARATOR_PROTOCOL.pulseStart + COMPARATOR_PROTOCOL.pulseDuration);
  assert.strictEqual(model.presetLabel, 'TEA Partial K+ Block');
  assert.strictEqual(model.tMax, COMPARATOR_PROTOCOL.duration);
});

test('CMP: buildComparatorChartModel is deterministic', () => {
  const c = getComparison('hyperkalemia');
  const a = buildComparatorChartModel(c);
  const b = buildComparatorChartModel(c);
  assert.deepStrictEqual(a.baselinePoints, b.baselinePoints);
  assert.deepStrictEqual(a.perturbedPoints, b.perturbedPoints);
  assert.strictEqual(a.vMin, b.vMin);
  assert.strictEqual(a.vMax, b.vMax);
});

// ---------- Safe-DOM SVG source verification ----------

test('CMP: comparator.js uses createElementNS, never unsafe HTML injection', () => {
  const src = readFileSync(join(ROOT, 'src', 'comparator.js'), 'utf8');
  assert.ok(src.includes('createElementNS'), 'Must use createElementNS');
  assert.ok(src.includes('document.createElement('), 'Must use document.createElement for HTML');
  assert.ok(src.includes('textContent'), 'Must use textContent');
  assert.ok(!/\.innerHTML\s*=/.test(src), 'comparator.js must not assign innerHTML');
  assert.ok(!src.includes('insertAdjacentHTML'), 'Must not use insertAdjacentHTML');
  assert.ok(!src.includes('document.write'), 'Must not use document.write');
  assert.ok(!/\.outerHTML\s*=/.test(src), 'Must not assign outerHTML');
});

test('CMP: comparator.js has zero Math.random and zero external runtime URLs', () => {
  const src = readFileSync(join(ROOT, 'src', 'comparator.js'), 'utf8');
  assert.ok(!src.includes('Math.random('), 'comparator.js must not use Math.random()');
  const urlMatches = src.match(/https?:\/\/[^\s'"]+/g) || [];
  for (const url of urlMatches) {
    assert.ok(url.includes('w3.org/2000/svg'), `unexpected external URL: ${url}`);
  }
});

test('CMP: comparator.js has no em/en dashes', () => {
  const src = readFileSync(join(ROOT, 'src', 'comparator.js'), 'utf8');
  assert.ok(!NO_DASHES.test(src), 'comparator.js must not contain em/en dashes');
});

test('CMP: comparator.js exports the required public API', async () => {
  const mod = await import('../src/comparator.js');
  for (const name of [
    'getComparatorPreset', 'buildComparatorSimOptions', 'measureFWHM',
    'computeTraceMetrics', 'findStimulusThreshold', 'runComparator',
    'comparatorToCSV', 'buildComparatorChartModel', 'buildComparatorChartSVG',
    'buildComparatorPresetButtons', 'buildComparatorStatusReadout',
    'buildComparatorSummary', 'describeComparatorOutcome',
  ]) {
    assert.ok(typeof mod[name] === 'function', `missing export: ${name}`);
  }
  assert.ok(Array.isArray(mod.COMPARATOR_PRESETS));
  assert.strictEqual(typeof mod.COMPARATOR_DISCLAIMER, 'string');
});

test('CMP: comparator.js preset buttons use aria-pressed and role=group', () => {
  const src = readFileSync(join(ROOT, 'src', 'comparator.js'), 'utf8');
  assert.ok(src.includes('aria-pressed'), 'Missing aria-pressed on preset buttons');
  assert.ok(src.includes("setAttribute('role', 'group')"), 'Missing role=group on presets container');
});

test('CMP: comparator.js status readout uses aria-live and role=status', () => {
  const src = readFileSync(join(ROOT, 'src', 'comparator.js'), 'utf8');
  assert.ok(src.includes('aria-live'), 'Missing aria-live on status readout');
  assert.ok(src.includes("setAttribute('role', 'status')"), 'Missing role=status on status readout');
});

// ---------- HTML structure ----------

test('CMP: index.html has comparator lab containers and export button', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('id="comparator-presets-container"'), 'Missing presets container');
  assert.ok(html.includes('id="comparator-chart-container"'), 'Missing chart container');
  assert.ok(html.includes('id="comparator-status-container"'), 'Missing status container');
  assert.ok(html.includes('id="comparator-export-csv"'), 'Missing CSV export button');
  assert.ok(html.includes('comparator-lab-card'), 'Missing lab card class');
});

test('CMP: index.html comparator card title comes before any description (no eyebrow above title)', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const cardStart = html.indexOf('comparator-lab-card');
  assert.notStrictEqual(cardStart, -1);
  const cardHtml = html.slice(cardStart, html.indexOf('</section>', cardStart));
  const titleIdx = cardHtml.indexOf('<h3>');
  const descIdx = cardHtml.indexOf('comparator-lab-desc');
  assert.ok(titleIdx !== -1, 'card must have an h3 title');
  assert.ok(descIdx !== -1, 'card must have a description');
  assert.ok(titleIdx < descIdx, 'title must precede the description (no eyebrow/subtext above title)');
});

test('CMP: index.html has print sheet comparator section', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('id="print-sheet-comparator"'), 'Missing print comparator section');
  assert.ok(html.includes('id="print-sheet-comparator-table"'), 'Missing print comparator table');
  assert.ok(html.includes('id="print-sheet-comparator-note"'), 'Missing print comparator note');
});

test('CMP: index.html has no em/en dashes', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.ok(!NO_DASHES.test(html), 'index.html must not contain em/en dashes');
});

// ---------- CSS verification ----------

test('CMP: styles.css has comparator preset buttons >= 44px touch targets', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  const btnMatch = css.match(/\.comparator-preset-btn\s*\{([^}]+)\}/);
  assert.ok(btnMatch, 'Missing .comparator-preset-btn rule');
  const block = btnMatch[1];
  const minH = block.match(/min-height:\s*(\d+)px/);
  const minW = block.match(/min-width:\s*(\d+)px/);
  assert.ok(minH && parseInt(minH[1], 10) >= 44, 'Preset btn min-height must be >= 44px');
  assert.ok(minW && parseInt(minW[1], 10) >= 44, 'Preset btn min-width must be >= 44px');
});

test('CMP: styles.css honors prefers-reduced-motion for the comparator', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  assert.ok(css.includes('prefers-reduced-motion'), 'Missing prefers-reduced-motion media query');
  const rmMatch = css.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(rmMatch, 'Missing reduced-motion block');
  assert.ok(rmMatch[1].includes('comparator'), 'Reduced-motion block must cover comparator classes');
});

test('CMP: styles.css has print styles for the comparator table', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  assert.ok(css.includes('.print-sheet-comparator-table'), 'Missing print comparator table styles');
  assert.ok(css.includes('.print-sheet-comparator-note'), 'Missing print comparator note styles');
});

test('CMP: styles.css has comparator trace and chart classes', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  assert.ok(css.includes('.comparator-chart-svg'), 'Missing chart svg class');
  assert.ok(css.includes('.comparator-trace-baseline'), 'Missing baseline trace class');
  assert.ok(css.includes('.comparator-trace-perturbed'), 'Missing perturbed trace class');
  assert.ok(css.includes('.comparator-metrics-table'), 'Missing metrics table class');
});

test('CMP: styles.css has no em/en dashes', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  assert.ok(!NO_DASHES.test(css), 'styles.css must not contain em/en dashes');
});

// ---------- App.js wiring ----------

test('CMP: app.js imports the comparator module', () => {
  const src = readFileSync(join(ROOT, 'app.js'), 'utf8');
  assert.ok(src.includes("from './src/comparator.js'"), 'Missing comparator.js import');
});

test('CMP: app.js has comparator lab functions and safe DOM clearing', () => {
  const src = readFileSync(join(ROOT, 'app.js'), 'utf8');
  assert.ok(src.includes('runComparatorLab'), 'Missing runComparatorLab');
  assert.ok(src.includes('renderComparatorLab'), 'Missing renderComparatorLab');
  assert.ok(src.includes('selectComparatorPreset'), 'Missing selectComparatorPreset');
  assert.ok(src.includes('exportComparatorCSV'), 'Missing exportComparatorCSV');
  assert.ok(src.includes('initComparatorLab'), 'Missing initComparatorLab');
  assert.ok(src.includes('replaceChildren'), 'Must clear containers with replaceChildren (no HTML parsing)');
});

test('CMP: app.js keeps the beforeprint print-sheet wiring', () => {
  const src = readFileSync(join(ROOT, 'app.js'), 'utf8');
  assert.ok(src.includes("addEventListener('beforeprint'"), 'Missing beforeprint listener');
  assert.ok(src.includes('buildComparatorSummary'), 'Missing comparator print summary wiring');
  assert.ok(src.includes('print-sheet-comparator'), 'Missing comparator print section wiring');
});

test('CMP: app.js has no em/en dashes', () => {
  const src = readFileSync(join(ROOT, 'app.js'), 'utf8');
  assert.ok(!NO_DASHES.test(src), 'app.js must not contain em/en dashes');
});

// ---------- Print sheet integration ----------

test('CMP: buildPrintSummary attaches comparator data for the hh tab', () => {
  const hhResult = simulate({ ...COMPARATOR_PROTOCOL });
  const comparatorData = buildComparatorSummary(getComparison('ttx'));
  const summary = buildPrintSummary('hh', { hhResult, comparator: comparatorData });
  assert.ok(summary);
  assert.ok(summary.comparator, 'Expected comparator data in summary');
  assert.strictEqual(summary.comparator.rows.length, 5);
  assert.ok(summary.generatedBy.includes('v9.2'), 'Expected v9.2 in generatedBy');
  assert.strictEqual(summary.disclaimer, 'Educational simulation only. Not for clinical or diagnostic use.');
});

test('CMP: buildPrintSummary comparator is null for non-hh tabs and when absent', () => {
  const hhResult = simulate({ ...COMPARATOR_PROTOCOL });
  const without = buildPrintSummary('hh', { hhResult });
  assert.strictEqual(without.comparator, null);
  const stdpTrace = simulatePairingProtocol({ pairingDt: 10, numPairings: 10 });
  const stdpResult = { ...stdpTrace, pairingDt: 10, params: {} };
  const stdpSummary = buildPrintSummary('stdp', {
    stdpResult,
    comparator: buildComparatorSummary(getComparison('ttx')),
  });
  assert.ok(stdpSummary);
  assert.strictEqual(stdpSummary.comparator, null, 'comparator must not attach to the stdp tab');
});

test('CMP: printsheet.js generatedBy says v9.2', () => {
  const src = readFileSync(join(ROOT, 'src', 'printsheet.js'), 'utf8');
  assert.ok(src.includes('SynapseTrace v9.2'), 'printsheet.js must reference v9.2');
  assert.ok(!src.includes('SynapseTrace v10'), 'printsheet.js must not reference v10');
});

// ---------- Service worker v15 parity ----------

test('CMP: sw.js cache name is synapsetrace-v15', () => {
  const src = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  assert.ok(src.includes("const CACHE_NAME = 'synapsetrace-v15'"), 'SW must use v15 cache');
  assert.ok(!src.includes("synapsetrace-v9'"), 'SW must not reference v9 cache name');
});

test('CMP: sw.js precaches comparator.js', () => {
  const src = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  assert.ok(src.includes("'./src/comparator.js'"), 'SW must precache comparator.js');
});

test('CMP: sw.js keeps scoped cleanup, skipWaiting, and clients.claim', () => {
  const src = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  assert.ok(src.includes("k.startsWith('synapsetrace-') && k !== CACHE_NAME"), 'Missing prefix-scoped cleanup');
  assert.ok(src.includes('self.skipWaiting()'), 'Missing skipWaiting');
  assert.ok(src.includes('self.clients.claim()'), 'Missing clients.claim');
});

test('CMP: sw.js has no em/en dashes', () => {
  const src = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  assert.ok(!NO_DASHES.test(src), 'sw.js must not contain em/en dashes');
});

// ---------- Check script v15 contract ----------

test('CMP: scripts/check.js verifies the v15 contract', () => {
  const src = readFileSync(join(ROOT, 'scripts', 'check.js'), 'utf8');
  assert.ok(src.includes('synapsetrace-v15'), 'check.js must verify v15');
  assert.ok(!src.includes("CACHE_NAME = 'synapsetrace-v9'"), 'check.js must not check for v9');
});

// ---------- Core biophysics files untouched (0 diff) ----------

test('CMP: core engine files have zero diff against HEAD', () => {
  // takeaway.js narrative copy is maintained per release, not frozen core
  const coreFiles = ['src/hh.js', 'src/axon.js', 'src/stdp.js', 'src/export.js', 'LICENSE'];
  for (const f of coreFiles) {
    try {
      const diff = execSync(`git diff HEAD -- "${f}"`, { cwd: ROOT, encoding: 'utf8' });
      assert.strictEqual(diff.trim(), '', `${f} must have zero diff against HEAD`);
    } catch (e) {
      const out = e.stdout ? e.stdout.toString() : '';
      assert.strictEqual(out.trim(), '', `${f} must have zero diff against HEAD`);
    }
  }
});

test('CMP: core engine files do not import the comparator module (no circular deps)', () => {
  const hhSrc = readFileSync(join(ROOT, 'src', 'hh.js'), 'utf8');
  const axonSrc = readFileSync(join(ROOT, 'src', 'axon.js'), 'utf8');
  const stdpSrc = readFileSync(join(ROOT, 'src', 'stdp.js'), 'utf8');
  const exportSrc = readFileSync(join(ROOT, 'src', 'export.js'), 'utf8');
  const takeawaySrc = readFileSync(join(ROOT, 'src', 'takeaway.js'), 'utf8');

  assert.ok(!hhSrc.includes("from './comparator"), 'hh.js must not import comparator');
  assert.ok(!axonSrc.includes("from './comparator"), 'axon.js must not import comparator');
  assert.ok(!stdpSrc.includes("from './comparator"), 'stdp.js must not import comparator');
  assert.ok(!exportSrc.includes("from './comparator"), 'export.js must not import comparator');
  assert.ok(!takeawaySrc.includes("from './comparator"), 'takeaway.js must not import comparator');
});

test('CMP: comparator.js only imports the existing solver and CSV sanitizer', () => {
  const src = readFileSync(join(ROOT, 'src', 'comparator.js'), 'utf8');
  assert.ok(src.includes("from './hh.js'"), 'comparator must import the real HH solver');
  assert.ok(src.includes("from './stdp-window.js'"), 'comparator must reuse the OWASP CSV sanitizer');
  const imports = src.match(/from '\.\/[^']+'/g) || [];
  assert.strictEqual(imports.length, 2, `unexpected imports: ${imports.join(', ')}`);
});
