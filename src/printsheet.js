/**
 * SynapseTrace - Ink-Friendly Print Lab Summary Sheet
 * Builds a structured, pure-data summary of the active experiment for
 * the @media print layout. No DOM access: every function returns plain
 * objects/strings so the output is fully testable in Node. Includes
 * explicit educational/non-clinical boundary disclaimers on every sheet.
 */

import { detectPeaks, measureRestingPotential } from './hh.js';
import { computeSafetyFactor } from './axon.js';
import { buildMyelinationSummary } from './myelination.js';

const MU = '\u03BC';
const DEG = '\u00B0';
const SUP2 = '\u00B2';
const DELTA = '\u0394';
const TAU = '\u03C4';

export const DISCLAIMER = 'Educational simulation only. Not for clinical or diagnostic use.';
export const DISCLAIMER_LONG = 'SynapseTrace is an educational computational neuroscience simulator. ' +
  'The models are simplified for teaching and do not replicate any specific biological preparation, ' +
  'patient, or clinical condition. Nothing here is medical advice, diagnosis, or treatment guidance.';

/**
 * Build the print summary for the HH patch-clamp tab.
 */
export function buildHHPrintSummary(result) {
  if (!result) return null;
  const { t, V, params } = result;
  const peaks = detectPeaks(t, V, 0);
  const restWindow = params.pulseStart > 0 ? Math.min(2, params.pulseStart) : 0;
  const resting = restWindow > 0 ? measureRestingPotential(t, V, restWindow) : V[0];
  const maxV = Math.max(...V);
  const peakV = peaks.length > 0 ? Math.max(...peaks.map((p) => p.voltage)) : maxV;

  return {
    experiment: 'Hodgkin-Huxley Patch-Clamp',
    model: 'Classic 1952 squid giant axon, RK4 integration (dt = 0.01 ms)',
    configuration: [
      { label: 'Injected current', value: `${params.Iext} ${MU}A/cm${SUP2}` },
      { label: 'Pulse duration', value: `${params.pulseDuration} ms` },
      { label: 'Pulse onset', value: `${params.pulseStart} ms` },
      { label: 'Temperature', value: `${params.temperature.toFixed(1)} ${DEG}C (Q10 factor ${params.tempFactor.toFixed(2)})` },
      { label: 'TTX (Na+ block)', value: `${Math.round(params.ttxBlock * 100)}%` },
      { label: 'TEA (K+ block)', value: `${Math.round(params.teaBlock * 100)}%` },
    ],
    metrics: [
      { label: 'Resting potential', value: `${resting.toFixed(1)} mV` },
      { label: 'AP peak', value: `${peakV.toFixed(1)} mV` },
      { label: 'Action potentials fired', value: String(peaks.length) },
      { label: 'Simulation window', value: `${params.duration} ms` },
    ],
    outcome: peaks.length > 0
      ? `${peaks.length} action potential${peaks.length === 1 ? '' : 's'} fired, peaking at ${peakV.toFixed(1)} mV.`
      : `No action potential fired. Membrane reached at most ${maxV.toFixed(1)} mV.`,
  };
}

/**
 * Build the print summary for the myelinated axon tab.
 */
export function buildAxonPrintSummary(result) {
  if (!result) return null;
  const { conductionVelocity, activationTimes, blockOccurred, params } = result;
  const activated = activationTimes.filter((time) => time >= 0).length;
  const sf = computeSafetyFactor(result);
  const sfText = Number.isFinite(sf) ? sf.toFixed(2) : 'N/A';
  const myelinPct = Math.round(params.myelinIntegrity * 100);

  return {
    experiment: 'Myelinated Axon / Saltatory Conduction',
    model: 'Multi-compartment cable model, IMEX integration (RK4 + implicit axial solve)',
    configuration: [
      { label: 'Nodes of Ranvier', value: String(params.numNodes) },
      { label: 'Internode length', value: `${params.internodeLength} ${MU}m` },
      { label: 'Axon diameter', value: `${params.axonDiameter} ${MU}m` },
      { label: 'Myelin integrity', value: `${myelinPct}%` },
      { label: 'Lesion start node', value: params.demyelinationStart >= 0 ? String(params.demyelinationStart) : 'None' },
      { label: 'Lesion extent', value: params.demyelinationExtent > 0 ? `${params.demyelinationExtent} internodes` : 'None' },
      { label: 'Temperature', value: `${params.temperature} ${DEG}C` },
    ],
    metrics: [
      { label: 'Conduction velocity', value: blockOccurred || conductionVelocity <= 0 ? 'Block' : `${conductionVelocity.toFixed(1)} m/s` },
      { label: 'Nodes activated', value: `${activated} / ${params.numNodes}` },
      { label: 'Conduction block', value: blockOccurred ? 'YES' : 'No' },
      { label: 'Safety factor (min)', value: sfText },
    ],
    outcome: blockOccurred
      ? `Conduction block at ${myelinPct}% myelin integrity. Signal stopped after ${activated} of ${params.numNodes} nodes (safety factor ${sfText}).`
      : `Signal propagated across all ${params.numNodes} nodes at ${conductionVelocity.toFixed(1)} m/s (safety factor ${sfText}).`,
  };
}

/**
 * Build the print summary for the STDP plasticity tab.
 */
export function buildSTDPPrintSummary(result) {
  if (!result) return null;
  const { weightTrace, finalWeight, totalChange, pairingDt, params } = result;
  const pairings = weightTrace.length - 1;
  const p = params || {};

  return {
    experiment: 'STDP Synaptic Plasticity',
    model: 'Bi & Poo (1998) asymmetric exponential window, pairing protocol',
    configuration: [
      { label: 'A+ (LTP amplitude)', value: (p.Aplus ?? 0.005).toFixed(4) },
      { label: 'A- (LTD amplitude)', value: (p.Aminus ?? 0.00525).toFixed(5) },
      { label: `${TAU}+ (LTP tau)`, value: `${p.tauPlus ?? 17} ms` },
      { label: `${TAU}- (LTD tau)`, value: `${p.tauMinus ?? 34} ms` },
      { label: `Pairing ${DELTA}t`, value: `${pairingDt > 0 ? '+' : ''}${pairingDt} ms` },
      { label: 'Number of pairings', value: String(pairings) },
    ],
    metrics: [
      { label: 'Initial weight', value: weightTrace[0].toFixed(4) },
      { label: 'Final weight', value: finalWeight.toFixed(4) },
      { label: 'Total change', value: `${totalChange > 0 ? '+' : ''}${totalChange.toFixed(4)}` },
      { label: 'Plasticity type', value: pairingDt > 0 ? 'LTP (potentiation)' : pairingDt < 0 ? 'LTD (depression)' : 'None' },
    ],
    outcome: totalChange > 0
      ? `${pairings} pairings at ${DELTA}t = +${pairingDt} ms strengthened the synapse by +${totalChange.toFixed(4)} (LTP).`
      : totalChange < 0
        ? `${pairings} pairings at ${DELTA}t = ${pairingDt} ms weakened the synapse by ${totalChange.toFixed(4)} (LTD).`
        : `${pairings} pairings at ${DELTA}t = ${pairingDt} ms left the synapse unchanged.`,
  };
}

/**
 * Build the complete print summary for the active tab.
 *
 * @param {string} tab  One of 'hh', 'axon', 'stdp'
 * @param {object} results  Map with hhResult, axonResult, stdpResult, myelinationSweep, stdpWindow, comparator
 * @returns {object|null} Print summary or null if no result for the tab
 */
export function buildPrintSummary(tab, results = {}) {
  let summary = null;
  switch (tab) {
    case 'hh': summary = buildHHPrintSummary(results.hhResult); break;
    case 'axon': summary = buildAxonPrintSummary(results.axonResult); break;
    case 'stdp': summary = buildSTDPPrintSummary(results.stdpResult); break;
    default: return null;
  }
  if (!summary) return null;

  // Attach myelination lab sweep data when available (axon tab)
  let myelination = null;
  if (tab === 'axon' && Array.isArray(results.myelinationSweep) && results.myelinationSweep.length > 0) {
    myelination = buildMyelinationSummary(results.myelinationSweep, results.myelinationSelectedIndex || 0);
  }

  // Attach STDP window explorer data when available (stdp tab)
  let stdpWindow = null;
  if (tab === 'stdp' && results.stdpWindow) {
    stdpWindow = results.stdpWindow;
  }

  // Attach comparator data when available (hh tab)
  let comparator = null;
  if (tab === 'hh' && results.comparator) {
    comparator = results.comparator;
  }

  return {
    ...summary,
    myelination,
    stdpWindow,
    comparator,
    disclaimer: DISCLAIMER,
    disclaimerLong: DISCLAIMER_LONG,
    generatedBy: 'SynapseTrace v9.2 (NeuroQuest)',
  };
}
