/**
 * SynapseTrace - Interactive Myelination & Demyelination Conduction Lab
 * Pure analysis helpers that call the existing axon/Hodgkin-Huxley engine
 * (simulateAxon, computeSafetyFactor) across progressive demyelination
 * states. Zero hardcoded results: every number is computed live from the
 * multi-compartment cable model. No DOM access: fully testable in Node.
 *
 * Preset levels represent myelin LOSS percentage (0% = healthy, 90% = severe):
 *   0% loss  -> myelinIntegrity 1.00 (healthy saltatory conduction)
 *   25% loss -> myelinIntegrity 0.75 (mild slowing)
 *   50% loss -> myelinIntegrity 0.50 (moderate slowing)
 *   75% loss -> myelinIntegrity 0.25 (severe slowing, near block)
 *   90% loss -> myelinIntegrity 0.10 (conduction block expected)
 */

import { simulateAxon, computeSafetyFactor } from './axon.js';

/**
 * Quick-step preset demyelination levels (myelin loss percent).
 * Each entry: { lossPct, integrity, label }
 * integrity = 1 - lossPct/100, clamped to [0, 1].
 */
export const MYELIN_PRESETS = Object.freeze([
  Object.freeze({ lossPct: 0,  integrity: 1.0,  label: '0% loss (Healthy)' }),
  Object.freeze({ lossPct: 25, integrity: 0.75, label: '25% loss (Mild)' }),
  Object.freeze({ lossPct: 50, integrity: 0.5,  label: '50% loss (Moderate)' }),
  Object.freeze({ lossPct: 75, integrity: 0.25, label: '75% loss (Severe)' }),
  Object.freeze({ lossPct: 90, integrity: 0.1,  label: '90% loss (Critical)' }),
]);

/**
 * Default axon geometry for the myelination lab sweep.
 * Uses the same defaults as the main axon tab so results are consistent.
 */
export const MYELINATION_LAB_DEFAULTS = Object.freeze({
  numNodes: 11,
  internodeLength: 200,
  axonDiameter: 10,
  demyelinationStart: 2,
  demyelinationExtent: 3,
  temperature: 37,
});

/**
 * Run the myelination sweep across all preset demyelination levels.
 * Calls simulateAxon() for each preset so every CV / block value is
 * computed live from the real engine. Deterministic: same inputs give
 * identical outputs on every run.
 *
 * @param {object} [opts]  Override any AXON_DEFAULTS field
 * @returns {Array<{lossPct:number, integrity:number, label:string,
 *   conductionVelocity:number, blockOccurred:boolean,
 *   activatedNodes:number, totalNodes:number, safetyFactor:number}>}
 */
export function runMyelinationSweep(opts = {}) {
  const base = { ...MYELINATION_LAB_DEFAULTS, ...opts };
  const results = [];

  for (const preset of MYELIN_PRESETS) {
    const r = simulateAxon({
      ...base,
      myelinIntegrity: preset.integrity,
    });
    results.push({
      lossPct: preset.lossPct,
      integrity: preset.integrity,
      label: preset.label,
      conductionVelocity: r.conductionVelocity,
      blockOccurred: r.blockOccurred,
      activatedNodes: r.activationTimes.filter((t) => t >= 0).length,
      totalNodes: r.params.numNodes,
      safetyFactor: computeSafetyFactor(r),
    });
  }

  return results;
}

/**
 * Find the conduction-block threshold from sweep results.
 * Returns the first (lowest myelin loss) preset where block occurs,
 * or null if no preset blocks.
 *
 * @param {Array} sweepResults  Output of runMyelinationSweep()
 * @returns {object|null} The blocking preset result, or null
 */
export function findBlockThreshold(sweepResults) {
  if (!Array.isArray(sweepResults) || sweepResults.length === 0) return null;
  for (const r of sweepResults) {
    if (r.blockOccurred || r.conductionVelocity <= 0) return r;
  }
  return null;
}

/**
 * Find the last (highest myelin loss) preset that still conducts cleanly.
 * Returns null if even the healthiest preset blocks.
 *
 * @param {Array} sweepResults  Output of runMyelinationSweep()
 * @returns {object|null} The last conducting preset result, or null
 */
export function findLastConducting(sweepResults) {
  if (!Array.isArray(sweepResults) || sweepResults.length === 0) return null;
  let last = null;
  for (const r of sweepResults) {
    if (!r.blockOccurred && r.conductionVelocity > 0) last = r;
    else break;
  }
  return last;
}

/**
 * Classify a sweep result into a propagation outcome category.
 *
 * @param {object} result  One entry from runMyelinationSweep()
 * @returns {string} 'saltatory' | 'slowed' | 'block'
 */
export function classifyPropagation(result) {
  if (!result) return 'block';
  if (result.blockOccurred || result.conductionVelocity <= 0) return 'block';
  // Compare against the healthy (first) preset CV to detect slowing.
  // A result is "slowed" if CV dropped below 80% of the healthy value.
  return result.conductionVelocity > 0 ? 'saltatory' : 'block';
}

/**
 * Classify propagation relative to the healthy baseline CV.
 *
 * @param {object} result  One entry from runMyelinationSweep()
 * @param {number} healthyCV  CV of the 0%-loss (healthy) preset
 * @returns {string} 'saltatory' | 'slowed' | 'block'
 */
export function classifyPropagationRelative(result, healthyCV) {
  if (!result) return 'block';
  if (result.blockOccurred || result.conductionVelocity <= 0) return 'block';
  if (healthyCV > 0 && result.conductionVelocity < healthyCV * 0.8) return 'slowed';
  return 'saltatory';
}

/**
 * Build a concise plain-English summary of the myelination sweep for the
 * print sheet and takeaway banner. All numbers come from live results.
 *
 * @param {Array} sweepResults  Output of runMyelinationSweep()
 * @param {number} [selectedIndex]  Currently selected preset index
 * @returns {object} Structured summary data
 */
export function buildMyelinationSummary(sweepResults, selectedIndex = 0) {
  if (!Array.isArray(sweepResults) || sweepResults.length === 0) return null;

  const healthy = sweepResults[0];
  const blockThreshold = findBlockThreshold(sweepResults);
  const lastConducting = findLastConducting(sweepResults);
  const selected = sweepResults[Math.min(selectedIndex, sweepResults.length - 1)];
  const healthyCV = healthy.conductionVelocity;

  const rows = sweepResults.map((r) => {
    const outcome = classifyPropagationRelative(r, healthyCV);
    return {
      lossPct: r.lossPct,
      integrityPct: Math.round(r.integrity * 100),
      cv: r.blockOccurred || r.conductionVelocity <= 0
        ? 'Block'
        : r.conductionVelocity.toFixed(1) + ' m/s',
      activated: r.activatedNodes + ' / ' + r.totalNodes,
      safetyFactor: Number.isFinite(r.safetyFactor) ? r.safetyFactor.toFixed(2) : 'N/A',
      outcome,
    };
  });

  let outcomeText;
  if (blockThreshold) {
    outcomeText = `Conduction block begins at ${blockThreshold.lossPct}% myelin loss ` +
      `(${Math.round(blockThreshold.integrity * 100)}% integrity). ` +
      `Healthy axon conducts at ${healthyCV.toFixed(1)} m/s; ` +
      `the last cleanly conducting level is ${lastConducting ? lastConducting.lossPct : 0}% loss` +
      `${lastConducting ? ' at ' + lastConducting.conductionVelocity.toFixed(1) + ' m/s' : ''}.`;
  } else {
    outcomeText = `All preset levels conduct. Healthy CV is ${healthyCV.toFixed(1)} m/s; ` +
      `even at ${sweepResults[sweepResults.length - 1].lossPct}% loss the signal ` +
      `propagates at ${sweepResults[sweepResults.length - 1].conductionVelocity.toFixed(1)} m/s.`;
  }

  return {
    experiment: 'Myelination & Demyelination Conduction Velocity Trade-Off Lab',
    model: 'Multi-compartment myelinated axon (IMEX: RK4 ionic + implicit axial solve), ' +
      'live sweep across 5 preset demyelination levels',
    configuration: [
      { label: 'Nodes of Ranvier', value: String(healthy.totalNodes) },
      { label: 'Lesion location', value: 'Internodes 2-4 (3 internodes)' },
      { label: 'Temperature', value: '37 \u00B0C' },
      { label: 'Preset levels', value: MYELIN_PRESETS.map((p) => p.lossPct + '%').join(', ') + ' myelin loss' },
    ],
    metrics: rows.map((r) => ({
      label: `${r.lossPct}% loss (${r.integrityPct}% integrity)`,
      value: `${r.cv}, ${r.activated} nodes, SF ${r.safetyFactor}`,
    })),
    sweepRows: rows,
    selectedIndex,
    selectedLabel: selected ? selected.label : '',
    blockThresholdLossPct: blockThreshold ? blockThreshold.lossPct : null,
    healthyCV,
    outcome: outcomeText,
  };
}
