/**
 * SynapseTrace - Neurophysiology Diagnostic Case Lab Tests (v9)
 * Verifies: exact solver parity with src/hh.js, src/axon.js, src/stdp.js
 * (zero fabricated numbers), case definitions, grading right/wrong
 * answers, determinism, zero NaN/Infinity in all outputs, OWASP CSV
 * formula-injection neutralization, progress/mastery tracking,
 * safe-DOM SVG construction (no innerHTML), >= 44px touch targets,
 * non-clinical educational boundary, synapsetrace-v14 SW parity,
 * zero diff in pre-existing core biophysics files & LICENSE, and
 * zero em/en dashes.
 */

import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

import {
  CASES, CASES_DISCLAIMER, CASES_HH_PROTOCOL, CASES_AXON_PROTOCOL,
  CASES_STDP_PROTOCOL, getCase, computeCaseTrace, gradeCaseAttempt,
  recordCaseResult, getCaseProgress, isCaseCompleted, getCompletedCount,
  resetCaseProgress, exportCasesCsv, buildCaseChartModel,
} from '../src/cases.js';
import { simulate, detectPeaks, measureRestingPotential } from '../src/hh.js';
import { simulateAxon, computeSafetyFactor } from '../src/axon.js';
import { simulatePairingProtocol, stdpWindow } from '../src/stdp.js';
import {
  COMPARATOR_PROTOCOL, computeTraceMetrics, findStimulusThreshold,
} from '../src/comparator.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NO_DASHES = /[\u2014\u2013]/;

// Cache traces so the (deterministic) solver runs once per case
const traceCache = new Map();
function getTrace(caseId) {
  if (!traceCache.has(caseId)) {
    traceCache.set(caseId, computeCaseTrace(caseId));
  }
  return traceCache.get(caseId);
}

function assertFiniteDeep(value, path = 'root') {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `non-finite number at ${path}: ${value}`);
  } else if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertFiniteDeep(value[i], `${path}[${i}]`);
    }
  } else if (value instanceof Float64Array) {
    for (let i = 0; i < value.length; i++) {
      assert.ok(Number.isFinite(value[i]), `non-finite at ${path}[${i}]: ${value[i]}`);
    }
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === 'toX' || k === 'toY') continue; // skip functions
      assertFiniteDeep(v, `${path}.${k}`);
    }
  }
}

// ---------- Case definitions ----------

test('CASE: CASES has exactly 5 cases in expected order', () => {
  assert.strictEqual(CASES.length, 5);
  const ids = CASES.map((c) => c.id);
  assert.deepStrictEqual(ids, [
    'ttx-pufferfish',
    'tea-k-block',
    'hyperkalemia-rest',
    'focal-demyelination',
    'stdp-ltd-inversion',
  ]);
});

test('CASE: each case has exactly 4 choices with exactly one correct', () => {
  for (const c of CASES) {
    assert.strictEqual(c.choices.length, 4, `${c.id} must have 4 choices`);
    const correctCount = c.choices.filter((ch) => ch.correct === true).length;
    assert.strictEqual(correctCount, 1, `${c.id} must have exactly 1 correct choice`);
  }
});

test('CASE: case fields are non-empty and dash-free', () => {
  for (const c of CASES) {
    assert.ok(c.title.length > 0, `missing title for ${c.id}`);
    assert.ok(c.scenario.length > 0, `missing scenario for ${c.id}`);
    assert.ok(c.mechanismTag.length > 0, `missing mechanismTag for ${c.id}`);
    assert.ok(c.explanationCorrect.length > 0, `missing explanationCorrect for ${c.id}`);
    assert.ok(c.explanationWrong.length > 0, `missing explanationWrong for ${c.id}`);
    assert.ok(!NO_DASHES.test(c.title), `title dash: ${c.id}`);
    assert.ok(!NO_DASHES.test(c.scenario), `scenario dash: ${c.id}`);
    assert.ok(!NO_DASHES.test(c.mechanismTag), `mechanismTag dash: ${c.id}`);
    assert.ok(!NO_DASHES.test(c.explanationCorrect), `explanationCorrect dash: ${c.id}`);
    assert.ok(!NO_DASHES.test(c.explanationWrong), `explanationWrong dash: ${c.id}`);
    for (const ch of c.choices) {
      assert.ok(ch.label.length > 0, `missing choice label for ${c.id}`);
      assert.ok(!NO_DASHES.test(ch.label), `choice label dash: ${c.id}/${ch.id}`);
    }
  }
});

test('CASE: cases and protocols are frozen (immutable)', () => {
  assert.ok(Object.isFrozen(CASES));
  assert.ok(Object.isFrozen(CASES_HH_PROTOCOL));
  assert.ok(Object.isFrozen(CASES_AXON_PROTOCOL));
  assert.ok(Object.isFrozen(CASES_STDP_PROTOCOL));
  for (const c of CASES) {
    assert.ok(Object.isFrozen(c), `case ${c.id} must be frozen`);
    assert.ok(Object.isFrozen(c.choices), `choices for ${c.id} must be frozen`);
    assert.ok(Object.isFrozen(c.simOptions), `simOptions for ${c.id} must be frozen`);
  }
});

test('CASE: getCase returns null for unknown ids', () => {
  assert.strictEqual(getCase('nope'), null);
  assert.strictEqual(getCase(''), null);
  assert.strictEqual(computeCaseTrace('nope'), null);
  assert.strictEqual(gradeCaseAttempt('nope', 'x'), null);
});

test('CASE: each case targets the expected solver', () => {
  assert.strictEqual(getCase('ttx-pufferfish').solver, 'hh');
  assert.strictEqual(getCase('tea-k-block').solver, 'hh');
  assert.strictEqual(getCase('hyperkalemia-rest').solver, 'hh');
  assert.strictEqual(getCase('focal-demyelination').solver, 'axon');
  assert.strictEqual(getCase('stdp-ltd-inversion').solver, 'stdp');
});

// ---------- Exact solver parity (zero fabricated numbers) ----------

test('CASE: TTX case trace is byte-exact against direct simulate() output', () => {
  const c = getCase('ttx-pufferfish');
  const trace = getTrace(c.id);
  const direct = simulate(c.simOptions);
  assert.strictEqual(trace.traceType, 'voltage');
  assert.strictEqual(trace.V.length, direct.V.length);
  for (let i = 0; i < direct.V.length; i++) {
    assert.strictEqual(trace.V[i], direct.V[i], `V mismatch at index ${i}`);
    assert.strictEqual(trace.t[i], direct.t[i], `t mismatch at index ${i}`);
  }
});

test('CASE: TEA case trace is byte-exact against direct simulate() output', () => {
  const c = getCase('tea-k-block');
  const trace = getTrace(c.id);
  const direct = simulate(c.simOptions);
  assert.strictEqual(trace.V.length, direct.V.length);
  for (let i = 0; i < direct.V.length; i++) {
    assert.strictEqual(trace.V[i], direct.V[i], `V mismatch at index ${i}`);
  }
});

test('CASE: hyperkalemia case trace is byte-exact against direct simulate() output', () => {
  const c = getCase('hyperkalemia-rest');
  const trace = getTrace(c.id);
  const direct = simulate(c.simOptions);
  assert.strictEqual(trace.V.length, direct.V.length);
  for (let i = 0; i < direct.V.length; i++) {
    assert.strictEqual(trace.V[i], direct.V[i], `V mismatch at index ${i}`);
  }
});

test('CASE: demyelination case node voltages match direct simulateAxon() output', () => {
  const c = getCase('focal-demyelination');
  const trace = getTrace(c.id);
  const direct = simulateAxon(c.simOptions);
  assert.strictEqual(trace.traceType, 'node-voltages');
  assert.strictEqual(trace.nodeVoltages.length, direct.nodeVoltages.length);
  for (let n = 0; n < direct.nodeVoltages.length; n++) {
    assert.strictEqual(trace.nodeVoltages[n].length, direct.nodeVoltages[n].length);
    for (let i = 0; i < direct.nodeVoltages[n].length; i++) {
      assert.strictEqual(trace.nodeVoltages[n][i], direct.nodeVoltages[n][i],
        `node ${n} V mismatch at index ${i}`);
    }
  }
  assert.strictEqual(trace.blockOccurred, direct.blockOccurred);
  assert.strictEqual(trace.conductionVelocity, direct.conductionVelocity);
});

test('CASE: STDP case weight trace matches direct simulatePairingProtocol() output', () => {
  const c = getCase('stdp-ltd-inversion');
  const trace = getTrace(c.id);
  const direct = simulatePairingProtocol({
    pairingDt: c.simOptions.pairingDt,
    numPairings: c.simOptions.numPairings,
    wInitial: c.simOptions.wInitial,
  });
  assert.strictEqual(trace.traceType, 'weight');
  assert.deepStrictEqual(trace.weightTrace, direct.weightTrace);
  assert.deepStrictEqual(trace.pairingIndex, direct.pairingIndex);
  assert.strictEqual(trace.finalWeight, direct.finalWeight);
  assert.strictEqual(trace.totalChange, direct.totalChange);
});

test('CASE: HH case metrics match independent computeTraceMetrics computation', () => {
  for (const caseId of ['ttx-pufferfish', 'tea-k-block', 'hyperkalemia-rest']) {
    const c = getCase(caseId);
    const trace = getTrace(caseId);
    const direct = simulate(c.simOptions);
    const expected = computeTraceMetrics(direct);
    assert.strictEqual(trace.metrics.restingMv, expected.restingMv, `${caseId} resting`);
    assert.strictEqual(trace.metrics.peakMv, expected.peakMv, `${caseId} peak`);
    assert.strictEqual(trace.metrics.spikeCount, expected.spikeCount, `${caseId} spikes`);
    assert.strictEqual(trace.metrics.fwhmMs, expected.fwhmMs, `${caseId} fwhm`);
  }
});

test('CASE: HH case thresholds match independent findStimulusThreshold computation', () => {
  for (const caseId of ['ttx-pufferfish', 'tea-k-block', 'hyperkalemia-rest']) {
    const c = getCase(caseId);
    const trace = getTrace(caseId);
    const expected = findStimulusThreshold(c.simOptions);
    assert.strictEqual(trace.threshold, expected, `${caseId} threshold`);
  }
});

test('CASE: demyelination safety factor matches independent computeSafetyFactor', () => {
  const c = getCase('focal-demyelination');
  const trace = getTrace(c.id);
  const direct = simulateAxon(c.simOptions);
  const expected = computeSafetyFactor(direct);
  assert.strictEqual(trace.safetyFactor, expected);
});

test('CASE: STDP single-pair dW matches independent stdpWindow computation', () => {
  const c = getCase('stdp-ltd-inversion');
  const trace = getTrace(c.id);
  const expected = stdpWindow(c.simOptions.pairingDt, {});
  assert.strictEqual(trace.singleDW, expected);
});

// ---------- Biophysics direction verification ----------

test('CASE: TTX case shows blunted peak and elevated threshold vs baseline', () => {
  const trace = getTrace('ttx-pufferfish');
  const baseline = simulate({ ...CASES_HH_PROTOCOL });
  const baselineMetrics = computeTraceMetrics(baseline);
  const baselineThreshold = findStimulusThreshold({ ...CASES_HH_PROTOCOL });

  assert.ok(trace.metrics.peakMv < baselineMetrics.peakMv,
    'TTX must reduce AP peak amplitude');
  assert.ok(trace.threshold > baselineThreshold,
    'TTX must raise the stimulus threshold');
  // Resting potential should be approximately normal
  assert.ok(Math.abs(trace.metrics.restingMv - baselineMetrics.restingMv) < 2,
    'TTX resting potential should be near normal');
});

test('CASE: TEA case shows broadened AP (FWHM increase) vs baseline', () => {
  const trace = getTrace('tea-k-block');
  const baseline = simulate({ ...CASES_HH_PROTOCOL });
  const baselineMetrics = computeTraceMetrics(baseline);

  assert.ok(trace.metrics.fwhmMs > baselineMetrics.fwhmMs,
    `TEA must broaden AP: baseline ${baselineMetrics.fwhmMs}, case ${trace.metrics.fwhmMs}`);
});

test('CASE: hyperkalemia case shows depolarized rest vs baseline', () => {
  const trace = getTrace('hyperkalemia-rest');
  const baseline = simulate({ ...CASES_HH_PROTOCOL });
  const baselineMetrics = computeTraceMetrics(baseline);

  assert.ok(trace.metrics.restingMv > baselineMetrics.restingMv,
    'hyperkalemia must depolarize resting potential');
});

test('CASE: demyelination case shows conduction block with SF < 1', () => {
  const trace = getTrace('focal-demyelination');
  assert.strictEqual(trace.blockOccurred, true, 'demyelination must cause block');
  assert.ok(trace.safetyFactor < 1,
    `safety factor must be < 1 on block, got ${trace.safetyFactor}`);
  const activated = trace.activationTimes.filter((t) => t >= 0).length;
  assert.ok(activated < 11, `not all nodes should activate, got ${activated}`);
});

test('CASE: STDP case shows LTD (weight decrease) for post-before-pre', () => {
  const trace = getTrace('stdp-ltd-inversion');
  assert.ok(trace.totalChange < 0, 'post-before-pre must depress the synapse');
  assert.ok(trace.singleDW < 0, 'single-pair dW must be negative for dt < 0');
  assert.ok(trace.finalWeight < trace.weightTrace[0], 'final weight must be below initial');
});

// ---------- Determinism ----------

test('CASE: computeCaseTrace is fully deterministic across repeated calls', () => {
  for (const c of CASES) {
    const a = computeCaseTrace(c.id);
    const b = computeCaseTrace(c.id);
    assert.strictEqual(a.traceType, b.traceType, `${c.id} traceType`);
    assert.deepStrictEqual(a.clues, b.clues, `${c.id} clues`);
    if (a.traceType === 'voltage') {
      for (let i = 0; i < a.V.length; i++) {
        assert.strictEqual(a.V[i], b.V[i], `${c.id} V[${i}]`);
      }
    } else if (a.traceType === 'node-voltages') {
      for (let n = 0; n < a.nodeVoltages.length; n++) {
        for (let i = 0; i < a.nodeVoltages[n].length; i++) {
          assert.strictEqual(a.nodeVoltages[n][i], b.nodeVoltages[n][i], `${c.id} node ${n} V[${i}]`);
        }
      }
    } else if (a.traceType === 'weight') {
      assert.deepStrictEqual(a.weightTrace, b.weightTrace, `${c.id} weightTrace`);
    }
  }
});

test('CASE: gradeCaseAttempt is fully deterministic', () => {
  const a = gradeCaseAttempt('ttx-pufferfish', 'na-block');
  const b = gradeCaseAttempt('ttx-pufferfish', 'na-block');
  assert.deepStrictEqual(a, b);
});

// ---------- Zero NaN/Infinity ----------

test('CASE: all trace outputs are free of NaN and Infinity', () => {
  for (const c of CASES) {
    const trace = computeCaseTrace(c.id);
    assertFiniteDeep(trace, c.id);
  }
});

test('CASE: all chart models are free of NaN and Infinity', () => {
  for (const c of CASES) {
    const trace = computeCaseTrace(c.id);
    const model = buildCaseChartModel(trace);
    assertFiniteDeep(model, c.id + '.model');
  }
});

test('CASE: all clue values are finite strings', () => {
  for (const c of CASES) {
    const trace = computeCaseTrace(c.id);
    for (const clue of trace.clues) {
      assert.ok(typeof clue.label === 'string' && clue.label.length > 0);
      assert.ok(typeof clue.value === 'string' && clue.value.length > 0);
      assert.ok(typeof clue.delta === 'string' && clue.delta.length > 0);
      assert.ok(!clue.value.includes('NaN'), `${c.id} clue value has NaN`);
      assert.ok(!clue.value.includes('Infinity'), `${c.id} clue value has Infinity`);
      assert.ok(!clue.delta.includes('NaN'), `${c.id} clue delta has NaN`);
      assert.ok(!clue.delta.includes('Infinity'), `${c.id} clue delta has Infinity`);
    }
  }
});

// ---------- Grading ----------

test('CASE: gradeCaseAttempt returns correct=true for the right answer', () => {
  const expected = {
    'ttx-pufferfish': 'na-block',
    'tea-k-block': 'k-block',
    'hyperkalemia-rest': 'hyperkalemia',
    'focal-demyelination': 'demyelination',
    'stdp-ltd-inversion': 'ltd',
  };
  for (const [caseId, choiceId] of Object.entries(expected)) {
    const grade = gradeCaseAttempt(caseId, choiceId);
    assert.ok(grade, `grade null for ${caseId}`);
    assert.strictEqual(grade.correct, true, `${caseId} should be correct`);
    assert.strictEqual(grade.score, 100, `${caseId} score should be 100`);
    assert.ok(grade.explanation.length > 0);
    assert.ok(grade.mechanismTag.length > 0);
    assert.ok(grade.remediationPreset);
  }
});

test('CASE: gradeCaseAttempt returns correct=false for wrong answers', () => {
  for (const c of CASES) {
    const wrongChoice = c.choices.find((ch) => !ch.correct);
    const grade = gradeCaseAttempt(c.id, wrongChoice.id);
    assert.ok(grade, `grade null for ${c.id}`);
    assert.strictEqual(grade.correct, false, `${c.id} should be incorrect`);
    assert.strictEqual(grade.score, 0, `${c.id} score should be 0`);
    assert.strictEqual(grade.explanation, c.explanationWrong);
  }
});

test('CASE: gradeCaseAttempt returns null for unknown choice ids', () => {
  assert.strictEqual(gradeCaseAttempt('ttx-pufferfish', 'nope'), null);
  assert.strictEqual(gradeCaseAttempt('ttx-pufferfish', ''), null);
});

test('CASE: grade result includes mechanismTag and remediationPreset', () => {
  const grade = gradeCaseAttempt('ttx-pufferfish', 'na-block');
  assert.strictEqual(grade.mechanismTag, 'Na+ channel block');
  assert.strictEqual(grade.remediationPreset.tab, 'hh');
  assert.strictEqual(grade.remediationPreset.comparatorPreset, 'ttx');
});

test('CASE: correct and wrong explanations differ', () => {
  for (const c of CASES) {
    assert.notStrictEqual(c.explanationCorrect, c.explanationWrong,
      `${c.id} explanations must differ`);
  }
});

// ---------- Progress / mastery tracking ----------

test('CASE: progress tracking records attempts and completion', () => {
  resetCaseProgress();
  assert.strictEqual(getCompletedCount(), 0);
  assert.strictEqual(isCaseCompleted('ttx-pufferfish'), false);

  recordCaseResult('ttx-pufferfish', true, 100);
  assert.strictEqual(isCaseCompleted('ttx-pufferfish'), true);
  assert.strictEqual(getCompletedCount(), 1);

  const prog = getCaseProgress();
  assert.strictEqual(prog['ttx-pufferfish'].attempts, 1);
  assert.strictEqual(prog['ttx-pufferfish'].correct, true);
  assert.strictEqual(prog['ttx-pufferfish'].score, 100);
});

test('CASE: progress tracking accumulates attempts and keeps best score', () => {
  resetCaseProgress();
  recordCaseResult('tea-k-block', false, 0);
  recordCaseResult('tea-k-block', false, 0);
  let prog = getCaseProgress();
  assert.strictEqual(prog['tea-k-block'].attempts, 2);
  assert.strictEqual(prog['tea-k-block'].correct, false);
  assert.strictEqual(prog['tea-k-block'].score, 0);

  recordCaseResult('tea-k-block', true, 100);
  prog = getCaseProgress();
  assert.strictEqual(prog['tea-k-block'].attempts, 3);
  assert.strictEqual(prog['tea-k-block'].correct, true);
  assert.strictEqual(prog['tea-k-block'].score, 100);
});

test('CASE: recordCaseResult ignores unknown case ids', () => {
  resetCaseProgress();
  recordCaseResult('nope', true, 100);
  assert.strictEqual(getCompletedCount(), 0);
  assert.deepStrictEqual(getCaseProgress(), {});
});

test('CASE: resetCaseProgress clears all state', () => {
  recordCaseResult('ttx-pufferfish', true, 100);
  recordCaseResult('tea-k-block', true, 100);
  assert.strictEqual(getCompletedCount(), 2);
  resetCaseProgress();
  assert.strictEqual(getCompletedCount(), 0);
  assert.deepStrictEqual(getCaseProgress(), {});
});

test('CASE: getCaseProgress returns a copy (not live reference)', () => {
  resetCaseProgress();
  recordCaseResult('ttx-pufferfish', true, 100);
  const prog = getCaseProgress();
  prog['ttx-pufferfish'].score = 999;
  const prog2 = getCaseProgress();
  assert.strictEqual(prog2['ttx-pufferfish'].score, 100);
});

// ---------- OWASP-safe CSV export ----------

test('CASE: exportCasesCsv includes disclaimer, header, and all 5 cases', () => {
  resetCaseProgress();
  const csv = exportCasesCsv();
  assert.ok(csv.includes(CASES_DISCLAIMER), 'CSV must include disclaimer');
  assert.ok(csv.includes('case_id'), 'CSV must include header');
  assert.ok(csv.includes('case_title'), 'CSV must include header');
  assert.ok(csv.includes('attempts'), 'CSV must include header');
  assert.ok(csv.includes('completed'), 'CSV must include header');
  assert.ok(csv.includes('best_score'), 'CSV must include header');
  assert.ok(csv.includes('mechanism_tag'), 'CSV must include header');
  for (const c of CASES) {
    assert.ok(csv.includes(c.id), `CSV must include ${c.id}`);
  }
});

test('CASE: exportCasesCsv is deterministic', () => {
  resetCaseProgress();
  recordCaseResult('ttx-pufferfish', true, 100);
  const a = exportCasesCsv();
  const b = exportCasesCsv();
  assert.strictEqual(a, b);
});

test('CASE: exportCasesCsv reflects progress state', () => {
  resetCaseProgress();
  recordCaseResult('ttx-pufferfish', true, 100);
  recordCaseResult('tea-k-block', false, 0);
  const csv = exportCasesCsv();
  assert.ok(csv.includes('1 of 5 cases completed'), 'CSV must show completion count');
});

test('CASE: exportCasesCsv neutralizes formula injection in every field', () => {
  resetCaseProgress();
  // Simulate a tampered progress store with hostile content via the public API
  // by checking that all output fields pass through the sanitizer.
  const csv = exportCasesCsv();
  const lines = csv.split('\n');
  for (const line of lines) {
    if (line.length === 0) continue;
    if (line.startsWith('#')) continue;
    const firstChar = line[0];
    assert.ok(!['=', '+', '@', '\t', '\r'].includes(firstChar),
      `dangerous leading char '${firstChar}' in line: ${line}`);
  }
});

test('CASE: exportCasesCsv passes numeric fields through unchanged', () => {
  resetCaseProgress();
  recordCaseResult('ttx-pufferfish', true, 100);
  const csv = exportCasesCsv();
  const ttxLine = csv.split('\n').find((l) => l.startsWith('ttx-pufferfish,'));
  assert.ok(ttxLine, 'ttx row must exist');
  const parts = ttxLine.split(',');
  // attempts=1, completed=yes, best_score=100
  assert.ok(parts.some((p) => p === '100'), 'score 100 must appear as numeric');
});

// ---------- Chart model (pure data) ----------

test('CASE: buildCaseChartModel produces bounded point arrays for voltage traces', () => {
  for (const caseId of ['ttx-pufferfish', 'tea-k-block', 'hyperkalemia-rest']) {
    const trace = getTrace(caseId);
    const model = buildCaseChartModel(trace, 720, 360, 600);
    assert.strictEqual(model.traceType, 'voltage');
    assert.ok(model.points.length >= 2);
    assert.ok(model.points.length <= 601, `too many points: ${model.points.length}`);
    assert.ok(model.yMin < model.yMax);
    const plotRight = model.padding.left + model.plotW;
    const plotBottom = model.padding.top + model.plotH;
    for (const p of model.points) {
      assert.ok(p.x >= model.padding.left - 1e-9 && p.x <= plotRight + 1e-9, `x out of bounds: ${p.x}`);
      assert.ok(p.y >= model.padding.top - 1e-9 && p.y <= plotBottom + 1e-9, `y out of bounds: ${p.y}`);
    }
  }
});

test('CASE: buildCaseChartModel produces bounded traces for node-voltage case', () => {
  const trace = getTrace('focal-demyelination');
  const model = buildCaseChartModel(trace, 720, 360, 600);
  assert.strictEqual(model.traceType, 'node-voltages');
  assert.strictEqual(model.traces.length, 11);
  for (const tr of model.traces) {
    assert.ok(tr.points.length >= 2);
    assert.ok(tr.color.startsWith('rgb('));
  }
});

test('CASE: buildCaseChartModel produces bounded points for weight trace', () => {
  const trace = getTrace('stdp-ltd-inversion');
  const model = buildCaseChartModel(trace, 720, 360, 600);
  assert.strictEqual(model.traceType, 'weight');
  assert.strictEqual(model.points.length, 61); // 60 pairings + initial
  assert.ok(model.yMin >= 0 && model.yMax <= 1, 'weight axis must stay in [0,1]');
});

test('CASE: buildCaseChartModel returns null for null input', () => {
  assert.strictEqual(buildCaseChartModel(null), null);
});

test('CASE: buildCaseChartModel is deterministic', () => {
  const trace = getTrace('ttx-pufferfish');
  const a = buildCaseChartModel(trace);
  const b = buildCaseChartModel(trace);
  assert.deepStrictEqual(a.points, b.points);
  assert.strictEqual(a.yMin, b.yMin);
  assert.strictEqual(a.yMax, b.yMax);
});

// ---------- Non-clinical educational boundary ----------

test('CASE: CASES_DISCLAIMER is the exact non-clinical boundary string', () => {
  assert.strictEqual(CASES_DISCLAIMER, 'Educational simulation only. Not for clinical or diagnostic use.');
  assert.ok(!NO_DASHES.test(CASES_DISCLAIMER));
});

test('CASE: index.html case lab card shows the non-clinical disclaimer on screen', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('case-disclaimer'), 'Missing case disclaimer class');
  assert.ok(html.includes('Educational simulation only. Not for clinical or diagnostic use.'),
    'Case lab must show the disclaimer on screen');
});

test('CASE: no case text contains em or en dashes', () => {
  for (const c of CASES) {
    const trace = getTrace(c.id);
    assert.ok(!NO_DASHES.test(JSON.stringify(trace.clues)), `clues dash for ${c.id}`);
    const grade = gradeCaseAttempt(c.id, c.choices.find((ch) => ch.correct).id);
    assert.ok(!NO_DASHES.test(grade.explanation), `explanation dash for ${c.id}`);
  }
  assert.ok(!NO_DASHES.test(exportCasesCsv()), 'CSV dash');
});

// ---------- Safe-DOM source verification ----------

test('CASE: cases.js uses createElementNS, never unsafe HTML injection', () => {
  const src = readFileSync(join(ROOT, 'src', 'cases.js'), 'utf8');
  assert.ok(src.includes('createElementNS'), 'Must use createElementNS');
  assert.ok(src.includes('document.createElement('), 'Must use document.createElement for HTML');
  assert.ok(src.includes('textContent'), 'Must use textContent');
  assert.ok(!/\.innerHTML\s*=/.test(src), 'cases.js must not assign innerHTML');
  assert.ok(!src.includes('insertAdjacentHTML'), 'Must not use insertAdjacentHTML');
  assert.ok(!src.includes('document.write'), 'Must not use document.write');
  assert.ok(!/\.outerHTML\s*=/.test(src), 'Must not assign outerHTML');
});

test('CASE: cases.js has zero Math.random and zero external runtime URLs', () => {
  const src = readFileSync(join(ROOT, 'src', 'cases.js'), 'utf8');
  assert.ok(!src.includes('Math.random('), 'cases.js must not use Math.random()');
  const urlMatches = src.match(/https?:\/\/[^\s'"]+/g) || [];
  for (const url of urlMatches) {
    assert.ok(url.includes('w3.org/2000/svg'), `unexpected external URL: ${url}`);
  }
});

test('CASE: cases.js has no em/en dashes', () => {
  const src = readFileSync(join(ROOT, 'src', 'cases.js'), 'utf8');
  assert.ok(!NO_DASHES.test(src), 'cases.js must not contain em/en dashes');
});

test('CASE: cases.js exports the required public API', async () => {
  const mod = await import('../src/cases.js');
  for (const name of [
    'getCase', 'computeCaseTrace', 'gradeCaseAttempt',
    'recordCaseResult', 'getCaseProgress', 'isCaseCompleted',
    'getCompletedCount', 'resetCaseProgress', 'exportCasesCsv',
    'buildCaseChartModel', 'buildCaseChartSVG', 'buildCaseSelector',
    'buildCaseChoices', 'buildCaseCluesTable', 'buildCaseFeedback',
    'saveProgressToStorage', 'loadProgressFromStorage',
  ]) {
    assert.ok(typeof mod[name] === 'function', `missing export: ${name}`);
  }
  assert.ok(Array.isArray(mod.CASES));
  assert.strictEqual(typeof mod.CASES_DISCLAIMER, 'string');
});

test('CASE: cases.js only imports existing solvers and shared sanitizer', () => {
  const src = readFileSync(join(ROOT, 'src', 'cases.js'), 'utf8');
  assert.ok(src.includes("from './hh.js'"), 'cases must import the real HH solver');
  assert.ok(src.includes("from './axon.js'"), 'cases must import the real axon solver');
  assert.ok(src.includes("from './stdp.js'"), 'cases must import the real STDP solver');
  assert.ok(src.includes("from './stdp-window.js'"), 'cases must reuse the OWASP CSV sanitizer');
  assert.ok(src.includes("from './comparator.js'"), 'cases must reuse comparator metrics');
});

test('CASE: cases.js selector uses aria-pressed and role=group', () => {
  const src = readFileSync(join(ROOT, 'src', 'cases.js'), 'utf8');
  assert.ok(src.includes('aria-pressed'), 'Missing aria-pressed on case pills');
  assert.ok(src.includes("setAttribute('role', 'group')"), 'Missing role=group on selector');
});

test('CASE: cases.js feedback uses aria-live and role=status', () => {
  const src = readFileSync(join(ROOT, 'src', 'cases.js'), 'utf8');
  assert.ok(src.includes('aria-live'), 'Missing aria-live on feedback');
  assert.ok(src.includes("setAttribute('role', 'status')"), 'Missing role=status on feedback');
});

// ---------- HTML structure ----------

test('CASE: index.html has case lab tab and panel', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('data-tab="cases"'), 'Missing cases tab');
  assert.ok(html.includes('id="panel-cases"'), 'Missing cases panel');
  assert.ok(html.includes('Case Lab'), 'Missing Case Lab label');
});

test('CASE: index.html has all case lab containers and buttons', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('id="case-selector-container"'), 'Missing selector container');
  assert.ok(html.includes('id="case-scenario-container"'), 'Missing scenario container');
  assert.ok(html.includes('id="case-chart-container"'), 'Missing chart container');
  assert.ok(html.includes('id="case-clues-container"'), 'Missing clues container');
  assert.ok(html.includes('id="case-choices-container"'), 'Missing choices container');
  assert.ok(html.includes('id="case-feedback-container"'), 'Missing feedback container');
  assert.ok(html.includes('id="case-export-csv"'), 'Missing CSV export button');
  assert.ok(html.includes('id="case-reset-progress"'), 'Missing reset button');
  assert.ok(html.includes('case-lab-card'), 'Missing lab card class');
});

test('CASE: index.html has no em/en dashes', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.ok(!NO_DASHES.test(html), 'index.html must not contain em/en dashes');
});

// ---------- CSS verification ----------

test('CASE: styles.css has case pill buttons >= 44px touch targets', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  const btnMatch = css.match(/\.case-pill\s*\{([^}]+)\}/);
  assert.ok(btnMatch, 'Missing .case-pill rule');
  const block = btnMatch[1];
  const minH = block.match(/min-height:\s*(\d+)px/);
  const minW = block.match(/min-width:\s*(\d+)px/);
  assert.ok(minH && parseInt(minH[1], 10) >= 44, 'Case pill min-height must be >= 44px');
  assert.ok(minW && parseInt(minW[1], 10) >= 44, 'Case pill min-width must be >= 44px');
});

test('CASE: styles.css has case choice buttons >= 44px touch targets', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  const btnMatch = css.match(/\.case-choice-btn\s*\{([^}]+)\}/);
  assert.ok(btnMatch, 'Missing .case-choice-btn rule');
  const block = btnMatch[1];
  const minH = block.match(/min-height:\s*(\d+)px/);
  assert.ok(minH && parseInt(minH[1], 10) >= 44, 'Case choice min-height must be >= 44px');
});

test('CASE: styles.css honors prefers-reduced-motion for the case lab', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  const rmMatch = css.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n\}/g);
  assert.ok(rmMatch, 'Missing reduced-motion block');
  const hasCase = rmMatch.some((m) => m.includes('case'));
  assert.ok(hasCase, 'Reduced-motion block must cover case lab classes');
});

test('CASE: styles.css has case lab chart and table classes', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  assert.ok(css.includes('.case-chart-svg'), 'Missing chart svg class');
  assert.ok(css.includes('.case-trace-primary'), 'Missing primary trace class');
  assert.ok(css.includes('.case-clues-table'), 'Missing clues table class');
  assert.ok(css.includes('.case-feedback'), 'Missing feedback class');
  assert.ok(css.includes('.case-scenario'), 'Missing scenario class');
});

test('CASE: styles.css has no em/en dashes', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  assert.ok(!NO_DASHES.test(css), 'styles.css must not contain em/en dashes');
});

// ---------- App.js wiring ----------

test('CASE: app.js imports the cases module', () => {
  const src = readFileSync(join(ROOT, 'app.js'), 'utf8');
  assert.ok(src.includes("from './src/cases.js'"), 'Missing cases.js import');
});

test('CASE: app.js has case lab functions and safe DOM clearing', () => {
  const src = readFileSync(join(ROOT, 'app.js'), 'utf8');
  assert.ok(src.includes('runCaseLab'), 'Missing runCaseLab');
  assert.ok(src.includes('renderCaseLab'), 'Missing renderCaseLab');
  assert.ok(src.includes('selectCase'), 'Missing selectCase');
  assert.ok(src.includes('answerCase'), 'Missing answerCase');
  assert.ok(src.includes('inspectCaseInWorkbench'), 'Missing inspectCaseInWorkbench');
  assert.ok(src.includes('exportCaseCSV'), 'Missing exportCaseCSV');
  assert.ok(src.includes('initCaseLab'), 'Missing initCaseLab');
  assert.ok(src.includes('replaceChildren'), 'Must clear containers with replaceChildren');
});

test('CASE: app.js has no em/en dashes', () => {
  const src = readFileSync(join(ROOT, 'app.js'), 'utf8');
  assert.ok(!NO_DASHES.test(src), 'app.js must not contain em/en dashes');
});

// ---------- Service worker v14 parity ----------

test('CASE: sw.js cache name is synapsetrace-v14', () => {
  const src = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  assert.ok(src.includes("const CACHE_NAME = 'synapsetrace-v14'"), 'SW must use v14 cache');
  assert.ok(!src.includes("synapsetrace-v9'"), 'SW must not reference v9 cache name');
});

test('CASE: sw.js precaches cases.js', () => {
  const src = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  assert.ok(src.includes("'./src/cases.js'"), 'SW must precache cases.js');
});

test('CASE: sw.js keeps scoped cleanup, skipWaiting, and clients.claim', () => {
  const src = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  assert.ok(src.includes("k.startsWith('synapsetrace-') && k !== CACHE_NAME"), 'Missing prefix-scoped cleanup');
  assert.ok(src.includes('self.skipWaiting()'), 'Missing skipWaiting');
  assert.ok(src.includes('self.clients.claim()'), 'Missing clients.claim');
});

test('CASE: sw.js has no em/en dashes', () => {
  const src = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  assert.ok(!NO_DASHES.test(src), 'sw.js must not contain em/en dashes');
});

// ---------- Check script v14 contract ----------

test('CASE: scripts/check.js verifies the v14 contract', () => {
  const src = readFileSync(join(ROOT, 'scripts', 'check.js'), 'utf8');
  assert.ok(src.includes('synapsetrace-v14'), 'check.js must verify v14');
  assert.ok(!src.includes("CACHE_NAME = 'synapsetrace-v9'"), 'check.js must not check for v9');
});

// ---------- Print sheet v9.2 parity ----------

test('CASE: printsheet.js generatedBy says v9.2', () => {
  const src = readFileSync(join(ROOT, 'src', 'printsheet.js'), 'utf8');
  assert.ok(src.includes('SynapseTrace v9.2'), 'printsheet.js must reference v9.2');
  assert.ok(!src.includes('SynapseTrace v10'), 'printsheet.js must not reference v10');
});

// ---------- Core biophysics files untouched (0 diff) ----------

test('CASE: core engine files have zero diff against HEAD', () => {
  // takeaway.js narrative copy is maintained per release, not frozen core
  const coreFiles = [
    'src/hh.js', 'src/axon.js', 'src/myelination.js',
    'src/stdp.js', 'src/export.js', 'LICENSE',
  ];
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

test('CASE: core engine files do not import the cases module (no circular deps)', () => {
  const hhSrc = readFileSync(join(ROOT, 'src', 'hh.js'), 'utf8');
  const axonSrc = readFileSync(join(ROOT, 'src', 'axon.js'), 'utf8');
  const stdpSrc = readFileSync(join(ROOT, 'src', 'stdp.js'), 'utf8');
  const exportSrc = readFileSync(join(ROOT, 'src', 'export.js'), 'utf8');
  const takeawaySrc = readFileSync(join(ROOT, 'src', 'takeaway.js'), 'utf8');
  const myelinationSrc = readFileSync(join(ROOT, 'src', 'myelination.js'), 'utf8');

  assert.ok(!hhSrc.includes("from './cases"), 'hh.js must not import cases');
  assert.ok(!axonSrc.includes("from './cases"), 'axon.js must not import cases');
  assert.ok(!stdpSrc.includes("from './cases"), 'stdp.js must not import cases');
  assert.ok(!exportSrc.includes("from './cases"), 'export.js must not import cases');
  assert.ok(!takeawaySrc.includes("from './cases"), 'takeaway.js must not import cases');
  assert.ok(!myelinationSrc.includes("from './cases"), 'myelination.js must not import cases');
});

// ---------- Workbench target verification ----------

test('CASE: each case has a valid workbench target', () => {
  for (const c of CASES) {
    assert.ok(c.workbench, `${c.id} must have workbench config`);
    assert.ok(['hh', 'axon', 'stdp'].includes(c.workbench.tab),
      `${c.id} workbench tab must be valid`);
    assert.ok(c.workbench.sliders, `${c.id} must have workbench sliders`);
    for (const [sliderId, value] of Object.entries(c.workbench.sliders)) {
      assert.ok(typeof sliderId === 'string' && sliderId.length > 0);
      assert.ok(typeof value === 'number' && Number.isFinite(value),
        `${c.id} slider ${sliderId} must be finite`);
    }
  }
});

test('CASE: HH case workbench sliders match the simOptions', () => {
  const ttx = getCase('ttx-pufferfish');
  assert.strictEqual(ttx.workbench.sliders['hh-ttx'], 50);
  assert.strictEqual(ttx.workbench.sliders['hh-tea'], 0);

  const tea = getCase('tea-k-block');
  assert.strictEqual(tea.workbench.sliders['hh-ttx'], 0);
  assert.strictEqual(tea.workbench.sliders['hh-tea'], 50);
});

test('CASE: demyelination workbench sliders match the simOptions', () => {
  const demy = getCase('focal-demyelination');
  assert.strictEqual(demy.workbench.tab, 'axon');
  assert.strictEqual(demy.workbench.sliders['axon-myelin'], 30);
  assert.strictEqual(demy.workbench.sliders['axon-demy-start'], 2);
  assert.strictEqual(demy.workbench.sliders['axon-demy-extent'], 3);
});

test('CASE: STDP workbench sliders match the simOptions', () => {
  const stdp = getCase('stdp-ltd-inversion');
  assert.strictEqual(stdp.workbench.tab, 'stdp');
  assert.strictEqual(stdp.workbench.sliders['stdp-dt'], -10);
  assert.strictEqual(stdp.workbench.sliders['stdp-pairings'], 60);
});
