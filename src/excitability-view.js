import {
  MEMBRANES, FI, PAIR, sweepFI, currentStep, measureRate, rateAt, createPairedPulse,
} from './excitability.js';

const NS = 'http://www.w3.org/2000/svg';
const PHASES = {
  absolute: 'Absolute refractory', relative: 'Relative refractory', recovered: 'Recovered',
};
const UNIT = ' µA/cm²';

function add(parent, name, attributes, text) {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text != null) node.textContent = text;
  parent.append(node);
  return node;
}

// Draw at the measured width so axis text keeps its size on a phone.
function plot(svg, { height, x, y, xTicks, yTicks, yLabel, xLabel, top = 26, bottom = 40 }) {
  const width = Math.max(240, svg.clientWidth);
  const left = 38, right = width - 12, floor = height - bottom;
  const X = v => left + (v - x[0]) / (x[1] - x[0]) * (right - left);
  const Y = v => floor - (v - y[0]) / (y[1] - y[0]) * (floor - top);
  svg.replaceChildren();
  svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
  svg.style.height = height + 'px';
  for (const v of yTicks) {
    add(svg, 'line', { class: 'ex-grid', x1: left, x2: right, y1: Y(v), y2: Y(v) });
    add(svg, 'text', { x: left - 6, y: Y(v) + 4, 'text-anchor': 'end' }, v);
  }
  for (const v of xTicks) add(svg, 'text', { x: X(v), y: floor + 16, 'text-anchor': 'middle' }, v);
  add(svg, 'text', { x: 2, y: 13 }, yLabel);
  if (xLabel) add(svg, 'text', { x: (left + right) / 2, y: height - 6, 'text-anchor': 'middle' }, xLabel);
  const invert = clientX => x[0] + (clientX - svg.getBoundingClientRect().left - left) / (right - left) * (x[1] - x[0]);
  return { X, Y, left, right, top, floor, invert };
}

const path = (points, { X, Y }) => points.map(([x, y]) => X(x).toFixed(1) + ',' + Y(y).toFixed(1)).join(' ');

function samples(t, values, limit, stride) {
  const points = [];
  for (let i = 0; i < t.length && t[i] <= limit; i += stride) points.push([t[i], values[i]]);
  return points;
}

// Run a sweep in short slices so the page stays responsive. Resolves to null if
// cancelled, so whatever was waiting on it can still continue.
function inSlices(generator, progress) {
  let cancelled = false, settle;
  const done = new Promise(resolve => {
    settle = resolve;
    (function slice() {
      if (cancelled) return;
      const start = performance.now();
      let step;
      do step = generator.next(); while (!step.done && performance.now() - start < 12);
      if (step.done) return resolve(step.value);
      progress(step.value);
      setTimeout(slice, 0);
    })();
  });
  return { done, cancel() { cancelled = true; settle(null); } };
}

export function createExcitabilityLab(root) {
  const $ = selector => root.querySelector(selector);
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const current = $('#ex-current'), interval = $('#ex-interval');
  const fiChart = $('#ex-fi'), pairChart = $('#ex-pair');
  const membranes = root.querySelectorAll('[data-membrane]');
  const strengths = root.querySelectorAll('[data-strength]');
  const rates = new Map();
  let curves = {}, chosen = MEMBRANES[0], strength = 'strong';
  let pair = createPairedPulse(), recovery = null;
  let fiJob, pairJob, fiScale, pairScale;

  // ---------- F-I curve ----------
  function drawFI() {
    const scale = fiScale = plot(fiChart, {
      height: 270, x: [FI.min, FI.max], y: [0, 120],
      xTicks: [0, 5, 10, 15, 20, 25, 30], yTicks: [0, 30, 60, 90, 120],
      yLabel: 'Firing rate (Hz)', xLabel: 'Injected current (µA/cm²)',
    });
    const { X, Y, top, floor } = scale;
    const order = [...MEMBRANES.filter(m => m !== chosen), chosen];
    for (const { id } of order) {
      const curve = curves[id];
      if (!curve) continue;
      const group = add(fiChart, 'g', { class: 'ex-curve ex-' + id + (id === chosen.id ? ' chosen' : '') });
      if (curve.rheobase == null) {
        for (const p of curve.points) add(group, 'circle', { cx: X(p.current), cy: Y(p.hz), r: 2 });
        continue;
      }
      // Silent up to threshold, then a jump. Joining grid points would draw a ramp.
      const { rheobase, jump, points } = curve;
      add(group, 'polyline', { points: path([[FI.min, 0], [rheobase, 0]], scale) });
      add(group, 'line', { class: 'ex-jump', x1: X(rheobase), x2: X(rheobase), y1: Y(0), y2: Y(jump) });
      const firing = points.filter(p => p.current > rheobase).map(p => [p.current, p.hz]);
      add(group, 'polyline', { points: path([[rheobase, jump], ...firing], scale) });
      add(group, 'circle', { class: 'ex-open', cx: X(rheobase), cy: Y(0), r: 4 });
      add(group, 'circle', { cx: X(rheobase), cy: Y(jump), r: 4 });
      // High K+ jumps close to the axis, so its label sits above the curve.
      const [x, y, name] = {
        normal: [X(rheobase) + 7, 22, 'Normal'],
        potassium: [X(0) + 6, 74, 'High K+'],
        ttx: [X(rheobase) + 7, 22, 'TTX'],
      }[id];
      add(fiChart, 'text', { class: 'ex-label', x, y: Y(y) }, name);
    }
    const I = current.valueAsNumber;
    add(fiChart, 'line', { class: 'ex-cursor', x1: X(I), x2: X(I), y1: top, y2: floor });
    for (const m of order) {
      add(fiChart, 'circle', { class: 'ex-point ex-' + m.id, cx: X(I), cy: Y(rate(m, I).hz), r: 5 });
    }
  }

  function rate(membrane, I) {
    const key = membrane.id + I.toFixed(1);
    if (!rates.has(key)) rates.set(key, rateAt(membrane, I));
    return rates.get(key);
  }

  function describeRate({ spikes, hz }) {
    if (hz) return 'fires steadily at ' + hz.toFixed(0) + ' Hz';
    if (!spikes) return 'stays silent';
    return spikes === 1 ? 'fires once, then falls silent' : 'fires ' + spikes + ' spikes, then falls silent';
  }

  function showCurrent() {
    const I = current.valueAsNumber;
    const run = currentStep(chosen, I);
    const result = measureRate(run);
    const text = chosen.label + ' ' + describeRate(result);
    $('#ex-current-value').textContent = I.toFixed(1) + UNIT;
    current.setAttribute('aria-valuetext', I.toFixed(1) + ' microamps per square centimeter. ' + text);
    $('#ex-fi-state').textContent = text;
    for (const m of MEMBRANES) $('#ex-now-' + m.id).textContent = rate(m, I).hz.toFixed(0) + ' Hz';
    const trace = $('#ex-fi-trace');
    const scale = plot(trace, {
      height: 140, x: [0, 250], y: [-90, 60], xTicks: [0, 50, 100, 150, 200, 250], yTicks: [-65, 0],
      yLabel: 'Membrane voltage (mV)', xLabel: 'Time (ms), first 250 of 1000 ms step',
    });
    add(trace, 'polyline', { class: 'ex-trace ex-' + chosen.id, points: path(samples(run.t, run.V, 250, 4), scale) });
    drawFI();
  }

  function choose(id) {
    chosen = MEMBRANES.find(m => m.id === id);
    for (const b of membranes) b.setAttribute('aria-pressed', b.dataset.membrane === id);
    const ready = curves[id] && curves[id].rheobase != null;
    $('#ex-below').disabled = $('#ex-above').disabled = !ready;
    showCurrent();
  }

  function summarize(id) {
    const { firstSpike, rheobase, jump, peak } = curves[id];
    $('#ex-first-' + id).textContent = firstSpike.toFixed(2);
    $('#ex-rheobase-' + id).textContent = rheobase.toFixed(2);
    $('#ex-jump-' + id).textContent = '0 → ' + jump.toFixed(0) + ' Hz';
    $('#ex-peak-' + id).textContent = peak.toFixed(0) + ' Hz';
  }

  async function runFI() {
    if (fiJob) fiJob.cancel();
    curves = {};
    $('#ex-below').disabled = $('#ex-above').disabled = true;
    $('#ex-fi-status').textContent = 'Running the solver…';
    for (const membrane of MEMBRANES) {
      const { id } = membrane;
      const job = fiJob = inSlices(sweepFI(membrane), points => {
        curves[id] = { points };
        if (!calm.matches) drawFI();
      });
      const curve = await job.done;
      if (!curve) return;
      curves[id] = curve;
      summarize(id);
    }
    const { rheobase, jump } = curves.normal;
    $('#ex-fi-status').textContent = 'Normal rate jumps from 0 to ' + jump.toFixed(0) + ' Hz at ' + rheobase.toFixed(2) + UNIT;
    choose(chosen.id);
  }

  // The slider moves in tenths, so these land on either side of the jump.
  function beside(offset) {
    current.value = (Math.floor(curves[chosen.id].rheobase * 10) + offset) / 10;
    showCurrent();
  }

  // ---------- Double pulse ----------
  function drawPair() {
    const scale = pairScale = plot(pairChart, {
      height: 270, x: [PAIR.min, PAIR.max], y: [0, 120],
      xTicks: [2, 5, 10, 15, 20], yTicks: [0, 30, 60, 90, 120], top: 44,
      yLabel: 'Second spike height above rest (mV)', xLabel: 'Interval between pulse onsets (ms)',
    });
    const { X, Y, top, floor, right } = scale;
    if (recovery) {
      const { absolute, relative, same, points } = recovery;
      if (absolute != null) {
        const zones = [['absolute', PAIR.min, absolute], ['relative', absolute, relative], ['recovered', relative, PAIR.max]];
        for (const [phase, from, to] of zones) {
          const band = add(pairChart, 'rect', { class: 'ex-zone ' + phase, x: X(from), y: top, width: X(to) - X(from), height: floor - top });
          pairChart.prepend(band);
          const name = phase[0].toUpperCase() + phase.slice(1);
          add(pairChart, 'text', { class: 'ex-label', x: (X(from) + X(to)) / 2, y: top - 8, 'text-anchor': 'middle' }, name);
        }
        for (const x of [absolute, relative]) add(pairChart, 'line', { class: 'ex-boundary', x1: X(x), x2: X(x), y1: top, y2: floor });
      }
      const mark = (kind, field, onset) => {
        const group = add(pairChart, 'g', { class: 'ex-curve chosen ex-' + kind });
        if (onset == null) {
          for (const p of points) add(group, 'circle', { cx: X(p.gap), cy: Y(p[field]), r: 2 });
          return;
        }
        const fired = points.filter(p => p.gap >= onset && p[field] > 0).map(p => [p.gap, p[field]]);
        fired.unshift([onset, pair.measure(onset)[field]]);
        add(group, 'polyline', { points: path([[PAIR.min, 0], [onset, 0]], scale) });
        add(group, 'line', { class: 'ex-jump', x1: X(onset), x2: X(onset), y1: Y(0), y2: Y(fired[0][1]) });
        add(group, 'polyline', { points: path(fired, scale) });
      };
      mark('strong', 'strongest', absolute);
      mark('same', 'same', same);
    }
    const point = pair.measure(interval.valueAsNumber);
    const height = strength === 'same' ? point.same : point.strongest;
    add(pairChart, 'line', { class: 'ex-cursor', x1: X(point.gap), x2: X(point.gap), y1: top, y2: floor });
    add(pairChart, 'circle', { class: 'ex-point ex-' + strength, cx: Math.min(right, X(point.gap)), cy: Y(height), r: 6 });
  }

  function showInterval() {
    const gap = interval.valueAsNumber;
    const point = pair.measure(gap);
    const height = strength === 'same' ? point.same : point.strongest;
    // Nothing fires inside the absolute period. Draw a 10x attempt there.
    const multiple = strength === 'same' ? PAIR.same : point.strong || 10;
    const outcome = height
      ? height.toFixed(0) + ' mV, ' + (100 * height / pair.firstHeight).toFixed(0) + '% of the first'
      : 'No second spike';
    $('#ex-interval-value').textContent = gap.toFixed(1) + ' ms';
    interval.setAttribute('aria-valuetext', gap.toFixed(1) + ' milliseconds. ' + PHASES[point.phase] + '. ' + outcome);
    const phase = $('#ex-phase');
    phase.textContent = PHASES[point.phase];
    phase.className = 'ex-phase ' + point.phase;
    $('#ex-height').textContent = outcome;
    $('#ex-need').textContent = point.need == null
      ? 'None up to ' + PAIR.cap + '× works'
      : point.need.toFixed(2) + '× resting threshold';
    $('#ex-used').textContent = multiple.toFixed(1) + '× (' + (multiple * pair.threshold).toFixed(0) + UNIT + ')';
    $('#ex-gates').textContent = 'h ' + point.h.toFixed(2) + ', n ' + point.n.toFixed(2);

    const svg = $('#ex-pair-trace');
    const { t, V, h } = pair.record(gap, multiple);
    const scale = plot(svg, {
      height: 246, x: [0, 40], y: [-90, 60], xTicks: [], yTicks: [-65, 0],
      yLabel: 'Membrane voltage (mV)', bottom: 108,
    });
    const { X, Y, left, right, floor, top } = scale;
    for (const [start, name] of [[0, '1'], [gap, '2']]) {
      const x = X(start);
      const band = add(svg, 'rect', { class: 'ex-pulse', x, y: top, width: X(PAIR.width) - X(0), height: 216 - top });
      svg.prepend(band);
      add(svg, 'text', { class: 'ex-label', x: x + 8, y: floor - 4 }, name);
    }
    add(svg, 'polyline', { class: 'ex-trace ex-' + strength, points: path(samples(t, V, 40, 10), scale) });
    // h gets its own strip and its own axis, sharing only time.
    const gate = { X, Y: v => 216 - v * 40 };
    add(svg, 'text', { x: 2, y: 160 }, 'h gate (1 = fully available)');
    for (const v of [0, 1]) {
      add(svg, 'line', { class: 'ex-grid', x1: left, x2: right, y1: gate.Y(v), y2: gate.Y(v) });
      add(svg, 'text', { x: left - 6, y: gate.Y(v) + 4, 'text-anchor': 'end' }, v);
    }
    add(svg, 'polyline', { class: 'ex-trace ex-gate', points: path(samples(t, h, 40, 10), gate) });
    for (const v of [0, 10, 20, 30, 40]) {
      add(svg, 'text', { x: X(v), y: 236, 'text-anchor': v === 40 ? 'end' : 'middle' }, v === 40 ? '40 ms' : v);
    }
    drawPair();
  }

  async function runPair() {
    if (pairJob) pairJob.cancel();
    pair = createPairedPulse();
    recovery = null;
    $('#ex-pair-status').textContent = 'Running the solver…';
    const job = pairJob = inSlices(pair.sweep(), points => {
      recovery = { points };
      if (!calm.matches) drawPair();
    });
    const result = await job.done;
    if (!result) return;
    recovery = result;
    const { absolute, relative } = recovery;
    $('#ex-pair-status').textContent = 'Absolute until ' + absolute.toFixed(1) + ' ms, relative until ' + relative.toFixed(1) + ' ms';
    drawPair();
  }

  // ---------- Wiring ----------
  for (const b of membranes) b.addEventListener('click', () => choose(b.dataset.membrane));
  for (const b of strengths) {
    b.addEventListener('click', () => {
      strength = b.dataset.strength;
      for (const other of strengths) other.setAttribute('aria-pressed', other === b);
      showInterval();
    });
  }
  current.addEventListener('input', showCurrent);
  interval.addEventListener('input', showInterval);
  $('#ex-below').addEventListener('click', () => beside(0));
  $('#ex-above').addEventListener('click', () => beside(1));
  $('#ex-fi-run').addEventListener('click', runFI);
  $('#ex-pair-run').addEventListener('click', runPair);
  fiChart.addEventListener('click', event => { current.value = fiScale.invert(event.clientX); showCurrent(); });
  pairChart.addEventListener('click', event => { interval.value = pairScale.invert(event.clientX); showInterval(); });

  // A hidden tab has no width. Draw once the lab is laid out, and on width changes.
  let width = 0;
  new ResizeObserver(([entry]) => {
    const next = Math.round(entry.contentRect.width);
    if (!next || next === width) return;
    width = next;
    showCurrent();
    showInterval();
  }).observe(root);
  // Compute the curves the first time the lab scrolls near the screen.
  const seen = new IntersectionObserver(entries => {
    if (!entries.some(e => e.isIntersecting)) return;
    seen.disconnect();
    runFI().then(() => { if (!pairJob) runPair(); });
  }, { rootMargin: '200px' });
  seen.observe(root);
}
