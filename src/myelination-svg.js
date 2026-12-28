/**
 * SynapseTrace - Safe-DOM SVG Builder for the Myelination Lab
 * Constructs the interactive conduction-velocity trade-off chart using
 * ONLY document.createElementNS + textContent. No unsafe HTML injection
 * with dynamic data anywhere. All interactive controls are >= 44x44px. The scrubber
 * uses role="slider" with ArrowLeft/ArrowRight keyboard support.
 *
 * This module is imported by app.js (browser). The pure data-shape
 * helpers (buildChartModel) are exported for Node testability.
 */

import { MYELIN_PRESETS, classifyPropagationRelative } from './myelination.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Build a pure-data chart model from sweep results. Exported separately
 * so Node tests can verify the data shape without a DOM.
 *
 * @param {Array} sweepResults  Output of runMyelinationSweep()
 * @param {number} selectedIndex
 * @param {number} width  SVG viewBox width
 * @param {number} height  SVG viewBox height
 * @returns {object} Chart model with points, axes, threshold info
 */
export function buildChartModel(sweepResults, selectedIndex, width = 720, height = 480) {
  const padding = { top: 24, right: 24, bottom: 40, left: 64 };
  const plotW = width - padding.left - padding.right;
  // Plot area occupies the top portion; scrubber lives below it.
  const plotBottom = 340; // y coordinate of the x-axis line
  const plotH = plotBottom - padding.top;
  const scrubberY = 420; // y coordinate of the scrubber track
  const scrubberHitHeight = 120; // viewBox units -> >= 44px at 320px viewport

  const healthyCV = sweepResults.length > 0 ? sweepResults[0].conductionVelocity : 0;
  const cvValues = sweepResults.map((r) =>
    r.blockOccurred || r.conductionVelocity <= 0 ? 0 : r.conductionVelocity
  );
  const cvMax = Math.max(...cvValues, 1) * 1.15;

  const points = sweepResults.map((r, i) => {
    const x = padding.left + (i / (sweepResults.length - 1 || 1)) * plotW;
    const cv = cvValues[i];
    const y = plotBottom - (cv / cvMax) * plotH;
    const outcome = classifyPropagationRelative(r, healthyCV);
    return {
      index: i,
      x,
      y,
      cv,
      lossPct: r.lossPct,
      integrityPct: Math.round(r.integrity * 100),
      blockOccurred: r.blockOccurred,
      activatedNodes: r.activatedNodes,
      totalNodes: r.totalNodes,
      safetyFactor: r.safetyFactor,
      outcome,
      isSelected: i === selectedIndex,
      label: r.label,
    };
  });

  // Find block threshold x position (first blocking point)
  let blockThresholdX = null;
  for (const p of points) {
    if (p.outcome === 'block') { blockThresholdX = p.x; break; }
  }

  return {
    width,
    height,
    padding,
    plotW,
    plotH,
    plotBottom,
    scrubberY,
    scrubberHitHeight,
    cvMax,
    healthyCV,
    points,
    blockThresholdX,
    selectedIndex,
  };
}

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
 * Build the complete interactive myelination lab SVG chart.
 * All elements created via createElementNS. No unsafe HTML string parsing.
 *
 * @param {object} model  Chart model from buildChartModel()
 * @param {object} callbacks  { onSelect(index) }
 * @returns {SVGSVGElement} The constructed SVG element
 */
export function buildMyelinationChartSVG(model, callbacks = {}) {
  const { width, height, padding, plotW, plotH, plotBottom, scrubberY, scrubberHitHeight, cvMax, points, blockThresholdX, selectedIndex } = model;
  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': 'Conduction velocity versus myelin loss chart',
    class: 'myelination-chart-svg',
  });

  // ----- Grid lines and axis labels -----
  const gridGroup = svgEl('g', { class: 'myelination-grid' });

  // Y-axis ticks (CV)
  const yTicks = 5;
  for (let i = 0; i <= yTicks; i++) {
    const y = plotBottom - (i / yTicks) * plotH;
    const val = (i / yTicks) * cvMax;
    gridGroup.appendChild(svgEl('line', {
      x1: padding.left, y1: y, x2: width - padding.right, y2: y,
      class: 'myelination-grid-line',
    }));
    const label = svgEl('text', {
      x: padding.left - 8, y: y + 4,
      class: 'myelination-axis-label',
      'text-anchor': 'end',
    }, val.toFixed(0));
    gridGroup.appendChild(label);
  }

  // X-axis ticks (myelin loss %)
  for (const p of points) {
    gridGroup.appendChild(svgEl('line', {
      x1: p.x, y1: padding.top, x2: p.x, y2: plotBottom,
      class: 'myelination-grid-line',
    }));
    const label = svgEl('text', {
      x: p.x, y: plotBottom + 22,
      class: 'myelination-axis-label',
      'text-anchor': 'middle',
    }, p.lossPct + '%');
    gridGroup.appendChild(label);
  }

  // Axis lines
  gridGroup.appendChild(svgEl('line', {
    x1: padding.left, y1: padding.top,
    x2: padding.left, y2: plotBottom,
    class: 'myelination-axis-line',
  }));
  gridGroup.appendChild(svgEl('line', {
    x1: padding.left, y1: plotBottom,
    x2: width - padding.right, y2: plotBottom,
    class: 'myelination-axis-line',
  }));

  // Y-axis title
  const yTitle = svgEl('text', {
    x: 16, y: padding.top + plotH / 2,
    class: 'myelination-axis-title', 'text-anchor': 'middle',
    transform: `rotate(-90 16 ${padding.top + plotH / 2})`,
  }, 'CV (m/s)');
  gridGroup.appendChild(yTitle);

  svg.appendChild(gridGroup);

  // ----- Block threshold marker -----
  if (blockThresholdX !== null) {
    const thresholdGroup = svgEl('g', { class: 'myelination-threshold' });
    thresholdGroup.appendChild(svgEl('line', {
      x1: blockThresholdX, y1: padding.top,
      x2: blockThresholdX, y2: plotBottom,
      class: 'myelination-threshold-line',
    }));
    thresholdGroup.appendChild(svgEl('text', {
      x: blockThresholdX + 6, y: padding.top + 14,
      class: 'myelination-threshold-label',
    }, 'Block threshold'));
    svg.appendChild(thresholdGroup);
  }

  // ----- CV curve path -----
  const conductingPoints = points.filter((p) => p.outcome !== 'block');
  if (conductingPoints.length > 1) {
    let d = '';
    for (let i = 0; i < conductingPoints.length; i++) {
      const p = conductingPoints[i];
      d += (i === 0 ? 'M' : 'L') + p.x.toFixed(1) + ' ' + p.y.toFixed(1) + ' ';
    }
    svg.appendChild(svgEl('path', {
      d: d.trim(),
      class: 'myelination-cv-curve',
      fill: 'none',
    }));
  }

  // ----- Data points -----
  const pointsGroup = svgEl('g', { class: 'myelination-points' });
  for (const p of points) {
    const dotClass = p.outcome === 'block'
      ? 'myelination-dot myelination-dot-block'
      : p.outcome === 'slowed'
        ? 'myelination-dot myelination-dot-slowed'
        : 'myelination-dot myelination-dot-healthy';
    const dot = svgEl('circle', {
      cx: p.x, cy: p.y, r: p.isSelected ? 10 : 7,
      class: dotClass + (p.isSelected ? ' myelination-dot-selected' : ''),
    });
    pointsGroup.appendChild(dot);

    // CV value label above each point
    const cvText = p.outcome === 'block' ? 'Block' : p.cv.toFixed(1);
    pointsGroup.appendChild(svgEl('text', {
      x: p.x, y: p.y - 16,
      class: 'myelination-point-label',
      'text-anchor': 'middle',
    }, cvText));
  }
  svg.appendChild(pointsGroup);

  // ----- Interactive scrubber (role="slider") -----
  const scrubberGroup = svgEl('g', {
    class: 'myelination-scrubber',
    role: 'slider',
    tabindex: '0',
    'aria-label': 'Demyelination level scrubber. Use arrow keys to change level.',
    'aria-valuemin': '0',
    'aria-valuemax': String(points.length - 1),
    'aria-valuenow': String(selectedIndex),
    'aria-valuetext': points[selectedIndex] ? points[selectedIndex].label : '',
  });

  const trackStartX = points[0].x;
  const trackEndX = points[points.length - 1].x;

  // Large transparent hit rect: ensures >= 44px touch target at all
  // viewport scales. At 320px viewport the SVG scales to ~0.378x, so
  // 120 viewBox units -> ~45px on screen.
  scrubberGroup.appendChild(svgEl('rect', {
    x: trackStartX - 30,
    y: scrubberY - scrubberHitHeight / 2,
    width: (trackEndX - trackStartX) + 60,
    height: scrubberHitHeight,
    class: 'myelination-scrubber-hitarea',
    fill: 'transparent',
  }));

  // Track line
  scrubberGroup.appendChild(svgEl('line', {
    x1: trackStartX, y1: scrubberY,
    x2: trackEndX, y2: scrubberY,
    class: 'myelination-scrubber-track',
  }));

  // Visible thumb
  const selPoint = points[selectedIndex] || points[0];
  scrubberGroup.appendChild(svgEl('circle', {
    cx: selPoint.x, cy: scrubberY, r: 14,
    class: 'myelination-scrubber-thumb',
  }));

  // Click on scrubber track to jump to nearest point
  scrubberGroup.addEventListener('click', (e) => {
    const rect = svg.getBoundingClientRect();
    const scaleX = width / rect.width;
    const clickX = (e.clientX - rect.left) * scaleX;
    let nearest = 0;
    let minDist = Infinity;
    for (let i = 0; i < points.length; i++) {
      const dist = Math.abs(points[i].x - clickX);
      if (dist < minDist) { minDist = dist; nearest = i; }
    }
    if (callbacks.onSelect) callbacks.onSelect(nearest);
  });

  // Keyboard: ArrowLeft/ArrowRight
  scrubberGroup.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' && selectedIndex > 0) {
      e.preventDefault();
      if (callbacks.onSelect) callbacks.onSelect(selectedIndex - 1);
    } else if (e.key === 'ArrowRight' && selectedIndex < points.length - 1) {
      e.preventDefault();
      if (callbacks.onSelect) callbacks.onSelect(selectedIndex + 1);
    }
  });

  svg.appendChild(scrubberGroup);

  return svg;
}

/**
 * Build the preset button row (each button >= 44x44px).
 * Uses createElement + textContent only.
 *
 * @param {Array} sweepResults
 * @param {number} selectedIndex
 * @param {object} callbacks  { onSelect(index) }
 * @returns {HTMLDivElement} Container with preset buttons
 */
export function buildPresetButtons(sweepResults, selectedIndex, callbacks = {}) {
  const container = document.createElement('div');
  container.className = 'myelination-presets';
  container.setAttribute('role', 'group');
  container.setAttribute('aria-label', 'Demyelination quick-step presets');

  for (let i = 0; i < sweepResults.length; i++) {
    const r = sweepResults[i];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'myelination-preset-btn' + (i === selectedIndex ? ' active' : '');
    btn.setAttribute('aria-pressed', i === selectedIndex ? 'true' : 'false');
    btn.setAttribute('data-index', String(i));

    const lossSpan = document.createElement('span');
    lossSpan.className = 'myelination-preset-loss';
    lossSpan.textContent = r.lossPct + '%';

    const outcomeSpan = document.createElement('span');
    outcomeSpan.className = 'myelination-preset-outcome';
    const outcome = r.blockOccurred || r.conductionVelocity <= 0
      ? 'Block'
      : r.conductionVelocity.toFixed(1) + ' m/s';
    outcomeSpan.textContent = outcome;

    btn.appendChild(lossSpan);
    btn.appendChild(outcomeSpan);

    btn.addEventListener('click', () => {
      if (callbacks.onSelect) callbacks.onSelect(i);
    });

    container.appendChild(btn);
  }

  return container;
}

/**
 * Build the live status readout for the selected preset.
 * Uses createElement + textContent only.
 *
 * @param {object} point  Selected point from chart model
 * @returns {HTMLDivElement} Status readout element
 */
export function buildStatusReadout(point) {
  const container = document.createElement('div');
  container.className = 'myelination-status';
  container.setAttribute('role', 'status');
  container.setAttribute('aria-live', 'polite');

  if (!point) {
    container.textContent = 'Run the sweep to see results.';
    return container;
  }

  const outcomeClass = point.outcome === 'block'
    ? 'myelination-status-block'
    : point.outcome === 'slowed'
      ? 'myelination-status-slowed'
      : 'myelination-status-healthy';

  const badge = document.createElement('span');
  badge.className = 'myelination-status-badge ' + outcomeClass;
  badge.textContent = point.outcome === 'block'
    ? 'CONDUCTION BLOCK'
    : point.outcome === 'slowed'
      ? 'SLOWED CONDUCTION'
      : 'HEALTHY SALTATORY';

  const detail = document.createElement('span');
  detail.className = 'myelination-status-detail';
  const sfText = Number.isFinite(point.safetyFactor) ? point.safetyFactor.toFixed(2) : 'N/A';
  detail.textContent = point.outcome === 'block'
    ? `${point.lossPct}% loss: conduction block, ${point.activatedNodes} of ${point.totalNodes} nodes activate (SF ${sfText}).`
    : `${point.lossPct}% loss: ${point.cv.toFixed(1)} m/s across ${point.activatedNodes}/${point.totalNodes} nodes (SF ${sfText}).`;

  container.appendChild(badge);
  container.appendChild(detail);
  return container;
}
