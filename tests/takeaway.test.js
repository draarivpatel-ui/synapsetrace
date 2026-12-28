/**
 * SynapseTrace - Live Takeaway Banner Tests
 * Verifies the first-10-seconds takeaway sentence is computed from live
 * simulation state (never hardcoded), the Show me CTA rename, and the
 * service worker v9 cache contract.
 */

import { test } from 'node:test';
import assert from 'node:assert';
import { buildTakeaway } from '../src/takeaway.js';
import { simulate, detectPeaks } from '../src/hh.js';
import { simulateAxon, computeSafetyFactor } from '../src/axon.js';
import { simulatePairingProtocol } from '../src/stdp.js';

const NO_DASHES = /[\u2014\u2013]/;

// Mirror of the default slider values in index.html / app.js
function defaultHH() {
  return simulate({
    Iext: 10, pulseDuration: 10, pulseStart: 5,
    temperature: 6.3, ttxBlock: 0, teaBlock: 0,
    duration: 50, dt: 0.01, Vrest: -65,
  });
}

function defaultAxon(overrides = {}) {
  return simulateAxon({
    numNodes: 11, internodeLength: 200, axonDiameter: 10,
    myelinIntegrity: 1.0, demyelinationStart: 2, demyelinationExtent: 3,
    ...overrides,
  });
}

test('TAKEAWAY: HH default sentence reports computed spike count and peak', () => {
  const result = defaultHH();
  const sentence = buildTakeaway('hh', { hhResult: result });
  const peaks = detectPeaks(result.t, result.V, 0);
  assert.ok(peaks.length > 0, 'default HH simulation should fire action potentials');
  assert.ok(sentence.includes(`${peaks.length} action potential`),
    `sentence should contain live spike count: ${sentence}`);
  const peakV = Math.max(...peaks.map((p) => p.voltage)).toFixed(1);
  assert.ok(sentence.includes(peakV), `sentence should contain live peak ${peakV}: ${sentence}`);
  assert.ok(sentence.includes('10'), 'sentence should contain the injected current');
});

test('TAKEAWAY: HH with 100% TTX reports that no action potential fires', () => {
  const result = simulate({
    Iext: 20, pulseDuration: 10, pulseStart: 5,
    temperature: 6.3, ttxBlock: 1, teaBlock: 0,
    duration: 50, dt: 0.01, Vrest: -65,
  });
  const sentence = buildTakeaway('hh', { hhResult: result });
  assert.ok(sentence.includes('no action potential fires'), `sentence: ${sentence}`);
  assert.ok(sentence.includes('100%'), 'sentence should mention the TTX block percentage');
  assert.ok(sentence.includes('TTX'), 'sentence should name TTX');
});

test('TAKEAWAY: HH with zero current reports the resting potential', () => {
  const result = simulate({ Iext: 0, duration: 50, dt: 0.01 });
  const sentence = buildTakeaway('hh', { hhResult: result });
  assert.ok(sentence.includes('resting potential'), `sentence: ${sentence}`);
  assert.ok(sentence.includes('no action potential fires'), `sentence: ${sentence}`);
});

test('TAKEAWAY: healthy axon sentence reports all nodes, CV, and safety factor', () => {
  const result = defaultAxon();
  const sentence = buildTakeaway('axon', { axonResult: result });
  const activated = result.activationTimes.filter((t) => t >= 0).length;
  assert.strictEqual(activated, 11, 'healthy default axon should activate all 11 nodes');
  assert.ok(sentence.includes('all 11 nodes'), `sentence: ${sentence}`);
  assert.ok(sentence.includes(result.conductionVelocity.toFixed(1)),
    `sentence should contain live CV: ${sentence}`);
  const sf = computeSafetyFactor(result);
  assert.ok(sentence.includes(sf.toFixed(2)), `sentence should contain live SF: ${sentence}`);
  assert.ok(sentence.includes('100%'), 'sentence should contain myelin integrity');
});

test('TAKEAWAY: demyelinated axon sentence reports conduction block', () => {
  const result = defaultAxon({ myelinIntegrity: 0.3 });
  const sentence = buildTakeaway('axon', { axonResult: result });
  assert.ok(result.blockOccurred, '30% myelin should block conduction');
  assert.ok(sentence.includes('conduction block'), `sentence: ${sentence}`);
  assert.ok(sentence.includes('30%'), 'sentence should contain live myelin percentage');
  assert.ok(sentence.includes('of 11 nodes'), `sentence: ${sentence}`);
});

test('TAKEAWAY: STDP dt=+10ms sentence reports LTP strengthening', () => {
  const trace = simulatePairingProtocol({ pairingDt: 10, numPairings: 60, wInitial: 0.5 });
  const result = { ...trace, pairingDt: 10, params: {} };
  const sentence = buildTakeaway('stdp', { stdpResult: result });
  assert.ok(trace.totalChange > 0, 'dt=+10 should potentiate');
  assert.ok(sentence.includes('strengthen'), `sentence: ${sentence}`);
  assert.ok(sentence.includes('(LTP)'), `sentence: ${sentence}`);
  assert.ok(sentence.includes('10 ms before'), `sentence: ${sentence}`);
  assert.ok(sentence.includes('60 pairings'), `sentence: ${sentence}`);
  assert.ok(sentence.includes(`+${trace.totalChange.toFixed(4)}`),
    `sentence should contain live change: ${sentence}`);
});

test('TAKEAWAY: STDP dt=-10ms sentence reports LTD weakening', () => {
  const trace = simulatePairingProtocol({ pairingDt: -10, numPairings: 60, wInitial: 0.5 });
  const result = { ...trace, pairingDt: -10, params: {} };
  const sentence = buildTakeaway('stdp', { stdpResult: result });
  assert.ok(trace.totalChange < 0, 'dt=-10 should depress');
  assert.ok(sentence.includes('weaken'), `sentence: ${sentence}`);
  assert.ok(sentence.includes('(LTD)'), `sentence: ${sentence}`);
  assert.ok(sentence.includes('10 ms after'), `sentence: ${sentence}`);
});

test('TAKEAWAY: no sentence contains em or en dashes and null results are safe', () => {
  const sentences = [
    buildTakeaway('hh', { hhResult: defaultHH() }),
    buildTakeaway('axon', { axonResult: defaultAxon() }),
    buildTakeaway('axon', { axonResult: defaultAxon({ myelinIntegrity: 0.3 }) }),
    buildTakeaway('stdp', { stdpResult: { ...simulatePairingProtocol({ pairingDt: 10, numPairings: 60 }), pairingDt: 10 } }),
    buildTakeaway('stdp', { stdpResult: { ...simulatePairingProtocol({ pairingDt: -10, numPairings: 60 }), pairingDt: -10 } }),
  ];
  for (const s of sentences) {
    assert.ok(s.length > 0, 'sentence should not be empty');
    assert.ok(!NO_DASHES.test(s), `sentence contains an em/en dash: ${s}`);
  }
  assert.strictEqual(buildTakeaway('hh', {}), '');
  assert.strictEqual(buildTakeaway('axon', {}), '');
  assert.strictEqual(buildTakeaway('stdp', {}), '');
  assert.strictEqual(buildTakeaway('unknown', {}), '');
});

test('UI: index.html has the live takeaway banner and the Show me CTA', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const url = await import('node:url');
  const repoRoot = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
  const html = fs.readFileSync(path.join(repoRoot, 'index.html'), 'utf8');
  const appSrc = fs.readFileSync(path.join(repoRoot, 'app.js'), 'utf8');

  // Live takeaway banner exists at the top of the workspace
  assert.ok(html.includes('id="takeaway-banner"'), 'index.html needs #takeaway-banner');
  assert.ok(html.includes('id="takeaway-text"'), 'index.html needs #takeaway-text');
  assert.ok(html.indexOf('id="takeaway-banner"') < html.indexOf('id="panel-hh"'),
    'takeaway banner should sit above the panels');

  // CTA renamed, id preserved
  const btnMatch = html.match(/<button id="demo-btn"[\s\S]*?<\/button>/);
  assert.ok(btnMatch, 'demo button must exist with id="demo-btn" preserved');
  assert.ok(btnMatch[0].includes('Show me'), 'demo button should read "Show me"');
  assert.ok(!btnMatch[0].includes('Guided Demo'), 'demo button must not say "Guided Demo"');

  // No leftover filler copy anywhere user-facing
  assert.ok(!html.includes('Guided Demo'), 'index.html must not contain "Guided Demo"');
  assert.ok(!html.includes('Welcome to SynapseTrace'), 'index.html must not contain welcome filler');
  assert.ok(!appSrc.includes('Welcome to SynapseTrace'), 'app.js must not contain welcome filler');
  assert.ok(!appSrc.includes('Guided Demo'), 'app.js must not contain "Guided Demo"');

  // No em/en dashes in user-facing files
  assert.ok(!NO_DASHES.test(html), 'index.html must not contain em/en dashes');
  assert.ok(!NO_DASHES.test(appSrc), 'app.js must not contain em/en dashes');

  // app.js wires the banner to live state
  assert.ok(appSrc.includes("from './src/takeaway.js'"), 'app.js should import buildTakeaway');
  assert.ok(appSrc.includes('updateTakeaway()'), 'app.js should call updateTakeaway()');
});

test('SW: cache v11, precache paths exist on disk, fetch scoped to CACHE_NAME with ignoreSearch', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const url = await import('node:url');
  const repoRoot = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
  const swSrc = fs.readFileSync(path.join(repoRoot, 'sw.js'), 'utf8');

  // Cache version bumped to v11
  assert.ok(swSrc.includes("const CACHE_NAME = 'synapsetrace-v11'"),
    'sw.js CACHE_NAME should be synapsetrace-v11');

  // Activate cleanup strictly scoped to synapsetrace-* caches
  assert.ok(swSrc.includes("k.startsWith('synapsetrace-') && k !== CACHE_NAME"),
    'activate cleanup must be scoped to synapsetrace-* and skip CACHE_NAME');

  // Fetch matching scoped inside caches.open(CACHE_NAME) with ignoreSearch
  const fetchMatch = swSrc.match(/self\.addEventListener\('fetch',[\s\S]*?\n\}\);/);
  assert.ok(fetchMatch, 'fetch handler must exist');
  const fetchSrc = fetchMatch[0];
  assert.ok(fetchSrc.includes('caches.open(CACHE_NAME)'),
    'fetch handler should open CACHE_NAME explicitly');
  assert.ok(fetchSrc.includes('cache.match(event.request'),
    'fetch handler should match inside the opened cache');
  assert.ok(fetchSrc.includes('ignoreSearch'),
    'fetch handler should use ignoreSearch for hash-agnostic cache hits');
  assert.ok(!fetchSrc.includes('caches.match('),
    'fetch handler must not use global caches.match (searches all caches)');

  // Every precached path exists on disk
  const assetsMatch = swSrc.match(/const ASSETS = \[([\s\S]*?)\];/);
  assert.ok(assetsMatch, 'ASSETS array must exist');
  const paths = [...assetsMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.ok(paths.length >= 15, 'ASSETS should list all runtime files including myelination and stdp-window modules');
  for (const p of paths) {
    const diskPath = path.join(repoRoot, p);
    assert.ok(fs.existsSync(diskPath), `precached path missing on disk: ${p}`);
  }
  assert.ok(paths.includes('./src/takeaway.js'),
    'takeaway module must be precached for offline use');
  assert.ok(paths.includes('./src/share.js'),
    'share module must be precached for offline use');
  assert.ok(paths.includes('./src/printsheet.js'),
    'printsheet module must be precached for offline use');
  assert.ok(paths.includes('./src/myelination.js'),
    'myelination module must be precached for offline use');
  assert.ok(paths.includes('./src/myelination-svg.js'),
    'myelination-svg module must be precached for offline use');
  assert.ok(paths.includes('./src/stdp-window.js'),
    'stdp-window module must be precached for offline use');
  assert.ok(paths.includes('./src/comparator.js'),
    'comparator module must be precached for offline use');
  assert.ok(paths.includes('./src/cases.js'),
    'cases module must be precached for offline use');
});
