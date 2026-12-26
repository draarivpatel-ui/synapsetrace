/**
 * SynapseTrace - Live Takeaway Sentence Builder
 * Computes one plain-English sentence summarizing the active simulation
 * directly from live result objects. Pure functions, no DOM access,
 * nothing hardcoded: every number comes from the simulation result.
 */

import { detectPeaks, measureRestingPotential } from './hh.js';
import { computeSafetyFactor } from './axon.js';

const MU = '\u03BC'; // micro sign
const DEG = '\u00B0'; // degree sign
const SUP2 = '\u00B2'; // superscript two

function hhTakeaway(result) {
  if (!result) return '';
  const { t, V, params } = result;
  const peaks = detectPeaks(t, V, 0);
  const maxV = Math.max(...V);
  const restWindow = params.pulseStart > 0 ? Math.min(2, params.pulseStart) : 0;
  const resting = restWindow > 0 ? measureRestingPotential(t, V, restWindow) : V[0];
  const current = params.Iext;

  if (peaks.length === 0) {
    if (current <= 0) {
      return `With no injected current the membrane holds its resting potential at ${resting.toFixed(1)} mV and no action potential fires.`;
    }
    const blockNote = params.ttxBlock > 0
      ? ` with ${Math.round(params.ttxBlock * 100)}% of sodium channels blocked by TTX`
      : '';
    return `The ${current} ${MU}A/cm${SUP2} pulse${blockNote} depolarizes the membrane to only ${maxV.toFixed(1)} mV, so no action potential fires.`;
  }

  const peakV = Math.max(...peaks.map((p) => p.voltage));
  const plural = peaks.length === 1 ? '' : 's';
  return `A ${current} ${MU}A/cm${SUP2} pulse at ${params.temperature.toFixed(1)} ${DEG}C fires ${peaks.length} action potential${plural}, peaking at ${peakV.toFixed(1)} mV from a resting ${resting.toFixed(1)} mV.`;
}

function axonTakeaway(result) {
  if (!result) return '';
  const { conductionVelocity, activationTimes, blockOccurred, params } = result;
  const numNodes = params.numNodes;
  const activated = activationTimes.filter((time) => time >= 0).length;
  const myelinPct = Math.round(params.myelinIntegrity * 100);
  const sf = computeSafetyFactor(result);
  const sfText = Number.isFinite(sf) ? sf.toFixed(2) : 'N/A';

  if (blockOccurred || conductionVelocity <= 0) {
    return `At ${myelinPct}% myelin integrity the signal stops after ${activated} of ${numNodes} nodes: conduction block, safety factor ${sfText}.`;
  }
  const reached = activated === numNodes ? `all ${numNodes} nodes` : `${activated} of ${numNodes} nodes`;
  return `At ${myelinPct}% myelin integrity the signal crosses ${reached} at ${conductionVelocity.toFixed(1)} m/s, safety factor ${sfText}.`;
}

function stdpTakeaway(result) {
  if (!result) return '';
  const { weightTrace, finalWeight, totalChange, pairingDt } = result;
  const pairings = weightTrace.length - 1;
  const change = totalChange;

  if (pairings <= 0) {
    return `No pairings have run yet, so the synapse stays at its initial weight of ${finalWeight.toFixed(4)}.`;
  }
  if (Math.abs(change) < 1e-12) {
    return `Pairing the spikes ${pairings} times at the same instant leaves the synapse unchanged at weight ${finalWeight.toFixed(4)}.`;
  }
  if (change > 0) {
    return `With the presynaptic spike ${pairingDt} ms before the postsynaptic spike, ${pairings} pairings strengthen the synapse by +${change.toFixed(4)} (LTP).`;
  }
  return `With the presynaptic spike ${Math.abs(pairingDt)} ms after the postsynaptic spike, ${pairings} pairings weaken the synapse by ${change.toFixed(4)} (LTD).`;
}

/**
 * Build the live takeaway sentence for the active tab.
 * @param {string} tab  One of 'hh', 'axon', 'stdp'.
 * @param {object} results  Map with hhResult, axonResult, stdpResult.
 * @returns {string} One plain-English sentence, or '' if no result yet.
 */
export function buildTakeaway(tab, results = {}) {
  switch (tab) {
    case 'hh': return hhTakeaway(results.hhResult);
    case 'axon': return axonTakeaway(results.axonResult);
    case 'stdp': return stdpTakeaway(results.stdpResult);
    default: return '';
  }
}
