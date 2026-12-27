/**
 * SynapseTrace - Pharmacology & Channelopathy Patch-Clamp Comparator (v8)
 *
 * Additive pure module that runs the existing src/hh.js Hodgkin-Huxley
 * RK4 solver twice under an identical current-clamp protocol: once as the
 * normal baseline and once under a clickable pharmacology/channelopathy
 * perturbation (TTX partial Na+ block, TEA partial K+ block, hyperkalemia
 * elevated extracellular K+, mild hypothermia Q10 slowing). It then
 * computes exact peak amplitude (mV), action-potential width (FWHM ms),
 * spike count, and stimulus threshold (uA/cm^2, deterministic bisection
 * on the real solver) for both traces and reports the deltas.
 *
 * ZERO fabricated numbers: every value comes directly from simulate() and
 * detectPeaks() in src/hh.js. The pre-existing solver math is never
 * altered; presets only pass parameter overrides the solver already
 * accepts (ttxBlock, teaBlock, temperature, channelParams.EK).
 *
 * The SVG overlay chart is built with ONLY document.createElementNS +
 * textContent. No unsafe HTML injection with dynamic data anywhere.
 * All interactive controls are >= 44x44px. The status readout uses
 * aria-live="polite". OWASP-safe CSV export neutralizes leading
 * = + - @ tab CR LF formula characters.
 *
 * This module is imported by app.js (browser). The pure data-shape
 * helpers are exported for Node testability. No DOM access in the
 * pure functions: fully testable in Node.
 */

import { simulate, detectPeaks, measureRestingPotential } from './hh.js';
import { sanitizeCSVField } from './stdp-window.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const MU = '\u03BC';
const DEG = '\u00B0';

export const COMPARATOR_DISCLAIMER =
  'Educational simulation only. Not for clinical or diagnostic use.';

/**
 * Fixed current-clamp protocol shared by the baseline and perturbed runs.
 * Matches the app default HH tab configuration so the comparator overlay
 * is directly comparable to the main patch-clamp plot.
 */
export const COMPARATOR_PROTOCOL = Object.freeze({
  duration: 50,      // ms
  dt: 0.01,          // ms
  Iext: 10,          // uA/cm^2
  pulseStart: 5,     // ms
  pulseDuration: 10, // ms
  Vrest: -65,        // mV
  temperature: 6.3,  // degC (standard HH temperature)
});

/**
 * Deterministic bisection search bounds for the stimulus threshold
 * (rheobase-style minimum current that elicits at least one AP).
 */
export const COMPARATOR_THRESHOLD_SEARCH = Object.freeze({
  minCurrent: 0,    // uA/cm^2
  maxCurrent: 100,  // uA/cm^2
  iterations: 20,   // bisection steps (precision ~0.0001 uA/cm^2)
});

// ---------- Clickable presets ----------

/**
 * Five clickable perturbation presets. Each overrides only parameters
 * the existing simulate() solver already accepts; solver math untouched.
 */
export const COMPARATOR_PRESETS = Object.freeze([
  Object.freeze({
    id: 'baseline',
    label: 'Normal Baseline',
    short: 'Baseline',
    tag: 'Control',
    description: 'Unperturbed Hodgkin-Huxley membrane at 6.3 degC with no channel block.',
    overrides: Object.freeze({}),
  }),
  Object.freeze({
    id: 'ttx',
    label: 'TTX Partial Na+ Block',
    short: 'TTX 50%',
    tag: 'Na+ block',
    description: 'Tetrodotoxin blocks 50% of voltage-gated Na+ channels (ttxBlock = 0.5).',
    overrides: Object.freeze({ ttxBlock: 0.5 }),
  }),
  Object.freeze({
    id: 'tea',
    label: 'TEA Partial K+ Block',
    short: 'TEA 50%',
    tag: 'K+ block',
    description: 'Tetraethylammonium blocks 50% of voltage-gated K+ channels (teaBlock = 0.5).',
    overrides: Object.freeze({ teaBlock: 0.5 }),
  }),
  Object.freeze({
    id: 'hyperkalemia',
    label: 'Hyperkalemia Elevated Extracellular K+',
    short: 'High K+',
    tag: 'Channelopathy',
    description: 'Elevated extracellular K+ shifts the K+ reversal potential from -77 mV to -60 mV (EK = -60).',
    overrides: Object.freeze({ channelParams: Object.freeze({ EK: -60 }) }),
  }),
  Object.freeze({
    id: 'hypothermia',
    label: 'Mild Hypothermia Q10 Slowing',
    short: 'Hypothermia',
    tag: 'Q10 slowing',
    description: 'Cooling from 6.3 degC to 1.3 degC slows gating kinetics via Q10 = 3 (rate factor ~0.58).',
    overrides: Object.freeze({ temperature: 1.3 }),
  }),
]);

/**
 * Look up a preset by id.
 *
 * @param {string} presetId
 * @returns {object|null} frozen preset or null when unknown
 */
export function getComparatorPreset(presetId) {
  return COMPARATOR_PRESETS.find((p) => p.id === presetId) || null;
}

/**
 * Merge a preset's overrides into the fixed comparator protocol to build
 * the exact options object passed to simulate().
 *
 * @param {object} preset  entry from COMPARATOR_PRESETS
 * @returns {object} simulate() options
 */
export function buildComparatorSimOptions(preset) {
  return { ...COMPARATOR_PROTOCOL, ...preset.overrides };
}

// ---------- Pure metric functions (Node-testable, zero DOM) ----------

/**
 * Measure the full width at half maximum (FWHM) of the action potential
 * whose peak sits at peakIndex. The half-max level is referenced to the
 * pre-peak foot (minimum voltage at or before the peak), and both
 * crossings are linearly interpolated between samples for sub-dt
 * precision. Returns null when no complete crossing pair exists.
 *
 * @param {Float64Array|number[]} t  time samples (ms)
 * @param {Float64Array|number[]} V  voltage samples (mV)
 * @param {number} peakIndex         index of the AP peak
 * @returns {number|null} FWHM in ms
 */
export function measureFWHM(t, V, peakIndex) {
  if (peakIndex < 0 || peakIndex >= V.length) return null;

  let foot = V[peakIndex];
  for (let i = 0; i <= peakIndex; i++) {
    if (V[i] < foot) foot = V[i];
  }
  const peakV = V[peakIndex];
  if (peakV <= foot) return null;

  const half = foot + (peakV - foot) / 2;

  let left = null;
  for (let j = peakIndex; j > 0; j--) {
    if (V[j - 1] < half && V[j] >= half) {
      const frac = (half - V[j - 1]) / (V[j] - V[j - 1]);
      left = t[j - 1] + frac * (t[j] - t[j - 1]);
      break;
    }
  }

  let right = null;
  for (let j = peakIndex; j < V.length - 1; j++) {
    if (V[j] >= half && V[j + 1] < half) {
      const frac = (V[j] - half) / (V[j] - V[j + 1]);
      right = t[j] + frac * (t[j + 1] - t[j]);
      break;
    }
  }

  if (left === null || right === null) return null;
  return right - left;
}

/**
 * Compute exact metrics for one solver trace. Every number is derived
 * directly from the simulate() output arrays via detectPeaks() and
 * measureRestingPotential() from src/hh.js.
 *
 * @param {object} result  output of simulate() from src/hh.js
 * @returns {{restingMv:number, peakMv:number, spikeCount:number,
 *   fwhmMs:number|null, firstPeakMs:number|null}}
 */
export function computeTraceMetrics(result) {
  const { t, V } = result;
  const peaks = detectPeaks(t, V, 0);
  const restingMv = measureRestingPotential(t, V, 2);

  let peakMv;
  if (peaks.length > 0) {
    peakMv = Math.max(...peaks.map((p) => p.voltage));
  } else {
    peakMv = Math.max(...V);
  }

  const firstPeak = peaks.length > 0 ? peaks[0] : null;

  return {
    restingMv,
    peakMv,
    spikeCount: peaks.length,
    fwhmMs: firstPeak ? measureFWHM(t, V, firstPeak.index) : null,
    firstPeakMs: firstPeak ? firstPeak.time : null,
  };
}

/**
 * Find the stimulus threshold: the minimum injected current (uA/cm^2)
 * that elicits at least one action potential under the given protocol,
 * located by deterministic bisection on the real simulate() solver.
 * Returns 0 when the membrane fires spontaneously with no stimulus,
 * and null when no current up to maxCurrent elicits an AP.
 *
 * @param {object} [baseOpts]  protocol overrides merged over COMPARATOR_PROTOCOL
 * @returns {number|null} threshold current in uA/cm^2
 */
export function findStimulusThreshold(baseOpts = {}) {
  const opts = { ...COMPARATOR_PROTOCOL, ...baseOpts };
  const { minCurrent, maxCurrent, iterations } = COMPARATOR_THRESHOLD_SEARCH;

  const fires = (current) => {
    const r = simulate({ ...opts, Iext: current });
    return detectPeaks(r.t, r.V, 0).length > 0;
  };

  if (!fires(maxCurrent)) return null;
  if (fires(minCurrent)) return minCurrent;

  let lo = minCurrent;
  let hi = maxCurrent;
  for (let k = 0; k < iterations; k++) {
    const mid = (lo + hi) / 2;
    if (fires(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

/**
 * Run the full baseline-vs-perturbed comparison for one preset.
 * Executes the real src/hh.js solver for both conditions under the
 * identical protocol and computes all metrics and deltas from the
 * resulting traces. Fully deterministic.
 *
 * @param {string} presetId  id from COMPARATOR_PRESETS
 * @returns {object|null} comparison result or null for unknown preset
 */
export function runComparator(presetId) {
  const preset = getComparatorPreset(presetId);
  if (!preset) return null;

  const baselineOpts = { ...COMPARATOR_PROTOCOL };
  const perturbedOpts = buildComparatorSimOptions(preset);

  const baselineResult = simulate(baselineOpts);
  const perturbedResult = simulate(perturbedOpts);

  const baselineMetrics = computeTraceMetrics(baselineResult);
  const perturbedMetrics = computeTraceMetrics(perturbedResult);

  const baselineThreshold = findStimulusThreshold(baselineOpts);
  const perturbedThreshold = findStimulusThreshold(perturbedOpts);

  const fwhmDelta = (baselineMetrics.fwhmMs !== null && perturbedMetrics.fwhmMs !== null)
    ? perturbedMetrics.fwhmMs - baselineMetrics.fwhmMs
    : null;
  const thresholdDelta = (baselineThreshold !== null && perturbedThreshold !== null)
    ? perturbedThreshold - baselineThreshold
    : null;

  return {
    presetId: preset.id,
    presetLabel: preset.label,
    presetDescription: preset.description,
    protocol: { ...COMPARATOR_PROTOCOL },
    baseline: {
      metrics: baselineMetrics,
      thresholdUaPerCm2: baselineThreshold,
    },
    perturbed: {
      metrics: perturbedMetrics,
      thresholdUaPerCm2: perturbedThreshold,
    },
    deltas: {
      restingMv: perturbedMetrics.restingMv - baselineMetrics.restingMv,
      peakMv: perturbedMetrics.peakMv - baselineMetrics.peakMv,
      fwhmMs: fwhmDelta,
      spikeCount: perturbedMetrics.spikeCount - baselineMetrics.spikeCount,
      thresholdUaPerCm2: thresholdDelta,
    },
    traces: {
      t: baselineResult.t,
      baselineV: baselineResult.V,
      perturbedV: perturbedResult.V,
    },
  };
}

// ---------- OWASP-safe CSV export ----------

/**
 * Format a metric value for CSV/display. Null renders as an empty field.
 */
function fmt(value, digits = 4) {
  if (value === null || value === undefined) return '';
  return Number(value).toFixed(digits);
}

/**
 * Build an OWASP-safe CSV string for one comparison. Every field passes
 * through sanitizeCSVField() from src/stdp-window.js, which neutralizes
 * leading = + - @ tab CR LF formula characters and applies RFC 4180
 * quoting.
 *
 * @param {object} comparison  output of runComparator()
 * @returns {string} CSV content
 */
export function comparatorToCSV(comparison) {
  if (!comparison) return '';
  const lines = [];

  lines.push('# SynapseTrace Pharmacology & Channelopathy Patch-Clamp Comparator (v8)');
  lines.push('# ' + sanitizeCSVField(COMPARATOR_DISCLAIMER));
  lines.push('# ' + sanitizeCSVField('Preset') + ',' + sanitizeCSVField(comparison.presetLabel));
  lines.push('# ' + sanitizeCSVField('Protocol') + ',' +
    sanitizeCSVField(
      `Iext=${comparison.protocol.Iext} ${MU}A/cm${'\u00B2'}, ` +
      `pulse ${comparison.protocol.pulseStart} ms for ${comparison.protocol.pulseDuration} ms, ` +
      `T=${comparison.protocol.temperature}${DEG}C, duration ${comparison.protocol.duration} ms, dt ${comparison.protocol.dt} ms`
    ));
  lines.push('');

  lines.push([
    sanitizeCSVField('metric'),
    sanitizeCSVField('baseline'),
    sanitizeCSVField('perturbed'),
    sanitizeCSVField('delta'),
  ].join(','));

  const b = comparison.baseline;
  const p = comparison.perturbed;
  const d = comparison.deltas;

  const rows = [
    ['resting_mv', fmt(b.metrics.restingMv, 4), fmt(p.metrics.restingMv, 4), fmt(d.restingMv, 4)],
    ['peak_mv', fmt(b.metrics.peakMv, 4), fmt(p.metrics.peakMv, 4), fmt(d.peakMv, 4)],
    ['fwhm_ms', fmt(b.metrics.fwhmMs, 4), fmt(p.metrics.fwhmMs, 4), fmt(d.fwhmMs, 4)],
    ['spike_count', String(b.metrics.spikeCount), String(p.metrics.spikeCount), String(d.spikeCount)],
    ['threshold_ua_per_cm2', fmt(b.thresholdUaPerCm2, 6), fmt(p.thresholdUaPerCm2, 6), fmt(d.thresholdUaPerCm2, 6)],
  ];
  for (const row of rows) {
    lines.push(row.map((cell) => sanitizeCSVField(cell)).join(','));
  }

  lines.push('');
  lines.push('# ' + sanitizeCSVField('Note') + ',' +
    sanitizeCSVField('All values computed live from the src/hh.js RK4 solver; no fabricated numbers.'));

  return lines.join('\n');
}

// ---------- Chart model (pure data, Node-testable) ----------

/**
 * Build a pure-data chart model for the baseline-vs-perturbed SVG
 * overlay. Traces are downsampled for display only; all reported
 * metrics are computed from the full-resolution solver arrays.
 *
 * @param {object} comparison  output of runComparator()
 * @param {number} [width=720]    SVG viewBox width
 * @param {number} [height=360]   SVG viewBox height
 * @param {number} [maxPoints=600] max displayed points per trace
 * @returns {object} chart model with scaled point arrays
 */
export function buildComparatorChartModel(comparison, width = 720, height = 360, maxPoints = 600) {
  const padding = { top: 20, right: 20, bottom: 44, left: 60 };
  const plotW = width - padding.left - padding.right;
  const plotH = height - padding.top - padding.bottom;

  const { t, baselineV, perturbedV } = comparison.traces;
  const tMax = t[t.length - 1];

  let vMin = Infinity;
  let vMax = -Infinity;
  for (let i = 0; i < t.length; i++) {
    if (baselineV[i] < vMin) vMin = baselineV[i];
    if (baselineV[i] > vMax) vMax = baselineV[i];
    if (perturbedV[i] < vMin) vMin = perturbedV[i];
    if (perturbedV[i] > vMax) vMax = perturbedV[i];
  }
  vMin -= 5;
  vMax += 5;

  const toX = (time) => padding.left + (time / (tMax || 1)) * plotW;
  const toY = (v) => padding.top + (1 - (v - vMin) / ((vMax - vMin) || 1)) * plotH;

  const step = Math.max(1, Math.ceil(t.length / maxPoints));
  const baselinePoints = [];
  const perturbedPoints = [];
  for (let i = 0; i < t.length; i += step) {
    baselinePoints.push({ x: toX(t[i]), y: toY(baselineV[i]) });
    perturbedPoints.push({ x: toX(t[i]), y: toY(perturbedV[i]) });
  }
  // Always include the final sample so the trace reaches the right edge
  const last = t.length - 1;
  if ((t.length - 1) % step !== 0) {
    baselinePoints.push({ x: toX(t[last]), y: toY(baselineV[last]) });
    perturbedPoints.push({ x: toX(t[last]), y: toY(perturbedV[last]) });
  }

  return {
    width,
    height,
    padding,
    plotW,
    plotH,
    tMax,
    vMin,
    vMax,
    baselinePoints,
    perturbedPoints,
    pulseStart: comparison.protocol.pulseStart,
    pulseEnd: comparison.protocol.pulseStart + comparison.protocol.pulseDuration,
    presetLabel: comparison.presetLabel,
    toX,
    toY,
  };
}

// ---------- Summary builder for print sheet ----------

/**
 * Build a plain-English outcome sentence for one comparison.
 * All numbers come from the live comparison result.
 */
export function describeComparatorOutcome(comparison) {
  const b = comparison.baseline;
  const p = comparison.perturbed;
  const d = comparison.deltas;
  const parts = [];

  parts.push(
    `Under ${comparison.presetLabel} the peak amplitude changed by ` +
    `${d.peakMv >= 0 ? '+' : ''}${d.peakMv.toFixed(1)} mV ` +
    `(baseline ${b.metrics.peakMv.toFixed(1)} mV, perturbed ${p.metrics.peakMv.toFixed(1)} mV)`
  );

  if (d.fwhmMs !== null) {
    parts.push(
      `AP width (FWHM) changed by ${d.fwhmMs >= 0 ? '+' : ''}${d.fwhmMs.toFixed(2)} ms ` +
      `(baseline ${b.metrics.fwhmMs.toFixed(2)} ms, perturbed ${p.metrics.fwhmMs.toFixed(2)} ms)`
    );
  } else if (p.metrics.fwhmMs === null && b.metrics.fwhmMs !== null) {
    parts.push('no complete action potential width could be measured under perturbation');
  }

  parts.push(
    `spike count changed by ${d.spikeCount >= 0 ? '+' : ''}${d.spikeCount} ` +
    `(baseline ${b.metrics.spikeCount}, perturbed ${p.metrics.spikeCount})`
  );

  if (b.thresholdUaPerCm2 !== null && p.thresholdUaPerCm2 !== null) {
    if (p.thresholdUaPerCm2 === 0 && b.thresholdUaPerCm2 > 0) {
      parts.push(
        `the perturbed membrane fires spontaneously with no stimulus ` +
        `(threshold 0 vs baseline ${b.thresholdUaPerCm2.toFixed(2)} ${MU}A/cm${'\u00B2'})`
      );
    } else {
      parts.push(
        `stimulus threshold moved from ${b.thresholdUaPerCm2.toFixed(2)} to ` +
        `${p.thresholdUaPerCm2.toFixed(2)} ${MU}A/cm${'\u00B2'}`
      );
    }
  } else if (p.thresholdUaPerCm2 === null) {
    parts.push('no stimulus current up to 100 uA/cm2 elicited an action potential under perturbation');
  }

  return parts.join('; ') + '.';
}

/**
 * Build a concise structured summary of one comparison for the print
 * sheet. All numbers come from live solver results.
 *
 * @param {object} comparison  output of runComparator()
 * @returns {object|null} structured summary data
 */
export function buildComparatorSummary(comparison) {
  if (!comparison) return null;
  const b = comparison.baseline;
  const p = comparison.perturbed;
  const d = comparison.deltas;

  const rows = [
    {
      metric: 'Resting potential (mV)',
      baseline: b.metrics.restingMv.toFixed(2),
      perturbed: p.metrics.restingMv.toFixed(2),
      delta: (d.restingMv >= 0 ? '+' : '') + d.restingMv.toFixed(2),
    },
    {
      metric: 'Peak amplitude (mV)',
      baseline: b.metrics.peakMv.toFixed(2),
      perturbed: p.metrics.peakMv.toFixed(2),
      delta: (d.peakMv >= 0 ? '+' : '') + d.peakMv.toFixed(2),
    },
    {
      metric: 'AP width FWHM (ms)',
      baseline: b.metrics.fwhmMs === null ? 'n/a' : b.metrics.fwhmMs.toFixed(3),
      perturbed: p.metrics.fwhmMs === null ? 'n/a' : p.metrics.fwhmMs.toFixed(3),
      delta: d.fwhmMs === null ? 'n/a' : (d.fwhmMs >= 0 ? '+' : '') + d.fwhmMs.toFixed(3),
    },
    {
      metric: 'Spike count',
      baseline: String(b.metrics.spikeCount),
      perturbed: String(p.metrics.spikeCount),
      delta: (d.spikeCount >= 0 ? '+' : '') + String(d.spikeCount),
    },
    {
      metric: `Threshold (${MU}A/cm${'\u00B2'})`,
      baseline: b.thresholdUaPerCm2 === null ? 'none' : b.thresholdUaPerCm2.toFixed(4),
      perturbed: p.thresholdUaPerCm2 === null ? 'none' : p.thresholdUaPerCm2.toFixed(4),
      delta: d.thresholdUaPerCm2 === null ? 'n/a' : (d.thresholdUaPerCm2 >= 0 ? '+' : '') + d.thresholdUaPerCm2.toFixed(4),
    },
  ];

  return {
    experiment: 'Pharmacology & Channelopathy Patch-Clamp Comparator',
    presetLabel: comparison.presetLabel,
    presetDescription: comparison.presetDescription,
    rows,
    outcome: describeComparatorOutcome(comparison),
    disclaimer: COMPARATOR_DISCLAIMER,
  };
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
 * Build the baseline-vs-perturbed voltage trace overlay SVG.
 * All elements created via createElementNS. No unsafe HTML string parsing.
 *
 * @param {object} model  chart model from buildComparatorChartModel()
 * @returns {SVGSVGElement} the constructed SVG element
 */
export function buildComparatorChartSVG(model) {
  const {
    width, height, padding, plotW, plotH, tMax, vMin, vMax,
    baselinePoints, perturbedPoints, pulseStart, pulseEnd, presetLabel,
  } = model;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': `Voltage trace overlay: normal baseline versus ${presetLabel}`,
    class: 'comparator-chart-svg',
  });

  const plotRight = padding.left + plotW;
  const plotBottom = padding.top + plotH;

  // ----- Grid lines and axis labels -----
  const gridGroup = svgEl('g', { class: 'comparator-grid' });

  const xTicks = 5;
  for (let i = 0; i <= xTicks; i++) {
    const time = (i / xTicks) * tMax;
    const x = padding.left + (i / xTicks) * plotW;
    gridGroup.appendChild(svgEl('line', {
      x1: x, y1: padding.top, x2: x, y2: plotBottom,
      class: 'comparator-grid-line',
    }));
    gridGroup.appendChild(svgEl('text', {
      x, y: plotBottom + 18,
      class: 'comparator-axis-label',
      'text-anchor': 'middle',
    }, time.toFixed(0)));
  }

  const yTicks = 5;
  for (let i = 0; i <= yTicks; i++) {
    const v = vMin + (i / yTicks) * (vMax - vMin);
    const y = plotBottom - (i / yTicks) * plotH;
    gridGroup.appendChild(svgEl('line', {
      x1: padding.left, y1: y, x2: plotRight, y2: y,
      class: 'comparator-grid-line',
    }));
    gridGroup.appendChild(svgEl('text', {
      x: padding.left - 8, y: y + 4,
      class: 'comparator-axis-label',
      'text-anchor': 'end',
    }, v.toFixed(0)));
  }

  // Zero mV reference line
  if (vMin < 0 && vMax > 0) {
    const zeroY = padding.top + (1 - (0 - vMin) / (vMax - vMin)) * plotH;
    gridGroup.appendChild(svgEl('line', {
      x1: padding.left, y1: zeroY, x2: plotRight, y2: zeroY,
      class: 'comparator-zero-line',
    }));
  }

  // Stimulus pulse window boundary lines
  const pulseX1 = padding.left + (pulseStart / (tMax || 1)) * plotW;
  const pulseX2 = padding.left + (pulseEnd / (tMax || 1)) * plotW;
  gridGroup.appendChild(svgEl('line', {
    x1: pulseX1, y1: padding.top, x2: pulseX1, y2: plotBottom,
    class: 'comparator-pulse-line',
  }));
  gridGroup.appendChild(svgEl('line', {
    x1: pulseX2, y1: padding.top, x2: pulseX2, y2: plotBottom,
    class: 'comparator-pulse-line',
  }));

  // Axis lines
  gridGroup.appendChild(svgEl('line', {
    x1: padding.left, y1: padding.top,
    x2: padding.left, y2: plotBottom,
    class: 'comparator-axis-line',
  }));
  gridGroup.appendChild(svgEl('line', {
    x1: padding.left, y1: plotBottom,
    x2: plotRight, y2: plotBottom,
    class: 'comparator-axis-line',
  }));

  // Axis titles
  gridGroup.appendChild(svgEl('text', {
    x: padding.left + plotW / 2, y: height - 6,
    class: 'comparator-axis-title', 'text-anchor': 'middle',
  }, 'Time (ms)'));
  gridGroup.appendChild(svgEl('text', {
    x: 16, y: padding.top + plotH / 2,
    class: 'comparator-axis-title', 'text-anchor': 'middle',
    transform: `rotate(-90 16 ${padding.top + plotH / 2})`,
  }, 'V (mV)'));

  svg.appendChild(gridGroup);

  // ----- Trace paths -----
  const toPath = (points) => {
    let d = '';
    for (let i = 0; i < points.length; i++) {
      d += (i === 0 ? 'M' : 'L') + points[i].x.toFixed(1) + ' ' + points[i].y.toFixed(1) + ' ';
    }
    return d.trim();
  };

  svg.appendChild(svgEl('path', {
    d: toPath(baselinePoints),
    class: 'comparator-trace-baseline',
    fill: 'none',
  }));
  svg.appendChild(svgEl('path', {
    d: toPath(perturbedPoints),
    class: 'comparator-trace-perturbed',
    fill: 'none',
  }));

  return svg;
}

/**
 * Build the preset button row (each button >= 44x44px).
 * Uses createElement + textContent only.
 *
 * @param {string} selectedId  currently selected preset id
 * @param {object} callbacks   { onSelect(presetId) }
 * @returns {HTMLDivElement} container with preset buttons
 */
export function buildComparatorPresetButtons(selectedId, callbacks = {}) {
  const container = document.createElement('div');
  container.className = 'comparator-presets';
  container.setAttribute('role', 'group');
  container.setAttribute('aria-label', 'Pharmacology and channelopathy presets');

  for (const preset of COMPARATOR_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'comparator-preset-btn' + (preset.id === selectedId ? ' active' : '');
    btn.setAttribute('aria-pressed', preset.id === selectedId ? 'true' : 'false');
    btn.setAttribute('data-preset', preset.id);
    btn.title = preset.description;

    const shortSpan = document.createElement('span');
    shortSpan.className = 'comparator-preset-short';
    shortSpan.textContent = preset.short;

    const tagSpan = document.createElement('span');
    tagSpan.className = 'comparator-preset-tag';
    tagSpan.textContent = preset.tag;

    btn.appendChild(shortSpan);
    btn.appendChild(tagSpan);

    btn.addEventListener('click', () => {
      if (callbacks.onSelect) callbacks.onSelect(preset.id);
    });

    container.appendChild(btn);
  }

  return container;
}

/**
 * Build the live status readout: an accessible metrics table plus a
 * plain-English outcome sentence. Uses createElement + textContent only.
 *
 * @param {object} comparison  output of runComparator()
 * @returns {HTMLDivElement} status readout element
 */
export function buildComparatorStatusReadout(comparison) {
  const container = document.createElement('div');
  container.className = 'comparator-status';
  container.setAttribute('role', 'status');
  container.setAttribute('aria-live', 'polite');

  if (!comparison) {
    container.textContent = 'Run the comparator to see results.';
    return container;
  }

  const summary = buildComparatorSummary(comparison);

  const badge = document.createElement('span');
  badge.className = 'comparator-status-badge';
  badge.textContent = comparison.presetLabel;
  container.appendChild(badge);

  const table = document.createElement('table');
  table.className = 'comparator-metrics-table';

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const h of ['Metric', 'Baseline', 'Perturbed', 'Delta']) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = h;
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (const row of summary.rows) {
    const tr = document.createElement('tr');
    const cells = [row.metric, row.baseline, row.perturbed, row.delta];
    for (let i = 0; i < cells.length; i++) {
      if (i === 0) {
        const th = document.createElement('th');
        th.scope = 'row';
        th.textContent = cells[i];
        tr.appendChild(th);
      } else {
        const td = document.createElement('td');
        td.textContent = cells[i];
        tr.appendChild(td);
      }
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  container.appendChild(table);

  const detail = document.createElement('p');
  detail.className = 'comparator-status-detail';
  detail.textContent = summary.outcome;
  container.appendChild(detail);

  return container;
}
