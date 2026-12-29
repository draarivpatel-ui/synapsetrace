import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { simulateAxon } from '../src/axon.js';
import { CASES_AXON_PROTOCOL } from '../src/cases.js';
import { compareCable, probeCurrents, voltageColor } from '../src/rescue.js';

const cable = simulateAxon(CASES_AXON_PROTOCOL);
const baseline = compareCable(cable, 'baseline');
const rescue = compareCable(cable, '4ap');
const heat = compareCable(cable, 'heat');
const firing = result => result.nodes.flatMap((n, i) => n.fired ? [i] : []);
function near(actual, expected, tolerance = 1e-10) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < tolerance,
    `${actual} should be within ${tolerance} of ${expected}`);
}

test('Wave preserves the original Case 4 run, including distal activation', () => {
  assert.equal(baseline.run, cable);
  assert.deepEqual(firing(baseline), [0, 5, 6, 7, 8, 9, 10]);
  near(baseline.sf, 0.8192694873420059);
  assert.equal(baseline.nodes[4].width, null);
  near(baseline.nodes[4].peak, -3.241731845666779);
  assert.equal(baseline.delta, 0);
});

test('40% reduction in nodal gK recovers node 4 without resolving the block', () => {
  assert.deepEqual(rescue.run.params, { ...cable.params, gKNode: 48 });
  assert.deepEqual(firing(rescue), [0, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(rescue.gained, [4]);
  assert.deepEqual(rescue.lost, []);
  near(rescue.sf, 0.8604289147742465);
  near(rescue.delta, 0.04115942743224066);
  assert.ok(rescue.sf > baseline.sf && rescue.sf < 1 && rescue.run.blockOccurred);
  near(rescue.nodes[4].peak, 1.3050570334424763);
  near(rescue.nodes[4].width, 0.04318218347415148);
});

test('4-AP prolongs the first spike at the stimulus and distal end', () => {
  near(baseline.nodes[0].width, 0.02856094352102234);
  near(rescue.nodes[0].width, 0.05227899356551324);
  near(baseline.nodes[10].width, 0.08374199534284488);
  near(rescue.nodes[10].width, 0.10329140557668404);
  for (const i of [0, 10]) assert.ok(rescue.nodes[i].width > baseline.nodes[i].width);
});

test('Warming by 2 C reduces SF and removes exactly two crossings', () => {
  assert.deepEqual(heat.run.params, { ...cable.params, temperature: 39 });
  assert.deepEqual(firing(heat), [6, 7, 8, 9, 10]);
  assert.deepEqual(heat.lost, [0, 5]);
  assert.deepEqual(heat.gained, []);
  near(heat.sf, 0.7381887539129479);
  near(heat.delta, -0.08108073342905797);
  near(heat.nodes[10].width, 0.06702921731592171);
  assert.ok(heat.sf < baseline.sf && heat.nodes[10].width < baseline.nodes[10].width);
});

test('Removing temperature dependence (Q10 = 1) removes the heat effect', () => {
  const control = simulateAxon({ ...CASES_AXON_PROTOCOL, Q10: 1 });
  const warm = compareCable(control, 'heat');
  assert.deepEqual(warm.run.nodeVoltages, control.nodeVoltages);
  assert.equal(warm.delta, 0);
});

test('Each comparison is repeatable, uses the current geometry and leaves baseline intact', () => {
  const custom = simulateAxon({ numNodes: 5, temperature: 35, gKNode: 60, internodeLength: 250 });
  assert.equal(compareCable(custom, '4ap').run.params.gKNode, 36);
  assert.equal(compareCable(custom, 'heat').run.params.temperature, 37);
  assert.equal(compareCable(custom, 'heat').nodes.length, 5);
  assert.deepEqual(compareCable(cable, '4ap'), rescue);
  assert.deepEqual(compareCable(cable, 'heat'), heat);
  assert.deepEqual(cable, simulateAxon(CASES_AXON_PROTOCOL));
});

test('Probe reads signed current densities at the same 1.250 ms sample', () => {
  for (const [result, na, k] of [
    [baseline, -2450.232881499757, 2737.447221587122],
    [rescue, -2154.499458654921, 1863.4446711047551],
    [heat, -1291.1206069632763, 2568.7033170220534],
  ]) {
    const j = result.run.t.indexOf(1.25);
    const probe = probeCurrents(result.run, 4);
    near(probe.sodium[j], na, 1e-6);
    near(probe.potassium[j], k, 1e-6);
  }
});

test('Integrated probe currents recover solver regenerative charge at every firing node', () => {
  for (const result of [baseline, rescue, heat]) {
    const { run } = result;
    for (const i of firing(result)) {
      const { sodium, potassium } = probeCurrents(run, i);
      const c = run.compartments[2 * i];
      const v = run.nodeVoltages[i];
      const inward = v.map((mv, j) => Math.max(0, -sodium[j] - potassium[j] - c.gLeak * (mv - c.EL)));
      let sum = 0;
      for (let j = 1; j < v.length; j++) {
        const a = v[j - 1], b = v[j];
        if (a <= 0 && b <= 0) continue;
        const start = a > 0 ? 0 : a / (a - b);
        const end = b > 0 ? 1 : a / (a - b);
        const midpoint = inward[j - 1] + (inward[j] - inward[j - 1]) * (start + end) / 2;
        sum += midpoint * (end - start);
      }
      const area = Math.PI * run.params.axonDiameter * c.length * 1e-8;
      assert.ok(run.nodeRegenCharge[i] > 0);
      near(sum * area * run.params.dt, run.nodeRegenCharge[i], 1e-14);
    }
  }
});

test('Rest, threshold and peak colors are distinct and bounded', () => {
  assert.equal(voltageColor(-65), 'rgb(39,128,201)');
  assert.equal(voltageColor(0), 'rgb(241,157,20)');
  assert.equal(voltageColor(35), 'rgb(203,24,68)');
  assert.equal(voltageColor(-90), voltageColor(-65));
});

test('Offline cache includes both wave modules', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const path of ['rescue.js', 'rescue-view.js']) assert.ok(sw.includes(`'./src/${path}'`));
});
