import { compareCable, probeCurrents, voltageColor } from './rescue.js';

function describeChange({ gained, lost, nodes }) {
  const changes = [];
  const ids = list => (list.length === 1 ? 'node ' : 'nodes ') + list.join(', ');
  if (gained.length) changes.push('Recovered ' + ids(gained));
  if (lost.length) changes.push('Lost ' + ids(lost));
  if (changes.length) return changes.join(' · ');
  if (!nodes.some(n => n.fired)) return 'No nodes fire';
  return nodes.every(n => n.fired) ? 'All nodes fire' : 'Partial block';
}

function drawSheath(rect, compartment) {
  if (!compartment) return rect.remove();
  const h = 4 + 20 * compartment.myelinIntegrity;
  rect.setAttribute('y', 18 - h / 2);
  rect.setAttribute('height', h);
  rect.classList.toggle('lesion', compartment.myelinIntegrity < 1);
}

export function createRescueLab(root) {
  const $ = selector => root.querySelector(selector);
  const time = $('#rescue-time'), play = $('#rescue-play');
  const modes = root.querySelectorAll('[data-preset]');
  const meters = root.querySelectorAll('.rescue-meter i');
  let baseline, comparison, buttons, currents, scale, frame;
  let selected = 4, step = 0;

  function pause() {
    cancelAnimationFrame(frame);
    frame = null;
    play.textContent = 'Play';
  }

  function renderSample(index) {
    step = index;
    const { t, nodeVoltages } = comparison.run;
    time.value = t[step];
    $('#rescue-clock').textContent = t[step].toFixed(3) + ' ms';
    const x = 1000 * step / (t.length - 1);
    $('#rescue-cursor').setAttribute('x1', x);
    $('#rescue-cursor').setAttribute('x2', x);
    buttons.forEach((button, i) => {
      const v = nodeVoltages[i][step];
      const circle = button.querySelector('circle');
      circle.setAttribute('fill', voltageColor(v));
      circle.setAttribute('r', v > 0 ? 13 : 9);
    });
    const v = nodeVoltages[selected][step];
    $('#rescue-voltage').textContent = 'Node ' + selected + ' · ' + v.toFixed(2) + ' mV';
    const na = currents.sodium[step], k = currents.potassium[step];
    const label = value => value.toFixed(1) + ' µA/cm² ' + (value < 0 ? 'in' : value > 0 ? 'out' : '');
    $('#rescue-na').textContent = label(na);
    $('#rescue-k').textContent = label(k);
    time.setAttribute('aria-valuetext', t[step].toFixed(3) + ' milliseconds, node ' + selected +
      ', ' + v.toFixed(2) + ' millivolts, sodium ' + label(na) + ', potassium ' + label(k));
    meters[0].style.width = 100 * Math.abs(na) / scale + '%';
    meters[1].style.width = 100 * Math.abs(k) / scale + '%';
  }

  function probe(i) {
    selected = i;
    const { run, nodes } = comparison;
    buttons.forEach((button, j) => button.setAttribute('aria-pressed', j === i));
    currents = probeCurrents(run, i);
    const base = run === baseline ? currents : probeCurrents(baseline, i);
    scale = 0;
    for (const trace of [base.sodium, base.potassium, currents.sodium, currents.potassium]) {
      for (const value of trace) scale = Math.max(scale, Math.abs(value));
    }
    scale ||= 1;
    const { fired, width, peak } = nodes[i];
    const duration = width == null ? 'Still above 0 mV' : width.toFixed(3) + ' ms above 0';
    $('#rescue-width').textContent = 'Peak ' + peak.toFixed(2) + ' mV · ' + (fired ? duration : 'Blocked');
    const v = run.nodeVoltages[i];
    const points = Array.from(v, (mv, j) => (1000 * j / (v.length - 1)) + ',' + (55 - mv));
    $('.rescue-track polyline').setAttribute('points', points.join(' '));
    renderSample(step);
  }

  function compare(preset) {
    pause();
    comparison = compareCable(baseline, preset);
    const { run, nodes, sf, baseSF, delta } = comparison;
    const active = run !== baseline;
    for (const mode of modes) mode.setAttribute('aria-pressed', mode.dataset.preset === preset);
    const change = (delta > 0 ? '+' : '') + delta.toFixed(3);
    $('#rescue-sf').textContent = 'SF ' + baseSF.toFixed(3) +
      (active ? ' → ' + sf.toFixed(3) + ' (' + change + ')' : '');
    const count = nodes.filter(n => n.fired).length;
    const before = count - comparison.gained.length + comparison.lost.length;
    $('#rescue-count').textContent = (active ? before + ' → ' : '') + count + '/' + nodes.length + ' fired';
    $('#rescue-change').textContent = describeChange(comparison);
    buttons = nodes.map(({ peak, fired }, i) => {
      const button = $('#rescue-node').content.firstElementChild.cloneNode(true);
      const halves = button.querySelectorAll('rect');
      drawSheath(halves[0], run.compartments[2 * i - 1]);
      drawSheath(halves[1], run.compartments[2 * i + 1]);
      button.querySelector('b').textContent = (fired ? '' : '× ') + i;
      button.querySelector('span').textContent = (fired ? '+' : '') + peak.toFixed(1);
      button.classList.toggle('blocked', !fired);
      button.setAttribute('aria-label', 'Node ' + i + (fired ? ' fired' : ' blocked') +
        ', peak ' + peak.toFixed(2) + ' millivolts');
      button.addEventListener('click', () => probe(i));
      return button;
    });
    $('.rescue-strip').replaceChildren(...buttons);
    probe(selected);
  }

  function setBaseline(result) {
    baseline = result;
    selected = Math.min(4, result.params.numNodes - 1);
    step = 0;
    time.step = result.params.dt;
    time.max = result.t.at(-1);
    compare('baseline');
  }

  for (const mode of modes) mode.addEventListener('click', () => compare(mode.dataset.preset));
  time.addEventListener('input', () => {
    pause();
    renderSample(Math.round(time.valueAsNumber / baseline.params.dt));
  });
  $('#rescue-peak').addEventListener('click', () => {
    pause();
    renderSample(comparison.nodes[selected].step);
  });
  play.addEventListener('click', () => {
    if (frame != null) return pause();
    const { t, params } = comparison.run;
    if (step === t.length - 1) renderSample(0);
    // Spend most of the viewing time on the wave, without resampling it.
    const lastPeak = Math.max(...comparison.nodes.map(n => t[n.step]));
    let position = t[step], last = performance.now();
    function advance(now) {
      const slow = position >= params.stimulusStart - 0.05 && position <= lastPeak + 0.1;
      position += Math.max(0, Math.min(now - last, 32)) * (slow ? 0.00005 : 0.0015);
      last = now;
      const next = Math.min(t.length - 1, Math.round(position / params.dt));
      if (step !== next) renderSample(next);
      if (step === t.length - 1) return pause();
      frame = requestAnimationFrame(advance);
    }
    play.textContent = 'Pause';
    frame = requestAnimationFrame(advance);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  return { setBaseline, pause };
}
