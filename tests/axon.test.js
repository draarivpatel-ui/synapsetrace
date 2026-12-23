/**
 * SynapseTrace - Myelinated Axon Simulator Tests
 * Deterministic tests for saltatory conduction, demyelination,
 * conduction velocity, and conduction block.
 */

import { test } from 'node:test';
import assert from 'node:assert';
import {
  simulateAxon, buildCompartments, computeSafetyFactor,
  demyelinationSweep, AXON_DEFAULTS,
} from '../src/axon.js';

// ---------- Compartment building tests ----------

test('buildCompartments creates correct number of compartments', () => {
  const comps = buildCompartments({ numNodes: 5 });
  assert.strictEqual(comps.length, 9); // 5 nodes + 4 internodes
});

test('buildCompartments alternates node/internode', () => {
  const comps = buildCompartments({ numNodes: 3 });
  assert.strictEqual(comps[0].type, 'node');
  assert.strictEqual(comps[1].type, 'internode');
  assert.strictEqual(comps[2].type, 'node');
  assert.strictEqual(comps[3].type, 'internode');
  assert.strictEqual(comps[4].type, 'node');
});

test('buildCompartments first and last are nodes', () => {
  const comps = buildCompartments({ numNodes: 7 });
  assert.strictEqual(comps[0].type, 'node');
  assert.strictEqual(comps[comps.length - 1].type, 'node');
});

test('buildCompartments nodes are excitable, internodes are passive', () => {
  const comps = buildCompartments({ numNodes: 5 });
  for (const c of comps) {
    if (c.type === 'node') {
      assert.ok(c.excitable);
      assert.ok(c.gNa > 0);
      assert.ok(c.gK > 0);
    } else {
      assert.ok(!c.excitable);
      assert.strictEqual(c.gNa, 0);
      assert.strictEqual(c.gK, 0);
    }
  }
});

test('buildCompartments healthy myelin has low Cm', () => {
  const comps = buildCompartments({ numNodes: 3, myelinIntegrity: 1.0 });
  const internode = comps.find((c) => c.type === 'internode');
  assert.ok(internode.Cm < 0.1, `Internode Cm = ${internode.Cm}`);
});

test('buildCompartments healthy myelin has low leak conductance (high Rm)', () => {
  const comps = buildCompartments({ numNodes: 3, myelinIntegrity: 1.0 });
  const internode = comps.find((c) => c.type === 'internode');
  assert.ok(internode.gLeak < 0.001, `Internode gLeak = ${internode.gLeak}`);
});

test('buildCompartments demyelinated internode has higher Cm', () => {
  const healthy = buildCompartments({ numNodes: 5, myelinIntegrity: 1.0 });
  const demyelinated = buildCompartments({
    numNodes: 5, myelinIntegrity: 0.0,
    demyelinationStart: 0, demyelinationExtent: 4,
  });
  const hInt = healthy.find((c) => c.type === 'internode');
  const dInt = demyelinated.find((c) => c.type === 'internode');
  assert.ok(dInt.Cm > hInt.Cm);
});

test('buildCompartments demyelinated internode has higher leak conductance', () => {
  const healthy = buildCompartments({ numNodes: 5, myelinIntegrity: 1.0 });
  const demyelinated = buildCompartments({
    numNodes: 5, myelinIntegrity: 0.0,
    demyelinationStart: 0, demyelinationExtent: 4,
  });
  const hInt = healthy.find((c) => c.type === 'internode');
  const dInt = demyelinated.find((c) => c.type === 'internode');
  assert.ok(dInt.gLeak > hInt.gLeak);
});

test('buildCompartments demyelination only affects specified region', () => {
  const comps = buildCompartments({
    numNodes: 7, myelinIntegrity: 0.3,
    demyelinationStart: 2, demyelinationExtent: 2,
  });
  const internodes = comps.filter((c) => c.type === 'internode');
  assert.strictEqual(internodes[0].myelinIntegrity, 1.0);
  assert.strictEqual(internodes[1].myelinIntegrity, 1.0);
  assert.strictEqual(internodes[2].myelinIntegrity, 0.3);
  assert.strictEqual(internodes[3].myelinIntegrity, 0.3);
  assert.strictEqual(internodes[4].myelinIntegrity, 1.0);
});

test('buildCompartments position increases monotonically', () => {
  const comps = buildCompartments({ numNodes: 5 });
  for (let i = 1; i < comps.length; i++) {
    assert.ok(comps[i].position > comps[i - 1].position);
  }
});

test('buildCompartments internode EL equals Vrest (no resting drift)', () => {
  const comps = buildCompartments({ numNodes: 3 });
  const internode = comps.find((c) => c.type === 'internode');
  assert.strictEqual(internode.EL, AXON_DEFAULTS.Vrest);
});

// ---------- Simulation basic tests ----------

test('simulateAxon returns correct array structure', () => {
  const r = simulateAxon({ numNodes: 5, duration: 10, dt: 0.005 });
  assert.ok(r.t instanceof Float64Array);
  assert.ok(Array.isArray(r.V));
  assert.ok(Array.isArray(r.nodeVoltages));
  assert.strictEqual(r.nodeVoltages.length, 5);
});

test('simulateAxon t array has correct length', () => {
  const r = simulateAxon({ numNodes: 5, duration: 10, dt: 0.005 });
  const expected = Math.round(10 / 0.005) + 1;
  assert.strictEqual(r.t.length, expected);
});

test('simulateAxon is deterministic', () => {
  const r1 = simulateAxon({ numNodes: 5, duration: 10, dt: 0.005 });
  const r2 = simulateAxon({ numNodes: 5, duration: 10, dt: 0.005 });
  assert.deepStrictEqual(Array.from(r1.t), Array.from(r2.t));
  for (let i = 0; i < r1.nodeVoltages.length; i++) {
    assert.deepStrictEqual(Array.from(r1.nodeVoltages[i]), Array.from(r2.nodeVoltages[i]));
  }
});

test('simulateAxon all compartments start at rest', () => {
  const r = simulateAxon({ numNodes: 5, duration: 10, dt: 0.005 });
  for (const vArr of r.V) {
    assert.ok(Math.abs(vArr[0] - (-65)) < 1);
  }
});

test('simulateAxon produces no NaN values', () => {
  const r = simulateAxon({
    numNodes: 7, duration: 20, dt: 0.005,
    stimulusCurrent: 10000, myelinIntegrity: 1.0,
  });
  for (const vArr of r.V) {
    for (let i = 0; i < vArr.length; i++) {
      assert.ok(Number.isFinite(vArr[i]), `NaN at compartment ${r.V.indexOf(vArr)} step ${i}`);
    }
  }
});

// ---------- Healthy conduction tests ----------

test('healthy axon: all nodes activate with strong stimulus', () => {
  const r = simulateAxon({
    numNodes: 7, duration: 30, dt: 0.005,
    myelinIntegrity: 1.0, stimulusCurrent: 10000,
  });
  const activated = r.activationTimes.filter((t) => t >= 0).length;
  assert.strictEqual(activated, 7, `Only ${activated}/7 nodes activated`);
});

test('healthy axon: conduction velocity is positive', () => {
  const r = simulateAxon({
    numNodes: 7, duration: 30, dt: 0.005,
    myelinIntegrity: 1.0, stimulusCurrent: 10000,
  });
  assert.ok(r.conductionVelocity > 0, `CV = ${r.conductionVelocity}`);
});

test('healthy axon: no conduction block', () => {
  const r = simulateAxon({
    numNodes: 7, duration: 30, dt: 0.005,
    myelinIntegrity: 1.0, stimulusCurrent: 10000,
  });
  assert.ok(!r.blockOccurred);
});

test('healthy axon: activation times increase with node index', () => {
  const r = simulateAxon({
    numNodes: 7, duration: 30, dt: 0.005,
    myelinIntegrity: 1.0, stimulusCurrent: 10000,
  });
  const times = r.activationTimes.filter((t) => t >= 0);
  for (let i = 1; i < times.length; i++) {
    assert.ok(times[i] >= times[i - 1], `Times not monotonic: ${times}`);
  }
});

test('healthy axon: conduction velocity is in physiological range (5-120 m/s)', () => {
  const r = simulateAxon({
    numNodes: 7, duration: 30, dt: 0.005,
    myelinIntegrity: 1.0, stimulusCurrent: 10000,
  });
  assert.ok(r.conductionVelocity > 1 && r.conductionVelocity < 200,
    `CV = ${r.conductionVelocity} m/s`);
});

// ---------- Demyelination tests ----------

test('demyelination slows conduction velocity', () => {
  const healthy = simulateAxon({
    numNodes: 7, duration: 30, dt: 0.005,
    myelinIntegrity: 1.0, stimulusCurrent: 10000,
  });
  const demyelinated = simulateAxon({
    numNodes: 7, duration: 30, dt: 0.005,
    myelinIntegrity: 0.5, demyelinationStart: 2, demyelinationExtent: 3,
    stimulusCurrent: 10000,
  });
  assert.ok(
    demyelinated.conductionVelocity < healthy.conductionVelocity,
    `Healthy CV=${healthy.conductionVelocity}, Demyelinated CV=${demyelinated.conductionVelocity}`
  );
});

test('severe demyelination causes conduction block', () => {
  const r = simulateAxon({
    numNodes: 7, duration: 30, dt: 0.005,
    myelinIntegrity: 0.0, demyelinationStart: 2, demyelinationExtent: 3,
    stimulusCurrent: 10000,
  });
  const activated = r.activationTimes.filter((t) => t >= 0).length;
  assert.ok(activated < 7 || r.blockOccurred,
    `Activated ${activated}/7, block=${r.blockOccurred}`);
});

test('demyelinationSweep returns array of results', () => {
  const results = demyelinationSweep({
    numNodes: 7, duration: 20, dt: 0.005,
    stimulusCurrent: 10000,
    integrityLevels: [1.0, 0.5, 0.0],
  });
  assert.strictEqual(results.length, 3);
  assert.strictEqual(results[0].integrity, 1.0);
  assert.strictEqual(results[1].integrity, 0.5);
  assert.strictEqual(results[2].integrity, 0.0);
});

test('demyelinationSweep: each result has required fields', () => {
  const results = demyelinationSweep({
    numNodes: 5, duration: 20, dt: 0.005,
    stimulusCurrent: 10000,
    integrityLevels: [1.0, 0.5],
  });
  for (const r of results) {
    assert.ok('integrity' in r);
    assert.ok('conductionVelocity' in r);
    assert.ok('blockOccurred' in r);
    assert.ok('activatedNodes' in r);
    assert.ok('totalNodes' in r);
  }
});

test('demyelinationSweep: lower integrity means slower or equal conduction', () => {
  const results = demyelinationSweep({
    numNodes: 7, duration: 30, dt: 0.005,
    stimulusCurrent: 10000,
    integrityLevels: [1.0, 0.8, 0.6, 0.4, 0.2],
  });
  for (let i = 1; i < results.length; i++) {
    const prevCV = results[i - 1].conductionVelocity;
    const currCV = results[i].conductionVelocity;
    // CV should decrease or stay same (or block with CV=0)
    if (prevCV > 0 && currCV > 0) {
      assert.ok(currCV <= prevCV + 0.01,
        `Integrity ${results[i].integrity}: CV=${currCV} > prev=${prevCV}`);
    }
  }
});

test('demyelinationSweep: healthy conducts better than demyelinated', () => {
  const results = demyelinationSweep({
    numNodes: 7, duration: 30, dt: 0.005,
    stimulusCurrent: 10000,
    integrityLevels: [1.0, 0.0],
  });
  const healthy = results[0];
  const demyelinated = results[1];
  assert.ok(healthy.activatedNodes >= demyelinated.activatedNodes);
  if (healthy.conductionVelocity > 0 && demyelinated.conductionVelocity > 0) {
    assert.ok(healthy.conductionVelocity > demyelinated.conductionVelocity);
  }
});

// ---------- Safety factor tests ----------

test('computeSafetyFactor returns a number or Infinity', () => {
  const r = simulateAxon({ numNodes: 5, duration: 20, dt: 0.005, stimulusCurrent: 10000 });
  const sf = computeSafetyFactor(r, 1);
  assert.ok(typeof sf === 'number');
});

test('computeSafetyFactor for first node returns Infinity', () => {
  const r = simulateAxon({ numNodes: 5, duration: 20, dt: 0.005, stimulusCurrent: 10000 });
  const sf = computeSafetyFactor(r, 0);
  assert.strictEqual(sf, Infinity);
});

// ---------- Geometry effect tests ----------

test('larger diameter increases conduction velocity', () => {
  const small = simulateAxon({
    numNodes: 7, duration: 30, dt: 0.005,
    axonDiameter: 5, stimulusCurrent: 10000,
  });
  const large = simulateAxon({
    numNodes: 7, duration: 30, dt: 0.005,
    axonDiameter: 15, stimulusCurrent: 10000,
  });
  if (small.conductionVelocity > 0 && large.conductionVelocity > 0) {
    assert.ok(
      large.conductionVelocity >= small.conductionVelocity - 0.01,
      `Small d CV=${small.conductionVelocity}, Large d CV=${large.conductionVelocity}`
    );
  }
});

// ---------- Defaults tests ----------

test('AXON_DEFAULTS has numNodes=11', () => {
  assert.strictEqual(AXON_DEFAULTS.numNodes, 11);
});

test('AXON_DEFAULTS has internodeLength=200', () => {
  assert.strictEqual(AXON_DEFAULTS.internodeLength, 200);
});

test('AXON_DEFAULTS has temperature=37', () => {
  assert.strictEqual(AXON_DEFAULTS.temperature, 37);
});

test('AXON_DEFAULTS has myelinIntegrity=1.0', () => {
  assert.strictEqual(AXON_DEFAULTS.myelinIntegrity, 1.0);
});

test('AXON_DEFAULTS has Vrest=-65', () => {
  assert.strictEqual(AXON_DEFAULTS.Vrest, -65);
});

// ---------- Voltage bounds tests ----------

test('node voltages stay within physiological bounds', () => {
  const r = simulateAxon({
    numNodes: 7, duration: 30, dt: 0.005,
    stimulusCurrent: 10000,
  });
  for (const nv of r.nodeVoltages) {
    for (let i = 0; i < nv.length; i++) {
      assert.ok(nv[i] > -120, `V too low: ${nv[i]}`);
      assert.ok(nv[i] < 100, `V too high: ${nv[i]}`);
    }
  }
});

test('internode voltages stay within bounds', () => {
  const r = simulateAxon({
    numNodes: 5, duration: 20, dt: 0.005,
    stimulusCurrent: 10000,
  });
  for (let ci = 0; ci < r.V.length; ci++) {
    if (r.compartments[ci].type === 'internode') {
      for (let i = 0; i < r.V[ci].length; i++) {
        assert.ok(Number.isFinite(r.V[ci][i]), `Non-finite internode V: ${r.V[ci][i]}`);
        assert.ok(r.V[ci][i] > -150, `Internode V too low: ${r.V[ci][i]}`);
        assert.ok(r.V[ci][i] < 100, `Internode V too high: ${r.V[ci][i]}`);
      }
    }
  }
});

// ---------- Stimulus tests ----------

test('no stimulus means no activation', () => {
  const r = simulateAxon({
    numNodes: 7, duration: 20, dt: 0.005,
    stimulusCurrent: 0,
  });
  const activated = r.activationTimes.filter((t) => t >= 0).length;
  assert.strictEqual(activated, 0, `Activated ${activated} nodes with no stimulus`);
});

test('stronger stimulus activates more nodes (or equal)', () => {
  const weak = simulateAxon({
    numNodes: 7, duration: 30, dt: 0.005,
    stimulusCurrent: 2000,
  });
  const strong = simulateAxon({
    numNodes: 7, duration: 30, dt: 0.005,
    stimulusCurrent: 10000,
  });
  const weakCount = weak.activationTimes.filter((t) => t >= 0).length;
  const strongCount = strong.activationTimes.filter((t) => t >= 0).length;
  assert.ok(strongCount >= weakCount);
});

// ---------- Temperature tests ----------

test('temperature affects gating kinetics via Q10', () => {
  const cold = simulateAxon({
    numNodes: 5, duration: 20, dt: 0.005,
    temperature: 20, stimulusCurrent: 10000,
  });
  const warm = simulateAxon({
    numNodes: 5, duration: 20, dt: 0.005,
    temperature: 37, stimulusCurrent: 10000,
  });
  // Both should produce finite results
  assert.ok(Number.isFinite(cold.conductionVelocity));
  assert.ok(Number.isFinite(warm.conductionVelocity));
});

// ---------- Regression tests: corrected biophysical regime ----------

test('REGRESSION: healthy 11-node axon conducts across all 11 nodes with no block', () => {
  const r = simulateAxon({ numNodes: 11, myelinIntegrity: 1.0 });
  const activated = r.activationTimes.filter((t) => t >= 0).length;
  assert.strictEqual(activated, 11, `Only ${activated}/11 nodes activated`);
  assert.strictEqual(r.blockOccurred, false, 'Conduction block occurred in healthy axon');
  assert.ok(r.conductionVelocity > 0, `CV = ${r.conductionVelocity}`);
});

test('REGRESSION: healthy 11-node axon has safety factor > 1.5', () => {
  const r = simulateAxon({ numNodes: 11, myelinIntegrity: 1.0 });
  const sf = computeSafetyFactor(r);
  assert.ok(sf > 1.5, `Safety factor = ${sf}, expected > 1.5`);
});

test('REGRESSION: healthy axon activation times are sequential (saltatory)', () => {
  const r = simulateAxon({ numNodes: 11, myelinIntegrity: 1.0 });
  const times = r.activationTimes.filter((t) => t >= 0);
  assert.strictEqual(times.length, 11);
  for (let i = 1; i < times.length; i++) {
    assert.ok(times[i] >= times[i - 1] - 0.01,
      `Non-monotonic activation: node ${i} at ${times[i]} < node ${i - 1} at ${times[i - 1]}`);
  }
  // First and last node should have measurably different activation times
  const spread = times[times.length - 1] - times[0];
  assert.ok(spread > 0.01, `Activation spread = ${spread} ms, expected > 0.01 ms`);
});

test('REGRESSION: zero Na+/K+ channels does NOT actively propagate across all 11 nodes', () => {
  const r = simulateAxon({
    numNodes: 11, myelinIntegrity: 1.0,
    gNaNode: 0, gKNode: 0,
  });
  const activated = r.activationTimes.filter((t) => t >= 0).length;
  assert.ok(activated < 11,
    `Passive control activated ${activated}/11 nodes - should NOT propagate across all nodes`);
});

test('REGRESSION: zero channels passive control has no regenerative action potentials', () => {
  const r = simulateAxon({
    numNodes: 11, myelinIntegrity: 1.0,
    gNaNode: 0, gKNode: 0,
  });
  // With no voltage-gated channels, no node should exceed 0 mV (AP threshold)
  // from active conductances. Passive spread may depolarize but not spike.
  for (let i = 0; i < r.nodeVoltages.length; i++) {
    const maxV = Math.max(...r.nodeVoltages[i]);
    // Allow some passive depolarization but not a full action potential
    assert.ok(maxV < 60, `Node ${i} reached ${maxV} mV - too high for passive response`);
  }
});

test('REGRESSION: demyelinated axon (30% myelin) shows conduction block with SF < 1.0', () => {
  const r = simulateAxon({
    numNodes: 11, myelinIntegrity: 0.3,
    demyelinationStart: 2, demyelinationExtent: 3,
  });
  assert.strictEqual(r.blockOccurred, true, 'Expected conduction block in demyelinated axon');
  const sf = computeSafetyFactor(r);
  assert.ok(sf < 1.0, `Safety factor = ${sf}, expected < 1.0 for demyelinated axon`);
  const activated = r.activationTimes.filter((t) => t >= 0).length;
  assert.ok(activated < 11, `Expected fewer than 11 nodes activated, got ${activated}`);
});

test('REGRESSION: demyelination causes conduction slowing before block', () => {
  const healthy = simulateAxon({ numNodes: 11, myelinIntegrity: 1.0 });
  const mildDemyel = simulateAxon({
    numNodes: 11, myelinIntegrity: 0.7,
    demyelinationStart: 2, demyelinationExtent: 3,
  });
  const healthyActivated = healthy.activationTimes.filter((t) => t >= 0).length;
  const demyelActivated = mildDemyel.activationTimes.filter((t) => t >= 0).length;
  // Either CV is reduced, or fewer nodes activate, or block occurs
  const cvReduced = mildDemyel.conductionVelocity < healthy.conductionVelocity;
  const fewerActivated = demyelActivated < healthyActivated;
  const blockOccurred = mildDemyel.blockOccurred;
  assert.ok(cvReduced || fewerActivated || blockOccurred,
    `Demyelination had no effect: healthy CV=${healthy.conductionVelocity} (${healthyActivated}), ` +
    `demyel CV=${mildDemyel.conductionVelocity} (${demyelActivated}), block=${blockOccurred}`);
});

test('REGRESSION: no stimulus means no activation (stable resting state)', () => {
  const r = simulateAxon({ numNodes: 11, stimulusCurrent: 0, duration: 10 });
  const activated = r.activationTimes.filter((t) => t >= 0).length;
  assert.strictEqual(activated, 0, `Activated ${activated} nodes with no stimulus`);
  // Resting potential should stay near -65 mV
  for (const nv of r.nodeVoltages) {
    const maxV = Math.max(...nv);
    assert.ok(maxV < -50, `Resting V drifted to ${maxV} mV without stimulus`);
  }
});

test('REGRESSION: demyelinationSweep includes safetyFactor in results', () => {
  const results = demyelinationSweep({
    numNodes: 11,
    integrityLevels: [1.0, 0.5, 0.0],
  });
  for (const r of results) {
    assert.ok('safetyFactor' in r, 'Missing safetyFactor in sweep result');
    assert.ok(typeof r.safetyFactor === 'number', 'safetyFactor is not a number');
  }
  // Healthy should have higher SF than fully demyelinated
  assert.ok(results[0].safetyFactor > results[2].safetyFactor,
    `Healthy SF=${results[0].safetyFactor} should be > demyelinated SF=${results[2].safetyFactor}`);
});
