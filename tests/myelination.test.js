/**
 * SynapseTrace - Myelination Trade-Off Lab Tests (v9)
 * Verifies: sweep determinism, conduction-velocity drop / block detection,
 * safe-DOM SVG construction (no innerHTML with dynamic data), native print
 * wiring (beforeprint), synapsetrace-v14 SW parity, preset button >= 44px,
 * role="slider" keyboard accessibility, and zero em/en dashes.
 */

import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MYELIN_PRESETS, MYELINATION_LAB_DEFAULTS,
  runMyelinationSweep, findBlockThreshold, findLastConducting,
  classifyPropagation, classifyPropagationRelative,
  buildMyelinationSummary,
} from '../src/myelination.js';
import { buildChartModel } from '../src/myelination-svg.js';
import { simulateAxon, computeSafetyFactor } from '../src/axon.js';
import { buildPrintSummary } from '../src/printsheet.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NO_DASHES = /[\u2014\u2013]/;

// ---------- Preset definitions ----------

test('MYELIN: MYELIN_PRESETS has 5 levels from 0% to 90% loss', () => {
  assert.strictEqual(MYELIN_PRESETS.length, 5);
  assert.strictEqual(MYELIN_PRESETS[0].lossPct, 0);
  assert.strictEqual(MYELIN_PRESETS[0].integrity, 1.0);
  assert.strictEqual(MYELIN_PRESETS[4].lossPct, 90);
  assert.strictEqual(MYELIN_PRESETS[4].integrity, 0.1);
  // Integrity = 1 - loss/100 for each preset
  for (const p of MYELIN_PRESETS) {
    assert.ok(Math.abs(p.integrity - (1 - p.lossPct / 100)) < 1e-9,
      `Preset ${p.lossPct}%: integrity ${p.integrity} != ${1 - p.lossPct / 100}`);
  }
});

test('MYELIN: MYELIN_PRESETS labels are descriptive and dash-free', () => {
  for (const p of MYELIN_PRESETS) {
    assert.ok(p.label.length > 0);
    assert.ok(!NO_DASHES.test(p.label), `Label contains dash: ${p.label}`);
  }
});

// ---------- Sweep determinism ----------

test('MYELIN: runMyelinationSweep returns 5 results with required fields', () => {
  const results = runMyelinationSweep();
  assert.strictEqual(results.length, 5);
  for (const r of results) {
    assert.ok('lossPct' in r);
    assert.ok('integrity' in r);
    assert.ok('label' in r);
    assert.ok('conductionVelocity' in r);
    assert.ok('blockOccurred' in r);
    assert.ok('activatedNodes' in r);
    assert.ok('totalNodes' in r);
    assert.ok('safetyFactor' in r);
    assert.ok(typeof r.conductionVelocity === 'number');
    assert.ok(typeof r.blockOccurred === 'boolean');
  }
});

test('MYELIN: runMyelinationSweep is fully deterministic across runs', () => {
  const a = runMyelinationSweep();
  const b = runMyelinationSweep();
  assert.strictEqual(a.length, b.length);
  for (let i = 0; i < a.length; i++) {
    assert.strictEqual(a[i].lossPct, b[i].lossPct);
    assert.strictEqual(a[i].integrity, b[i].integrity);
    assert.strictEqual(a[i].conductionVelocity, b[i].conductionVelocity);
    assert.strictEqual(a[i].blockOccurred, b[i].blockOccurred);
    assert.strictEqual(a[i].activatedNodes, b[i].activatedNodes);
    assert.strictEqual(a[i].safetyFactor, b[i].safetyFactor);
  }
});

test('MYELIN: sweep results match direct simulateAxon calls', () => {
  const sweep = runMyelinationSweep();
  for (let i = 0; i < sweep.length; i++) {
    const direct = simulateAxon({
      ...MYELINATION_LAB_DEFAULTS,
      myelinIntegrity: MYELIN_PRESETS[i].integrity,
    });
    assert.strictEqual(sweep[i].conductionVelocity, direct.conductionVelocity,
      `Preset ${i} CV mismatch`);
    assert.strictEqual(sweep[i].blockOccurred, direct.blockOccurred,
      `Preset ${i} block mismatch`);
    assert.strictEqual(sweep[i].safetyFactor, computeSafetyFactor(direct),
      `Preset ${i} SF mismatch`);
  }
});

// ---------- CV drop and block detection ----------

test('MYELIN: healthy (0% loss) preset conducts across all nodes', () => {
  const results = runMyelinationSweep();
  const healthy = results[0];
  assert.strictEqual(healthy.blockOccurred, false);
  assert.ok(healthy.conductionVelocity > 0, `Healthy CV = ${healthy.conductionVelocity}`);
  assert.strictEqual(healthy.activatedNodes, healthy.totalNodes);
});

test('MYELIN: severe demyelination (90% loss) causes block or drastic CV drop', () => {
  const results = runMyelinationSweep();
  const healthy = results[0];
  const severe = results[4];
  const cvDropped = severe.conductionVelocity < healthy.conductionVelocity * 0.5;
  const blocked = severe.blockOccurred || severe.activatedNodes < severe.totalNodes;
  assert.ok(cvDropped || blocked,
    `90% loss: CV=${severe.conductionVelocity} (healthy=${healthy.conductionVelocity}), ` +
    `activated=${severe.activatedNodes}/${severe.totalNodes}, block=${severe.blockOccurred}`);
});

test('MYELIN: CV is monotonically non-increasing as myelin loss increases', () => {
  const results = runMyelinationSweep();
  for (let i = 1; i < results.length; i++) {
    const prev = results[i - 1];
    const curr = results[i];
    // Skip if either blocked (CV=0 for blocked)
    if (prev.blockOccurred || curr.blockOccurred) continue;
    if (prev.conductionVelocity > 0 && curr.conductionVelocity > 0) {
      assert.ok(curr.conductionVelocity <= prev.conductionVelocity + 0.01,
        `CV increased: ${prev.lossPct}%=${prev.conductionVelocity} -> ${curr.lossPct}%=${curr.conductionVelocity}`);
    }
  }
});

test('MYELIN: safety factor decreases as myelin loss increases', () => {
  const results = runMyelinationSweep();
  for (let i = 1; i < results.length; i++) {
    const prevSF = results[i - 1].safetyFactor;
    const currSF = results[i].safetyFactor;
    if (Number.isFinite(prevSF) && Number.isFinite(currSF)) {
      assert.ok(currSF <= prevSF + 0.01,
        `SF increased: ${results[i - 1].lossPct}%=${prevSF} -> ${results[i].lossPct}%=${currSF}`);
    }
  }
});

// ---------- Block threshold detection ----------

test('MYELIN: findBlockThreshold returns first blocking preset or null', () => {
  const results = runMyelinationSweep();
  const threshold = findBlockThreshold(results);
  if (threshold) {
    assert.ok(threshold.blockOccurred || threshold.conductionVelocity <= 0);
    // All presets before the threshold must conduct
    const thresholdIdx = results.indexOf(threshold);
    for (let i = 0; i < thresholdIdx; i++) {
      assert.ok(!results[i].blockOccurred && results[i].conductionVelocity > 0,
        `Preset ${i} (${results[i].lossPct}%) should conduct before threshold`);
    }
  }
});

test('MYELIN: findBlockThreshold returns null for empty input', () => {
  assert.strictEqual(findBlockThreshold([]), null);
  assert.strictEqual(findBlockThreshold(null), null);
});

test('MYELIN: findLastConducting returns last non-blocking preset', () => {
  const results = runMyelinationSweep();
  const last = findLastConducting(results);
  if (last) {
    assert.ok(!last.blockOccurred && last.conductionVelocity > 0);
  }
});

test('MYELIN: findLastConducting returns null for empty input', () => {
  assert.strictEqual(findLastConducting([]), null);
  assert.strictEqual(findLastConducting(null), null);
});

// ---------- Classification ----------

test('MYELIN: classifyPropagation returns block for blocked results', () => {
  assert.strictEqual(classifyPropagation(null), 'block');
  assert.strictEqual(classifyPropagation({ blockOccurred: true, conductionVelocity: 0 }), 'block');
  assert.strictEqual(classifyPropagation({ blockOccurred: false, conductionVelocity: 0 }), 'block');
});

test('MYELIN: classifyPropagationRelative detects slowed vs saltatory', () => {
  const healthyCV = 50;
  assert.strictEqual(
    classifyPropagationRelative({ blockOccurred: false, conductionVelocity: 50 }, healthyCV),
    'saltatory'
  );
  assert.strictEqual(
    classifyPropagationRelative({ blockOccurred: false, conductionVelocity: 45 }, healthyCV),
    'saltatory'
  );
  assert.strictEqual(
    classifyPropagationRelative({ blockOccurred: false, conductionVelocity: 30 }, healthyCV),
    'slowed'
  );
  assert.strictEqual(
    classifyPropagationRelative({ blockOccurred: true, conductionVelocity: 0 }, healthyCV),
    'block'
  );
});

// ---------- Summary builder ----------

test('MYELIN: buildMyelinationSummary returns structured data', () => {
  const results = runMyelinationSweep();
  const summary = buildMyelinationSummary(results, 0);
  assert.ok(summary);
  assert.ok(summary.experiment.includes('Myelination'));
  assert.ok(summary.model.includes('compartment') || summary.model.includes('IMEX'));
  assert.ok(Array.isArray(summary.configuration));
  assert.ok(Array.isArray(summary.metrics));
  assert.ok(Array.isArray(summary.sweepRows));
  assert.strictEqual(summary.sweepRows.length, 5);
  assert.ok(typeof summary.outcome === 'string');
  assert.ok(summary.outcome.length > 0);
  assert.ok(typeof summary.healthyCV === 'number');
});

test('MYELIN: buildMyelinationSummary returns null for empty input', () => {
  assert.strictEqual(buildMyelinationSummary([]), null);
  assert.strictEqual(buildMyelinationSummary(null), null);
});

test('MYELIN: buildMyelinationSummary sweepRows have correct shape', () => {
  const results = runMyelinationSweep();
  const summary = buildMyelinationSummary(results, 2);
  assert.strictEqual(summary.selectedIndex, 2);
  for (const row of summary.sweepRows) {
    assert.ok('lossPct' in row);
    assert.ok('integrityPct' in row);
    assert.ok('cv' in row);
    assert.ok('activated' in row);
    assert.ok('safetyFactor' in row);
    assert.ok('outcome' in row);
    assert.ok(['saltatory', 'slowed', 'block'].includes(row.outcome));
  }
});

test('MYELIN: summary outcome mentions block threshold when block occurs', () => {
  const results = runMyelinationSweep();
  const threshold = findBlockThreshold(results);
  const summary = buildMyelinationSummary(results, 0);
  if (threshold) {
    assert.ok(summary.outcome.includes('block') || summary.outcome.includes('Block'),
      `Outcome should mention block: ${summary.outcome}`);
    assert.strictEqual(summary.blockThresholdLossPct, threshold.lossPct);
  }
});

test('MYELIN: no summary output contains em or en dashes', () => {
  const results = runMyelinationSweep();
  for (let i = 0; i < results.length; i++) {
    const summary = buildMyelinationSummary(results, i);
    const allText = JSON.stringify(summary);
    assert.ok(!NO_DASHES.test(allText), `Summary ${i} contains dash`);
  }
});

// ---------- Chart model (pure data) ----------

test('MYELIN: buildChartModel produces correct point data', () => {
  const results = runMyelinationSweep();
  const model = buildChartModel(results, 0, 720, 480);
  assert.strictEqual(model.points.length, 5);
  assert.strictEqual(model.selectedIndex, 0);
  assert.ok(model.cvMax > 0);
  assert.ok(model.healthyCV >= 0);
  for (let i = 0; i < model.points.length; i++) {
    const p = model.points[i];
    assert.strictEqual(p.index, i);
    assert.strictEqual(p.isSelected, i === 0);
    assert.ok(p.x >= model.padding.left);
    assert.ok(p.x <= model.width - model.padding.right);
    assert.ok(['saltatory', 'slowed', 'block'].includes(p.outcome));
  }
});

test('MYELIN: buildChartModel marks selected point correctly', () => {
  const results = runMyelinationSweep();
  for (let sel = 0; sel < results.length; sel++) {
    const model = buildChartModel(results, sel, 720, 480);
    for (let i = 0; i < model.points.length; i++) {
      assert.strictEqual(model.points[i].isSelected, i === sel);
    }
  }
});

test('MYELIN: buildChartModel detects block threshold x position', () => {
  const results = runMyelinationSweep();
  const model = buildChartModel(results, 0, 720, 480);
  const threshold = findBlockThreshold(results);
  if (threshold) {
    assert.ok(model.blockThresholdX !== null, 'Expected block threshold X');
    // The threshold X should align with the first blocking point
    const blockingPoint = model.points.find((p) => p.outcome === 'block');
    if (blockingPoint) {
      assert.strictEqual(model.blockThresholdX, blockingPoint.x);
    }
  }
});

test('MYELIN: buildChartModel is deterministic', () => {
  const results = runMyelinationSweep();
  const a = buildChartModel(results, 2, 720, 480);
  const b = buildChartModel(results, 2, 720, 480);
  assert.deepStrictEqual(a.points, b.points);
  assert.strictEqual(a.cvMax, b.cvMax);
  assert.strictEqual(a.blockThresholdX, b.blockThresholdX);
});

test('MYELIN: buildChartModel has scrubber layout fields for 44px hit target', () => {
  const results = runMyelinationSweep();
  const model = buildChartModel(results, 0, 720, 480);
  assert.ok(typeof model.scrubberY === 'number', 'Missing scrubberY');
  assert.ok(typeof model.scrubberHitHeight === 'number', 'Missing scrubberHitHeight');
  assert.ok(typeof model.plotBottom === 'number', 'Missing plotBottom');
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

// ---------- Safe-DOM SVG source verification ----------

test('MYELIN: myelination-svg.js uses createElementNS, never innerHTML with dynamic data', () => {
  const src = readFileSync(join(ROOT, 'src', 'myelination-svg.js'), 'utf8');
  // Must use createElementNS for SVG elements
  assert.ok(src.includes('createElementNS'), 'Must use createElementNS');
  assert.ok(src.includes('document.createElement('), 'Must use document.createElement for HTML');
  // Must use textContent for dynamic text
  assert.ok(src.includes('textContent'), 'Must use textContent');
  // Must NOT assign innerHTML (the=. pattern indicates actual usage, not comment mentions)
  assert.ok(!/\.innerHTML\s*=/.test(src), 'myelination-svg.js must not assign innerHTML');
  // Must NOT use insertAdjacentHTML
  assert.ok(!src.includes('insertAdjacentHTML'), 'Must not use insertAdjacentHTML');
  // Must NOT use document.write
  assert.ok(!src.includes('document.write'), 'Must not use document.write');
  // Must NOT use outerHTML assignment
  assert.ok(!/\.outerHTML\s*=/.test(src), 'Must not assign outerHTML');
});

test('MYELIN: myelination-svg.js has no em/en dashes', () => {
  const src = readFileSync(join(ROOT, 'src', 'myelination-svg.js'), 'utf8');
  assert.ok(!NO_DASHES.test(src), 'myelination-svg.js must not contain em/en dashes');
});

test('MYELIN: myelination.js has no em/en dashes', () => {
  const src = readFileSync(join(ROOT, 'src', 'myelination.js'), 'utf8');
  assert.ok(!NO_DASHES.test(src), 'myelination.js must not contain em/en dashes');
});

// ---------- SVG builder exports ----------

test('MYELIN: myelination-svg.js exports required functions', async () => {
  const mod = await import('../src/myelination-svg.js');
  assert.ok(typeof mod.buildChartModel === 'function');
  assert.ok(typeof mod.buildMyelinationChartSVG === 'function');
  assert.ok(typeof mod.buildPresetButtons === 'function');
  assert.ok(typeof mod.buildStatusReadout === 'function');
});

// ---------- HTML structure ----------

test('MYELIN: index.html has myelination lab containers', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('id="myelination-presets-container"'), 'Missing presets container');
  assert.ok(html.includes('id="myelination-chart-container"'), 'Missing chart container');
  assert.ok(html.includes('id="myelination-status-container"'), 'Missing status container');
  assert.ok(html.includes('myelination-lab-card'), 'Missing lab card class');
  assert.ok(html.includes('Educational simulation only. Not for clinical or diagnostic use.'),
    'Missing educational disclaimer');
});

test('MYELIN: index.html has print sheet myelination section', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('id="print-sheet-myelin"'), 'Missing print myelin section');
  assert.ok(html.includes('id="print-sheet-myelin-table"'), 'Missing print myelin table');
  assert.ok(html.includes('id="print-sheet-myelin-note"'), 'Missing print myelin note');
});

test('MYELIN: index.html has no em/en dashes', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.ok(!NO_DASHES.test(html), 'index.html must not contain em/en dashes');
});

// ---------- CSS verification ----------

test('MYELIN: styles.css has preset button >= 44px touch targets', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  const btnMatch = css.match(/\.myelination-preset-btn\s*\{([^}]+)\}/);
  assert.ok(btnMatch, 'Missing .myelination-preset-btn rule');
  const block = btnMatch[1];
  const minH = block.match(/min-height:\s*(\d+)px/);
  const minW = block.match(/min-width:\s*(\d+)px/);
  assert.ok(minH && parseInt(minH[1], 10) >= 44, 'Preset btn min-height must be >= 44px');
  assert.ok(minW && parseInt(minW[1], 10) >= 44, 'Preset btn min-width must be >= 44px');
});

test('MYELIN: styles.css has scrubber 44px hit area', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  assert.ok(css.includes('.myelination-scrubber-hitarea'), 'Missing scrubber hit area class');
  assert.ok(css.includes('.myelination-scrubber-thumb'), 'Missing scrubber thumb class');
  assert.ok(css.includes('.myelination-scrubber:focus-visible'), 'Missing focus-visible style');
});

test('MYELIN: styles.css has print styles for myelination table', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  assert.ok(css.includes('.print-sheet-myelin-table'), 'Missing print myelin table styles');
  assert.ok(css.includes('.myelin-block-row'), 'Missing block row print style');
});

test('MYELIN: styles.css has no em/en dashes', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  assert.ok(!NO_DASHES.test(css), 'styles.css must not contain em/en dashes');
});

// ---------- App.js wiring ----------

test('MYELIN: app.js imports myelination modules', () => {
  const src = readFileSync(join(ROOT, 'app.js'), 'utf8');
  assert.ok(src.includes("from './src/myelination.js'"), 'Missing myelination.js import');
  assert.ok(src.includes("from './src/myelination-svg.js'"), 'Missing myelination-svg.js import');
});

test('MYELIN: app.js wires beforeprint event for native Cmd+P', () => {
  const src = readFileSync(join(ROOT, 'app.js'), 'utf8');
  assert.ok(src.includes("addEventListener('beforeprint'"), 'Missing beforeprint listener');
  assert.ok(src.includes('updatePrintSheet'), 'Missing updatePrintSheet reference');
});

test('MYELIN: app.js has myelination lab functions', () => {
  const src = readFileSync(join(ROOT, 'app.js'), 'utf8');
  assert.ok(src.includes('runMyelinationLab'), 'Missing runMyelinationLab');
  assert.ok(src.includes('renderMyelinationLab'), 'Missing renderMyelinationLab');
  assert.ok(src.includes('selectMyelinationPreset'), 'Missing selectMyelinationPreset');
  assert.ok(src.includes('initMyelinationLab'), 'Missing initMyelinationLab');
});

test('MYELIN: app.js has no em/en dashes', () => {
  const src = readFileSync(join(ROOT, 'app.js'), 'utf8');
  assert.ok(!NO_DASHES.test(src), 'app.js must not contain em/en dashes');
});

// ---------- Print sheet integration ----------

test('MYELIN: buildPrintSummary includes myelination data for axon tab', () => {
  const axonResult = simulateAxon({ numNodes: 11, myelinIntegrity: 1.0 });
  const myelinationSweep = runMyelinationSweep();
  const summary = buildPrintSummary('axon', {
    axonResult,
    myelinationSweep,
    myelinationSelectedIndex: 0,
  });
  assert.ok(summary);
  assert.ok(summary.myelination, 'Expected myelination data in summary');
  assert.ok(summary.myelination.sweepRows.length === 5);
  assert.ok(summary.generatedBy.includes('v9.2'), 'Expected v9.2 in generatedBy');
});

test('MYELIN: buildPrintSummary myelination is null for non-axon tabs', () => {
  const hhResult = { t: new Float64Array([0]), V: new Float64Array([-65]), params: { pulseStart: 5, Iext: 10, pulseDuration: 10, temperature: 6.3, tempFactor: 1, ttxBlock: 0, teaBlock: 0, duration: 50 } };
  const summary = buildPrintSummary('hh', { hhResult });
  if (summary) {
    assert.strictEqual(summary.myelination, null);
  }
});

test('MYELIN: printsheet.js generatedBy says v9.2', () => {
  const src = readFileSync(join(ROOT, 'src', 'printsheet.js'), 'utf8');
  assert.ok(src.includes('SynapseTrace v9.2'), 'printsheet.js must reference v9.2');
  assert.ok(!src.includes('SynapseTrace v10'), 'printsheet.js must not reference v10');
});

// ---------- Service worker v14 parity ----------

test('MYELIN: sw.js cache name is synapsetrace-v14', () => {
  const src = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  assert.ok(src.includes("const CACHE_NAME = 'synapsetrace-v14'"), 'SW must use v14 cache');
  assert.ok(!src.includes("synapsetrace-v9'"), 'SW must not reference v9 cache name');
});

test('MYELIN: sw.js precaches myelination modules', () => {
  const src = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  assert.ok(src.includes("'./src/myelination.js'"), 'SW must precache myelination.js');
  assert.ok(src.includes("'./src/myelination-svg.js'"), 'SW must precache myelination-svg.js');
  assert.ok(src.includes("'./src/stdp-window.js'"), 'SW must precache stdp-window.js');
});

test('MYELIN: sw.js has no em/en dashes', () => {
  const src = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  assert.ok(!NO_DASHES.test(src), 'sw.js must not contain em/en dashes');
});

// ---------- Check script v14 contract ----------

test('MYELIN: scripts/check.js verifies v14 contract', () => {
  const src = readFileSync(join(ROOT, 'scripts', 'check.js'), 'utf8');
  assert.ok(src.includes('synapsetrace-v14'), 'check.js must verify v14');
  assert.ok(!src.includes("CACHE_NAME = 'synapsetrace-v9'"), 'check.js must not check for v9');
});

// ---------- Core biophysics files untouched ----------

test('MYELIN: core engine files do not import myelination module (no circular deps)', () => {
  // These files should NOT import from myelination.js or myelination-svg.js
  const hhSrc = readFileSync(join(ROOT, 'src', 'hh.js'), 'utf8');
  const axonSrc = readFileSync(join(ROOT, 'src', 'axon.js'), 'utf8');
  const stdpSrc = readFileSync(join(ROOT, 'src', 'stdp.js'), 'utf8');
  const exportSrc = readFileSync(join(ROOT, 'src', 'export.js'), 'utf8');
  const takeawaySrc = readFileSync(join(ROOT, 'src', 'takeaway.js'), 'utf8');

  assert.ok(!hhSrc.includes("from './myelination"), 'hh.js must not import myelination');
  assert.ok(!axonSrc.includes("from './myelination"), 'axon.js must not import myelination');
  assert.ok(!stdpSrc.includes("from './myelination"), 'stdp.js must not import myelination');
  assert.ok(!exportSrc.includes("from './myelination"), 'export.js must not import myelination');
  assert.ok(!takeawaySrc.includes("from './myelination"), 'takeaway.js must not import myelination');
});

// ---------- role="slider" accessibility in SVG builder source ----------

test('MYELIN: myelination-svg.js implements role="slider" with keyboard support', () => {
  const src = readFileSync(join(ROOT, 'src', 'myelination-svg.js'), 'utf8');
  assert.ok(src.includes("role: 'slider'"), 'Missing role=slider');
  assert.ok(src.includes('ArrowLeft'), 'Missing ArrowLeft keyboard handler');
  assert.ok(src.includes('ArrowRight'), 'Missing ArrowRight keyboard handler');
  assert.ok(src.includes('aria-valuemin'), 'Missing aria-valuemin');
  assert.ok(src.includes('aria-valuemax'), 'Missing aria-valuemax');
  assert.ok(src.includes('aria-valuenow'), 'Missing aria-valuenow');
  assert.ok(src.includes('tabindex'), 'Missing tabindex for focusability');
});

// ---------- Preset buttons have aria-pressed ----------

test('MYELIN: myelination-svg.js preset buttons use aria-pressed', () => {
  const src = readFileSync(join(ROOT, 'src', 'myelination-svg.js'), 'utf8');
  assert.ok(src.includes('aria-pressed'), 'Missing aria-pressed on preset buttons');
  assert.ok(src.includes("role: 'group'") || src.includes("setAttribute('role', 'group')"),
    'Missing role=group on presets container');
});

// ---------- Status readout has aria-live ----------

test('MYELIN: myelination-svg.js status readout uses aria-live', () => {
  const src = readFileSync(join(ROOT, 'src', 'myelination-svg.js'), 'utf8');
  assert.ok(src.includes('aria-live'), 'Missing aria-live on status readout');
  assert.ok(src.includes("role: 'status'") || src.includes("setAttribute('role', 'status')"),
    'Missing role=status on status readout');
});
