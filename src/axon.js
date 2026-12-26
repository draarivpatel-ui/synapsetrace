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

/**
 * Compute the exact nodal leak reversal potential ELNode so that net ionic
 * current at V = Vrest is identically zero at steady-state gating:
 *
 *   I_Na(Vrest) + I_K(Vrest) + gLeakNode * (Vrest - ELNode) = 0
 *   => ELNode = Vrest + (I_Na(Vrest) + I_K(Vrest)) / gLeakNode
 */
export function computeELNode(Vrest, gNaNode, gKNode, gLeakNode, ENa, EK) {
  const ss = steadyState(Vrest, 1);
  const iNa = gNaNode * ss.mInf ** 3 * ss.hInf * (Vrest - ENa);
  const iK = gKNode * ss.nInf ** 4 * (Vrest - EK);
  return Vrest + (iNa + iK) / gLeakNode;
}

const DEFAULT_EL_NODE = computeELNode(-65, 1500, 80, 2.0, 50, -77);

export const AXON_DEFAULTS = Object.freeze({
  numNodes: 11,
  internodeLength: 200,  // um
  nodeLength: 2,         // um
  axonDiameter: 10,      // um
  Ra: 100,               // Ohm*cm axial resistivity
  temperature: 37,       // degC
  Q10: 3,
  dt: 0.005,             // ms (unconditionally stable axial diffusion via IMEX)
  duration: 5,           // ms (captures full propagation across up to 21 nodes)
  stimulusNode: 0,
  stimulusCurrent: 2500, // uA/cm^2 at stimulated node (suprathreshold for node 0)
  stimulusStart: 1,      // ms
  stimulusDuration: 0.15, // ms (brief pulse to limit passive spread)
  demyelinationStart: -1,
  demyelinationExtent: 0,
  myelinIntegrity: 1.0,
  // Node parameters (mammalian Node of Ranvier channel densities)
  // gNaNode = 1500 mS/cm^2 and gKNode = 80 mS/cm^2 support true regenerative
  // saltatory conduction across 21+ nodes; gLeakNode = 2.0 mS/cm^2 ensures
  // linear resting stability at Vrest = -65 mV with exact ELNode balance.
  gNaNode: 1500,         // mS/cm^2
  gKNode: 80,            // mS/cm^2
  gLeakNode: 2.0,        // mS/cm^2
  CmNode: 1.0,           // uF/cm^2
  // Internode parameters (passive)
  CmMyelin: 0.02,        // uF/cm^2 healthy myelin
  CmBare: 0.2,           // uF/cm^2 demyelinated membrane
  gLeakMyelin: 0.0002,   // mS/cm^2 healthy myelin (Rm = 5 MOhm*cm^2)
  gLeakBare: 0.01,       // mS/cm^2 demyelinated membrane (Rm = 100 kOhm*cm^2)
  Vrest: -65,            // mV
  ENa: 50,               // mV
  EK: -77,               // mV
  EL: -54.387,           // mV (squid fallback)
  ELNode: DEFAULT_EL_NODE, // mV (exact nodal balance at Vrest = -65 mV)
});

/**
 * Voltage threshold (mV) for detecting action potential activation at a node.
 * A node is considered "activated" when its voltage crosses this threshold.
 */
export const AP_THRESHOLD = 0;

/**
 * Build compartment list. Alternates: node, internode, node, ..., node.
 */
export function buildCompartments(opts = {}) {
  const p = { ...AXON_DEFAULTS, ...opts };
  const compartments = [];
  const ELNode = computeELNode(p.Vrest, p.gNaNode, p.gKNode, p.gLeakNode, p.ENa, p.EK);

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
      EL: ELNode,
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
 * Axial coupling conductance between adjacent compartments (in uA/mV = mS).
 * g_S = cross_section / (Ra * (L1/2 + L2/2))  [S]
 * g_mS = g_S * 1000  [mS = uA/mV], so I_uA = g_mS * dV_mV.
 */
function axialCoupling(c1, c2, p) {
  const dCm = p.axonDiameter * 1e-4;
  const crossSection = Math.PI * (dCm / 2) ** 2; // cm^2
  const L1 = (c1.length * 1e-4) / 2; // cm
  const L2 = (c2.length * 1e-4) / 2; // cm
  const Raxial = p.Ra * (L1 + L2) / crossSection; // Ohm
  return (1 / Raxial) * 1000; // mS (= uA/mV)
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

  // Charge-tracking buffers for the current/charge-based safety factor:
  // For each node i, track peak membrane potential and trapezoidal integral of
  // net regenerative inward ionic current while supra-threshold (V > AP_THRESHOLD).
  const nodePeaks = new Float64Array(p.numNodes).fill(-Infinity);
  const nodeRegenCharge = new Float64Array(p.numNodes);
  const nodeThresholdCharge = new Float64Array(p.numNodes);
  const prevNodeV = new Float64Array(p.numNodes).fill(p.Vrest);
  const prevNodeINetIn = new Float64Array(p.numNodes);
  const ttxScale = 1 - (p.ttxBlock || 0);
  const teaScale = 1 - (p.teaBlock || 0);

  for (let i = 0; i < N; i++) {
    if (compartments[i].type === 'node') {
      nodeThresholdCharge[compartments[i].nodeIndex] = cmTotal[i] * (AP_THRESHOLD - p.Vrest);
    }
  }

  for (let step = 0; step <= steps; step++) {
    const time = step * p.dt;
    t[step] = time;

    for (let i = 0; i < N; i++) {
      V[i][step] = states[i].V;
    }

    for (let i = 0; i < N; i++) {
      if (compartments[i].type === 'node') {
        const c = compartments[i];
        const s = states[i];
        const nodeIdx = c.nodeIndex;
        const vCurr = s.V;

        if (vCurr > nodePeaks[nodeIdx]) {
          nodePeaks[nodeIdx] = vCurr;
        }

        // Sub-timestep linear interpolation of threshold crossing
        if (activationTimes[nodeIdx] < 0 && vCurr > AP_THRESHOLD) {
          if (step > 0 && V[i][step - 1] <= AP_THRESHOLD && vCurr > V[i][step - 1]) {
            const frac = (AP_THRESHOLD - V[i][step - 1]) / (vCurr - V[i][step - 1]);
            activationTimes[nodeIdx] = (step - 1 + frac) * p.dt;
          } else {
            activationTimes[nodeIdx] = time;
          }
        }

        // Net inward ionic current (uA) at this node: -(I_Na + I_K + I_L) * area
        const iNa = (c.gNa * ttxScale) * (s.m ** 3) * s.h * (vCurr - p.ENa);
        const iK = (c.gK * teaScale) * (s.n ** 4) * (vCurr - p.EK);
        const iL = c.gLeak * (vCurr - c.EL);
        const iNetIn = Math.max(0, -(iNa + iK + iL) * areas[i]);

        // Trapezoidal integral of iNetIn over the exact sub-interval where V > AP_THRESHOLD
        if (step > 0) {
          const v0 = prevNodeV[nodeIdx];
          const v1 = vCurr;
          const f0 = prevNodeINetIn[nodeIdx];
          const f1 = iNetIn;
          if (v0 > AP_THRESHOLD && v1 > AP_THRESHOLD) {
            nodeRegenCharge[nodeIdx] += 0.5 * (f0 + f1) * p.dt;
          } else if (v0 <= AP_THRESHOLD && v1 > AP_THRESHOLD && v1 > v0) {
            const alpha = (AP_THRESHOLD - v0) / (v1 - v0);
            const fCross = f0 + alpha * (f1 - f0);
            nodeRegenCharge[nodeIdx] += 0.5 * (fCross + f1) * (1 - alpha) * p.dt;
          } else if (v0 > AP_THRESHOLD && v1 <= AP_THRESHOLD && v0 > v1) {
            const alpha = (AP_THRESHOLD - v0) / (v1 - v0);
            const fCross = f0 + alpha * (f1 - f0);
            nodeRegenCharge[nodeIdx] += 0.5 * (f0 + fCross) * alpha * p.dt;
          }
        }

        prevNodeV[nodeIdx] = vCurr;
        prevNodeINetIn[nodeIdx] = iNetIn;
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

  // Compute per-node charge-based safety factors (node 0 is stimulus site)
  const nodeSafetyFactors = new Array(p.numNodes).fill(Infinity);
  for (let ni = 1; ni < p.numNodes; ni++) {
    const qThr = nodeThresholdCharge[ni];
    const qCap = cmTotal[ni * 2] * Math.max(0, nodePeaks[ni] - p.Vrest);
    if (qThr <= 0) {
      nodeSafetyFactors[ni] = 0;
    } else if (activationTimes[ni] >= 0) {
      nodeSafetyFactors[ni] = (qCap + nodeRegenCharge[ni]) / qThr;
    } else {
      nodeSafetyFactors[ni] = Math.min(qCap / qThr, 0.999999);
    }
  }

  // Compute conduction velocity and block status
  let conductionVelocity = 0;
  let blockOccurred = false;
  const validActivations = activationTimes.filter((tVal) => tVal >= 0);

  if (validActivations.length < p.numNodes) {
    blockOccurred = true;
  }

  if (!blockOccurred && p.numNodes >= 2) {
    const firstNode = 0;
    const lastNode = p.numNodes - 1;
    const distanceUm = (lastNode - firstNode) * (p.nodeLength + p.internodeLength);
    const distanceM = distanceUm * 1e-6;
    const timeS = (activationTimes[lastNode] - activationTimes[firstNode]) * 1e-3;
    if (timeS > 0) {
      conductionVelocity = distanceM / timeS;
    }
  }

  return {
    t,
    compartments,
    V,
    nodeVoltages,
    conductionVelocity,
    activationTimes,
    blockOccurred,
    nodeSafetyFactors,
    nodeRegenCharge,
    nodeThresholdCharge,
    params: p,
  };
}

/**
 * Compute charge-based safety factor for conduction at a given node.
 *
 * Formula for each downstream node i > 0 (with total nodal capacitance C_i = Cm_i * Area_i):
 *
 *   Q_thr,i       = C_i * (V_AP - V_rest)
 *   Q_cap,i       = C_i * max(0, V_peak,i - V_rest)
 *   Q_ion,supra,i = integral over {t : V_i(t) > V_AP} of max(0, -I_Na,i - I_K,i - I_L,i) * dt
 *
 *   SF_i = (Q_cap,i + Q_ion,supra,i) / Q_thr,i
 *
 * All charge terms are in nC (uF * mV = uA * ms), making SF dimensionless:
 * - SF_i >= 1.0 if and only if node i crosses V_AP (fires an action potential).
 * - SF_i < 1.0 whenever node i fails to reach threshold (conduction block) or
 *   for passive zero-channel controls (Q_ion,supra = 0, decaying subthreshold V).
 *
 * When nodeIndex is omitted, returns the minimum SF across all downstream nodes
 * i = 1 .. numNodes - 1 (the weakest link in the conduction pathway).
 *
 * @param {object} axonResult  Result from simulateAxon()
 * @param {number} [nodeIndex]  Specific node to evaluate (omit for minimum across all)
 * @returns {number} Safety factor (Infinity for node 0 which has no upstream driver)
 */
export function computeSafetyFactor(axonResult, nodeIndex = -1) {
  const { nodeVoltages, activationTimes, nodeSafetyFactors, params } = axonResult;
  const Vrest = params.Vrest;
  const threshDrive = AP_THRESHOLD - Vrest;

  const sfAtNode = (i) => {
    if (i <= 0) return Infinity;
    if (Array.isArray(nodeSafetyFactors) && i < nodeSafetyFactors.length) {
      return nodeSafetyFactors[i];
    }
    // Fallback for synthetic results lacking charge buffers
    const ownMax = Math.max(...nodeVoltages[i]);
    const ratio = threshDrive > 0 ? Math.max(0, ownMax - Vrest) / threshDrive : 0;
    return activationTimes[i] >= 0 ? Math.max(1.0, ratio) : Math.min(ratio, 0.999999);
  };

  if (nodeIndex >= 0) {
    return sfAtNode(nodeIndex);
  }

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
      demyelinationStart: 2,
      demyelinationExtent: 3,
      ...baseOpts,
      myelinIntegrity: integrity,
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
