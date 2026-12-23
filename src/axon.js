/**
 * SynapseTrace - Myelinated Axon / Saltatory Conduction Simulator
 *
 * Multi-compartment axon model using the standard computational
 * neuroscience approach: RK4 for ionic currents (explicit) combined
 * with implicit (backward Euler) solution of axial cable coupling.
 * This IMEX scheme is unconditionally stable for the diffusion term.
 *
 * Nodes of Ranvier: full Hodgkin-Huxley dynamics.
 * Internodes: passive RC (no voltage-gated channels).
 *   Healthy myelin: low Cm, high Rm -> fast saltatory conduction.
 *   Demyelination: Cm increases, Rm decreases -> slowing then block.
 *
 * At each time step:
 *   1. RK4 integrate each compartment's ionic dynamics (no axial coupling)
 *   2. Solve tridiagonal system for axial current spread:
 *      (I - dt * D) * V_new = V_rk4
 *      where D is the axial coupling matrix
 */

import { rk4Step, steadyState } from './hh.js';

export const AXON_DEFAULTS = Object.freeze({
  numNodes: 11,
  internodeLength: 200,  // um
  nodeLength: 2,         // um
  axonDiameter: 10,      // um
  Ra: 100,               // Ohm*cm axial resistivity
  temperature: 37,       // degC
  Q10: 3,
  dt: 0.005,             // ms (can use larger dt with implicit coupling)
  duration: 5,           // ms (captures full propagation across 11 nodes)
  stimulusNode: 0,
  stimulusCurrent: 10000, // uA/cm^2 at stimulated node (suprathreshold for node 0)
  stimulusStart: 1,      // ms
  stimulusDuration: 0.15, // ms (brief pulse to limit passive spread)
  demyelinationStart: -1,
  demyelinationExtent: 0,
  myelinIntegrity: 1.0,
  // Node parameters (full HH)
  // gNaNode is elevated vs squid axon (120) to represent the higher Na+ channel
  // density at mammalian nodes of Ranvier. 380 mS/cm^2 gives reliable saltatory
  // conduction with safety factor > 1.5 while maintaining a stable resting state.
  gNaNode: 380,
  gKNode: 36,
  gLeakNode: 0.3,
  CmNode: 1.0,
  // Internode parameters (passive)
  CmMyelin: 0.02,        // uF/cm^2 healthy myelin
  CmBare: 0.2,           // uF/cm^2 demyelinated membrane
  gLeakMyelin: 0.0002,   // mS/cm^2 healthy myelin (Rm = 5000 Ohm*cm^2)
  gLeakBare: 0.01,       // mS/cm^2 demyelinated membrane
  Vrest: -65,
  ENa: 50,
  EK: -77,
  EL: -54.387,
});

/**
 * Voltage threshold (mV) for detecting action potential activation at a node.
 * A node is considered "activated" when its voltage crosses this threshold.
 */
export const AP_THRESHOLD = 0;

/**
 * Voltage threshold (mV) used for safety factor calculation.
 * Represents the approximate voltage at which regenerative Na+ activation
 * becomes self-sustaining. Below this, passive depolarization decays;
 * above this, an action potential is triggered.
 */
export const SF_THRESHOLD = -20;

/**
 * Build compartment list. Alternates: node, internode, node, ..., node.
 */
export function buildCompartments(opts = {}) {
  const p = { ...AXON_DEFAULTS, ...opts };
  const compartments = [];

  for (let i = 0; i < p.numNodes; i++) {
    compartments.push({
      index: compartments.length,
      type: 'node',
      nodeIndex: i,
      length: p.nodeLength,
      Cm: p.CmNode,
      gNa: p.gNaNode,
      gK: p.gKNode,
      gLeak: p.gLeakNode,
      EL: p.EL,
      excitable: true,
      myelinIntegrity: 1.0,
      position: i * (p.nodeLength + p.internodeLength),
    });

    if (i < p.numNodes - 1) {
      let integrity = 1.0;
      if (p.demyelinationStart >= 0 && p.demyelinationExtent > 0) {
        if (i >= p.demyelinationStart && i < p.demyelinationStart + p.demyelinationExtent) {
          integrity = p.myelinIntegrity;
        }
      }

      const Cm = p.CmMyelin + (1 - integrity) * (p.CmBare - p.CmMyelin);
      const gLeak = p.gLeakMyelin + (1 - integrity) * (p.gLeakBare - p.gLeakMyelin);

      compartments.push({
        index: compartments.length,
        type: 'internode',
        nodeIndex: i,
        length: p.internodeLength,
        Cm,
        gNa: 0,
        gK: 0,
        gLeak,
        EL: p.Vrest,
        excitable: false,
        myelinIntegrity: integrity,
        position: i * (p.nodeLength + p.internodeLength) + p.nodeLength,
      });
    }
  }

  return compartments;
}

/**
 * Axial coupling conductance between adjacent compartments (in uA/mV = uS).
 * g = cross_section / (Ra * (L1/2 + L2/2))
 */
function axialCoupling(c1, c2, p) {
  const dCm = p.axonDiameter * 1e-4;
  const crossSection = Math.PI * (dCm / 2) ** 2; // cm^2
  const L1 = (c1.length * 1e-4) / 2; // cm
  const L2 = (c2.length * 1e-4) / 2; // cm
  const Raxial = p.Ra * (L1 + L2) / crossSection; // Ohm
  // Return in uS (1/Ohm * 1e6): current in uA when V in mV
  // I(uA) = g(uS) * dV(mV) since uS * mV = 1e-6 * 1e-3 = 1e-9 A = 1e-3 uA... 
  // Actually: g(S) * V(mV) = g * 1e-3 A = g * 1000 uA
  // So g_uS = g_S * 1e6, and I_uA = g_uS * dV_mV * 1e-3
  // Simpler: work in consistent units. g_S * dV_mV * 1000 = I_uA
  return (1 / Raxial) * 1000; // returns g such that I_uA = g * dV_mV
}

/**
 * Membrane area of a compartment in cm^2.
 */
function membraneArea(c, p) {
  const dCm = p.axonDiameter * 1e-4;
  const lCm = c.length * 1e-4;
  return Math.PI * dCm * lCm;
}

/**
 * Solve tridiagonal system using Thomas algorithm.
 * diag[i] * x[i] + lower[i] * x[i-1] + upper[i] * x[i+1] = rhs[i]
 */
function solveTridiagonal(lower, diag, upper, rhs) {
  const n = diag.length;
  const c = new Float64Array(n);
  const d = new Float64Array(n);
  const x = new Float64Array(n);

  // Forward sweep
  c[0] = upper[0] / diag[0];
  d[0] = rhs[0] / diag[0];
  for (let i = 1; i < n; i++) {
    const m = diag[i] - lower[i] * c[i - 1];
    c[i] = i < n - 1 ? upper[i] / m : 0;
    d[i] = (rhs[i] - lower[i] * d[i - 1]) / m;
  }

  // Back substitution
  x[n - 1] = d[n - 1];
  for (let i = n - 2; i >= 0; i--) {
    x[i] = d[i] - c[i] * x[i + 1];
  }

  return x;
}

/**
 * Run multi-compartment myelinated axon simulation.
 * Uses IMEX scheme: RK4 for ionic currents, implicit for axial coupling.
 */
export function simulateAxon(opts = {}) {
  const p = { ...AXON_DEFAULTS, ...opts };
  const compartments = buildCompartments(p);
  const N = compartments.length;
  const steps = Math.round(p.duration / p.dt);
  const tempFactor = Math.pow(p.Q10, (p.temperature - 6.3) / 10);

  // Precompute axial couplings and membrane properties
  // gAxial[i] connects compartment i and i+1
  // Units: gAxial in uA/mV (so I_uA = gAxial * dV_mV)
  const gAxial = new Float64Array(N - 1);
  const areas = new Float64Array(N); // cm^2
  const cmTotal = new Float64Array(N); // total capacitance in uF (Cm * area)

  for (let i = 0; i < N - 1; i++) {
    gAxial[i] = axialCoupling(compartments[i], compartments[i + 1], p);
  }
  for (let i = 0; i < N; i++) {
    areas[i] = membraneArea(compartments[i], p);
    cmTotal[i] = compartments[i].Cm * areas[i]; // uF
  }

  // Build the implicit axial coupling matrix coefficients.
  // The cable equation for compartment i:
  //   Cm_i * dV_i/dt = (I_axial,i + I_ion,i) / Area_i
  //   I_axial,i = gAxial[i-1]*(V_{i-1}-V_i) + gAxial[i]*(V_{i+1}-V_i)  [uA]
  //
  // In terms of total capacitance (uF) and current (uA):
  //   cmTotal_i * dV_i/dt = I_axial,i + I_ion,i * Area_i  [uA]
  //
  // Backward Euler for axial term:
  //   cmTotal_i * (V_i^{n+1} - V_i^*)/dt = 
  //     gAxial[i-1]*(V_{i-1}^{n+1}-V_i^{n+1}) + gAxial[i]*(V_{i+1}^{n+1}-V_i^{n+1})
  //
  // where V_i^* is the RK4-updated voltage (ionic + stimulus only).
  //
  // Rearranging:
  //   -gAxial[i-1] * V_{i-1}^{n+1} 
  //   + (cmTotal_i/dt + gAxial[i-1] + gAxial[i]) * V_i^{n+1}
  //   - gAxial[i] * V_{i+1}^{n+1}
  //   = cmTotal_i/dt * V_i^*

  const lower = new Float64Array(N);
  const diag = new Float64Array(N);
  const upper = new Float64Array(N);

  for (let i = 0; i < N; i++) {
    const gL = i > 0 ? gAxial[i - 1] : 0;
    const gR = i < N - 1 ? gAxial[i] : 0;
    lower[i] = -gL;
    upper[i] = -gR;
    diag[i] = cmTotal[i] / p.dt + gL + gR;
  }

  // Initialize states
  const ss = steadyState(p.Vrest, tempFactor);
  const states = compartments.map(() => ({
    V: p.Vrest, m: ss.mInf, h: ss.hInf, n: ss.nInf,
  }));

  // Output arrays
  const t = new Float64Array(steps + 1);
  const V = compartments.map(() => new Float64Array(steps + 1));
  const activationTimes = new Array(p.numNodes).fill(-1);

  for (let step = 0; step <= steps; step++) {
    const time = step * p.dt;
    t[step] = time;

    for (let i = 0; i < N; i++) {
      V[i][step] = states[i].V;
    }

    for (let i = 0; i < N; i++) {
      if (compartments[i].type === 'node') {
        const nodeIdx = compartments[i].nodeIndex;
        if (activationTimes[nodeIdx] < 0 && states[i].V > AP_THRESHOLD) {
          activationTimes[nodeIdx] = time;
        }
      }
    }

    if (step === steps) break;

    const stimulusActive = time >= p.stimulusStart &&
                           time < p.stimulusStart + p.stimulusDuration;

    // Step 1: RK4 for ionic currents + stimulus (no axial coupling)
    // V_star[i] = voltage after ionic dynamics
    const vStar = new Float64Array(N);
    const newGates = new Array(N);

    for (let i = 0; i < N; i++) {
      const c = compartments[i];
      const s = states[i];

      let Iext = 0;
      if (stimulusActive && c.type === 'node' && c.nodeIndex === p.stimulusNode) {
        Iext = p.stimulusCurrent;
      }

      const hhParams = {
        Cm: c.Cm,
        gNa: c.gNa,
        gK: c.gK,
        gL: c.gLeak,
        ENa: p.ENa,
        EK: p.EK,
        EL: c.EL,
        tempFactor,
        ttxBlock: p.ttxBlock || 0,
        teaBlock: p.teaBlock || 0,
        Iext,
      };

      const next = rk4Step(s, p.dt, hhParams);
      vStar[i] = next.V;
      newGates[i] = {
        m: Math.min(1, Math.max(0, next.m)),
        h: Math.min(1, Math.max(0, next.h)),
        n: Math.min(1, Math.max(0, next.n)),
      };
    }

    // Step 2: Implicit solve for axial coupling
    // RHS = cmTotal_i/dt * V_star_i
    const rhs = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      rhs[i] = (cmTotal[i] / p.dt) * vStar[i];
    }

    const vNew = solveTridiagonal(lower, diag, upper, rhs);

    // Update states
    for (let i = 0; i < N; i++) {
      states[i] = {
        V: vNew[i],
        m: newGates[i].m,
        h: newGates[i].h,
        n: newGates[i].n,
      };
    }
  }

  // Extract node voltages
  const nodeVoltages = [];
  for (let i = 0; i < N; i++) {
    if (compartments[i].type === 'node') {
      nodeVoltages.push(V[i]);
    }
  }

  // Compute conduction velocity
  let conductionVelocity = 0;
  let blockOccurred = false;
  const validActivations = activationTimes.filter((t) => t >= 0);

  if (validActivations.length >= 2) {
    let firstNode = -1, lastNode = -1;
    for (let i = 0; i < activationTimes.length; i++) {
      if (activationTimes[i] >= 0) {
        if (firstNode < 0) firstNode = i;
        lastNode = i;
      }
    }
    if (lastNode > firstNode) {
      const distanceUm = (lastNode - firstNode) * (p.nodeLength + p.internodeLength);
      const distanceM = distanceUm * 1e-6;
      const timeS = (activationTimes[lastNode] - activationTimes[firstNode]) * 1e-3;
      if (timeS > 0) {
        conductionVelocity = distanceM / timeS;
      }
    }
    for (let i = firstNode; i <= lastNode; i++) {
      if (activationTimes[i] < 0) { blockOccurred = true; break; }
    }
  }
  if (validActivations.length < p.numNodes) {
    blockOccurred = true;
  }

  return {
    t,
    compartments,
    V,
    nodeVoltages,
    conductionVelocity,
    activationTimes,
    blockOccurred,
    params: p,
  };
}

/**
 * Compute safety factor for conduction at a given node.
 *
 * The safety factor (SF) is the ratio of depolarizing drive to the threshold
 * requirement for action potential initiation:
 *
 *   For a node that fires:  SF = (V_peak_upstream - Vrest) / (SF_THRESHOLD - Vrest)
 *   For a node that blocks: SF = (V_max_own - Vrest) / (SF_THRESHOLD - Vrest)
 *
 * SF > 1 means the depolarizing drive exceeds what is needed to reach threshold
 * (conduction is safe). SF < 1 means insufficient drive (conduction failure).
 *
 * When nodeIndex is omitted, returns the minimum SF across all nodes
 * (the "weakest link" in the conduction pathway).
 *
 * @param {object} axonResult  Result from simulateAxon()
 * @param {number} [nodeIndex]  Specific node to evaluate (omit for minimum across all)
 * @returns {number} Safety factor (Infinity for node 0 which has no upstream)
 */
export function computeSafetyFactor(axonResult, nodeIndex = -1) {
  const { compartments, nodeVoltages, activationTimes, params } = axonResult;
  const Vrest = params.Vrest;
  const threshDrive = SF_THRESHOLD - Vrest; // mV needed to reach SF threshold from rest

  const sfAtNode = (i) => {
    if (i <= 0) return Infinity; // Node 0 is the stimulus site, no upstream driver
    const fired = activationTimes[i] >= 0;
    if (fired) {
      // Node fired: drive is the upstream node's peak voltage
      const upPeak = Math.max(...nodeVoltages[i - 1]);
      return (upPeak - Vrest) / threshDrive;
    }
    // Node did not fire: drive is its own maximum depolarization
    const ownMax = Math.max(...nodeVoltages[i]);
    return (ownMax - Vrest) / threshDrive;
  };

  if (nodeIndex >= 0) {
    return sfAtNode(nodeIndex);
  }

  // Return minimum SF across all nodes (weakest link)
  let minSF = Infinity;
  for (let i = 1; i < params.numNodes; i++) {
    const sf = sfAtNode(i);
    if (sf < minSF) minSF = sf;
  }
  return minSF;
}

/**
 * Run a demyelination sweep across myelin integrity levels.
 */
export function demyelinationSweep(opts = {}) {
  const {
    integrityLevels = [1.0, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0.0],
    ...baseOpts
  } = opts;

  const results = [];
  for (const integrity of integrityLevels) {
    const r = simulateAxon({
      ...baseOpts,
      myelinIntegrity: integrity,
      demyelinationStart: 2,
      demyelinationExtent: 3,
    });
    results.push({
      integrity,
      conductionVelocity: r.conductionVelocity,
      blockOccurred: r.blockOccurred,
      activatedNodes: r.activationTimes.filter((t) => t >= 0).length,
      totalNodes: r.params.numNodes,
      safetyFactor: computeSafetyFactor(r),
    });
  }
  return results;
}
