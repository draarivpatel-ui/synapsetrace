/**
 * SynapseTrace - Documentation & Narrative Regression Tests
 * Guards the two pre-close P1 fixes from the Dec 28 audit:
 *   P1-1: README.md and DEVPOST_SUBMISSION_PACK.md must reference the
 *         live voiced demo film and never the superseded video id.
 *   P1-2: Case 4 (focal demyelination) narrative copy must match the
 *         live 11-node cable engine output: activated nodes
 *         [0,5,6,7,8,9,10] with min safety factor 0.819 < 1, where the
 *         demyelinated mid-axon nodes 1-4 never cross 0 mV while the
 *         distal myelinated nodes 5-10 still fire. No narrative may
 *         claim that all downstream nodes stay flat or never activate.
 *         The banned-phrase scan covers src/cases.js, src/takeaway.js,
 *         app.js, src/myelination-svg.js, README.md and
 *         DEVPOST_SUBMISSION_PACK.md.
 *   P2-1: Case 3 (hyperkalemia) amplitude wording must be qualified as
 *         relative to the depolarized resting potential, because the live
 *         clue table shows the absolute AP peak is NOT reduced (+0.5 mV
 *         vs normal) while the amplitude relative to rest is reduced.
 * Also guards zero diff in the core biophysics solver files & LICENSE.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { simulateAxon, computeSafetyFactor } from '../src/axon.js';
import { simulate, measureRestingPotential } from '../src/hh.js';
import { getCase, computeCaseTrace, CASES_AXON_PROTOCOL, CASES_HH_PROTOCOL } from '../src/cases.js';
import { buildTakeaway } from '../src/takeaway.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

const LIVE_VIDEO_ID = 'uLJg9qJGSuw';
const STALE_VIDEO_ID = 'FPy3v5xygBU';

// Phrases contradicted by the live Case 4 engine output (distal
// myelinated nodes 5-10 DO fire; only mid-axon nodes 1-4 fail).
const CONTRADICTED_PHRASES = [
  'downstream nodes never activate',
  'downstream nodes never reach threshold',
  'downstream nodes fail to activate',
  'signal stops at lesion',
  'signal stops after',
  'nodes stay flat',
];

// Narrative copy that must stay consistent with live engine output.
const NARRATIVE_FILES = [
  'src/cases.js',
  'src/takeaway.js',
  'app.js',
  'src/myelination-svg.js',
  'README.md',
  'DEVPOST_SUBMISSION_PACK.md',
];

// Core biophysics solver math and license: zero diff allowed.
// src/myelination-svg.js is narrative/rendering copy, not solver math,
// so it is scanned above instead of frozen here.
const CORE_FILES = [
  'src/hh.js', 'src/axon.js', 'src/stdp.js', 'src/myelination.js',
  'src/export.js', 'src/comparator.js',
  'src/share.js', 'src/printsheet.js', 'src/stdp-window.js', 'LICENSE',
];

test('DOCS: README and DEVPOST pack reference the live voiced demo film', () => {
  for (const rel of ['README.md', 'DEVPOST_SUBMISSION_PACK.md']) {
    const content = read(rel);
    assert.ok(content.includes('https://youtu.be/' + LIVE_VIDEO_ID),
      `${rel} must reference the live demo film ${LIVE_VIDEO_ID}`);
  }
});

test('DOCS: superseded demo video id appears nowhere in README or DEVPOST pack', () => {
  for (const rel of ['README.md', 'DEVPOST_SUBMISSION_PACK.md']) {
    const content = read(rel);
    assert.ok(!content.includes(STALE_VIDEO_ID),
      `${rel} must not contain the superseded video id ${STALE_VIDEO_ID}`);
  }
});

test('DOCS: live Case 4 engine output matches the documented anchor', () => {
  const result = simulateAxon({ ...CASES_AXON_PROTOCOL });
  const activated = result.activationTimes
    .map((t, i) => (t >= 0 ? i : -1))
    .filter((i) => i >= 0);
  assert.deepEqual(activated, [0, 5, 6, 7, 8, 9, 10],
    'Case 4 activated nodes must be [0,5,6,7,8,9,10]');
  assert.strictEqual(result.blockOccurred, true, 'Case 4 must report conduction block');
  const sf = computeSafetyFactor(result);
  assert.ok(sf < 1, `Case 4 min safety factor must be < 1, got ${sf}`);
  // Mid-axon nodes 1-4 never cross 0 mV; distal nodes 5-10 still fire.
  for (let i = 1; i <= 4; i++) {
    const peak = Math.max(...result.nodeVoltages[i]);
    assert.ok(peak < 0, `Case 4 mid-axon node ${i} peak must stay below 0 mV, got ${peak}`);
  }
  for (let i = 5; i <= 10; i++) {
    const peak = Math.max(...result.nodeVoltages[i]);
    assert.ok(peak > 0, `Case 4 distal node ${i} peak must exceed 0 mV, got ${peak}`);
  }
});

test('DOCS: Case 4 narrative copy contains no engine-contradicted phrases', () => {
  for (const rel of NARRATIVE_FILES) {
    const content = read(rel);
    for (const phrase of CONTRADICTED_PHRASES) {
      assert.ok(!content.includes(phrase),
        `${rel} must not claim "${phrase}" (contradicted by live Case 4 output)`);
    }
  }
});

test('DOCS: Case 4 scenario describes the localized mid-axon failure', () => {
  const c = getCase('focal-demyelination');
  assert.ok(c, 'Case 4 must exist');
  assert.ok(c.scenario.includes('lesion'), 'scenario must name the lesion');
  assert.ok(c.scenario.includes('mid-axon'), 'scenario must name the mid-axon failure');
  assert.ok(c.scenario.includes('distal'), 'scenario must note distal nodes still activate');
  assert.ok(c.scenario.includes('safety factor falls below 1'),
    'scenario must keep the safety factor clue');
});

test('DOCS: takeaway block sentence reports live counts without a prefix-stop claim', () => {
  const result = simulateAxon({ ...CASES_AXON_PROTOCOL });
  const sentence = buildTakeaway('axon', { axonResult: result });
  const activated = result.activationTimes.filter((t) => t >= 0).length;
  assert.ok(sentence.includes('conduction block'), `sentence: ${sentence}`);
  assert.ok(sentence.includes(`${activated} of ${result.params.numNodes} nodes`),
    `sentence must report live activated count: ${sentence}`);
  assert.ok(sentence.includes(computeSafetyFactor(result).toFixed(2)),
    `sentence must report live safety factor: ${sentence}`);
  assert.ok(!sentence.includes('stops after'), `sentence: ${sentence}`);
  assert.ok(!sentence.includes('signal stops'), `sentence: ${sentence}`);
});

test('DOCS: hyperkalemia amplitude wording is qualified relative to depolarized rest', () => {
  const c = getCase('hyperkalemia-rest');
  assert.ok(c, 'Case 3 must exist');
  // Positive locks on the required qualified phrasing.
  assert.ok(c.scenario.includes('reduced spike amplitude relative to'),
    'scenario must qualify the amplitude claim relative to rest');
  assert.ok(c.explanationCorrect.includes('relative to the depolarized resting potential'),
    'explanationCorrect must qualify the amplitude claim relative to rest');
  assert.ok(c.explanationWrong.includes('reduced spike amplitude relative to'),
    'explanationWrong must qualify the amplitude claim relative to rest');
  assert.ok(read('README.md').includes('reduced spike amplitude relative to the depolarized resting potential'),
    'README must qualify the hyperkalemia amplitude claim relative to rest');
  // No unqualified amplitude-reduction claim may remain in narrative copy.
  const UNQUALIFIED = /reduc(?:ed|ing) spike amplitude(?![\s\S]{0,90}?relative to)/;
  const texts = [
    ['src/cases.js', read('src/cases.js')],
    ['README.md', read('README.md')],
    ['DEVPOST_SUBMISSION_PACK.md', read('DEVPOST_SUBMISSION_PACK.md')],
    ['app.js', read('app.js')],
  ];
  for (const [rel, content] of texts) {
    assert.ok(!UNQUALIFIED.test(content),
      `${rel} must not claim reduced spike amplitude without a relative-to-rest qualifier`);
  }
});

test('DOCS: live hyperkalemia engine output matches the qualified narrative', () => {
  const hyper = computeCaseTrace('hyperkalemia-rest');
  const base = simulate({ ...CASES_HH_PROTOCOL });
  const baseRest = measureRestingPotential(base.t, base.V);
  const basePeak = base.V.reduce((m, v) => (v > m ? v : m), -Infinity);
  const hyperPeak = hyper.metrics.peakMv;
  const hyperRest = hyper.metrics.restingMv;
  // The live clue table shows the absolute AP peak is NOT reduced.
  assert.ok(hyperPeak > basePeak,
    `absolute peak must not be reduced: hyper ${hyperPeak} vs base ${basePeak}`);
  const peakClue = hyper.clues.find((cl) => cl.label === 'AP peak amplitude');
  assert.ok(peakClue && peakClue.delta.startsWith('+'),
    `absolute peak clue delta must be non-negative, got ${peakClue && peakClue.delta}`);
  // Amplitude relative to the depolarized resting potential IS reduced.
  assert.ok((hyperPeak - hyperRest) < (basePeak - baseRest),
    'amplitude relative to rest must be reduced under hyperkalemia');
  assert.ok(hyperRest > baseRest, 'hyperkalemia must depolarize the resting potential');
});

test('DOCS: core biophysics solver files and LICENSE have zero diff against HEAD', () => {
  for (const f of CORE_FILES) {
    const diff = execSync(`git diff HEAD -- "${f}"`, { cwd: ROOT, encoding: 'utf8' });
    assert.strictEqual(diff.trim(), '', `${f} must have zero diff against HEAD`);
  }
});
