/**
 * SynapseTrace - Interactive Bi & Poo STDP Timing-Window & Spike-Pairing
 * Curve Explorer (v7)
 *
 * Additive pure module that calls the existing src/stdp.js plasticity
 * engine across a dense sweep of pre-to-post spike timing offsets
 * (dt from -50 ms anti-causal LTD to +50 ms causal LTP) and computes
 * multi-pairing synaptic weight accumulation (1, 10, 30 spike pairs)
 * with exact weight clamping and Bi & Poo (1998) exponential decay
 * parameters directly from src/stdp.js.
 *
 * The SVG chart is built with ONLY document.createElementNS +
 * textContent. No unsafe HTML injection with dynamic data anywhere.
 * All interactive controls are >= 44x44px. The scrubber uses
 * role="slider" with ArrowLeft/ArrowRight/Home/End keyboard support
 * and an aria-live="polite" readout.
 *
 * This module is imported by app.js (browser). The pure data-shape
 * helpers are exported for Node testability. No DOM access in the
 * pure functions: fully testable in Node.
 */

import { stdpWindow, simulatePairingProtocol, STDP_DEFAULTS } from './stdp.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const DELTA = '\u0394';

// ---------- Quick-timing presets ----------

/**
 * Five clickable quick-timing preset buttons spanning the full
 * causal/anti-causal range of the Bi & Poo window.
 */
export const STDP_WINDOW_PRESETS = Object.freeze([
  Object.freeze({ dt: -20, label: '-20ms LTD', short: '-20' }),
  Object.freeze({ dt: -10, label: '-10ms Strong LTD', short: '-10' }),
  Object.freeze({ dt: 0, label: '0ms Coincident', short: '0' }),
  Object.freeze({ dt: 10, label: '+10ms Strong LTP', short: '+10' }),
  Object.freeze({ dt: 25, label: '+25ms Weak LTP', short: '+25' }),
]);

/**
 * Pairing-count toggle options for multi-pairing weight accumulation.
 */
export const STDP_PAIRING_COUNTS = Object.freeze([1, 10, 30]);

/**
 * Default sweep range for the explorer: dt in [-50, +50] ms at 1 ms steps.
 */
export const STDP_WINDOW_SWEEP_DEFAULTS = Object.freeze({
  dtMin: -50,
  dtMax: 50,
  dtStep: 1,
});

// ---------- Pure data functions (Node-testable, zero DOM) ----------

/**
 * Run a dense sweep of the STDP window across dt values by calling
 * the real stdpWindow() from src/stdp.js at every step.
 *
 * @param {object} [opts]
 * @param {number} [opts.dtMin=-50]  minimum dt (ms)
 * @param {number} [opts.dtMax=50]   maximum dt (ms)
 * @param {number} [opts.dtStep=1]   step size (ms)
 * @param {object} [opts.params]     STDP parameters override
 * @returns {{dt:number[], dW:number[]}}
 */
export function runSTDPWindowSweep(opts = {}) {
  const {
    dtMin = STDP_WINDOW_SWEEP_DEFAULTS.dtMin,
    dtMax = STDP_WINDOW_SWEEP_DEFAULTS.dtMax,
    dtStep = STDP_WINDOW_SWEEP_DEFAULTS.dtStep,
    params = {},
  } = opts;

  const dt = [];
  const dW = [];
  for (let d = dtMin; d <= dtMax; d += dtStep) {
    dt.push(d);
    dW.push(stdpWindow(d, params));
  }
  return { dt, dW };
}

/**
 * Compute multi-pairing synaptic weight accumulation at a fixed dt.
 * Calls simulatePairingProtocol() from src/stdp.js so clamping to
 * [wMin, wMax] is exact and identical to the core engine.
 *
 * @param {number} pairingDt   fixed pre-to-post spike offset (ms)
 * @param {number} numPairings number of spike pairs (1, 10, 30, ...)
 * @param {object} [opts]
 * @param {object} [opts.params]    STDP parameters override
 * @param {number} [opts.wInitial]  initial synaptic weight
 * @returns {{pairingDt:number, numPairings:number, singleDW:number,
 *   wInitial:number, wFinal:number, totalChange:number,
 *   pctChange:number, clampedAtMax:boolean, clampedAtMin:boolean}}
 */
export function computePairingAccumulation(pairingDt, numPairings, opts = {}) {
  const { params = {}, wInitial = STDP_DEFAULTS.wInitial } = opts;
  const p = { ...STDP_DEFAULTS, ...params };

  const singleDW = stdpWindow(pairingDt, p);
  const trace = simulatePairingProtocol({
    pairingDt,
    numPairings,
    params: p,
    wInitial,
  });

  const pctChange = wInitial !== 0
    ? ((trace.finalWeight - wInitial) / wInitial) * 100
    : 0;

  return {
    pairingDt,
    numPairings,
    singleDW,
    wInitial,
    wFinal: trace.finalWeight,
    totalChange: trace.totalChange,
    pctChange,
    clampedAtMax: trace.finalWeight >= p.wMax,
    clampedAtMin: trace.finalWeight <= p.wMin,
  };
}

/**
 * Compute accumulation for all three pairing-count toggles at once.
 *
 * @param {number} pairingDt  fixed pre-to-post spike offset (ms)
 * @param {object} [opts]     same as computePairingAccumulation opts
 * @returns {Array} one result per entry in STDP_PAIRING_COUNTS
 */
export function computeAllPairingCounts(pairingDt, opts = {}) {
  return STDP_PAIRING_COUNTS.map((count) =>
    computePairingAccumulation(pairingDt, count, opts)
  );
}

/**
 * Find the sweep index nearest to a target dt value.
 *
 * @param {number[]} dtArray  sorted dt values from runSTDPWindowSweep()
 * @param {number} targetDt   desired dt (ms)
 * @returns {number} index of the nearest dt
 */
export function nearestSweepIndex(dtArray, targetDt) {
  if (!Array.isArray(dtArray) || dtArray.length === 0) return 0;
  let nearest = 0;
  let minDist = Infinity;
  for (let i = 0; i < dtArray.length; i++) {
    const dist = Math.abs(dtArray[i] - targetDt);
    if (dist < minDist) { minDist = dist; nearest = i; }
  }
  return nearest;
}

/**
 * Classify a dt value into a plasticity direction label.
 *
 * @param {number} dt  pre-to-post spike offset (ms)
 * @returns {string} 'LTP' | 'LTD' | 'Coincident'
 */
export function classifyDT(dt) {
  if (dt > 0) return 'LTP';
  if (dt < 0) return 'LTD';
  return 'Coincident';
}

// ---------- Chart model (pure data, Node-testable) ----------

/**
 * Build a pure-data chart model for the STDP window SVG.
 * Exported separately so Node tests can verify the data shape
 * without a DOM.
 *
 * @param {{dt:number[], dW:number[]}} sweep  Output of runSTDPWindowSweep()
 * @param {number} selectedDt  currently selected dt (ms)
 * @param {number} [width=720]   SVG viewBox width
 * @param {number} [height=500]  SVG viewBox height
 * @returns {object} Chart model with points, axes, marker info
 */
export function buildSTDPWindowChartModel(sweep, selectedDt, width = 720, height = 500) {
  const padding = { top: 24, right: 24, bottom: 48, left: 72 };
  const plotW = width - padding.left - padding.right;
  const plotBottom = 360; // y coordinate of the x-axis (dt) line
  const plotTop = padding.top;
  const plotH = plotBottom - plotTop;
  const zeroY = plotTop + plotH / 2; // dt=0 / dW=0 crossing line
  const scrubberY = 440; // y coordinate of the scrubber track
  const scrubberHitHeight = 120; // viewBox units -> >= 44px at 320px viewport

  const dtMin = sweep.dt[0];
  const dtMax = sweep.dt[sweep.dt.length - 1];
  const dWMax = Math.max(...sweep.dW.map(Math.abs), 1e-4) * 1.15;

  const toX = (dt) => padding.left + ((dt - dtMin) / (dtMax - dtMin || 1)) * plotW;
  const toY = (dW) => zeroY - (dW / dWMax) * (plotH / 2);

  const points = sweep.dt.map((dt, i) => ({
    index: i,
    dt,
    dW: sweep.dW[i],
    x: toX(dt),
    y: toY(sweep.dW[i]),
    direction: classifyDT(dt),
    isSelected: dt === selectedDt,
  }));

  const selectedIndex = nearestSweepIndex(sweep.dt, selectedDt);
  const selectedPoint = points[selectedIndex];

  return {
    width,
    height,
    padding,
    plotW,
    plotH,
    plotTop,
    plotBottom,
    zeroY,
    scrubberY,
    scrubberHitHeight,
    dtMin,
    dtMax,
    dWMax,
    points,
    selectedIndex,
    selectedDt: sweep.dt[selectedIndex],
    selectedDW: sweep.dW[selectedIndex],
    selectedDirection: classifyDT(sweep.dt[selectedIndex]),
    toX,
    toY,
  };
}

// ---------- OWASP-safe CSV export ----------

/**
 * Escape a CSV field per OWASP CSV-injection guidance:
 * wrap in double quotes when the value contains a comma, quote,
 * CR, or LF; double any embedded quotes; and neutralize leading
 * formula characters (=, +, -, @, tab, CR, LF) with a single-quote
 * prefix so spreadsheet apps do not execute the cell.
 *
 * Numeric values (including negative numbers like -50) are passed
 * through unchanged since spreadsheet apps parse them as numbers,
 * not formulas. The single-quote prefix is only applied when the
 * leading character could trigger formula evaluation of non-numeric
 * content.
 *
 * @param {*} value  raw cell value
 * @returns {string} safe CSV field
 */
export function sanitizeCSVField(value) {
  if (value === null || value === undefined) return '';
  let str = String(value);

  // Neutralize formula injection. Always dangerous: = @ tab CR LF.
  // Conditionally dangerous: + - followed by non-numeric content.
  const firstChar = str[0] || '';
  const restIsNumeric = str.length > 1 && !isNaN(Number(str));
  if (firstChar === '=' || firstChar === '@' || firstChar === '\t' ||
      firstChar === '\r' || firstChar === '\n' ||
      ((firstChar === '+' || firstChar === '-') && !restIsNumeric)) {
    str = "'" + str;
  }

  // Quote when the field contains separators or quotes
  if (/[",\r\n]/.test(str)) {
    str = '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

/**
 * Build an OWASP-safe CSV string for the STDP window curve and the
 * multi-pairing accumulation table.
 *
 * @param {{dt:number[], dW:number[]}} sweep  Output of runSTDPWindowSweep()
 * @param {Array} pairingResults  Output of computeAllPairingCounts()
 * @param {object} [params]       STDP parameters used for the sweep
 * @returns {string} CSV content
 */
export function stdpWindowToCSV(sweep, pairingResults, params = {}) {
  const p = { ...STDP_DEFAULTS, ...params };
  const lines = [];

  lines.push('# SynapseTrace STDP Timing-Window & Spike-Pairing Explorer (v7)');
  lines.push('# Bi & Poo (1998) asymmetric exponential window');
  lines.push('# ' + sanitizeCSVField('A+ (LTP amplitude)') + ',' + sanitizeCSVField(p.Aplus));
  lines.push('# ' + sanitizeCSVField('A- (LTD amplitude)') + ',' + sanitizeCSVField(p.Aminus));
  lines.push('# ' + sanitizeCSVField('tau+ (LTP tau, ms)') + ',' + sanitizeCSVField(p.tauPlus));
  lines.push('# ' + sanitizeCSVField('tau- (LTD tau, ms)') + ',' + sanitizeCSVField(p.tauMinus));
  lines.push('# ' + sanitizeCSVField('wMin') + ',' + sanitizeCSVField(p.wMin));
  lines.push('# ' + sanitizeCSVField('wMax') + ',' + sanitizeCSVField(p.wMax));
  lines.push('');
  lines.push(sanitizeCSVField('dt_ms') + ',' + sanitizeCSVField('dW') + ',' + sanitizeCSVField('direction'));
  for (let i = 0; i < sweep.dt.length; i++) {
    lines.push(
      sanitizeCSVField(sweep.dt[i]) + ',' +
      sanitizeCSVField(sweep.dW[i].toFixed(8)) + ',' +
      sanitizeCSVField(classifyDT(sweep.dt[i]))
    );
  }
  lines.push('');
  lines.push('# Multi-pairing weight accumulation');
  lines.push([
    sanitizeCSVField('pairing_dt_ms'),
    sanitizeCSVField('num_pairings'),
    sanitizeCSVField('single_pair_dW'),
    sanitizeCSVField('w_initial'),
    sanitizeCSVField('w_final'),
    sanitizeCSVField('total_change'),
    sanitizeCSVField('pct_change'),
    sanitizeCSVField('clamped'),
  ].join(','));
  for (const r of pairingResults) {
    lines.push([
      sanitizeCSVField(r.pairingDt),
      sanitizeCSVField(r.numPairings),
      sanitizeCSVField(r.singleDW.toFixed(8)),
      sanitizeCSVField(r.wInitial.toFixed(6)),
      sanitizeCSVField(r.wFinal.toFixed(6)),
      sanitizeCSVField(r.totalChange.toFixed(8)),
      sanitizeCSVField(r.pctChange.toFixed(4)),
      sanitizeCSVField(r.clampedAtMax ? 'wMax' : r.clampedAtMin ? 'wMin' : 'none'),
    ].join(','));
  }

  return lines.join('\n');
}

// ---------- Summary builder for print sheet ----------

/**
 * Build a concise plain-English summary of the STDP window explorer
 * for the print sheet. All numbers come from live results.
 *
 * @param {{dt:number[], dW:number[]}} sweep  Output of runSTDPWindowSweep()
 * @param {number} selectedDt  currently selected dt (ms)
 * @param {Array} pairingResults  Output of computeAllPairingCounts()
 * @returns {object} Structured summary data
 */
export function buildSTDPWindowSummary(sweep, selectedDt, pairingResults) {
  if (!sweep || !Array.isArray(sweep.dt) || sweep.dt.length === 0) return null;

  const idx = nearestSweepIndex(sweep.dt, selectedDt);
  const dt = sweep.dt[idx];
  const dW = sweep.dW[idx];
  const direction = classifyDT(dt);

  const ltpMax = Math.max(...sweep.dW.filter((_, i) => sweep.dt[i] > 0), 0);
  const ltdMax = Math.min(...sweep.dW.filter((_, i) => sweep.dt[i] < 0), 0);

  const pairingRows = pairingResults.map((r) => ({
    numPairings: r.numPairings,
    singleDW: r.singleDW.toFixed(6),
    wFinal: r.wFinal.toFixed(4),
    totalChange: (r.totalChange > 0 ? '+' : '') + r.totalChange.toFixed(6),
    pctChange: (r.pctChange > 0 ? '+' : '') + r.pctChange.toFixed(2) + '%',
    clamped: r.clampedAtMax ? 'wMax' : r.clampedAtMin ? 'wMin' : 'none',
  }));

  let outcomeText;
  if (direction === 'LTP') {
    outcomeText = `At ${DELTA}t = +${dt} ms (pre before post), the synapse potentiates: ` +
      `single-pair ${DELTA}w = +${dW.toFixed(6)} (LTP). ` +
      `${pairingResults.length} pairing counts computed from the live Bi & Poo engine.`;
  } else if (direction === 'LTD') {
    outcomeText = `At ${DELTA}t = ${dt} ms (post before pre), the synapse depresses: ` +
      `single-pair ${DELTA}w = ${dW.toFixed(6)} (LTD). ` +
      `${pairingResults.length} pairing counts computed from the live Bi & Poo engine.`;
  } else {
    outcomeText = `At ${DELTA}t = 0 ms (coincident spikes), no net plasticity: ` +
      `single-pair ${DELTA}w = 0. The window crosses zero at ${DELTA}t = 0.`;
  }

  return {
    experiment: 'STDP Timing-Window & Spike-Pairing Curve Explorer',
    model: 'Bi & Poo (1998) asymmetric exponential window, live sweep ' +
      `across ${DELPAIRING_RANGE()} ms at 1 ms steps`,
    selectedDt: dt,
    selectedDW: dW,
    selectedDirection: direction,
    ltpMax,
    ltdMax,
    pairingRows,
    outcome: outcomeText,
  };
}

function DELPAIRING_RANGE() {
  return `${DELTA}t = -50 to +50`;
}

// ---------- Safe-DOM SVG builder ----------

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
 * Build the complete interactive STDP window SVG chart.
 * All elements created via createElementNS. No unsafe HTML string parsing.
 *
 * @param {object} model  Chart model from buildSTDPWindowChartModel()
 * @param {object} callbacks  { onSelectDt(dt) }
 * @returns {SVGSVGElement} The constructed SVG element
 */
export function buildSTDPWindowChartSVG(model, callbacks = {}) {
  const {
    width, height, padding, plotW, plotH, plotTop, plotBottom, zeroY,
    scrubberY, scrubberHitHeight, dtMin, dtMax, dWMax, points,
    selectedIndex, selectedDt, selectedDW, selectedDirection,
  } = model;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': 'STDP asymmetric learning window curve: weight change versus spike timing offset',
    class: 'stdp-window-chart-svg',
  });

  // ----- Grid lines and axis labels -----
  const gridGroup = svgEl('g', { class: 'stdp-window-grid' });

  // Y-axis ticks (dW)
  const yTicks = 4;
  for (let i = 0; i <= yTicks; i++) {
    const frac = i / yTicks;
    const y = plotBottom - frac * plotH;
    const val = (frac - 0.5) * 2 * dWMax;
    gridGroup.appendChild(svgEl('line', {
      x1: padding.left, y1: y, x2: width - padding.right, y2: y,
      class: 'stdp-window-grid-line',
    }));
    const label = svgEl('text', {
      x: padding.left - 8, y: y + 4,
      class: 'stdp-window-axis-label',
      'text-anchor': 'end',
    }, val.toFixed(4));
    gridGroup.appendChild(label);
  }

  // X-axis ticks (dt)
  const xTickValues = [-50, -25, 0, 25, 50];
  for (const tickDt of xTickValues) {
    if (tickDt < dtMin || tickDt > dtMax) continue;
    const x = padding.left + ((tickDt - dtMin) / (dtMax - dtMin || 1)) * plotW;
    gridGroup.appendChild(svgEl('line', {
      x1: x, y1: plotTop, x2: x, y2: plotBottom,
      class: 'stdp-window-grid-line',
    }));
    const label = svgEl('text', {
      x, y: plotBottom + 22,
      class: 'stdp-window-axis-label',
      'text-anchor': 'middle',
    }, (tickDt > 0 ? '+' : '') + tickDt);
    gridGroup.appendChild(label);
  }

  // Zero crossing line (dW = 0)
  gridGroup.appendChild(svgEl('line', {
    x1: padding.left, y1: zeroY,
    x2: width - padding.right, y2: zeroY,
    class: 'stdp-window-zero-line',
  }));

  // Axis lines
  gridGroup.appendChild(svgEl('line', {
    x1: padding.left, y1: plotTop,
    x2: padding.left, y2: plotBottom,
    class: 'stdp-window-axis-line',
  }));
  gridGroup.appendChild(svgEl('line', {
    x1: padding.left, y1: plotBottom,
    x2: width - padding.right, y2: plotBottom,
    class: 'stdp-window-axis-line',
  }));

  // Vertical line at dt=0
  const zeroX = padding.left + ((0 - dtMin) / (dtMax - dtMin || 1)) * plotW;
  gridGroup.appendChild(svgEl('line', {
    x1: zeroX, y1: plotTop,
    x2: zeroX, y2: plotBottom,
    class: 'stdp-window-zero-line',
  }));

  // Axis titles
  gridGroup.appendChild(svgEl('text', {
    x: padding.left + plotW / 2, y: plotBottom + 42,
    class: 'stdp-window-axis-title', 'text-anchor': 'middle',
  }, `${DELTA}t = t_post - t_pre (ms)`));

  gridGroup.appendChild(svgEl('text', {
    x: 18, y: plotTop + plotH / 2,
    class: 'stdp-window-axis-title', 'text-anchor': 'middle',
    transform: `rotate(-90 18 ${plotTop + plotH / 2})`,
  }, `${DELTA}w (weight change)`));

  // Quadrant labels
  gridGroup.appendChild(svgEl('text', {
    x: zeroX + 12, y: plotTop + 16,
    class: 'stdp-window-quadrant-label stdp-window-quadrant-ltp',
  }, 'LTP (causal)'));
  gridGroup.appendChild(svgEl('text', {
    x: zeroX - 12, y: plotBottom - 8,
    class: 'stdp-window-quadrant-label stdp-window-quadrant-ltd',
    'text-anchor': 'end',
  }, 'LTD (anti-causal)'));

  svg.appendChild(gridGroup);

  // ----- LTP curve (dt > 0, positive dW) -----
  const ltpPoints = points.filter((p) => p.dt > 0);
  if (ltpPoints.length > 1) {
    let d = '';
    // Start from zero crossing
    d += 'M' + zeroX.toFixed(1) + ' ' + zeroY.toFixed(1) + ' ';
    for (const p of ltpPoints) {
      d += 'L' + p.x.toFixed(1) + ' ' + p.y.toFixed(1) + ' ';
    }
    svg.appendChild(svgEl('path', {
      d: d.trim(),
      class: 'stdp-window-curve-ltp',
      fill: 'none',
    }));
  }

  // ----- LTD curve (dt < 0, negative dW) -----
  const ltdPoints = points.filter((p) => p.dt < 0);
  if (ltdPoints.length > 1) {
    let d = '';
    d += 'M' + zeroX.toFixed(1) + ' ' + zeroY.toFixed(1) + ' ';
    for (let i = ltdPoints.length - 1; i >= 0; i--) {
      const p = ltdPoints[i];
      d += 'L' + p.x.toFixed(1) + ' ' + p.y.toFixed(1) + ' ';
    }
    svg.appendChild(svgEl('path', {
      d: d.trim(),
      class: 'stdp-window-curve-ltd',
      fill: 'none',
    }));
  }

  // ----- Active dt marker -----
  const markerGroup = svgEl('g', { class: 'stdp-window-marker' });
  const selPoint = points[selectedIndex] || points[0];

  // Vertical guide line at selected dt
  markerGroup.appendChild(svgEl('line', {
    x1: selPoint.x, y1: plotTop,
    x2: selPoint.x, y2: plotBottom,
    class: 'stdp-window-marker-line',
  }));

  // Marker dot on the curve
  markerGroup.appendChild(svgEl('circle', {
    cx: selPoint.x, cy: selPoint.y, r: 8,
    class: 'stdp-window-marker-dot',
  }));

  // Marker label
  const markerLabelY = selPoint.y < zeroY ? selPoint.y - 16 : selPoint.y + 24;
  markerGroup.appendChild(svgEl('text', {
    x: selPoint.x, y: markerLabelY,
    class: 'stdp-window-marker-label',
    'text-anchor': 'middle',
  }, `${DELTA}t=${selectedDt > 0 ? '+' : ''}${selectedDt}ms ${DELTA}w=${selectedDW > 0 ? '+' : ''}${selectedDW.toFixed(5)}`));

  svg.appendChild(markerGroup);

  // ----- Interactive scrubber (role="slider") -----
  const scrubberGroup = svgEl('g', {
    class: 'stdp-window-scrubber',
    role: 'slider',
    tabindex: '0',
    'aria-label': 'Spike timing offset scrubber. Use arrow keys to change delta-t.',
    'aria-valuemin': String(dtMin),
    'aria-valuemax': String(dtMax),
    'aria-valuenow': String(selectedDt),
    'aria-valuetext': `${DELTA}t = ${selectedDt > 0 ? '+' : ''}${selectedDt} ms, ${selectedDirection}, ${DELTA}w = ${selectedDW > 0 ? '+' : ''}${selectedDW.toFixed(6)}`,
  });

  const trackStartX = padding.left;
  const trackEndX = width - padding.right;

  // Large transparent hit rect: ensures >= 44px touch target at all
  // viewport scales. At 320px viewport the SVG scales to ~0.378x, so
  // 120 viewBox units -> ~45px on screen.
  scrubberGroup.appendChild(svgEl('rect', {
    x: trackStartX - 30,
    y: scrubberY - scrubberHitHeight / 2,
    width: (trackEndX - trackStartX) + 60,
    height: scrubberHitHeight,
    class: 'stdp-window-scrubber-hitarea',
    fill: 'transparent',
  }));

  // Track line
  scrubberGroup.appendChild(svgEl('line', {
    x1: trackStartX, y1: scrubberY,
    x2: trackEndX, y2: scrubberY,
    class: 'stdp-window-scrubber-track',
  }));

  // Zero tick on track
  const trackZeroX = trackStartX + ((0 - dtMin) / (dtMax - dtMin || 1)) * (trackEndX - trackStartX);
  scrubberGroup.appendChild(svgEl('line', {
    x1: trackZeroX, y1: scrubberY - 8,
    x2: trackZeroX, y2: scrubberY + 8,
    class: 'stdp-window-scrubber-zero-tick',
  }));

  // Visible thumb at selected dt
  const thumbX = trackStartX + ((selectedDt - dtMin) / (dtMax - dtMin || 1)) * (trackEndX - trackStartX);
  scrubberGroup.appendChild(svgEl('circle', {
    cx: thumbX, cy: scrubberY, r: 14,
    class: 'stdp-window-scrubber-thumb',
  }));

  // Click on scrubber track to jump to nearest dt
  scrubberGroup.addEventListener('click', (e) => {
    const rect = svg.getBoundingClientRect();
    const scaleX = width / rect.width;
    const clickX = (e.clientX - rect.left) * scaleX;
    const frac = (clickX - trackStartX) / (trackEndX - trackStartX);
    const newDt = Math.round(dtMin + frac * (dtMax - dtMin));
    const clampedDt = Math.max(dtMin, Math.min(dtMax, newDt));
    if (callbacks.onSelectDt) callbacks.onSelectDt(clampedDt);
  });

  // Keyboard: ArrowLeft/ArrowRight/Home/End
  scrubberGroup.addEventListener('keydown', (e) => {
    let newDt = selectedDt;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      newDt = Math.max(dtMin, selectedDt - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      newDt = Math.min(dtMax, selectedDt + 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      newDt = dtMin;
    } else if (e.key === 'End') {
      e.preventDefault();
      newDt = dtMax;
    } else {
      return;
    }
    if (newDt !== selectedDt && callbacks.onSelectDt) {
      callbacks.onSelectDt(newDt);
    }
  });

  svg.appendChild(scrubberGroup);

  return svg;
}

/**
 * Build the preset button row (each button >= 44x44px).
 * Uses createElement + textContent only.
 *
 * @param {number} selectedDt  currently selected dt (ms)
 * @param {object} callbacks  { onSelectDt(dt) }
 * @returns {HTMLDivElement} Container with preset buttons
 */
export function buildSTDPPresetButtons(selectedDt, callbacks = {}) {
  const container = document.createElement('div');
  container.className = 'stdp-window-presets';
  container.setAttribute('role', 'group');
  container.setAttribute('aria-label', 'STDP quick-timing presets');

  for (const preset of STDP_WINDOW_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'stdp-window-preset-btn' + (preset.dt === selectedDt ? ' active' : '');
    btn.setAttribute('aria-pressed', preset.dt === selectedDt ? 'true' : 'false');
    btn.setAttribute('data-dt', String(preset.dt));

    const dtSpan = document.createElement('span');
    dtSpan.className = 'stdp-window-preset-dt';
    dtSpan.textContent = (preset.dt > 0 ? '+' : '') + preset.dt + 'ms';

    const dirSpan = document.createElement('span');
    dirSpan.className = 'stdp-window-preset-dir';
    dirSpan.textContent = classifyDT(preset.dt);

    btn.appendChild(dtSpan);
    btn.appendChild(dirSpan);

    btn.addEventListener('click', () => {
      if (callbacks.onSelectDt) callbacks.onSelectDt(preset.dt);
    });

    container.appendChild(btn);
  }

  return container;
}

/**
 * Build the pairing-count toggle buttons (each >= 44px).
 * Uses createElement + textContent only.
 *
 * @param {number} selectedCount  currently selected pairing count
 * @param {object} callbacks  { onSelectCount(count) }
 * @returns {HTMLDivElement} Container with pairing-count buttons
 */
export function buildSTDPPairingToggle(selectedCount, callbacks = {}) {
  const container = document.createElement('div');
  container.className = 'stdp-window-pairing-toggle';
  container.setAttribute('role', 'group');
  container.setAttribute('aria-label', 'Spike pairing count');

  for (const count of STDP_PAIRING_COUNTS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'stdp-window-pairing-btn' + (count === selectedCount ? ' active' : '');
    btn.setAttribute('aria-pressed', count === selectedCount ? 'true' : 'false');
    btn.setAttribute('data-count', String(count));
    btn.textContent = count === 1 ? '1 pair' : count + ' pairs';

    btn.addEventListener('click', () => {
      if (callbacks.onSelectCount) callbacks.onSelectCount(count);
    });

    container.appendChild(btn);
  }

  return container;
}

/**
 * Build the live status readout for the selected dt and pairing count.
 * Uses createElement + textContent only.
 *
 * @param {object} data  { dt, dW, direction, pairingResult }
 * @returns {HTMLDivElement} Status readout element
 */
export function buildSTDPWindowStatusReadout(data) {
  const container = document.createElement('div');
  container.className = 'stdp-window-status';
  container.setAttribute('role', 'status');
  container.setAttribute('aria-live', 'polite');

  if (!data) {
    container.textContent = 'Run the sweep to see results.';
    return container;
  }

  const { dt, dW, direction, pairingResult } = data;

  const badge = document.createElement('span');
  const dirClass = direction === 'LTP'
    ? 'stdp-window-status-ltp'
    : direction === 'LTD'
      ? 'stdp-window-status-ltd'
      : 'stdp-window-status-coincident';
  badge.className = 'stdp-window-status-badge ' + dirClass;
  badge.textContent = direction === 'LTP'
    ? 'LTP (POTENTIATION)'
    : direction === 'LTD'
      ? 'LTD (DEPRESSION)'
      : 'COINCIDENT (NO CHANGE)';

  const detail = document.createElement('span');
  detail.className = 'stdp-window-status-detail';

  if (pairingResult) {
    const clampNote = pairingResult.clampedAtMax
      ? ' (clamped at wMax)'
      : pairingResult.clampedAtMin
        ? ' (clamped at wMin)'
        : '';
    detail.textContent =
      `${DELTA}t = ${dt > 0 ? '+' : ''}${dt} ms: single-pair ${DELTA}w = ` +
      `${dW > 0 ? '+' : ''}${dW.toFixed(6)}. ` +
      `${pairingResult.numPairings} pair${pairingResult.numPairings === 1 ? '' : 's'}: ` +
      `w ${pairingResult.wInitial.toFixed(4)} -> ${pairingResult.wFinal.toFixed(4)} ` +
      `(${pairingResult.pctChange > 0 ? '+' : ''}${pairingResult.pctChange.toFixed(2)}%)${clampNote}.`;
  } else {
    detail.textContent =
      `${DELTA}t = ${dt > 0 ? '+' : ''}${dt} ms: single-pair ${DELTA}w = ` +
      `${dW > 0 ? '+' : ''}${dW.toFixed(6)} (${direction}).`;
  }

  container.appendChild(badge);
  container.appendChild(detail);
  return container;
}
