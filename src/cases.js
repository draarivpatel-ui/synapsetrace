/**
 * SynapseTrace - Neurophysiology Diagnostic Case Lab (v9)
 *
 * Additive pure module that turns the live biophysics engines into an
 * active judge-and-student mastery experience. Five authentic
 * electrophysiology / channelopathy / demyelination / plasticity cases
 * are computed LIVE by the real existing solvers (src/hh.js, src/axon.js,
 * src/stdp.js). ZERO hardcoded fake curves: every mystery trace and
 * quantitative clue is derived directly from simulate(), simulateAxon(),
 * and simulatePairingProtocol() output.
 *
 * The pure data-shape helpers (case definitions, trace computation,
 * grading, progress tracking, CSV export) are exported for Node
 * testability. No DOM access in the pure functions. The safe-DOM
 * builders at the bottom use ONLY document.createElement /
 * createElementNS + textContent. No unsafe HTML injection anywhere.
 *
 * All interactive controls are >= 44x44px. Status readouts use
 * aria-live="polite". OWASP-safe CSV export neutralizes leading
 * = + - @ tab CR LF formula characters via the shared sanitizer.
 */

import { simulate, detectPeaks, measureRestingPotential } from './hh.js';
import { simulateAxon, computeSafetyFactor } from './axon.js';
import { simulatePairingProtocol, stdpWindow, STDP_DEFAULTS } from './stdp.js';
import { sanitizeCSVField } from './stdp-window.js';
import {
  COMPARATOR_PROTOCOL, computeTraceMetrics, measureFWHM,
  findStimulusThreshold,
} from './comparator.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const MU = '\u03BC';
const DEG = '\u00B0';
const SUP2 = '\u00B2';
const DELTA = '\u0394';

export const CASES_DISCLAIMER =
  'Educational simulation only. Not for clinical or diagnostic use.';

// ---------- Case definitions ----------

/**
 * Fixed HH protocol shared by the three patch-clamp mystery cases.
 * Matches the comparator protocol so traces are directly comparable.
 */
export const CASES_HH_PROTOCOL = Object.freeze({
  duration: 50,
  dt: 0.01,
  Iext: 10,
  pulseStart: 5,
  pulseDuration: 10,
  Vrest: -65,
  temperature: 6.3,
});

/**
 * Fixed axon protocol for the demyelination mystery case.
 */
export const CASES_AXON_PROTOCOL = Object.freeze({
  numNodes: 11,
  internodeLength: 200,
  axonDiameter: 10,
  myelinIntegrity: 0.3,
  demyelinationStart: 2,
  demyelinationExtent: 3,
});

/**
 * Fixed STDP protocol for the plasticity mystery case.
 */
export const CASES_STDP_PROTOCOL = Object.freeze({
  pairingDt: -10,
  numPairings: 60,
  wInitial: 0.5,
});

/**
 * The five diagnostic cases. Each case defines:
 *   id                 unique stable identifier
 *   title              short display title
 *   scenario           clinical-style vignette shown to the student
 *   solver             which engine computes the mystery trace ('hh' | 'axon' | 'stdp')
 *   simOptions         exact options passed to the real solver
 *   choices            4 mechanistic multiple-choice options (exactly one correct)
 *   mechanismTag       short tag naming the true mechanism
 *   explanationCorrect feedback shown on a correct answer
 *   explanationWrong   feedback shown on an incorrect answer
 *   remediationPreset  where "Inspect Live in Workbench" jumps to
 *   workbench          exact slider values to load in the target tab
 */
export const CASES = Object.freeze([
  Object.freeze({
    id: 'ttx-pufferfish',
    title: 'Case 1: Pufferfish Exposure',
    scenario:
      'A patient presents after consuming improperly prepared pufferfish. ' +
      'Patch-clamp recording shows a blunted action potential peak, an ' +
      'elevated stimulus threshold, but a normal resting potential. ' +
      'Identify the most likely mechanism.',
    solver: 'hh',
    simOptions: Object.freeze({ ...CASES_HH_PROTOCOL, ttxBlock: 0.5 }),
    choices: Object.freeze([
      Object.freeze({ id: 'na-block', label: 'Voltage-gated Na+ channel block (TTX)', correct: true }),
      Object.freeze({ id: 'k-block', label: 'Voltage-gated K+ channel block (TEA)', correct: false }),
      Object.freeze({ id: 'hyperkalemia', label: 'Elevated extracellular K+ (hyperkalemia)', correct: false }),
      Object.freeze({ id: 'demyelination', label: 'Focal demyelination of the axon', correct: false }),
    ]),
    mechanismTag: 'Na+ channel block',
    explanationCorrect:
      'Correct. Tetrodotoxin (TTX) from pufferfish blocks voltage-gated Na+ ' +
      'channels. With fewer Na+ channels available, the AP upstroke is blunted ' +
      '(lower peak), more current is needed to reach threshold (elevated ' +
      'threshold), but the resting potential is unchanged because resting K+ ' +
      'conductance dominates at rest.',
    explanationWrong:
      'Not quite. The blunted peak with elevated threshold but NORMAL resting ' +
      'potential is the classic signature of Na+ channel block. TTX reduces the ' +
      'number of available Na+ channels, weakening the regenerative upstroke ' +
      'without affecting the resting K+ conductance that sets V_rest.',
    remediationPreset: Object.freeze({ tab: 'hh', comparatorPreset: 'ttx' }),
    workbench: Object.freeze({
      tab: 'hh',
      sliders: Object.freeze({ 'hh-current': 10, 'hh-duration': 10, 'hh-start': 5, 'hh-temp': 6.3, 'hh-ttx': 50, 'hh-tea': 0 }),
    }),
  }),
  Object.freeze({
    id: 'tea-k-block',
    title: 'Case 2: Potassium Channel Blockade',
    scenario:
      'A researcher applies a pharmacological agent to a nerve preparation. ' +
      'The action potential is markedly broadened (increased FWHM) and the ' +
      'membrane fires repetitively. Resting potential is slightly depolarized. ' +
      'Identify the most likely mechanism.',
    solver: 'hh',
    simOptions: Object.freeze({ ...CASES_HH_PROTOCOL, teaBlock: 0.5 }),
    choices: Object.freeze([
      Object.freeze({ id: 'na-block', label: 'Voltage-gated Na+ channel block (TTX)', correct: false }),
      Object.freeze({ id: 'k-block', label: 'Voltage-gated K+ channel block (TEA)', correct: true }),
      Object.freeze({ id: 'hypothermia', label: 'Reduced temperature (Q10 slowing)', correct: false }),
      Object.freeze({ id: 'hyperkalemia', label: 'Elevated extracellular K+ (hyperkalemia)', correct: false }),
    ]),
    mechanismTag: 'K+ channel block',
    explanationCorrect:
      'Correct. Tetraethylammonium (TEA) blocks the delayed rectifier K+ ' +
      'channels responsible for AP repolarization. With less K+ efflux, the ' +
      'membrane takes longer to repolarize (broadened FWHM) and the ' +
      'afterhyperpolarization is reduced, permitting repetitive firing.',
    explanationWrong:
      'Not quite. AP broadening with repetitive firing points to impaired ' +
      'repolarization, which means reduced K+ efflux through delayed rectifier ' +
      'channels. TEA blocks these K+ channels, prolonging the AP and reducing ' +
      'the afterhyperpolarization that normally prevents rapid re-firing.',
    remediationPreset: Object.freeze({ tab: 'hh', comparatorPreset: 'tea' }),
    workbench: Object.freeze({
      tab: 'hh',
      sliders: Object.freeze({ 'hh-current': 10, 'hh-duration': 10, 'hh-start': 5, 'hh-temp': 6.3, 'hh-ttx': 0, 'hh-tea': 50 }),
    }),
  }),
  Object.freeze({
    id: 'hyperkalemia-rest',
    title: 'Case 3: Hyperkalemia',
    scenario:
      'A patient with kidney failure has elevated serum potassium. Patch-clamp ' +
      'recording shows a depolarized resting potential (less negative than ' +
      'normal), reduced spike amplitude relative to that depolarized rest, ' +
      'and increased excitability with spontaneous firing. Identify the ' +
      'most likely mechanism.',
    solver: 'hh',
    simOptions: Object.freeze({
      ...CASES_HH_PROTOCOL,
      channelParams: Object.freeze({ EK: -60 }),
    }),
    choices: Object.freeze([
      Object.freeze({ id: 'na-block', label: 'Voltage-gated Na+ channel block (TTX)', correct: false }),
      Object.freeze({ id: 'k-block', label: 'Voltage-gated K+ channel block (TEA)', correct: false }),
      Object.freeze({ id: 'hyperkalemia', label: 'Elevated extracellular K+ shifting E_K (hyperkalemia)', correct: true }),
      Object.freeze({ id: 'demyelination', label: 'Focal demyelination of the axon', correct: false }),
    ]),
    mechanismTag: 'Elevated extracellular K+',
    explanationCorrect:
      'Correct. Elevated extracellular K+ shifts the K+ reversal potential ' +
      '(E_K) to a less negative value. This depolarizes the resting membrane, ' +
      'which partially inactivates Na+ channels (reducing spike amplitude ' +
      'relative to the depolarized resting potential) while bringing the ' +
      'membrane closer to threshold (increasing excitability and causing ' +
      'spontaneous firing).',
    explanationWrong:
      'Not quite. A depolarized resting potential with reduced spike amplitude ' +
      'relative to that depolarized rest, plus hyperexcitability, is the ' +
      'signature of elevated extracellular K+. The shifted E_K depolarizes ' +
      'V_rest, causing partial Na+ channel inactivation (smaller spikes ' +
      'relative to rest) while bringing the membrane closer to threshold ' +
      '(spontaneous firing).',
    remediationPreset: Object.freeze({ tab: 'hh', comparatorPreset: 'hyperkalemia' }),
    workbench: Object.freeze({
      tab: 'hh',
      sliders: Object.freeze({ 'hh-current': 10, 'hh-duration': 10, 'hh-start': 5, 'hh-temp': 6.3, 'hh-ttx': 0, 'hh-tea': 0 }),
    }),
  }),
  Object.freeze({
    id: 'focal-demyelination',
    title: 'Case 4: Focal Demyelination Conduction Block',
    scenario:
      'A patient with multiple sclerosis shows focal myelin loss across three ' +
      'internodes. Nerve conduction studies reveal a propagation break at the ' +
      'lesion: the demyelinated mid-axon nodes fail to fire while distal ' +
      'myelinated nodes still activate, conduction velocity drops to zero, ' +
      'and the safety factor falls below 1. Identify the most likely mechanism.',
    solver: 'axon',
    simOptions: Object.freeze({ ...CASES_AXON_PROTOCOL }),
    choices: Object.freeze([
      Object.freeze({ id: 'na-block', label: 'Voltage-gated Na+ channel block (TTX)', correct: false }),
      Object.freeze({ id: 'demyelination', label: 'Focal demyelination causing conduction block', correct: true }),
      Object.freeze({ id: 'hyperkalemia', label: 'Elevated extracellular K+ (hyperkalemia)', correct: false }),
      Object.freeze({ id: 'stdp-ltd', label: 'Spike-timing-dependent LTD at the synapse', correct: false }),
    ]),
    mechanismTag: 'Focal demyelination',
    explanationCorrect:
      'Correct. Focal demyelination increases internodal capacitance and leak ' +
      'conductance, shunting the axial current across the lesion. When the ' +
      'safety factor drops below 1, the demyelinated mid-axon nodes cannot ' +
      'reach threshold and conduction fails across the lesion, exactly as ' +
      'seen in multiple sclerosis.',
    explanationWrong:
      'Not quite. Conduction block localized to a focal lesion with safety ' +
      'factor below 1 is the hallmark of demyelination. Lost myelin increases ' +
      'internodal capacitance and leak, shunting current so the demyelinated ' +
      'mid-axon nodes at the lesion never reach threshold while distal ' +
      'myelinated nodes can still fire. This is the cellular basis of MS ' +
      'conduction failure.',
    remediationPreset: Object.freeze({ tab: 'axon' }),
    workbench: Object.freeze({
      tab: 'axon',
      sliders: Object.freeze({ 'axon-nodes': 11, 'axon-internode': 200, 'axon-diameter': 10, 'axon-myelin': 30, 'axon-demy-start': 2, 'axon-demy-extent': 3 }),
    }),
  }),
  Object.freeze({
    id: 'stdp-ltd-inversion',
    title: 'Case 5: Post-Before-Pre Spike Timing Inversion',
    scenario:
      'A neuroscientist pairs pre- and postsynaptic spikes 60 times. When the ' +
      'postsynaptic spike fires 10 ms BEFORE the presynaptic spike (negative ' +
      'pairing interval), the synaptic weight decreases from 0.50 to about ' +
      '0.27. When the order is reversed (pre before post), the weight ' +
      'increases. Identify the plasticity rule at work.',
    solver: 'stdp',
    simOptions: Object.freeze({ ...CASES_STDP_PROTOCOL }),
    choices: Object.freeze([
      Object.freeze({ id: 'ltp', label: 'Long-term potentiation (LTP): pre before post strengthens', correct: false }),
      Object.freeze({ id: 'ltd', label: 'Long-term depression (LTD): post before pre weakens (STDP)', correct: true }),
      Object.freeze({ id: 'no-plasticity', label: 'No plasticity: timing has no effect on weight', correct: false }),
      Object.freeze({ id: 'na-block', label: 'Voltage-gated Na+ channel block', correct: false }),
    ]),
    mechanismTag: 'STDP LTD (post-before-pre)',
    explanationCorrect:
      'Correct. This is the classic Bi and Poo (1998) STDP window. When the ' +
      'postsynaptic spike precedes the presynaptic spike (dt < 0), the synapse ' +
      'undergoes LTD (depression). When pre precedes post (dt > 0), it ' +
      'undergoes LTP (potentiation). The asymmetric exponential window ' +
      'explains both directions from one rule.',
    explanationWrong:
      'Not quite. The weight DECREASES when post fires before pre (dt < 0) and ' +
      'INCREASES when pre fires before post (dt > 0). This bidirectional, ' +
      'timing-dependent change is the defining feature of spike-timing-dependent ' +
      'plasticity (STDP), first characterized by Bi and Poo (1998). The ' +
      'post-before-pre ordering drives LTD.',
    remediationPreset: Object.freeze({ tab: 'stdp' }),
    workbench: Object.freeze({
      tab: 'stdp',
      sliders: Object.freeze({ 'stdp-aplus': 0.005, 'stdp-aminus': 0.00525, 'stdp-tauplus': 17, 'stdp-tauminus': 34, 'stdp-dt': -10, 'stdp-pairings': 60 }),
    }),
  }),
]);

/**
 * Look up a case by id.
 *
 * @param {string} caseId
 * @returns {object|null} frozen case or null when unknown
 */
export function getCase(caseId) {
  return CASES.find((c) => c.id === caseId) || null;
}

// ---------- Live trace computation (pure, Node-testable) ----------

/**
 * Compute the mystery trace and quantitative clues for one case by
 * calling the real solver. Fully deterministic: same case id always
 * produces byte-identical output.
 *
 * @param {string} caseId  id from CASES
 * @returns {object|null} trace data + clues, or null for unknown case
 */
export function computeCaseTrace(caseId) {
  const c = getCase(caseId);
  if (!c) return null;

  switch (c.solver) {
    case 'hh': return computeHHCaseTrace(c);
    case 'axon': return computeAxonCaseTrace(c);
    case 'stdp': return computeSTDPCaseTrace(c);
    default: return null;
  }
}

/**
 * Compute the HH patch-clamp mystery trace and clues.
 * Runs the real simulate() solver and the real metric functions.
 */
function computeHHCaseTrace(c) {
  const result = simulate(c.simOptions);
  const metrics = computeTraceMetrics(result);
  const threshold = findStimulusThreshold(c.simOptions);

  // Baseline for delta clues
  const baselineResult = simulate({ ...CASES_HH_PROTOCOL });
  const baselineMetrics = computeTraceMetrics(baselineResult);
  const baselineThreshold = findStimulusThreshold({ ...CASES_HH_PROTOCOL });

  const clues = [
    {
      label: 'Resting potential',
      value: metrics.restingMv.toFixed(1) + ' mV',
      delta: (metrics.restingMv - baselineMetrics.restingMv >= 0 ? '+' : '') +
        (metrics.restingMv - baselineMetrics.restingMv).toFixed(1) + ' mV vs normal',
    },
    {
      label: 'AP peak amplitude',
      value: metrics.peakMv.toFixed(1) + ' mV',
      delta: (metrics.peakMv - baselineMetrics.peakMv >= 0 ? '+' : '') +
        (metrics.peakMv - baselineMetrics.peakMv).toFixed(1) + ' mV vs normal',
    },
    {
      label: 'AP width (FWHM)',
      value: metrics.fwhmMs === null ? 'n/a' : metrics.fwhmMs.toFixed(2) + ' ms',
      delta: (metrics.fwhmMs !== null && baselineMetrics.fwhmMs !== null)
        ? ((metrics.fwhmMs - baselineMetrics.fwhmMs >= 0 ? '+' : '') +
           (metrics.fwhmMs - baselineMetrics.fwhmMs).toFixed(2) + ' ms vs normal')
        : 'n/a',
    },
    {
      label: 'Spike count',
      value: String(metrics.spikeCount),
      delta: (metrics.spikeCount - baselineMetrics.spikeCount >= 0 ? '+' : '') +
        String(metrics.spikeCount - baselineMetrics.spikeCount) + ' vs normal',
    },
    {
      label: 'Stimulus threshold',
      value: threshold === null ? 'none (no AP)' : threshold.toFixed(2) + ' ' + MU + 'A/cm' + SUP2,
      delta: (threshold !== null && baselineThreshold !== null)
        ? ((threshold - baselineThreshold >= 0 ? '+' : '') +
           (threshold - baselineThreshold).toFixed(2) + ' vs normal')
        : 'n/a',
    },
  ];

  return {
    caseId: c.id,
    solver: 'hh',
    traceType: 'voltage',
    t: result.t,
    V: result.V,
    metrics,
    threshold,
    clues,
    xLabel: 'Time (ms)',
    yLabel: 'V (mV)',
  };
}

/**
 * Compute the axon mystery trace and clues.
 * Runs the real simulateAxon() solver.
 */
function computeAxonCaseTrace(c) {
  const result = simulateAxon(c.simOptions);
  const sf = computeSafetyFactor(result);
  const activated = result.activationTimes.filter((t) => t >= 0).length;

  // Healthy baseline for delta clues
  const healthyResult = simulateAxon({
    ...CASES_AXON_PROTOCOL,
    myelinIntegrity: 1.0,
    demyelinationStart: -1,
    demyelinationExtent: 0,
  });
  const healthySF = computeSafetyFactor(healthyResult);
  const healthyActivated = healthyResult.activationTimes.filter((t) => t >= 0).length;

  const clues = [
    {
      label: 'Conduction velocity',
      value: result.blockOccurred || result.conductionVelocity <= 0
        ? 'Block (0 m/s)'
        : result.conductionVelocity.toFixed(1) + ' m/s',
      delta: result.blockOccurred
        ? 'vs ' + healthyResult.conductionVelocity.toFixed(1) + ' m/s healthy'
        : 'vs ' + healthyResult.conductionVelocity.toFixed(1) + ' m/s healthy',
    },
    {
      label: 'Nodes activated',
      value: activated + ' / ' + result.params.numNodes,
      delta: (activated - healthyActivated) + ' vs healthy',
    },
    {
      label: 'Conduction block',
      value: result.blockOccurred ? 'YES' : 'No',
      delta: result.blockOccurred ? 'propagation break at lesion' : 'full propagation',
    },
    {
      label: 'Safety factor (min)',
      value: Number.isFinite(sf) ? sf.toFixed(2) : 'N/A',
      delta: Number.isFinite(sf) && Number.isFinite(healthySF)
        ? (sf - healthySF >= 0 ? '+' : '') + (sf - healthySF).toFixed(2) + ' vs healthy'
        : 'n/a',
    },
  ];

  return {
    caseId: c.id,
    solver: 'axon',
    traceType: 'node-voltages',
    t: result.t,
    nodeVoltages: result.nodeVoltages,
    activationTimes: result.activationTimes,
    conductionVelocity: result.conductionVelocity,
    blockOccurred: result.blockOccurred,
    safetyFactor: sf,
    clues,
    xLabel: 'Time (ms)',
    yLabel: 'V (mV)',
  };
}

/**
 * Compute the STDP mystery trace and clues.
 * Runs the real simulatePairingProtocol() solver.
 */
function computeSTDPCaseTrace(c) {
  const result = simulatePairingProtocol({
    pairingDt: c.simOptions.pairingDt,
    numPairings: c.simOptions.numPairings,
    wInitial: c.simOptions.wInitial,
  });

  const singleDW = stdpWindow(c.simOptions.pairingDt, {});
  const oppositeDW = stdpWindow(-c.simOptions.pairingDt, {});

  const clues = [
    {
      label: 'Pairing interval ' + DELTA + 't',
      value: (c.simOptions.pairingDt > 0 ? '+' : '') + c.simOptions.pairingDt + ' ms',
      delta: c.simOptions.pairingDt < 0 ? 'post before pre' : 'pre before post',
    },
    {
      label: 'Single-pair ' + DELTA + 'w',
      value: (singleDW > 0 ? '+' : '') + singleDW.toFixed(6),
      delta: singleDW < 0 ? 'depression (LTD)' : singleDW > 0 ? 'potentiation (LTP)' : 'none',
    },
    {
      label: 'Initial weight',
      value: c.simOptions.wInitial.toFixed(4),
      delta: 'starting synaptic strength',
    },
    {
      label: 'Final weight (' + c.simOptions.numPairings + ' pairings)',
      value: result.finalWeight.toFixed(4),
      delta: (result.totalChange > 0 ? '+' : '') + result.totalChange.toFixed(4) + ' total change',
    },
    {
      label: 'Opposite timing ' + DELTA + 't=' + (c.simOptions.pairingDt > 0 ? '+' : '') + (-c.simOptions.pairingDt) + ' ms',
      value: (oppositeDW > 0 ? '+' : '') + oppositeDW.toFixed(6),
      delta: oppositeDW < 0 ? 'would depress' : oppositeDW > 0 ? 'would potentiate' : 'no change',
    },
  ];

  return {
    caseId: c.id,
    solver: 'stdp',
    traceType: 'weight',
    pairingIndex: result.pairingIndex,
    weightTrace: result.weightTrace,
    finalWeight: result.finalWeight,
    totalChange: result.totalChange,
    singleDW,
    clues,
    xLabel: 'Pairing #',
    yLabel: 'Synaptic weight',
  };
}

// ---------- Grading (pure, Node-testable) ----------

/**
 * Grade a student's answer to a diagnostic case.
 * Pure function: no side effects, fully deterministic.
 *
 * @param {string} caseId    id from CASES
 * @param {string} choiceId  id of the selected choice
 * @returns {{correct:boolean, score:number, explanation:string,
 *   mechanismTag:string, remediationPreset:object}|null}
 *   Grading result or null for unknown case/choice
 */
export function gradeCaseAttempt(caseId, choiceId) {
  const c = getCase(caseId);
  if (!c) return null;
  const choice = c.choices.find((ch) => ch.id === choiceId);
  if (!choice) return null;

  const correct = choice.correct === true;
  return {
    correct,
    score: correct ? 100 : 0,
    explanation: correct ? c.explanationCorrect : c.explanationWrong,
    mechanismTag: c.mechanismTag,
    remediationPreset: c.remediationPreset,
  };
}

// ---------- Progress / mastery tracking ----------

const PROGRESS_STORAGE_KEY = 'synapsetrace-cases-progress-v9';

/**
 * In-memory progress store. Mirrors to localStorage when available.
 * Shape: { [caseId]: { attempts: number, correct: boolean, score: number } }
 */
const progressStore = {};

/**
 * Record a case attempt in the progress store and persist to localStorage.
 * Safe: localStorage access is wrapped in try/catch (private browsing, etc).
 *
 * @param {string} caseId
 * @param {boolean} correct
 * @param {number} score
 */
export function recordCaseResult(caseId, correct, score) {
  if (!getCase(caseId)) return;
  const prev = progressStore[caseId] || { attempts: 0, correct: false, score: 0 };
  progressStore[caseId] = {
    attempts: prev.attempts + 1,
    correct: prev.correct || correct,
    score: Math.max(prev.score, score),
  };
  saveProgressToStorage();
}

/**
 * Get the full progress map (copy, not live reference).
 *
 * @returns {object} map of caseId -> { attempts, correct, score }
 */
export function getCaseProgress() {
  return JSON.parse(JSON.stringify(progressStore));
}

/**
 * Check whether a case has been answered correctly at least once.
 *
 * @param {string} caseId
 * @returns {boolean}
 */
export function isCaseCompleted(caseId) {
  return !!(progressStore[caseId] && progressStore[caseId].correct);
}

/**
 * Count how many of the 5 cases have been completed.
 *
 * @returns {number} 0..5
 */
export function getCompletedCount() {
  return CASES.filter((c) => isCaseCompleted(c.id)).length;
}

/**
 * Reset all progress (in-memory and persisted).
 */
export function resetCaseProgress() {
  for (const key of Object.keys(progressStore)) {
    delete progressStore[key];
  }
  saveProgressToStorage();
}

/**
 * Persist progress to localStorage. Safe: try/catch around all access.
 */
export function saveProgressToStorage() {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(progressStore));
    }
  } catch (e) {
    // localStorage unavailable (private browsing, quota, etc): in-memory only
  }
}

/**
 * Load progress from localStorage into the in-memory store.
 * Safe: try/catch around all access, validates shape on load.
 */
export function loadProgressFromStorage() {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(PROGRESS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          for (const c of CASES) {
            const entry = parsed[c.id];
            if (entry && typeof entry === 'object' &&
                typeof entry.attempts === 'number' &&
                typeof entry.correct === 'boolean' &&
                typeof entry.score === 'number') {
              progressStore[c.id] = {
                attempts: entry.attempts,
                correct: entry.correct,
                score: entry.score,
              };
            }
          }
        }
      }
    }
  } catch (e) {
    // Corrupt or unavailable storage: start fresh
  }
}

// ---------- OWASP-safe CSV export ----------

/**
 * Build an OWASP-safe CSV scorecard of all case attempts.
 * Every field passes through sanitizeCSVField() which neutralizes
 * leading = + - @ tab CR LF formula characters and applies RFC 4180
 * quoting.
 *
 * @returns {string} CSV content
 */
export function exportCasesCsv() {
  const lines = [];
  lines.push('# SynapseTrace Neurophysiology Diagnostic Case Lab (v9)');
  lines.push('# ' + sanitizeCSVField(CASES_DISCLAIMER));
  lines.push('# ' + sanitizeCSVField('All mystery traces computed live from the real biophysics solvers; zero fabricated numbers.'));
  lines.push('');
  lines.push([
    sanitizeCSVField('case_id'),
    sanitizeCSVField('case_title'),
    sanitizeCSVField('attempts'),
    sanitizeCSVField('completed'),
    sanitizeCSVField('best_score'),
    sanitizeCSVField('mechanism_tag'),
  ].join(','));

  for (const c of CASES) {
    const prog = progressStore[c.id] || { attempts: 0, correct: false, score: 0 };
    lines.push([
      sanitizeCSVField(c.id),
      sanitizeCSVField(c.title),
      sanitizeCSVField(String(prog.attempts)),
      sanitizeCSVField(prog.correct ? 'yes' : 'no'),
      sanitizeCSVField(String(prog.score)),
      sanitizeCSVField(c.mechanismTag),
    ].join(','));
  }

  lines.push('');
  lines.push('# ' + sanitizeCSVField('Summary') + ',' +
    sanitizeCSVField(getCompletedCount() + ' of ' + CASES.length + ' cases completed'));

  return lines.join('\n');
}

// ---------- Chart model (pure data, Node-testable) ----------

/**
 * Build a pure-data chart model for a case mystery trace SVG.
 * Handles voltage traces (HH), node voltage traces (axon), and
 * weight traces (STDP). Traces are downsampled for display only.
 *
 * @param {object} trace  output of computeCaseTrace()
 * @param {number} [width=720]    SVG viewBox width
 * @param {number} [height=360]   SVG viewBox height
 * @param {number} [maxPoints=600] max displayed points per trace
 * @returns {object|null} chart model or null for unknown trace type
 */
export function buildCaseChartModel(trace, width = 720, height = 360, maxPoints = 600) {
  if (!trace) return null;

  const padding = { top: 20, right: 20, bottom: 44, left: 60 };
  const plotW = width - padding.left - padding.right;
  const plotH = height - padding.top - padding.bottom;

  if (trace.traceType === 'voltage') {
    const { t, V } = trace;
    const tMax = t[t.length - 1];
    let vMin = Infinity, vMax = -Infinity;
    for (let i = 0; i < V.length; i++) {
      if (V[i] < vMin) vMin = V[i];
      if (V[i] > vMax) vMax = V[i];
    }
    vMin -= 5;
    vMax += 5;

    const toX = (time) => padding.left + (time / (tMax || 1)) * plotW;
    const toY = (v) => padding.top + (1 - (v - vMin) / ((vMax - vMin) || 1)) * plotH;

    const step = Math.max(1, Math.ceil(t.length / maxPoints));
    const points = [];
    for (let i = 0; i < t.length; i += step) {
      points.push({ x: toX(t[i]), y: toY(V[i]) });
    }
    const last = t.length - 1;
    if ((t.length - 1) % step !== 0) {
      points.push({ x: toX(t[last]), y: toY(V[last]) });
    }

    return {
      width, height, padding, plotW, plotH,
      traceType: 'voltage',
      xMin: 0, xMax: tMax, yMin: vMin, yMax: vMax,
      points,
      xLabel: trace.xLabel,
      yLabel: trace.yLabel,
      toX, toY,
    };
  }

  if (trace.traceType === 'node-voltages') {
    const { t, nodeVoltages } = trace;
    const tMax = t[t.length - 1];
    let vMin = Infinity, vMax = -Infinity;
    for (const nv of nodeVoltages) {
      for (let i = 0; i < nv.length; i++) {
        if (nv[i] < vMin) vMin = nv[i];
        if (nv[i] > vMax) vMax = nv[i];
      }
    }
    vMin = Math.min(vMin - 5, -80);
    vMax = Math.max(vMax + 5, 40);

    const toX = (time) => padding.left + (time / (tMax || 1)) * plotW;
    const toY = (v) => padding.top + (1 - (v - vMin) / ((vMax - vMin) || 1)) * plotH;

    const step = Math.max(1, Math.ceil(t.length / maxPoints));
    const traces = nodeVoltages.map((nv, nodeIdx) => {
      const pts = [];
      for (let i = 0; i < t.length; i += step) {
        pts.push({ x: toX(t[i]), y: toY(nv[i]) });
      }
      const last = t.length - 1;
      if ((t.length - 1) % step !== 0) {
        pts.push({ x: toX(t[last]), y: toY(nv[last]) });
      }
      const frac = nodeVoltages.length > 1 ? nodeIdx / (nodeVoltages.length - 1) : 0;
      const r = Math.round(14 + frac * 230);
      const g = Math.round(165 - frac * 100);
      const b = Math.round(233 - frac * 180);
      return { nodeIdx, points: pts, color: 'rgb(' + r + ',' + g + ',' + b + ')' };
    });

    return {
      width, height, padding, plotW, plotH,
      traceType: 'node-voltages',
      xMin: 0, xMax: tMax, yMin: vMin, yMax: vMax,
      traces,
      xLabel: trace.xLabel,
      yLabel: trace.yLabel,
      toX, toY,
    };
  }

  if (trace.traceType === 'weight') {
    const { pairingIndex, weightTrace } = trace;
    const xMax = pairingIndex[pairingIndex.length - 1];
    let wMin = Infinity, wMax = -Infinity;
    for (let i = 0; i < weightTrace.length; i++) {
      if (weightTrace[i] < wMin) wMin = weightTrace[i];
      if (weightTrace[i] > wMax) wMax = weightTrace[i];
    }
    wMin = Math.max(0, wMin - 0.05);
    wMax = Math.min(1, wMax + 0.05);

    const toX = (idx) => padding.left + (idx / (xMax || 1)) * plotW;
    const toY = (w) => padding.top + (1 - (w - wMin) / ((wMax - wMin) || 1)) * plotH;

    const points = pairingIndex.map((idx, i) => ({
      x: toX(idx),
      y: toY(weightTrace[i]),
    }));

    return {
      width, height, padding, plotW, plotH,
      traceType: 'weight',
      xMin: 0, xMax, yMin: wMin, yMax: wMax,
      points,
      xLabel: trace.xLabel,
      yLabel: trace.yLabel,
      toX, toY,
    };
  }

  return null;
}

// ---------- Safe-DOM builders (browser only) ----------

/**
 * Create an SVG element with attributes and optional text content.
 * Safe: uses createElementNS and textContent only.
 */
function svgEl(tag, attrs = {}, text = null) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  if (text !== null) el.textContent = text;
  return el;
}

/**
 * Build the mystery trace SVG for a case.
 * All elements created via createElementNS. No unsafe HTML string parsing.
 *
 * @param {object} model  chart model from buildCaseChartModel()
 * @returns {SVGSVGElement|null} the constructed SVG element or null
 */
export function buildCaseChartSVG(model) {
  if (!model) return null;

  const { width, height, padding, plotW, plotH, xMin, xMax, yMin, yMax } = model;

  const svg = svgEl('svg', {
    viewBox: '0 0 ' + width + ' ' + height,
    role: 'img',
    'aria-label': 'Mystery trace: ' + model.yLabel + ' versus ' + model.xLabel,
    class: 'case-chart-svg',
  });

  const plotRight = padding.left + plotW;
  const plotBottom = padding.top + plotH;

  // ----- Grid lines and axis labels -----
  const gridGroup = svgEl('g', { class: 'case-grid' });

  const xTicks = 5;
  for (let i = 0; i <= xTicks; i++) {
    const val = xMin + (i / xTicks) * (xMax - xMin);
    const x = padding.left + (i / xTicks) * plotW;
    gridGroup.appendChild(svgEl('line', {
      x1: x, y1: padding.top, x2: x, y2: plotBottom,
      class: 'case-grid-line',
    }));
    gridGroup.appendChild(svgEl('text', {
      x, y: plotBottom + 18,
      class: 'case-axis-label',
      'text-anchor': 'middle',
    }, formatTick(val)));
  }

  const yTicks = 5;
  for (let i = 0; i <= yTicks; i++) {
    const val = yMin + (i / yTicks) * (yMax - yMin);
    const y = plotBottom - (i / yTicks) * plotH;
    gridGroup.appendChild(svgEl('line', {
      x1: padding.left, y1: y, x2: plotRight, y2: y,
      class: 'case-grid-line',
    }));
    gridGroup.appendChild(svgEl('text', {
      x: padding.left - 8, y: y + 4,
      class: 'case-axis-label',
      'text-anchor': 'end',
    }, formatTick(val)));
  }

  // Zero reference line if in range
  if (yMin < 0 && yMax > 0) {
    const zeroY = plotBottom - ((0 - yMin) / (yMax - yMin)) * plotH;
    gridGroup.appendChild(svgEl('line', {
      x1: padding.left, y1: zeroY, x2: plotRight, y2: zeroY,
      class: 'case-zero-line',
    }));
  }

  // Axis lines
  gridGroup.appendChild(svgEl('line', {
    x1: padding.left, y1: padding.top,
    x2: padding.left, y2: plotBottom,
    class: 'case-axis-line',
  }));
  gridGroup.appendChild(svgEl('line', {
    x1: padding.left, y1: plotBottom,
    x2: plotRight, y2: plotBottom,
    class: 'case-axis-line',
  }));

  // Axis titles
  gridGroup.appendChild(svgEl('text', {
    x: padding.left + plotW / 2, y: height - 6,
    class: 'case-axis-title', 'text-anchor': 'middle',
  }, model.xLabel));
  gridGroup.appendChild(svgEl('text', {
    x: 16, y: padding.top + plotH / 2,
    class: 'case-axis-title', 'text-anchor': 'middle',
    transform: 'rotate(-90 16 ' + (padding.top + plotH / 2) + ')',
  }, model.yLabel));

  svg.appendChild(gridGroup);

  // ----- Trace paths -----
  const toPath = (points) => {
    let d = '';
    for (let i = 0; i < points.length; i++) {
      d += (i === 0 ? 'M' : 'L') + points[i].x.toFixed(1) + ' ' + points[i].y.toFixed(1) + ' ';
    }
    return d.trim();
  };

  if (model.traceType === 'voltage' || model.traceType === 'weight') {
    svg.appendChild(svgEl('path', {
      d: toPath(model.points),
      class: 'case-trace-primary',
      fill: 'none',
    }));
  } else if (model.traceType === 'node-voltages') {
    for (const tr of model.traces) {
      svg.appendChild(svgEl('path', {
        d: toPath(tr.points),
        class: 'case-trace-node',
        fill: 'none',
        stroke: tr.color,
      }));
    }
  }

  return svg;
}

/**
 * Format a tick value for axis labels.
 */
function formatTick(val) {
  if (Math.abs(val) < 1e-9) return '0';
  const abs = Math.abs(val);
  let out;
  if (abs >= 1000) out = (val / 1000).toFixed(0) + 'k';
  else if (abs >= 10) out = val.toFixed(0);
  else if (abs >= 1) out = val.toFixed(1);
  else if (abs >= 0.05) out = val.toFixed(2);
  else if (abs >= 0.01) out = val.toFixed(3);
  else out = val.toFixed(4);
  return /^-0(?:\.0+)?k?$/.test(out) ? '0' : out;
}

/**
 * Build the case selector pill row (each pill >= 44x44px).
 * Uses createElement + textContent only.
 *
 * @param {string} selectedId   currently selected case id
 * @param {object} callbacks    { onSelect(caseId) }
 * @returns {HTMLDivElement} container with case pills
 */
export function buildCaseSelector(selectedId, callbacks = {}) {
  const container = document.createElement('div');
  container.className = 'case-selector';
  container.setAttribute('role', 'group');
  container.setAttribute('aria-label', 'Diagnostic case selector');

  for (let i = 0; i < CASES.length; i++) {
    const c = CASES[i];
    const completed = isCaseCompleted(c.id);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'case-pill' +
      (c.id === selectedId ? ' active' : '') +
      (completed ? ' completed' : '');
    btn.setAttribute('aria-pressed', c.id === selectedId ? 'true' : 'false');
    btn.setAttribute('data-case', c.id);

    const numSpan = document.createElement('span');
    numSpan.className = 'case-pill-num';
    numSpan.textContent = 'Case ' + (i + 1);

    const badgeSpan = document.createElement('span');
    badgeSpan.className = 'case-pill-badge';
    badgeSpan.textContent = completed ? 'Solved' : 'Open';

    btn.appendChild(numSpan);
    btn.appendChild(badgeSpan);

    btn.addEventListener('click', () => {
      if (callbacks.onSelect) callbacks.onSelect(c.id);
    });

    container.appendChild(btn);
  }

  return container;
}

/**
 * Build the multiple-choice answer buttons (each >= 44px tall).
 * Uses createElement + textContent only.
 *
 * @param {object} c          case definition from CASES
 * @param {string|null} chosenId  previously chosen choice id (for retry state)
 * @param {object} callbacks  { onAnswer(choiceId) }
 * @returns {HTMLDivElement} container with choice buttons
 */
export function buildCaseChoices(c, chosenId, callbacks = {}) {
  const container = document.createElement('div');
  container.className = 'case-choices';
  container.setAttribute('role', 'group');
  container.setAttribute('aria-label', 'Answer choices for ' + c.title);

  for (const choice of c.choices) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'case-choice-btn' + (choice.id === chosenId ? ' chosen' : '');
    btn.setAttribute('data-choice', choice.id);
    btn.textContent = choice.label;

    btn.addEventListener('click', () => {
      if (callbacks.onAnswer) callbacks.onAnswer(choice.id);
    });

    container.appendChild(btn);
  }

  return container;
}

/**
 * Build the quantitative clues table.
 * Uses createElement + textContent only.
 *
 * @param {Array} clues  array of { label, value, delta }
 * @returns {HTMLTableElement} the constructed table
 */
export function buildCaseCluesTable(clues) {
  const table = document.createElement('table');
  table.className = 'case-clues-table';

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const h of ['Clue', 'Value', 'vs Normal']) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = h;
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (const clue of clues) {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = clue.label;
    tr.appendChild(th);
    const tdValue = document.createElement('td');
    tdValue.textContent = clue.value;
    tr.appendChild(tdValue);
    const tdDelta = document.createElement('td');
    tdDelta.textContent = clue.delta;
    tr.appendChild(tdDelta);
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);

  return table;
}

/**
 * Build the feedback panel shown after answering.
 * Uses createElement + textContent only. aria-live="polite".
 *
 * @param {object} grade  output of gradeCaseAttempt()
 * @param {object} c      case definition
 * @param {object} callbacks  { onInspectWorkbench() }
 * @returns {HTMLDivElement} feedback panel element
 */
export function buildCaseFeedback(grade, c, callbacks = {}) {
  const container = document.createElement('div');
  container.className = 'case-feedback' + (grade.correct ? ' correct' : ' incorrect');
  container.setAttribute('role', 'status');
  container.setAttribute('aria-live', 'polite');

  const badge = document.createElement('span');
  badge.className = 'case-feedback-badge';
  badge.textContent = grade.correct ? 'Correct' : 'Not quite';
  container.appendChild(badge);

  const mechanism = document.createElement('span');
  mechanism.className = 'case-feedback-mechanism';
  mechanism.textContent = 'Mechanism: ' + grade.mechanismTag;
  container.appendChild(mechanism);

  const explanation = document.createElement('p');
  explanation.className = 'case-feedback-explanation';
  explanation.textContent = grade.explanation;
  container.appendChild(explanation);

  const actions = document.createElement('div');
  actions.className = 'case-feedback-actions';

  const inspectBtn = document.createElement('button');
  inspectBtn.type = 'button';
  inspectBtn.className = 'btn btn-primary case-inspect-btn';
  inspectBtn.textContent = 'Inspect Live in Workbench';
  inspectBtn.addEventListener('click', () => {
    if (callbacks.onInspectWorkbench) callbacks.onInspectWorkbench();
  });
  actions.appendChild(inspectBtn);

  container.appendChild(actions);

  return container;
}
