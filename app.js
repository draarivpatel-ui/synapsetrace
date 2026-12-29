/**
 * SynapseTrace - Main Application
 * Zero-backend, offline-first neuroscience simulator UI.
 * All computation is deterministic pure JS. No external dependencies.
 */

import {
  simulate, detectPeaks, measureRestingPotential,
  HH_DEFAULTS, steadyState,
} from './src/hh.js';
import {
  simulateAxon, demyelinationSweep, computeSafetyFactor,
  AXON_DEFAULTS,
} from './src/axon.js';
import { createRescueLab } from './src/rescue-view.js';
import { createExcitabilityLab } from './src/excitability-view.js';
import {
  stdpWindow, stdpCurve, simulatePairingProtocol,
  STDP_DEFAULTS,
} from './src/stdp.js';
import {
  hhToCSV, axonToCSV, stdpCurveToCSV, stdpTraceToCSV,
  toJSON, buildExportPackage, downloadFile,
} from './src/export.js';
import { buildTakeaway } from './src/takeaway.js';
import {
  encodeSimHash, decodeSimHash, buildShareUrl,
  SHARE_FIELDS, SHARE_TO_SLIDER, SHARE_TABS, defaultValues,
} from './src/share.js';
import { buildPrintSummary } from './src/printsheet.js';
import {
  runMyelinationSweep, buildMyelinationSummary,
  MYELIN_PRESETS, MYELINATION_LAB_DEFAULTS,
} from './src/myelination.js';
import {
  buildChartModel, buildMyelinationChartSVG,
  buildPresetButtons, buildStatusReadout,
} from './src/myelination-svg.js';
import {
  runSTDPWindowSweep, computeAllPairingCounts, computePairingAccumulation,
  buildSTDPWindowChartModel, buildSTDPWindowChartSVG,
  buildSTDPPresetButtons, buildSTDPPairingToggle,
  buildSTDPWindowStatusReadout, buildSTDPWindowSummary,
  stdpWindowToCSV, nearestSweepIndex, classifyDT,
  STDP_WINDOW_PRESETS, STDP_PAIRING_COUNTS,
} from './src/stdp-window.js';
import {
  COMPARATOR_PRESETS, runComparator, buildComparatorChartModel,
  buildComparatorChartSVG, buildComparatorPresetButtons,
  buildComparatorStatusReadout, buildComparatorSummary,
  comparatorToCSV,
} from './src/comparator.js';
import {
  CASES, getCase, computeCaseTrace, gradeCaseAttempt,
  buildCaseChartModel, buildCaseChartSVG, buildCaseSelector,
  buildCaseChoices, buildCaseCluesTable, buildCaseFeedback,
  recordCaseResult, getCaseProgress, getCompletedCount,
  isCaseCompleted, resetCaseProgress, loadProgressFromStorage,
  exportCasesCsv, CASES_DISCLAIMER,
} from './src/cases.js';

// ---------- State ----------
const state = {
  theme: 'light',
  activeTab: 'hh',
  hhResult: null,
  axonResult: null,
  axonSweepData: null,
  stdpResult: null,
  stdpCurveData: null,
  demoStep: 0,
  demoActive: false,
  myelinationSweep: null,
  myelinationSelectedIndex: 0,
  stdpWindowSweep: null,
  stdpWindowSelectedDt: 10,
  stdpWindowPairingCount: 10,
  comparatorResult: null,
  comparatorPresetId: 'ttx',
  caseSelectedId: 'ttx-pufferfish',
  caseTrace: null,
  caseChosenId: null,
  caseGrade: null,
};

// ---------- DOM Helpers ----------
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

function getCSSVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// ---------- Theme ----------
function initTheme() {
  const saved = localStorage.getItem('synapsetrace-theme');
  const preferred = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  state.theme = saved || preferred;
  applyTheme();

  $('#theme-toggle').addEventListener('click', () => {
    state.theme = state.theme === 'light' ? 'dark' : 'light';
    localStorage.setItem('synapsetrace-theme', state.theme);
    applyTheme();
    refreshAllPlots();
  });
}

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.theme);
}

// ---------- Tab Navigation ----------
function initTabs() {
  $$('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.tab;
      if (target !== 'axon') rescueLab.pause();
      state.activeTab = target;

      $$('.tab').forEach((t) => {
        t.classList.toggle('active', t === tab);
        t.setAttribute('aria-selected', t === tab ? 'true' : 'false');
      });

      $$('.panel').forEach((p) => {
        p.classList.toggle('active', p.id === `panel-${target}`);
      });

      refreshAllPlots();
      updateTakeaway();
      scheduleHashUpdate();
    });
  });
}

// ---------- Canvas Plotting ----------
function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  if (!canvas.dataset.baseHeight) {
    const attrH = parseFloat(canvas.getAttribute('height'));
    canvas.dataset.baseHeight = String(attrH > 0 ? attrH : (canvas.height || 240));
  }
  // Clear any stale inline width so CSS width:100% measures the live visible container
  canvas.style.width = '';
  const rect = canvas.getBoundingClientRect();
  const w = rect.width > 0 ? rect.width : (parseFloat(canvas.dataset.baseWidth) || 0);
  const h = parseFloat(canvas.dataset.baseHeight);
  if (w > 0) {
    canvas.dataset.baseWidth = String(w);
  }
  if (w <= 0) {
    const ctx = canvas.getContext('2d');
    return { ctx, width: 0, height: h };
  }
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, width: w, height: h };
}

function drawAxes(ctx, w, h, opts = {}) {
  const {
    padding = { top: 20, right: 20, bottom: 36, left: 56 },
    xMin = 0, xMax = 1, yMin = 0, yMax = 1,
    xLabel = '', yLabel = '',
    xTicks = 5, yTicks = 5,
  } = opts;

  const plotW = w - padding.left - padding.right;
  const plotH = h - padding.top - padding.bottom;

  const cssGrid = getCSSVar('--plot-grid');
  const cssAxis = getCSSVar('--plot-axis');
  const cssText = getCSSVar('--text-muted');

  ctx.clearRect(0, 0, w, h);

  // Grid lines
  ctx.strokeStyle = cssGrid;
  ctx.lineWidth = 1;
  ctx.font = '11px -apple-system, sans-serif';
  ctx.fillStyle = cssText;

  // X grid + labels
  for (let i = 0; i <= xTicks; i++) {
    const x = padding.left + (i / xTicks) * plotW;
    const val = xMin + (i / xTicks) * (xMax - xMin);
    ctx.beginPath();
    ctx.moveTo(x, padding.top);
    ctx.lineTo(x, h - padding.bottom);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillText(formatTick(val), x, h - padding.bottom + 16);
  }

  // Y grid + labels
  for (let i = 0; i <= yTicks; i++) {
    const y = h - padding.bottom - (i / yTicks) * plotH;
    const val = yMin + (i / yTicks) * (yMax - yMin);
    ctx.beginPath();
    ctx.moveTo(padding.left, y);
    ctx.lineTo(w - padding.right, y);
    ctx.stroke();
    ctx.textAlign = 'right';
    ctx.fillText(formatTick(val), padding.left - 8, y + 4);
  }

  // Axis lines
  ctx.strokeStyle = cssAxis;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padding.left, padding.top);
  ctx.lineTo(padding.left, h - padding.bottom);
  ctx.lineTo(w - padding.right, h - padding.bottom);
  ctx.stroke();

  // Zero line if in range
  if (yMin < 0 && yMax > 0) {
    const zeroY = h - padding.bottom - ((0 - yMin) / (yMax - yMin)) * plotH;
    ctx.strokeStyle = cssAxis;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(padding.left, zeroY);
    ctx.lineTo(w - padding.right, zeroY);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Axis labels
  if (xLabel) {
    ctx.fillStyle = cssText;
    ctx.textAlign = 'center';
    ctx.font = '12px -apple-system, sans-serif';
    ctx.fillText(xLabel, padding.left + plotW / 2, h - 4);
  }
  if (yLabel) {
    ctx.save();
    ctx.translate(14, padding.top + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.fillStyle = cssText;
    ctx.font = '12px -apple-system, sans-serif';
    ctx.fillText(yLabel, 0, 0);
    ctx.restore();
  }

  return { plotW, plotH, padding };
}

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

function plotLine(ctx, data, xArr, yArr, opts = {}) {
  const {
    padding = { top: 20, right: 20, bottom: 36, left: 56 },
    xMin = 0, xMax = 1, yMin = 0, yMax = 1,
    color = '#0ea5e9', lineWidth = 2,
  } = opts;

  const plotW = ctx.canvas.width / (window.devicePixelRatio || 1) - padding.left - padding.right;
  const plotH = ctx.canvas.height / (window.devicePixelRatio || 1) - padding.top - padding.bottom;
  const h = ctx.canvas.height / (window.devicePixelRatio || 1);

  const xSpan = xMax - xMin || 1;
  const ySpan = yMax - yMin || 1;
  const toX = (x) => padding.left + ((x - xMin) / xSpan) * plotW;
  const toY = (y) => h - padding.bottom - ((y - yMin) / ySpan) * plotH;

  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();

  let started = false;
  for (let i = 0; i < xArr.length; i++) {
    const x = toX(xArr[i]);
    const y = toY(yArr[i]);
    if (!started) { ctx.moveTo(x, y); started = true; }
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

// ---------- HH Tab ----------
function initHH() {
  const sliders = ['hh-current', 'hh-duration', 'hh-start', 'hh-temp', 'hh-ttx', 'hh-tea'];

  sliders.forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => {
      updateHHLabel(id);
      runHH();
    });
  });

  $('#hh-run').addEventListener('click', runHH);
  $('#hh-reset').addEventListener('click', resetHH);
  $('#hh-export-csv').addEventListener('click', exportHHCSV);
  $('#hh-export-json').addEventListener('click', exportHHJSON);

  updateAllHHLabels();
  runHH();
  createExcitabilityLab($('#excitability-lab'));
  initComparatorLab();
}

function updateHHLabel(id) {
  const el = document.getElementById(id);
  const valEl = document.getElementById(id + '-val');
  if (!el || !valEl) return;
  const v = parseFloat(el.value);
  switch (id) {
    case 'hh-current': valEl.textContent = v + ' \u03BCA/cm\u00B2'; break;
    case 'hh-duration': valEl.textContent = v + ' ms'; break;
    case 'hh-start': valEl.textContent = v + ' ms'; break;
    case 'hh-temp': valEl.textContent = v.toFixed(1) + ' \u00B0C'; break;
    case 'hh-ttx': valEl.textContent = v + '%'; break;
    case 'hh-tea': valEl.textContent = v + '%'; break;
  }
}

function updateAllHHLabels() {
  ['hh-current', 'hh-duration', 'hh-start', 'hh-temp', 'hh-ttx', 'hh-tea'].forEach(updateHHLabel);
}

function getHHParams() {
  return {
    Iext: parseFloat($('#hh-current').value),
    pulseDuration: parseFloat($('#hh-duration').value),
    pulseStart: parseFloat($('#hh-start').value),
    temperature: parseFloat($('#hh-temp').value),
    ttxBlock: parseFloat($('#hh-ttx').value) / 100,
    teaBlock: parseFloat($('#hh-tea').value) / 100,
    duration: 50,
    dt: 0.01,
    Vrest: -65,
  };
}

function runHH() {
  const params = getHHParams();
  const result = simulate(params);
  state.hhResult = result;
  plotHH(result);
  updateHHStats(result);
  updateTakeaway();
  scheduleHashUpdate();
}

function resetHH() {
  $('#hh-current').value = 10;
  $('#hh-duration').value = 10;
  $('#hh-start').value = 5;
  $('#hh-temp').value = 6.3;
  $('#hh-ttx').value = 0;
  $('#hh-tea').value = 0;
  updateAllHHLabels();
  runHH();
}

function plotHH(result) {
  const { t, V, m, h, n, INa, IK } = result;

  // --- Voltage plot ---
  const canvasV = $('#hh-plot-v');
  const { ctx: ctxV, width: wV, height: hV } = setupCanvas(canvasV);
  if (wV <= 0) return;
  const vMin = Math.min(...V) - 5;
  const vMax = Math.max(...V) + 5;
  drawAxes(ctxV, wV, hV, {
    xMin: 0, xMax: t[t.length - 1],
    yMin: vMin, yMax: vMax,
    xLabel: 'Time (ms)', yLabel: 'V (mV)',
  });
  plotLine(ctxV, null, t, V, {
    xMin: 0, xMax: t[t.length - 1], yMin: vMin, yMax: vMax,
    color: getCSSVar('--plot-v'), lineWidth: 2,
  });

  // Overlay ionic currents (rescaled to fit the voltage axis; standard
  // electrophysiology sign convention: inward I_Na < 0 deflects downward,
  // outward I_K > 0 deflects upward).
  const iMax = Math.max(...INa.map(Math.abs), ...IK.map(Math.abs), 1);
  const iScale = (vMax - vMin) / (2 * iMax) * 0.3;
  const iMid = (vMax + vMin) / 2;
  const INaScaled = INa.map((v) => iMid + v * iScale);
  const IKScaled = IK.map((v) => iMid + v * iScale);

  // Draw scale note on the plot
  ctxV.fillStyle = getCSSVar('--text-muted');
  ctxV.font = '10px -apple-system, sans-serif';
  ctxV.textAlign = 'right';
  ctxV.fillText('I_Na (inward < 0), I_K (outward > 0) rescaled for display', wV - 24, 16);
  plotLine(ctxV, null, t, INaScaled, {
    xMin: 0, xMax: t[t.length - 1], yMin: vMin, yMax: vMax,
    color: getCSSVar('--plot-ina'), lineWidth: 1.5,
  });
  plotLine(ctxV, null, t, IKScaled, {
    xMin: 0, xMax: t[t.length - 1], yMin: vMin, yMax: vMax,
    color: getCSSVar('--plot-ik'), lineWidth: 1.5,
  });

  // --- Gating variables plot ---
  const canvasG = $('#hh-plot-gates');
  const { ctx: ctxG, width: wG, height: hG } = setupCanvas(canvasG);
  if (wG <= 0) return;
  drawAxes(ctxG, wG, hG, {
    xMin: 0, xMax: t[t.length - 1],
    yMin: 0, yMax: 1,
    xLabel: 'Time (ms)', yLabel: 'Gate value',
  });
  plotLine(ctxG, null, t, m, {
    xMin: 0, xMax: t[t.length - 1], yMin: 0, yMax: 1,
    color: getCSSVar('--plot-m'), lineWidth: 2,
  });
  plotLine(ctxG, null, t, h, {
    xMin: 0, xMax: t[t.length - 1], yMin: 0, yMax: 1,
    color: getCSSVar('--plot-h'), lineWidth: 2,
  });
  plotLine(ctxG, null, t, n, {
    xMin: 0, xMax: t[t.length - 1], yMin: 0, yMax: 1,
    color: getCSSVar('--plot-n'), lineWidth: 2,
  });

  // --- Phase portrait (V vs n) ---
  const canvasP = $('#hh-plot-phase');
  const { ctx: ctxP, width: wP, height: hP } = setupCanvas(canvasP);
  if (wP <= 0) return;
  drawAxes(ctxP, wP, hP, {
    xMin: vMin, xMax: vMax,
    yMin: 0, yMax: 1,
    xLabel: 'V (mV)', yLabel: 'n (K activation)',
  });
  plotLine(ctxP, null, V, n, {
    xMin: vMin, xMax: vMax, yMin: 0, yMax: 1,
    color: getCSSVar('--plot-n'), lineWidth: 1.5,
  });
}

function updateHHStats(result) {
  const { t, V, params } = result;
  const restWindow = params.pulseStart > 0 ? Math.min(2, params.pulseStart) : 0;
  const resting = restWindow > 0 ? measureRestingPotential(t, V, restWindow) : V[0];
  const peaks = detectPeaks(t, V, 0);
  const peakV = peaks.length > 0 ? Math.max(...peaks.map((p) => p.voltage)) : Math.max(...V);

  $('#stat-resting').textContent = resting.toFixed(1) + ' mV';
  $('#stat-peak').textContent = peakV.toFixed(1) + ' mV';
  $('#stat-count').textContent = peaks.length;
  $('#stat-q10').textContent = params.tempFactor.toFixed(2) + '\u00D7';

  // Color code
  $('#stat-resting').className = 'stat-value ' + (resting > -70 && resting < -60 ? 'good' : 'warn');
  $('#stat-peak').className = 'stat-value ' + (peakV > 25 ? 'good' : peakV > 0 ? 'warn' : 'bad');

  // Show educational note when TEA block exceeds 80%
  const teaNote = $('#hh-tea-note');
  if (teaNote) {
    teaNote.hidden = !(params.teaBlock > 0.8);
  }
}

function exportHHCSV() {
  if (!state.hhResult) return;
  const csv = hhToCSV(state.hhResult);
  downloadFile(csv, 'synapsetrace-hh-trace.csv', 'text/csv');
}

function exportHHJSON() {
  if (!state.hhResult) return;
  const pkg = buildExportPackage('hodgkin-huxley', state.hhResult, {
    description: 'HH squid axon simulation with current clamp',
  });
  downloadFile(toJSON(pkg), 'synapsetrace-hh-trace.json', 'application/json');
}

// ---------- Axon Tab ----------
let sweepTimer = null;
let rescueLab;

function syncAxonLesionBounds() {
  const numNodes = parseInt($('#axon-nodes').value, 10);
  const startEl = $('#axon-demy-start');
  const extentEl = $('#axon-demy-extent');
  const maxStart = Math.max(0, numNodes - 2);
  const maxExtent = Math.max(0, numNodes - 1);
  startEl.max = String(maxStart);
  extentEl.max = String(maxExtent);
  if (parseInt(startEl.value, 10) > maxStart) {
    startEl.value = String(maxStart);
    updateAxonLabel('axon-demy-start');
  }
  if (parseInt(extentEl.value, 10) > maxExtent) {
    extentEl.value = String(maxExtent);
    updateAxonLabel('axon-demy-extent');
  }
}

function invalidateAxonSweep(rerunIfVisible = true) {
  state.axonSweepData = null;
  state.myelinationSweep = null;
  clearTimeout(sweepTimer);
  if (rerunIfVisible && state.activeTab === 'axon') {
    sweepTimer = setTimeout(() => {
      runAxonSweep();
      runMyelinationLab();
    }, 80);
  }
}

function initAxon() {
  rescueLab = createRescueLab($('#rescue-lab'));
  $('#rescue-case').addEventListener('click', () => {
    loadAxonCase(getCase('focal-demyelination').workbench);
  });
  const sliders = ['axon-nodes', 'axon-internode', 'axon-diameter', 'axon-myelin', 'axon-demy-start', 'axon-demy-extent'];
  const sweepAffecting = new Set(['axon-nodes', 'axon-internode', 'axon-diameter', 'axon-demy-start', 'axon-demy-extent']);

  sliders.forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => {
      if (id === 'axon-nodes') {
        syncAxonLesionBounds();
      }
      updateAxonLabel(id);
      runAxon();
      if (sweepAffecting.has(id)) {
        invalidateAxonSweep(true);
      }
    });
  });

  $('#axon-run').addEventListener('click', runAxon);
  $('#axon-reset').addEventListener('click', resetAxon);
  $('#axon-export-csv').addEventListener('click', exportAxonCSV);
  $('#axon-export-json').addEventListener('click', exportAxonJSON);
  $('#axon-sweep-run').addEventListener('click', runAxonSweep);

  syncAxonLesionBounds();
  updateAllAxonLabels();
  runAxon();
  initMyelinationLab();
}

function updateAxonLabel(id) {
  const el = document.getElementById(id);
  const valEl = document.getElementById(id + '-val');
  if (!el || !valEl) return;
  const v = parseFloat(el.value);
  switch (id) {
    case 'axon-nodes': valEl.textContent = v; break;
    case 'axon-internode': valEl.textContent = v + ' \u03BCm'; break;
    case 'axon-diameter': valEl.textContent = v + ' \u03BCm'; break;
    case 'axon-myelin': valEl.textContent = v + '%'; break;
    case 'axon-demy-start': valEl.textContent = v; break;
    case 'axon-demy-extent': valEl.textContent = v + (v === 1 ? ' internode' : ' internodes'); break;
  }
}

function updateAllAxonLabels() {
  ['axon-nodes', 'axon-internode', 'axon-diameter', 'axon-myelin', 'axon-demy-start', 'axon-demy-extent'].forEach(updateAxonLabel);
}

function getAxonParams() {
  return {
    numNodes: parseInt($('#axon-nodes').value, 10),
    internodeLength: parseFloat($('#axon-internode').value),
    axonDiameter: parseFloat($('#axon-diameter').value),
    myelinIntegrity: parseFloat($('#axon-myelin').value) / 100,
    demyelinationStart: parseInt($('#axon-demy-start').value, 10),
    demyelinationExtent: parseInt($('#axon-demy-extent').value, 10),
  };
}

function runAxon() {
  const params = getAxonParams();
  const result = simulateAxon(params);
  state.axonResult = result;
  rescueLab.setBaseline(result);
  plotAxon(result);
  updateAxonStats(result);
  updateTakeaway();
  scheduleHashUpdate();
}

function resetAxon() {
  $('#axon-nodes').value = 11;
  syncAxonLesionBounds();
  $('#axon-internode').value = 200;
  $('#axon-diameter').value = 10;
  $('#axon-myelin').value = 100;
  $('#axon-demy-start').value = 2;
  $('#axon-demy-extent').value = 3;
  updateAllAxonLabels();
  runAxon();
  invalidateAxonSweep(true);
}

function plotAxon(result) {
  const { t, nodeVoltages, compartments, V } = result;
  const numNodes = nodeVoltages.length;

  // --- Node voltage traces ---
  const canvas = $('#axon-plot-nodes');
  const { ctx, width: w, height: h } = setupCanvas(canvas);
  if (w <= 0) return;

  let vMin = Infinity, vMax = -Infinity;
  for (const nv of nodeVoltages) {
    for (let i = 0; i < nv.length; i++) {
      if (nv[i] < vMin) vMin = nv[i];
      if (nv[i] > vMax) vMax = nv[i];
    }
  }
  vMin = Math.min(vMin - 5, -80);
  vMax = Math.max(vMax + 5, 40);

  drawAxes(ctx, w, h, {
    xMin: 0, xMax: t[t.length - 1],
    yMin: vMin, yMax: vMax,
    xLabel: 'Time (ms)', yLabel: 'V (mV)',
  });

  // Color gradient from blue (node 0) to red (last node)
  const colors = [];
  for (let i = 0; i < numNodes; i++) {
    const frac = numNodes > 1 ? i / (numNodes - 1) : 0;
    const r = Math.round(14 + frac * 230);
    const g = Math.round(165 - frac * 100);
    const b = Math.round(233 - frac * 180);
    colors.push(`rgb(${r},${g},${b})`);
  }

  for (let i = 0; i < numNodes; i++) {
    plotLine(ctx, null, t, nodeVoltages[i], {
      xMin: 0, xMax: t[t.length - 1], yMin: vMin, yMax: vMax,
      color: colors[i], lineWidth: 1.5,
    });
  }

  // Update legend
  const legend = $('#axon-legend');
  legend.innerHTML = '';
  const maxLegend = Math.min(numNodes, 6);
  for (let i = 0; i < maxLegend; i++) {
    const item = document.createElement('span');
    item.className = 'legend-item';
    const swatch = document.createElement('span');
    swatch.className = 'legend-swatch';
    swatch.style.background = colors[i];
    item.appendChild(swatch);
    item.appendChild(document.createTextNode('Node ' + i));
    legend.appendChild(item);
  }
  if (numNodes > maxLegend) {
    const item = document.createElement('span');
    item.className = 'legend-item';
    item.textContent = `... +${numNodes - maxLegend} more`;
    legend.appendChild(item);
  }

  // --- Heatmap ---
  const canvasH = $('#axon-plot-heatmap');
  const { ctx: ctxH, width: wH, height: hH } = setupCanvas(canvasH);
  if (wH <= 0) return;
  drawHeatmap(ctxH, wH, hH, V, compartments, t);
}

function drawHeatmap(ctx, w, h, V, compartments, t) {
  if (w <= 0) return;
  const padding = { top: 20, right: 20, bottom: 36, left: 56 };
  const plotW = w - padding.left - padding.right;
  const plotH = h - padding.top - padding.bottom;

  ctx.clearRect(0, 0, w, h);

  const numComps = compartments.length;
  const numSteps = t.length;
  const cellW = plotW / numSteps;
  const cellH = plotH / numComps;

  // Find global min/max for color scaling
  let vMin = Infinity, vMax = -Infinity;
  for (const arr of V) {
    for (let i = 0; i < arr.length; i++) {
      if (arr[i] < vMin) vMin = arr[i];
      if (arr[i] > vMax) vMax = arr[i];
    }
  }
  const span = vMax - vMin || 1;

  // Draw heatmap cells (subsample for performance)
  const xStep = Math.max(1, Math.floor(numSteps / 200));
  for (let ci = 0; ci < numComps; ci++) {
    for (let si = 0; si < numSteps; si += xStep) {
      const val = V[ci][si];
      const norm = (val - vMin) / span;
      // Blue (rest) -> red (peak) colormap
      const r = Math.round(255 * Math.max(0, norm * 2 - 0.5));
      const g = Math.round(255 * (1 - Math.abs(norm - 0.5) * 2));
      const b = Math.round(255 * Math.max(0, 0.5 - norm * 2 + 0.5));
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(
        padding.left + si * cellW,
        padding.top + (numComps - 1 - ci) * cellH,
        cellW * xStep + 0.5,
        cellH + 0.5
      );
    }
  }

  // Axes
  const cssAxis = getCSSVar('--plot-axis');
  const cssText = getCSSVar('--text-muted');
  ctx.strokeStyle = cssAxis;
  ctx.lineWidth = 1;
  ctx.strokeRect(padding.left, padding.top, plotW, plotH);

  ctx.fillStyle = cssText;
  ctx.font = '11px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Time (ms)', padding.left + plotW / 2, h - 4);

  ctx.save();
  ctx.translate(14, padding.top + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.fillText('Compartment', 0, 0);
  ctx.restore();

  // Time labels
  ctx.textAlign = 'center';
  const tMax = t[t.length - 1];
  for (let i = 0; i <= 5; i++) {
    const x = padding.left + (i / 5) * plotW;
    ctx.fillText((i / 5 * tMax).toFixed(0), x, h - padding.bottom + 16);
  }
}

function updateAxonStats(result) {
  const { conductionVelocity, activationTimes, blockOccurred, params } = result;
  const activated = activationTimes.filter((t) => t >= 0).length;
  const blocked = blockOccurred || conductionVelocity <= 0;

  $('#stat-cv').textContent = blocked
    ? 'Block'
    : conductionVelocity.toFixed(1) + ' m/s';
  $('#stat-cv').className = 'stat-value ' + (blocked ? 'bad' : conductionVelocity > 10 ? 'good' : 'warn');

  $('#stat-activated').textContent = activated + ' / ' + params.numNodes;
  $('#stat-activated').className = 'stat-value ' + (activated === params.numNodes ? 'good' : activated > 0 ? 'warn' : 'bad');

  $('#stat-block').textContent = blockOccurred ? 'YES' : 'No';
  $('#stat-block').className = 'stat-value ' + (blockOccurred ? 'bad' : 'good');

  const safety = computeSafetyFactor(result);
  $('#stat-safety').textContent = safety === Infinity ? 'N/A' : safety.toFixed(2);
  $('#stat-safety').className = 'stat-value ' + (safety >= 1 ? 'good' : 'bad');
}

function exportAxonCSV() {
  if (!state.axonResult) return;
  const csv = axonToCSV(state.axonResult);
  downloadFile(csv, 'synapsetrace-axon-trace.csv', 'text/csv');
}

function exportAxonJSON() {
  if (!state.axonResult) return;
  const pkg = buildExportPackage('myelinated-axon', state.axonResult, {
    description: 'Multi-compartment myelinated axon saltatory conduction',
  });
  downloadFile(toJSON(pkg), 'synapsetrace-axon-trace.json', 'application/json');
}

function runAxonSweep() {
  const baseParams = getAxonParams();
  const integrityLevels = [];
  for (let i = 0; i <= 20; i++) integrityLevels.push(1.0 - i * 0.05);

  const results = demyelinationSweep({
    ...baseParams,
    integrityLevels,
  });
  state.axonSweepData = results;
  plotAxonSweep(results);
}

function plotAxonSweep(results) {
  const canvas = $('#axon-plot-sweep');
  if (!canvas) return;
  const { ctx, width: w, height: h } = setupCanvas(canvas);
  if (w <= 0) return;

  const padding = { top: 20, right: 48, bottom: 36, left: 56 };
  const plotH = h - padding.top - padding.bottom;
  const rightX = w - padding.right;

  const integrity = results.map((r) => r.integrity * 100); // convert to %
  const cvs = results.map((r) => r.conductionVelocity);
  const sfs = results.map((r) => r.safetyFactor === Infinity ? 0 : r.safetyFactor);

  const cvMax = Math.max(...cvs, 1) * 1.1;
  const sfMax = Math.max(...sfs, 2) * 1.1;

  drawAxes(ctx, w, h, {
    padding,
    xMin: 0, xMax: 100,
    yMin: 0, yMax: cvMax,
    xLabel: 'Myelin Integrity (%)', yLabel: 'CV (m/s)',
    xTicks: 5, yTicks: 5,
  });

  // Right-axis spine + Safety Factor tick labels
  const sfColor = getCSSVar('--plot-ltd');
  const cssAxis = getCSSVar('--plot-axis');
  ctx.strokeStyle = cssAxis;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(rightX, padding.top);
  ctx.lineTo(rightX, h - padding.bottom);
  ctx.stroke();

  ctx.font = '11px -apple-system, sans-serif';
  ctx.fillStyle = sfColor;
  ctx.textAlign = 'left';
  for (let i = 0; i <= 5; i++) {
    const y = h - padding.bottom - (i / 5) * plotH;
    const sfVal = (i / 5) * sfMax;
    ctx.fillText(formatTick(sfVal), rightX + 6, y + 4);
  }
  ctx.save();
  ctx.translate(w - 10, padding.top + plotH / 2);
  ctx.rotate(Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.font = '12px -apple-system, sans-serif';
  ctx.fillText('SF', 0, 0);
  ctx.restore();

  // Plot CV curve (blue)
  plotLine(ctx, null, integrity, cvs, {
    padding,
    xMin: 0, xMax: 100, yMin: 0, yMax: cvMax,
    color: getCSSVar('--plot-v'), lineWidth: 2.5,
  });

  // Plot SF curve on right axis (red)
  const sfScaled = sfs.map((sf) => (sf / sfMax) * cvMax);
  plotLine(ctx, null, integrity, sfScaled, {
    padding,
    xMin: 0, xMax: 100, yMin: 0, yMax: cvMax,
    color: sfColor, lineWidth: 2,
  });

  // Mark SF=1.0 threshold line
  const sf1Y = h - padding.bottom - (1.0 / sfMax) * plotH;
  ctx.strokeStyle = sfColor;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(padding.left, sf1Y);
  ctx.lineTo(rightX, sf1Y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = sfColor;
  ctx.font = '11px -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('SF=1.0', rightX - 4, sf1Y - 4);
}

// ---------- Myelination Trade-Off Lab ----------

/**
 * Run the myelination sweep and render the interactive lab.
 * Computes live from the axon engine across all preset demyelination levels.
 */
function runMyelinationLab() {
  const baseParams = getAxonParams();
  state.myelinationSweep = runMyelinationSweep({
    numNodes: baseParams.numNodes,
    internodeLength: baseParams.internodeLength,
    axonDiameter: baseParams.axonDiameter,
    demyelinationStart: baseParams.demyelinationStart >= 0 ? baseParams.demyelinationStart : 2,
    demyelinationExtent: baseParams.demyelinationExtent > 0 ? baseParams.demyelinationExtent : 3,
  });
  // Clamp selected index to valid range
  if (state.myelinationSelectedIndex >= state.myelinationSweep.length) {
    state.myelinationSelectedIndex = 0;
  }
  renderMyelinationLab();
}

/**
 * Render the myelination lab: preset buttons, SVG chart, status readout.
 * All DOM construction via createElement/createElementNS + textContent.
 */
function renderMyelinationLab() {
  if (!state.myelinationSweep) return;

  const sweep = state.myelinationSweep;
  const selectedIndex = state.myelinationSelectedIndex;

  // ----- Preset buttons -----
  const presetsContainer = $('#myelination-presets-container');
  if (presetsContainer) {
    presetsContainer.innerHTML = '';
    const buttons = buildPresetButtons(sweep, selectedIndex, {
      onSelect: (index) => selectMyelinationPreset(index),
    });
    presetsContainer.appendChild(buttons);
  }

  // ----- SVG chart -----
  const chartContainer = $('#myelination-chart-container');
  if (chartContainer) {
    chartContainer.innerHTML = '';
    const model = buildChartModel(sweep, selectedIndex);
    const svg = buildMyelinationChartSVG(model, {
      onSelect: (index) => selectMyelinationPreset(index),
    });
    chartContainer.appendChild(svg);
  }

  // ----- Status readout -----
  const statusContainer = $('#myelination-status-container');
  if (statusContainer) {
    statusContainer.innerHTML = '';
    const model = buildChartModel(sweep, selectedIndex);
    const point = model.points[selectedIndex];
    const readout = buildStatusReadout(point);
    statusContainer.appendChild(readout);
  }
}

/**
 * Handle preset selection: snap the live axon simulation to the chosen level.
 */
function selectMyelinationPreset(index) {
  if (!state.myelinationSweep) return;
  if (index < 0 || index >= state.myelinationSweep.length) return;

  state.myelinationSelectedIndex = index;
  const selected = state.myelinationSweep[index];

  // Snap the main axon sliders to match this preset
  $('#axon-myelin').value = String(Math.round(selected.integrity * 100));
  updateAxonLabel('axon-myelin');
  runAxon();

  // Re-render the lab to update selection highlight
  renderMyelinationLab();
  scheduleHashUpdate();
}

/**
 * Initialize the myelination lab.
 */
function initMyelinationLab() {
  runMyelinationLab();
}

// ---------- STDP Tab ----------
function initSTDP() {
  const sliders = ['stdp-aplus', 'stdp-aminus', 'stdp-tauplus', 'stdp-tauminus', 'stdp-dt', 'stdp-pairings'];

  sliders.forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => {
      updateSTDPLabel(id);
      runSTDP();
    });
  });

  $('#stdp-run').addEventListener('click', runSTDP);
  $('#stdp-reset').addEventListener('click', resetSTDP);
  $('#stdp-export-csv').addEventListener('click', exportSTDPCSV);
  $('#stdp-export-json').addEventListener('click', exportSTDPJSON);

  updateAllSTDPLabels();
  runSTDP();
  initSTDPWindowExplorer();
}

function updateSTDPLabel(id) {
  const el = document.getElementById(id);
  const valEl = document.getElementById(id + '-val');
  if (!el || !valEl) return;
  const v = parseFloat(el.value);
  switch (id) {
    case 'stdp-aplus': valEl.textContent = v.toFixed(3); break;
    case 'stdp-aminus': valEl.textContent = v.toFixed(5); break;
    case 'stdp-tauplus': valEl.textContent = v + ' ms'; break;
    case 'stdp-tauminus': valEl.textContent = v + ' ms'; break;
    case 'stdp-dt':
      valEl.textContent = (v > 0 ? '+' : '') + v + ' ms (' + (v > 0 ? 'LTP' : v < 0 ? 'LTD' : 'none') + ')';
      break;
    case 'stdp-pairings': valEl.textContent = v; break;
  }
}

function updateAllSTDPLabels() {
  ['stdp-aplus', 'stdp-aminus', 'stdp-tauplus', 'stdp-tauminus', 'stdp-dt', 'stdp-pairings'].forEach(updateSTDPLabel);
}

function getSTDPParams() {
  return {
    Aplus: parseFloat($('#stdp-aplus').value),
    Aminus: parseFloat($('#stdp-aminus').value),
    tauPlus: parseFloat($('#stdp-tauplus').value),
    tauMinus: parseFloat($('#stdp-tauminus').value),
  };
}

function runSTDP() {
  const params = getSTDPParams();
  const pairingDt = parseFloat($('#stdp-dt').value);
  const numPairings = parseInt($('#stdp-pairings').value, 10);

  // STDP window curve
  const curve = stdpCurve({ dtMin: -100, dtMax: 100, dtStep: 1, params });
  state.stdpCurveData = curve;

  // Weight evolution
  const trace = simulatePairingProtocol({
    pairingDt,
    numPairings,
    params,
    wInitial: 0.5,
  });
  state.stdpResult = { ...trace, pairingDt, params };

  plotSTDP(curve, state.stdpResult, pairingDt);
  updateSTDPStats(state.stdpResult, pairingDt);
  updateTakeaway();
  scheduleHashUpdate();
  // Refresh the v7 window explorer with updated params
  if (state.stdpWindowSweep) runSTDPWindowExplorer();
}

function resetSTDP() {
  $('#stdp-aplus').value = 0.005;
  $('#stdp-aminus').value = 0.00525;
  $('#stdp-tauplus').value = 17;
  $('#stdp-tauminus').value = 34;
  $('#stdp-dt').value = 10;
  $('#stdp-pairings').value = 60;
  updateAllSTDPLabels();
  runSTDP();
}

function plotSTDP(curve, trace, pairingDt) {
  // --- STDP window ---
  const canvasW = $('#stdp-plot-window');
  const { ctx: ctxW, width: wW, height: hW } = setupCanvas(canvasW);
  if (wW <= 0) return;

  const winPadding = { top: 20, right: 20, bottom: 36, left: 62 };
  const dWMax = Math.max(...curve.dW.map(Math.abs), 1e-4) * 1.1;
  drawAxes(ctxW, wW, hW, {
    padding: winPadding,
    xMin: -100, xMax: 100,
    yMin: -dWMax, yMax: dWMax,
    xLabel: 'dt = t_post - t_pre (ms)', yLabel: 'dW',
  });

  // Split into LTP (dt>0) and LTD (dt<0) for coloring
  const ltpDt = [], ltpDW = [], ltdDt = [], ltdDW = [];
  for (let i = 0; i < curve.dt.length; i++) {
    if (curve.dt[i] > 0) { ltpDt.push(curve.dt[i]); ltpDW.push(curve.dW[i]); }
    else if (curve.dt[i] < 0) { ltdDt.push(curve.dt[i]); ltdDW.push(curve.dW[i]); }
  }

  plotLine(ctxW, null, ltdDt, ltdDW, {
    padding: winPadding,
    xMin: -100, xMax: 100, yMin: -dWMax, yMax: dWMax,
    color: getCSSVar('--plot-ltd'), lineWidth: 2.5,
  });
  plotLine(ctxW, null, ltpDt, ltpDW, {
    padding: winPadding,
    xMin: -100, xMax: 100, yMin: -dWMax, yMax: dWMax,
    color: getCSSVar('--plot-ltp'), lineWidth: 2.5,
  });

  // Mark current pairing dt
  const dWCurrent = stdpWindow(pairingDt, trace.params);
  const cssAccent = getCSSVar('--accent');
  const plotW = wW - winPadding.left - winPadding.right;
  const plotH = hW - winPadding.top - winPadding.bottom;
  const markX = winPadding.left + ((pairingDt - (-100)) / 200) * plotW;
  const markY = hW - winPadding.bottom - ((dWCurrent - (-dWMax)) / (2 * dWMax)) * plotH;

  ctxW.fillStyle = cssAccent;
  ctxW.beginPath();
  ctxW.arc(markX, markY, 6, 0, Math.PI * 2);
  ctxW.fill();
  ctxW.strokeStyle = getCSSVar('--bg-elevated');
  ctxW.lineWidth = 2;
  ctxW.stroke();

  // --- Weight evolution ---
  const canvasE = $('#stdp-plot-weight');
  const { ctx: ctxE, width: wE, height: hE } = setupCanvas(canvasE);
  if (wE <= 0) return;

  const wMin = Math.min(...trace.weightTrace) - 0.05;
  const wMax = Math.max(...trace.weightTrace) + 0.05;
  drawAxes(ctxE, wE, hE, {
    xMin: 0, xMax: trace.pairingIndex[trace.pairingIndex.length - 1],
    yMin: Math.max(0, wMin), yMax: Math.min(1, wMax),
    xLabel: 'Pairing #', yLabel: 'Synaptic weight',
  });

  const weightColor = trace.totalChange > 0
    ? getCSSVar('--plot-ltp')
    : trace.totalChange < 0 ? getCSSVar('--plot-ltd') : getCSSVar('--plot-axis');

  plotLine(ctxE, null, trace.pairingIndex, trace.weightTrace, {
    xMin: 0, xMax: trace.pairingIndex[trace.pairingIndex.length - 1],
    yMin: Math.max(0, wMin), yMax: Math.min(1, wMax),
    color: weightColor, lineWidth: 2.5,
  });
}

function updateSTDPStats(trace, pairingDt) {
  const initial = trace.weightTrace[0];
  const final = trace.finalWeight;
  const change = trace.totalChange;

  $('#stat-w-init').textContent = initial.toFixed(4);
  $('#stat-w-final').textContent = final.toFixed(4);
  $('#stat-w-change').textContent = (change > 0 ? '+' : '') + change.toFixed(4);

  const type = pairingDt > 0 ? 'LTP' : pairingDt < 0 ? 'LTD' : 'None';
  $('#stat-w-type').textContent = type;

  $('#stat-w-change').className = 'stat-value ' + (change > 0 ? 'good' : change < 0 ? 'bad' : '');
  $('#stat-w-type').className = 'stat-value ' + (type === 'LTP' ? 'good' : type === 'LTD' ? 'bad' : '');
}

function exportSTDPCSV() {
  if (!state.stdpCurveData || !state.stdpResult) return;
  const curveCSV = stdpCurveToCSV(state.stdpCurveData);
  const traceCSV = stdpTraceToCSV(state.stdpResult);
  const combined = '# STDP Window Curve\n' + curveCSV + '\n\n# Weight Evolution\n' + traceCSV;
  downloadFile(combined, 'synapsetrace-stdp.csv', 'text/csv');
}

function exportSTDPJSON() {
  if (!state.stdpResult) return;
  const pkg = buildExportPackage('stdp', {
    curve: state.stdpCurveData,
    trace: state.stdpResult,
  }, {
    description: 'Bi & Poo STDP window and pairing protocol weight evolution',
  });
  downloadFile(toJSON(pkg), 'synapsetrace-stdp.json', 'application/json');
}

// ---------- STDP Timing-Window & Spike-Pairing Explorer (v7) ----------

/**
 * Run the STDP window sweep and render the interactive explorer.
 * Computes live from the stdp.js engine across dt in [-50, +50] ms.
 */
function runSTDPWindowExplorer() {
  const params = getSTDPParams();
  state.stdpWindowSweep = runSTDPWindowSweep({
    dtMin: -50,
    dtMax: 50,
    dtStep: 1,
    params,
  });
  renderSTDPWindowExplorer();
}

/**
 * Render the STDP window explorer: preset buttons, SVG chart,
 * pairing toggle, status readout.
 * All DOM construction via createElement/createElementNS + textContent.
 */
function renderSTDPWindowExplorer() {
  if (!state.stdpWindowSweep) return;

  const sweep = state.stdpWindowSweep;
  const selectedDt = state.stdpWindowSelectedDt;
  const pairingCount = state.stdpWindowPairingCount;
  const params = getSTDPParams();

  const idx = nearestSweepIndex(sweep.dt, selectedDt);
  const actualDt = sweep.dt[idx];
  const actualDW = sweep.dW[idx];
  const direction = classifyDT(actualDt);

  const pairingResults = computeAllPairingCounts(actualDt, { params });
  const activePairing = pairingResults.find((r) => r.numPairings === pairingCount) || pairingResults[0];

  // Track whether the scrubber had focus before re-render so we can
  // restore it afterward (keyboard users should not lose their place).
  const hadSliderFocus = document.activeElement &&
    document.activeElement.getAttribute &&
    document.activeElement.getAttribute('role') === 'slider' &&
    document.activeElement.closest &&
    document.activeElement.closest('#stdp-window-chart-container');

  // ----- Preset buttons -----
  const presetsContainer = $('#stdp-window-presets-container');
  if (presetsContainer) {
    presetsContainer.innerHTML = '';
    const buttons = buildSTDPPresetButtons(actualDt, {
      onSelectDt: (dt) => selectSTDPWindowDt(dt),
    });
    presetsContainer.appendChild(buttons);
  }

  // ----- SVG chart -----
  const chartContainer = $('#stdp-window-chart-container');
  if (chartContainer) {
    chartContainer.innerHTML = '';
    const model = buildSTDPWindowChartModel(sweep, actualDt);
    const svg = buildSTDPWindowChartSVG(model, {
      onSelectDt: (dt) => selectSTDPWindowDt(dt),
    });
    chartContainer.appendChild(svg);

    // Restore focus to the new slider if it had focus before re-render
    if (hadSliderFocus) {
      const newSlider = chartContainer.querySelector("[role='slider']");
      if (newSlider) newSlider.focus();
    }
  }

  // ----- Pairing count toggle -----
  const pairingContainer = $('#stdp-window-pairing-container');
  if (pairingContainer) {
    pairingContainer.innerHTML = '';
    const toggle = buildSTDPPairingToggle(pairingCount, {
      onSelectCount: (count) => selectSTDPWindowPairingCount(count),
    });
    pairingContainer.appendChild(toggle);
  }

  // ----- Status readout -----
  const statusContainer = $('#stdp-window-status-container');
  if (statusContainer) {
    statusContainer.innerHTML = '';
    const readout = buildSTDPWindowStatusReadout({
      dt: actualDt,
      dW: actualDW,
      direction,
      pairingResult: activePairing,
    });
    statusContainer.appendChild(readout);
  }
}

/**
 * Handle dt selection from preset buttons or scrubber.
 */
function selectSTDPWindowDt(dt) {
  if (!state.stdpWindowSweep) return;
  const idx = nearestSweepIndex(state.stdpWindowSweep.dt, dt);
  state.stdpWindowSelectedDt = state.stdpWindowSweep.dt[idx];
  renderSTDPWindowExplorer();
}

/**
 * Handle pairing-count toggle selection.
 */
function selectSTDPWindowPairingCount(count) {
  state.stdpWindowPairingCount = count;
  renderSTDPWindowExplorer();
}

/**
 * Export the STDP window curve and pairing accumulation as OWASP-safe CSV.
 */
function exportSTDPWindowCSV() {
  if (!state.stdpWindowSweep) return;
  const params = getSTDPParams();
  const idx = nearestSweepIndex(state.stdpWindowSweep.dt, state.stdpWindowSelectedDt);
  const actualDt = state.stdpWindowSweep.dt[idx];
  const pairingResults = computeAllPairingCounts(actualDt, { params });
  const csv = stdpWindowToCSV(state.stdpWindowSweep, pairingResults, params);
  downloadFile(csv, 'synapsetrace-stdp-window.csv', 'text/csv');
}

/**
 * Initialize the STDP window explorer.
 */
function initSTDPWindowExplorer() {
  const exportBtn = $('#stdp-window-export-csv');
  if (exportBtn) {
    exportBtn.addEventListener('click', exportSTDPWindowCSV);
  }
  runSTDPWindowExplorer();
}

// ---------- Pharmacology & Channelopathy Patch-Clamp Comparator (v8) ----------

/**
 * Run the baseline-vs-perturbed comparison for the selected preset and
 * render the interactive comparator. Every value is computed live from
 * the src/hh.js RK4 solver via src/comparator.js.
 */
function runComparatorLab() {
  state.comparatorResult = runComparator(state.comparatorPresetId);
  renderComparatorLab();
}

/**
 * Render the comparator: preset buttons, SVG trace overlay, status
 * readout. All DOM construction via createElement/createElementNS +
 * textContent (replaceChildren clears without HTML parsing).
 */
function renderComparatorLab() {
  const comparison = state.comparatorResult;
  if (!comparison) return;

  // ----- Preset buttons -----
  const presetsContainer = $('#comparator-presets-container');
  if (presetsContainer) {
    presetsContainer.replaceChildren(buildComparatorPresetButtons(state.comparatorPresetId, {
      onSelect: (presetId) => selectComparatorPreset(presetId),
    }));
  }

  // ----- SVG trace overlay -----
  const chartContainer = $('#comparator-chart-container');
  if (chartContainer) {
    const model = buildComparatorChartModel(comparison);
    chartContainer.replaceChildren(buildComparatorChartSVG(model));
  }

  // ----- Status readout -----
  const statusContainer = $('#comparator-status-container');
  if (statusContainer) {
    statusContainer.replaceChildren(buildComparatorStatusReadout(comparison));
  }
}

/**
 * Handle preset selection from the comparator button row.
 */
function selectComparatorPreset(presetId) {
  state.comparatorPresetId = presetId;
  runComparatorLab();
}

/**
 * Export the current comparison as OWASP-safe CSV.
 */
function exportComparatorCSV() {
  if (!state.comparatorResult) return;
  const csv = comparatorToCSV(state.comparatorResult);
  downloadFile(csv, 'synapsetrace-comparator.csv', 'text/csv');
}

/**
 * Initialize the comparator lab.
 */
function initComparatorLab() {
  const exportBtn = $('#comparator-export-csv');
  if (exportBtn) {
    exportBtn.addEventListener('click', exportComparatorCSV);
  }
  runComparatorLab();
}

// ---------- Neurophysiology Diagnostic Case Lab (v9) ----------

/**
 * Load the selected case: compute the live mystery trace and render.
 */
function runCaseLab() {
  const c = getCase(state.caseSelectedId);
  if (!c) return;
  state.caseTrace = computeCaseTrace(c.id);
  state.caseChosenId = null;
  state.caseGrade = null;
  renderCaseLab();
}

/**
 * Render the full case lab: selector, scenario, chart, clues, choices.
 * All DOM construction via createElement/createElementNS + textContent.
 */
function renderCaseLab() {
  const c = getCase(state.caseSelectedId);
  const trace = state.caseTrace;
  if (!c || !trace) return;

  // ----- Case selector pills -----
  const selectorContainer = $('#case-selector-container');
  if (selectorContainer) {
    selectorContainer.replaceChildren(buildCaseSelector(state.caseSelectedId, {
      onSelect: (caseId) => selectCase(caseId),
    }));
  }

  // ----- Scenario text -----
  const scenarioContainer = $('#case-scenario-container');
  if (scenarioContainer) {
    const scenarioBox = document.createElement('div');
    scenarioBox.className = 'case-scenario';
    const titleEl = document.createElement('h4');
    titleEl.className = 'case-scenario-title';
    titleEl.textContent = c.title;
    const bodyEl = document.createElement('p');
    bodyEl.className = 'case-scenario-body';
    bodyEl.textContent = c.scenario;
    scenarioBox.appendChild(titleEl);
    scenarioBox.appendChild(bodyEl);
    scenarioContainer.replaceChildren(scenarioBox);
  }

  // ----- Mystery trace SVG -----
  const chartContainer = $('#case-chart-container');
  if (chartContainer) {
    const model = buildCaseChartModel(trace);
    const svg = buildCaseChartSVG(model);
    if (svg) {
      chartContainer.replaceChildren(svg);
    } else {
      chartContainer.replaceChildren();
    }
  }

  // ----- Quantitative clues table -----
  const cluesContainer = $('#case-clues-container');
  if (cluesContainer) {
    cluesContainer.replaceChildren(buildCaseCluesTable(trace.clues));
  }

  // ----- Multiple-choice buttons -----
  const choicesContainer = $('#case-choices-container');
  if (choicesContainer) {
    if (state.caseGrade) {
      // Already answered: show choices as disabled with the chosen one highlighted
      choicesContainer.replaceChildren(buildCaseChoices(c, state.caseChosenId, {
        onAnswer: (choiceId) => answerCase(choiceId),
      }));
      choicesContainer.querySelectorAll('button').forEach((btn) => {
        btn.disabled = true;
      });
    } else {
      choicesContainer.replaceChildren(buildCaseChoices(c, null, {
        onAnswer: (choiceId) => answerCase(choiceId),
      }));
    }
  }

  // ----- Feedback panel -----
  const feedbackContainer = $('#case-feedback-container');
  if (feedbackContainer) {
    if (state.caseGrade) {
      feedbackContainer.replaceChildren(buildCaseFeedback(state.caseGrade, c, {
        onInspectWorkbench: () => inspectCaseInWorkbench(),
      }));
    } else {
      feedbackContainer.replaceChildren();
    }
  }
}

/**
 * Handle case selection from the pill row.
 */
function selectCase(caseId) {
  state.caseSelectedId = caseId;
  runCaseLab();
}

/**
 * Handle an answer click: grade, record progress, re-render.
 */
function answerCase(choiceId) {
  const grade = gradeCaseAttempt(state.caseSelectedId, choiceId);
  if (!grade) return;
  state.caseChosenId = choiceId;
  state.caseGrade = grade;
  recordCaseResult(state.caseSelectedId, grade.correct, grade.score);
  renderCaseLab();
}

function loadAxonCase(wb) {
  $('#axon-nodes').value = wb.sliders['axon-nodes'];
  syncAxonLesionBounds();
  for (const [id, value] of Object.entries(wb.sliders)) {
    document.getElementById(id).value = value;
  }
  updateAllAxonLabels();
  runAxon();
  invalidateAxonSweep(true);
}

/**
 * Jump to the workbench tab with the case's exact parameters loaded.
 */
function inspectCaseInWorkbench() {
  const c = getCase(state.caseSelectedId);
  if (!c || !c.workbench) return;

  const wb = c.workbench;
  switchToTab(wb.tab);

  if (wb.tab === 'hh') {
    for (const [sliderId, value] of Object.entries(wb.sliders)) {
      const el = document.getElementById(sliderId);
      if (el) el.value = String(value);
    }
    updateAllHHLabels();
    runHH();
    // Also snap the comparator to the matching preset if specified
    if (c.remediationPreset && c.remediationPreset.comparatorPreset) {
      state.comparatorPresetId = c.remediationPreset.comparatorPreset;
      runComparatorLab();
    }
  } else if (wb.tab === 'axon') {
    loadAxonCase(wb);
    $('#rescue-play').focus();
    $('#rescue-lab').scrollIntoView({ block: 'start' });
  } else if (wb.tab === 'stdp') {
    for (const [sliderId, value] of Object.entries(wb.sliders)) {
      const el = document.getElementById(sliderId);
      if (el) el.value = String(value);
    }
    updateAllSTDPLabels();
    runSTDP();
  }
}

/**
 * Export the case scorecard as OWASP-safe CSV.
 */
function exportCaseCSV() {
  const csv = exportCasesCsv();
  downloadFile(csv, 'synapsetrace-cases-scorecard.csv', 'text/csv');
}

/**
 * Reset all case progress with confirmation.
 */
function resetCaseProgressWithConfirm() {
  resetCaseProgress();
  state.caseChosenId = null;
  state.caseGrade = null;
  renderCaseLab();
}

/**
 * Initialize the case lab.
 */
function initCaseLab() {
  loadProgressFromStorage();

  const exportBtn = $('#case-export-csv');
  if (exportBtn) {
    exportBtn.addEventListener('click', exportCaseCSV);
  }

  const resetBtn = $('#case-reset-progress');
  if (resetBtn) {
    resetBtn.addEventListener('click', resetCaseProgressWithConfirm);
  }

  runCaseLab();
}

// ---------- Shareable Experiment Links ----------
let shareHashTimer = null;
let copiedTimer = null;

/**
 * Collect current slider values for a tab into share-field format.
 */
function collectShareValues(tab) {
  const mapping = SHARE_TO_SLIDER[tab];
  if (!mapping) return {};
  const values = {};
  for (const key of Object.keys(mapping)) {
    const el = document.getElementById(mapping[key]);
    if (el) values[key] = parseFloat(el.value);
  }
  return values;
}

/**
 * Apply shared values to the DOM sliders for a tab.
 */
function applyShareValues(tab, values) {
  const mapping = SHARE_TO_SLIDER[tab];
  if (!mapping) return;
  for (const key of Object.keys(mapping)) {
    const el = document.getElementById(mapping[key]);
    if (el && values[key] !== undefined) {
      el.value = String(values[key]);
    }
  }
  // Refresh labels and rerun
  if (tab === 'hh') { updateAllHHLabels(); runHH(); }
  else if (tab === 'axon') { syncAxonLesionBounds(); updateAllAxonLabels(); runAxon(); invalidateAxonSweep(true); }
  else if (tab === 'stdp') { updateAllSTDPLabels(); runSTDP(); }
}

/**
 * Switch to a tab by name (programmatic).
 */
function switchToTab(tab) {
  const tabBtn = document.querySelector(`.tab[data-tab="${tab}"]`);
  if (tabBtn) tabBtn.click();
}

/**
 * Restore simulation state from the URL hash on load.
 */
function restoreFromHash() {
  const decoded = decodeSimHash(window.location.hash);
  if (decoded.wasDefaulted && window.location.hash.length <= 1) return; // no hash, skip
  switchToTab(decoded.tab);
  applyShareValues(decoded.tab, decoded.values);
}

/**
 * Update the URL hash to reflect the current configuration (debounced).
 */
function scheduleHashUpdate() {
  clearTimeout(shareHashTimer);
  shareHashTimer = setTimeout(() => {
    const tab = state.activeTab;
    if (!SHARE_TO_SLIDER[tab]) return; // tabs without share fields (e.g. cases) skip hash sync
    const values = collectShareValues(tab);
    const hash = encodeSimHash(tab, values);
    const newUrl = window.location.pathname + window.location.search + '#' + hash;
    window.history.replaceState(null, '', newUrl);
  }, 300);
}

/**
 * Copy the shareable link to clipboard with WCAG AA .copied confirmation.
 */
function copyShareLink() {
  const tab = state.activeTab;
  const values = collectShareValues(tab);
  const url = buildShareUrl(window.location.href, tab, values);

  const done = () => {
    const btn = $('#share-btn');
    const label = $('#share-btn-label');
    btn.classList.add('copied');
    label.textContent = 'Copied!';
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => {
      btn.classList.remove('copied');
      label.textContent = 'Copy Share Link';
    }, 2000);
  };

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(done).catch(() => {
      // Fallback: show the URL in a prompt
      window.prompt('Copy this link:', url);
      done();
    });
  } else {
    window.prompt('Copy this link:', url);
    done();
  }
}

// ---------- Print Lab Sheet ----------

/**
 * Populate the print-only summary sheet from current results.
 */
function updatePrintSheet() {
  // Compute STDP window explorer data for print sheet
  let stdpWindowData = null;
  if (state.activeTab === 'stdp' && state.stdpWindowSweep) {
    const params = getSTDPParams();
    const idx = nearestSweepIndex(state.stdpWindowSweep.dt, state.stdpWindowSelectedDt);
    const actualDt = state.stdpWindowSweep.dt[idx];
    const pairingResults = computeAllPairingCounts(actualDt, { params });
    stdpWindowData = buildSTDPWindowSummary(state.stdpWindowSweep, actualDt, pairingResults);
  }

  // Compute comparator data for print sheet (hh tab only)
  let comparatorData = null;
  if (state.activeTab === 'hh' && state.comparatorResult) {
    comparatorData = buildComparatorSummary(state.comparatorResult);
  }

  const summary = buildPrintSummary(state.activeTab, {
    hhResult: state.hhResult,
    axonResult: state.axonResult,
    stdpResult: state.stdpResult,
    myelinationSweep: state.myelinationSweep,
    myelinationSelectedIndex: state.myelinationSelectedIndex,
    stdpWindow: stdpWindowData,
    comparator: comparatorData,
  });
  if (!summary) return;

  $('#print-sheet-experiment').textContent = summary.experiment;
  $('#print-sheet-model').textContent = summary.model;

  const configTable = $('#print-sheet-config');
  configTable.innerHTML = '';
  for (const row of summary.configuration) {
    const tr = document.createElement('tr');
    const tdLabel = document.createElement('td');
    tdLabel.className = 'print-label';
    tdLabel.textContent = row.label;
    const tdValue = document.createElement('td');
    tdValue.className = 'print-value';
    tdValue.textContent = row.value;
    tr.appendChild(tdLabel);
    tr.appendChild(tdValue);
    configTable.appendChild(tr);
  }

  const metricsTable = $('#print-sheet-metrics');
  metricsTable.innerHTML = '';
  for (const row of summary.metrics) {
    const tr = document.createElement('tr');
    const tdLabel = document.createElement('td');
    tdLabel.className = 'print-label';
    tdLabel.textContent = row.label;
    const tdValue = document.createElement('td');
    tdValue.className = 'print-value';
    tdValue.textContent = row.value;
    tr.appendChild(tdLabel);
    tr.appendChild(tdValue);
    metricsTable.appendChild(tr);
  }

  $('#print-sheet-outcome').textContent = summary.outcome;
  $('#print-sheet-disclaimer').textContent = summary.disclaimer;
  $('#print-sheet-disclaimer-long').textContent = summary.disclaimerLong;
  $('#print-sheet-generated').textContent = summary.generatedBy;

  // ----- Myelination lab sweep table (axon tab only) -----
  const myelinSection = $('#print-sheet-myelin');
  const myelinTable = $('#print-sheet-myelin-table');
  const myelinNote = $('#print-sheet-myelin-note');

  if (summary.myelination && myelinSection && myelinTable) {
    myelinSection.hidden = false;
    myelinTable.innerHTML = '';

    // Header row
    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');
    for (const h of ['Myelin Loss', 'Integrity', 'CV', 'Nodes', 'SF', 'Outcome']) {
      const th = document.createElement('th');
      th.textContent = h;
      headerRow.appendChild(th);
    }
    thead.appendChild(headerRow);
    myelinTable.appendChild(thead);

    // Data rows
    const tbody = document.createElement('tbody');
    for (const row of summary.myelination.sweepRows) {
      const tr = document.createElement('tr');
      if (row.outcome === 'block') tr.className = 'myelin-block-row';

      const cells = [
        row.lossPct + '%',
        row.integrityPct + '%',
        row.cv,
        row.activated,
        row.safetyFactor,
        row.outcome === 'block' ? 'Block' : row.outcome === 'slowed' ? 'Slowed' : 'Saltatory',
      ];
      for (const cellText of cells) {
        const td = document.createElement('td');
        td.textContent = cellText;
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    myelinTable.appendChild(tbody);

    if (myelinNote) {
      myelinNote.textContent = summary.myelination.outcome;
    }
  } else if (myelinSection) {
    myelinSection.hidden = true;
  }

  // ----- STDP window explorer print section (stdp tab only) -----
  const stdpWindowSection = $('#print-sheet-stdp-window');
  const stdpWindowTable = $('#print-sheet-stdp-window-table');
  const stdpWindowNote = $('#print-sheet-stdp-window-note');

  if (summary.stdpWindow && stdpWindowSection && stdpWindowTable) {
    stdpWindowSection.hidden = false;
    stdpWindowTable.innerHTML = '';

    // Header row
    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');
    for (const h of ['Pairings', 'Single dW', 'w_final', 'Change', '% Change', 'Clamped']) {
      const th = document.createElement('th');
      th.textContent = h;
      headerRow.appendChild(th);
    }
    thead.appendChild(headerRow);
    stdpWindowTable.appendChild(thead);

    // Data rows
    const tbody = document.createElement('tbody');
    for (const row of summary.stdpWindow.pairingRows) {
      const tr = document.createElement('tr');
      const cells = [
        String(row.numPairings),
        row.singleDW,
        row.wFinal,
        row.totalChange,
        row.pctChange,
        row.clamped,
      ];
      for (const cellText of cells) {
        const td = document.createElement('td');
        td.textContent = cellText;
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    stdpWindowTable.appendChild(tbody);

    if (stdpWindowNote) {
      stdpWindowNote.textContent = summary.stdpWindow.outcome;
    }
  } else if (stdpWindowSection) {
    stdpWindowSection.hidden = true;
  }

  // ----- Comparator print section (hh tab only) -----
  const comparatorSection = $('#print-sheet-comparator');
  const comparatorTable = $('#print-sheet-comparator-table');
  const comparatorNote = $('#print-sheet-comparator-note');

  if (summary.comparator && comparatorSection && comparatorTable) {
    comparatorSection.hidden = false;
    comparatorTable.replaceChildren();

    // Header row
    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');
    for (const h of ['Metric', 'Baseline', 'Perturbed', 'Delta']) {
      const th = document.createElement('th');
      th.textContent = h;
      headerRow.appendChild(th);
    }
    thead.appendChild(headerRow);
    comparatorTable.appendChild(thead);

    // Data rows
    const tbody = document.createElement('tbody');
    for (const row of summary.comparator.rows) {
      const tr = document.createElement('tr');
      const cells = [row.metric, row.baseline, row.perturbed, row.delta];
      for (const cellText of cells) {
        const td = document.createElement('td');
        td.textContent = cellText;
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    comparatorTable.appendChild(tbody);

    if (comparatorNote) {
      comparatorNote.textContent =
        summary.comparator.presetLabel + ': ' + summary.comparator.outcome;
    }
  } else if (comparatorSection) {
    comparatorSection.hidden = true;
  }
}

/**
 * Trigger the browser print dialog after populating the sheet.
 */
function printLabSheet() {
  updatePrintSheet();
  window.print();
}

// ---------- Show Me Tour ----------
const DEMO_STEPS = [
  {
    title: 'Six experiments, one click each',
    body: 'Each step sets the controls and runs a live simulation. Fire an action potential, abolish it with TTX, block conduction with demyelination, flip synaptic plasticity from LTP to LTD, and export the data.',
    tab: null,
    action: null,
    highlight: null,
  },
  {
    title: 'Resting State & Action Potential',
    body: 'The Hodgkin-Huxley model reproduces the classic squid giant axon action potential. With a 10 uA/cm^2 current pulse, the membrane depolarizes from -65 mV to over +40 mV, then repolarizes. This is the foundation of all neural signaling.',
    tab: 'hh',
    action: () => {
      $('#hh-current').value = 10;
      $('#hh-duration').value = 10;
      $('#hh-start').value = 5;
      $('#hh-temp').value = 6.3;
      $('#hh-ttx').value = 0;
      $('#hh-tea').value = 0;
      updateAllHHLabels();
      runHH();
    },
    highlight: '#panel-hh .plot-card',
  },
  {
    title: 'TTX Blocks Sodium Channels',
    body: 'Tetrodotoxin (TTX) is a potent Na+ channel blocker from pufferfish. At 100% TTX, the action potential is completely abolished because Na+ influx cannot drive the AP upstroke, leaving only a passive RC response to the 20 uA/cm^2 pulse.',
    tab: 'hh',
    action: () => {
      $('#hh-current').value = 20;
      $('#hh-duration').value = 10;
      $('#hh-start').value = 5;
      $('#hh-temp').value = 6.3;
      $('#hh-ttx').value = 100;
      $('#hh-tea').value = 0;
      updateAllHHLabels();
      runHH();
    },
    highlight: '#hh-ttx',
  },
  {
    title: 'Demyelination Causes Conduction Block',
    body: 'In multiple sclerosis, myelin degradation slows and eventually blocks action potential propagation. At 30% myelin integrity across a 3-internode lesion, the demyelinated mid-axon nodes 1-4 never cross 0 mV while the distal myelinated nodes 5-10 still fire, and the charge-based safety factor drops below 1.0.',
    tab: 'axon',
    action: () => {
      $('#axon-nodes').value = 11;
      syncAxonLesionBounds();
      $('#axon-internode').value = 200;
      $('#axon-diameter').value = 10;
      $('#axon-myelin').value = 30;
      $('#axon-demy-start').value = 2;
      $('#axon-demy-extent').value = 3;
      updateAllAxonLabels();
      runAxon();
      invalidateAxonSweep(true);
    },
    highlight: '#panel-axon .plot-card',
  },
  {
    title: 'STDP: Timing Determines Direction',
    body: 'Spike-Timing-Dependent Plasticity (Bi & Poo, 1998): when the presynaptic spike precedes the postsynaptic spike (dt > 0), the synapse potentiates (LTP). When reversed (dt < 0), it depresses (LTD). Here dt = +10 ms drives LTP over 60 pairings; after finishing the tour, slide Pairing dt to -10 ms to watch weight evolution flip to LTD.',
    tab: 'stdp',
    action: () => {
      $('#stdp-aplus').value = 0.005;
      $('#stdp-aminus').value = 0.00525;
      $('#stdp-tauplus').value = 17;
      $('#stdp-tauminus').value = 34;
      $('#stdp-dt').value = 10;
      $('#stdp-pairings').value = 60;
      updateAllSTDPLabels();
      runSTDP();
    },
    highlight: '#panel-stdp .plot-card',
  },
  {
    title: 'Export Your Data',
    body: 'Every simulation can be exported as CSV or JSON for further analysis. Exports include full time series, pairing traces, parameters, and metadata, all computed locally in your browser with no data leaving your device.',
    tab: 'stdp',
    action: null,
    highlight: '#panel-stdp .button-row:last-of-type',
  },
];

function initDemo() {
  $('#demo-btn').addEventListener('click', startDemo);
  $('#demo-close').addEventListener('click', endDemo);
  $('#demo-next').addEventListener('click', nextDemoStep);
  $('#demo-prev').addEventListener('click', prevDemoStep);

  // Close on backdrop click
  $('.demo-backdrop').addEventListener('click', endDemo);

  // Keyboard navigation
  document.addEventListener('keydown', (e) => {
    if (!state.demoActive) return;
    if (e.key === 'Escape') endDemo();
    if (e.key === 'ArrowRight') nextDemoStep();
    if (e.key === 'ArrowLeft') prevDemoStep();
  });
}

function startDemo() {
  state.demoActive = true;
  state.demoStep = 0;
  $('#demo-overlay').hidden = false;
  showDemoStep(0);
}

function endDemo() {
  state.demoActive = false;
  $('#demo-overlay').hidden = true;
  clearDemoHighlight();
}

function nextDemoStep() {
  if (state.demoStep < DEMO_STEPS.length - 1) {
    state.demoStep++;
    showDemoStep(state.demoStep);
  } else {
    endDemo();
  }
}

function prevDemoStep() {
  if (state.demoStep > 0) {
    state.demoStep--;
    showDemoStep(state.demoStep);
  }
}

function showDemoStep(index) {
  const step = DEMO_STEPS[index];

  $('#demo-step-badge').textContent = `Step ${index + 1} of ${DEMO_STEPS.length}`;
  $('#demo-title').textContent = step.title;
  $('#demo-body').textContent = step.body;
  $('#demo-progress-bar').style.width = ((index + 1) / DEMO_STEPS.length * 100) + '%';

  $('#demo-prev').style.visibility = index === 0 ? 'hidden' : 'visible';
  $('#demo-next').textContent = index === DEMO_STEPS.length - 1 ? 'Finish' : 'Next';

  // Switch tab if needed
  if (step.tab && step.tab !== state.activeTab) {
    const tabBtn = document.querySelector(`.tab[data-tab="${step.tab}"]`);
    if (tabBtn) tabBtn.click();
  }

  // Run the step's action
  if (step.action) {
    setTimeout(step.action, 100);
  }

  // Highlight target
  clearDemoHighlight();
  if (step.highlight) {
    setTimeout(() => {
      const el = document.querySelector(step.highlight);
      if (!el) return;
      el.classList.add('demo-highlight');
      // Keep the described plot on screen: narrow layouts stack it below the controls.
      const narrow = window.matchMedia('(max-width: 768px)').matches;
      el.scrollIntoView({ block: narrow ? 'start' : 'nearest' });
    }, 200);
  }
}

function clearDemoHighlight() {
  $$('.demo-highlight').forEach((el) => el.classList.remove('demo-highlight'));
}

// ---------- Live Takeaway Banner ----------
function updateTakeaway() {
  const el = $('#takeaway-text');
  if (!el) return;
  if (state.activeTab === 'cases') {
    const completed = getCompletedCount();
    el.textContent = 'Diagnostic Case Lab: ' + completed + ' of ' + CASES.length +
      ' cases solved. Inspect each live-computed mystery trace and identify the mechanism.';
    return;
  }
  const sentence = buildTakeaway(state.activeTab, {
    hhResult: state.hhResult,
    axonResult: state.axonResult,
    stdpResult: state.stdpResult,
  });
  if (sentence) el.textContent = sentence;
}

// ---------- Refresh ----------
function refreshAllPlots() {
  if (state.activeTab === 'hh' && state.hhResult) plotHH(state.hhResult);
  if (state.activeTab === 'axon' && state.axonResult) {
    plotAxon(state.axonResult);
    if (state.axonSweepData) {
      plotAxonSweep(state.axonSweepData);
    } else {
      runAxonSweep();
    }
    if (state.myelinationSweep) {
      renderMyelinationLab();
    } else {
      runMyelinationLab();
    }
  }
  if (state.activeTab === 'stdp' && state.stdpResult && state.stdpCurveData) {
    plotSTDP(state.stdpCurveData, state.stdpResult, state.stdpResult.pairingDt);
    if (state.stdpWindowSweep) {
      renderSTDPWindowExplorer();
    } else {
      runSTDPWindowExplorer();
    }
  }
  if (state.activeTab === 'cases' && state.caseTrace) {
    renderCaseLab();
  }
}

// ---------- Resize handling ----------
let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(refreshAllPlots, 150);
});

// ---------- Service Worker ----------
function registerSW() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {
      // SW registration failed (e.g., file:// protocol) - app still works
    });
  }
}

// ---------- Init ----------
function init() {
  initTheme();
  initTabs();
  initHH();
  initAxon();
  initSTDP();
  initCaseLab();
  initDemo();
  restoreFromHash();

  $('#share-btn').addEventListener('click', copyShareLink);
  $('#print-btn').addEventListener('click', printLabSheet);

  // Native Cmd+P / browser print: populate the sheet before printing
  window.addEventListener('beforeprint', updatePrintSheet);

  registerSW();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
