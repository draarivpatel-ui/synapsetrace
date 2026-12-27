/**
 * SynapseTrace - Print Lab Summary Sheet Tests
 * Verifies the print summary builder produces correct structured data,
 * includes required disclaimers, and contains no em/en dashes.
 */

import { test } from 'node:test';
import assert from 'node:assert';
import {
  buildPrintSummary, buildHHPrintSummary, buildAxonPrintSummary,
  buildSTDPPrintSummary, DISCLAIMER, DISCLAIMER_LONG,
} from '../src/printsheet.js';
import { simulate } from '../src/hh.js';
import { simulateAxon, computeSafetyFactor } from '../src/axon.js';
import { simulatePairingProtocol } from '../src/stdp.js';

const NO_DASHES = /[\u2014\u2013]/;

// ---------- Disclaimer tests ----------

test('PRINT: DISCLAIMER constant is present and educational', () => {
  assert.ok(DISCLAIMER.length > 0);
  assert.ok(DISCLAIMER.includes('Educational'));
  assert.ok(DISCLAIMER.includes('Not for clinical'));
});

test('PRINT: DISCLAIMER_LONG is present and mentions non-clinical boundary', () => {
  assert.ok(DISCLAIMER_LONG.length > 0);
  assert.ok(DISCLAIMER_LONG.includes('educational'));
  assert.ok(DISCLAIMER_LONG.includes('not') || DISCLAIMER_LONG.includes('Not'));
});

test('PRINT: disclaimers contain no em or en dashes', () => {
  assert.ok(!NO_DASHES.test(DISCLAIMER));
  assert.ok(!NO_DASHES.test(DISCLAIMER_LONG));
});

// ---------- HH print summary tests ----------

test('PRINT: HH summary has correct structure', () => {
  const result = simulate({ Iext: 10, pulseDuration: 10, pulseStart: 5, temperature: 6.3, ttxBlock: 0, teaBlock: 0, duration: 50, dt: 0.01, Vrest: -65 });
  const summary = buildHHPrintSummary(result);
  assert.ok(summary);
  assert.strictEqual(summary.experiment, 'Hodgkin-Huxley Patch-Clamp');
  assert.ok(summary.model.includes('1952'));
  assert.ok(Array.isArray(summary.configuration));
  assert.ok(Array.isArray(summary.metrics));
  assert.ok(summary.configuration.length >= 6);
  assert.ok(summary.metrics.length >= 4);
  assert.ok(typeof summary.outcome === 'string');
});

test('PRINT: HH summary configuration includes all sliders', () => {
  const result = simulate({ Iext: 20, pulseDuration: 15, pulseStart: 8, temperature: 25, ttxBlock: 0.5, teaBlock: 0.3, duration: 50, dt: 0.01 });
  const summary = buildHHPrintSummary(result);
  const labels = summary.configuration.map((c) => c.label);
  assert.ok(labels.some((l) => l.includes('current') || l.includes('Current')));
  assert.ok(labels.some((l) => l.includes('duration') || l.includes('Duration')));
  assert.ok(labels.some((l) => l.includes('TTX')));
  assert.ok(labels.some((l) => l.includes('TEA')));
  assert.ok(labels.some((l) => l.includes('Temperature')));
});

test('PRINT: HH summary metrics include resting, peak, count', () => {
  const result = simulate({ Iext: 20, pulseDuration: 10, pulseStart: 5, duration: 50, dt: 0.01 });
  const summary = buildHHPrintSummary(result);
  const labels = summary.metrics.map((m) => m.label);
  assert.ok(labels.some((l) => l.includes('Resting')));
  assert.ok(labels.some((l) => l.includes('peak') || l.includes('Peak')));
  assert.ok(labels.some((l) => l.includes('potential') || l.includes('Action')));
});

test('PRINT: HH summary with TTX reports no AP outcome', () => {
  const result = simulate({ Iext: 20, pulseDuration: 10, pulseStart: 5, ttxBlock: 1, duration: 50, dt: 0.01 });
  const summary = buildHHPrintSummary(result);
  assert.ok(summary.outcome.includes('No action potential') || summary.outcome.includes('no action potential'));
});

test('PRINT: HH summary null result returns null', () => {
  assert.strictEqual(buildHHPrintSummary(null), null);
});

// ---------- Axon print summary tests ----------

test('PRINT: axon summary has correct structure', () => {
  const result = simulateAxon({ numNodes: 11, myelinIntegrity: 1.0 });
  const summary = buildAxonPrintSummary(result);
  assert.ok(summary);
  assert.strictEqual(summary.experiment, 'Myelinated Axon / Saltatory Conduction');
  assert.ok(summary.model.includes('IMEX') || summary.model.includes('compartment'));
  assert.ok(Array.isArray(summary.configuration));
  assert.ok(Array.isArray(summary.metrics));
  assert.ok(typeof summary.outcome === 'string');
});

test('PRINT: healthy axon summary reports all nodes and CV', () => {
  const result = simulateAxon({ numNodes: 11, myelinIntegrity: 1.0 });
  const summary = buildAxonPrintSummary(result);
  assert.ok(summary.outcome.includes('11') || summary.outcome.includes('all'));
  const cvMetric = summary.metrics.find((m) => m.label.includes('Conduction velocity') || m.label.includes('velocity'));
  assert.ok(cvMetric);
  assert.ok(cvMetric.value.includes('m/s'));
});

test('PRINT: demyelinated axon summary reports conduction block', () => {
  const result = simulateAxon({ numNodes: 11, myelinIntegrity: 0.3, demyelinationStart: 2, demyelinationExtent: 3 });
  const summary = buildAxonPrintSummary(result);
  assert.ok(result.blockOccurred);
  assert.ok(summary.outcome.includes('block') || summary.outcome.includes('Block'));
  const blockMetric = summary.metrics.find((m) => m.label.includes('block') || m.label.includes('Block'));
  assert.ok(blockMetric);
  assert.strictEqual(blockMetric.value, 'YES');
});

test('PRINT: axon summary includes safety factor', () => {
  const result = simulateAxon({ numNodes: 11, myelinIntegrity: 1.0 });
  const summary = buildAxonPrintSummary(result);
  const sfMetric = summary.metrics.find((m) => m.label.includes('Safety') || m.label.includes('safety'));
  assert.ok(sfMetric);
  const sf = computeSafetyFactor(result);
  assert.ok(sfMetric.value.includes(sf.toFixed(2)) || sfMetric.value === 'N/A');
});

test('PRINT: axon summary null result returns null', () => {
  assert.strictEqual(buildAxonPrintSummary(null), null);
});

// ---------- STDP print summary tests ----------

test('PRINT: STDP summary has correct structure', () => {
  const trace = simulatePairingProtocol({ pairingDt: 10, numPairings: 60, wInitial: 0.5 });
  const result = { ...trace, pairingDt: 10, params: { Aplus: 0.005, Aminus: 0.00525, tauPlus: 17, tauMinus: 34 } };
  const summary = buildSTDPPrintSummary(result);
  assert.ok(summary);
  assert.strictEqual(summary.experiment, 'STDP Synaptic Plasticity');
  assert.ok(summary.model.includes('Bi') && summary.model.includes('Poo'));
  assert.ok(Array.isArray(summary.configuration));
  assert.ok(Array.isArray(summary.metrics));
});

test('PRINT: STDP LTP summary reports strengthening', () => {
  const trace = simulatePairingProtocol({ pairingDt: 10, numPairings: 60, wInitial: 0.5 });
  const result = { ...trace, pairingDt: 10, params: {} };
  const summary = buildSTDPPrintSummary(result);
  assert.ok(trace.totalChange > 0);
  assert.ok(summary.outcome.includes('LTP') || summary.outcome.includes('strengthen'));
});

test('PRINT: STDP LTD summary reports weakening', () => {
  const trace = simulatePairingProtocol({ pairingDt: -10, numPairings: 60, wInitial: 0.5 });
  const result = { ...trace, pairingDt: -10, params: {} };
  const summary = buildSTDPPrintSummary(result);
  assert.ok(trace.totalChange < 0);
  assert.ok(summary.outcome.includes('LTD') || summary.outcome.includes('weaken'));
});

test('PRINT: STDP summary null result returns null', () => {
  assert.strictEqual(buildSTDPPrintSummary(null), null);
});

// ---------- buildPrintSummary dispatcher tests ----------

test('PRINT: buildPrintSummary dispatches to correct builder', () => {
  const hhResult = simulate({ Iext: 10, duration: 50, dt: 0.01 });
  const axonResult = simulateAxon({ numNodes: 11 });
  const stdpTrace = simulatePairingProtocol({ pairingDt: 10, numPairings: 60 });
  const stdpResult = { ...stdpTrace, pairingDt: 10, params: {} };

  const hhSummary = buildPrintSummary('hh', { hhResult });
  assert.strictEqual(hhSummary.experiment, 'Hodgkin-Huxley Patch-Clamp');
  assert.ok(hhSummary.disclaimer);
  assert.ok(hhSummary.disclaimerLong);
  assert.ok(hhSummary.generatedBy);

  const axonSummary = buildPrintSummary('axon', { axonResult });
  assert.strictEqual(axonSummary.experiment, 'Myelinated Axon / Saltatory Conduction');

  const stdpSummary = buildPrintSummary('stdp', { stdpResult });
  assert.strictEqual(stdpSummary.experiment, 'STDP Synaptic Plasticity');
});

test('PRINT: buildPrintSummary returns null for unknown tab', () => {
  assert.strictEqual(buildPrintSummary('unknown', {}), null);
});

test('PRINT: buildPrintSummary returns null when result is missing', () => {
  assert.strictEqual(buildPrintSummary('hh', {}), null);
  assert.strictEqual(buildPrintSummary('axon', {}), null);
  assert.strictEqual(buildPrintSummary('stdp', {}), null);
});

test('PRINT: buildPrintSummary includes disclaimers in output', () => {
  const hhResult = simulate({ Iext: 10, duration: 50, dt: 0.01 });
  const summary = buildPrintSummary('hh', { hhResult });
  assert.strictEqual(summary.disclaimer, DISCLAIMER);
  assert.strictEqual(summary.disclaimerLong, DISCLAIMER_LONG);
  assert.ok(summary.generatedBy.includes('SynapseTrace'));
});

// ---------- No em/en dashes in any summary output ----------

test('PRINT: no summary output contains em or en dashes', () => {
  const hhResult = simulate({ Iext: 10, duration: 50, dt: 0.01 });
  const axonResult = simulateAxon({ numNodes: 11 });
  const axonBlocked = simulateAxon({ numNodes: 11, myelinIntegrity: 0.3, demyelinationStart: 2, demyelinationExtent: 3 });
  const stdpLTP = { ...simulatePairingProtocol({ pairingDt: 10, numPairings: 60 }), pairingDt: 10, params: {} };
  const stdpLTD = { ...simulatePairingProtocol({ pairingDt: -10, numPairings: 60 }), pairingDt: -10, params: {} };

  const summaries = [
    buildPrintSummary('hh', { hhResult }),
    buildPrintSummary('axon', { axonResult }),
    buildPrintSummary('axon', { axonResult: axonBlocked }),
    buildPrintSummary('stdp', { stdpResult: stdpLTP }),
    buildPrintSummary('stdp', { stdpResult: stdpLTD }),
  ];

  for (const s of summaries) {
    assert.ok(s, 'summary should not be null');
    const allText = JSON.stringify(s);
    assert.ok(!NO_DASHES.test(allText), `summary contains em/en dash: ${allText}`);
  }
});

// ---------- No em/en dashes in module source ----------

test('PRINT: printsheet.js contains no em or en dashes', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const url = await import('node:url');
  const repoRoot = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
  const src = fs.readFileSync(path.join(repoRoot, 'src', 'printsheet.js'), 'utf8');
  assert.ok(!NO_DASHES.test(src), 'printsheet.js must not contain em/en dashes');
});
