import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { simulate, simulateTwoPulses, detectPeaks, initialState, derivatives } from '../src/hh.js';
import {
  MEMBRANES, FI, PAIR, restingVoltage, currentStep, measureRate, rateAt, sweepFI,
  createPairedPulse, finish,
} from '../src/excitability.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const [normal, potassium, ttx] = MEMBRANES;
const curves = Object.fromEntries(MEMBRANES.map(m => [m.id, finish(sweepFI(m))]));
const pair = createPairedPulse();
const recovery = finish(pair.sweep());
const near = (actual, expected, tolerance) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);

test('EXCITE: each membrane starts at its own steady state and stays silent without input', () => {
  for (const m of MEMBRANES) {
    const V = restingVoltage(m.options);
    const { m: a, h, n } = initialState(V);
    near(derivatives(V, a, h, n, { ...m.options.channelParams, ttxBlock: m.options.ttxBlock }).dV, 0, 1e-9);
    const run = currentStep(m, 0);
    for (const v of run.V) near(v, V, 1e-6);
  }
  assert.ok(restingVoltage(potassium.options) > restingVoltage(normal.options), 'raised K+ depolarizes rest');
});

test('EXCITE: F-I points are the unmodified solver output', () => {
  const direct = simulate({
    ttxBlock: 0.2, Vrest: restingVoltage(ttx.options), Iext: 20,
    pulseStart: FI.start, pulseDuration: FI.pulse, duration: FI.start + FI.pulse, dt: FI.dt,
  });
  assert.deepEqual(currentStep(ttx, 20).V, direct.V);
  assert.deepEqual(curves.ttx.points[40], { current: 20, ...measureRate(direct) });
});

test('EXCITE: computed rheobase, jump and peak rate for all three membranes', () => {
  const expected = {
    normal: [2.241, 6.261, 50.5, 98.7], potassium: [1.042, 1.785, 40.6, 102.9], ttx: [3.137, 13.883, 61.4, 92.9],
  };
  for (const [id, [first, rheobase, jump, peak]] of Object.entries(expected)) {
    near(curves[id].firstSpike, first, 0.002);
    near(curves[id].rheobase, rheobase, 0.002);
    near(curves[id].jump, jump, 0.2);
    near(curves[id].peak, peak, 0.2);
  }
});

test('EXCITE: Type II onset is a jump, with no low rates on either side', () => {
  for (const m of MEMBRANES) {
    const { rheobase, jump, points } = curves[m.id];
    assert.equal(rateAt(m, rheobase - 0.01).hz, 0);
    assert.ok(jump > 35, `${m.id} jumps to ${jump} Hz`);
    for (const p of points) {
      if (p.current < rheobase) assert.equal(p.hz, 0);
      else assert.ok(p.hz >= jump, `${m.id} at ${p.current}`);
    }
    const firing = points.filter(p => p.hz > 0);
    for (let i = 1; i < firing.length; i++) assert.ok(firing[i].hz > firing[i - 1].hz);
  }
});

test('EXCITE: one spike is not repetitive firing', () => {
  for (const m of MEMBRANES) assert.ok(curves[m.id].firstSpike < curves[m.id].rheobase);
  assert.deepEqual(rateAt(normal, 4), { current: 4, spikes: 1, hz: 0 });
  assert.ok(rateAt(normal, 6.2).spikes > 1, 'a short train that dies out');
  assert.equal(rateAt(normal, 6.2).hz, 0);
});

test('EXCITE: TTX raises rheobase and high K+ lowers it', () => {
  assert.ok(curves.potassium.rheobase < curves.normal.rheobase);
  assert.ok(curves.normal.rheobase < curves.ttx.rheobase);
  assert.ok(curves.ttx.peak < curves.normal.peak);
  const doses = [0, 0.1, 0.2].map(ttxBlock => finish(sweepFI({ options: { ttxBlock } }, { ...FI, step: 2, dt: 0.1 })).rheobase);
  assert.ok(doses[0] < doses[1] && doses[1] < doses[2], doses.join(', '));
});

test('EXCITE: stronger doses behave as the details panel says', () => {
  // Nudge each resting state by 0.1 mV with no injected current.
  const nudged = options => measureRate(simulate({
    ...options, Vrest: restingVoltage(options) + 0.1, Iext: 0,
    pulseStart: 5, pulseDuration: 1000, duration: 1005, dt: 0.05,
  })).hz;
  assert.ok(nudged({ channelParams: { EK: -60 } }) > 60, 'EK -60 has no stable rest');
  for (const m of MEMBRANES) assert.equal(nudged(m.options), 0, `${m.id} has a stable rest`);
  const blocked = finish(sweepFI({ options: { ttxBlock: 0.5 } }, { ...FI, step: 1 }));
  assert.equal(blocked.rheobase, null);
  assert.equal(blocked.jump, null);
  assert.equal(blocked.peak, 0);
});

test('EXCITE: results hold at a finer time step and a longer pulse', () => {
  for (const m of MEMBRANES) {
    const { rheobase, jump } = curves[m.id];
    const fine = { ...FI, dt: 0.01 };
    assert.equal(rateAt(m, rheobase - 0.005, fine).hz, 0);
    near(rateAt(m, rheobase + 0.005, fine).hz, jump, 1);
    const long = { ...FI, pulse: 2000 };
    assert.equal(rateAt(m, rheobase - 0.005, long).hz, 0);
    near(rateAt(m, rheobase + 0.005, long).hz, jump, 1);
  }
});

test('EXCITE: paired pulses match simulateTwoPulses sample for sample', () => {
  for (const gap of [4, 8, 13, 20]) {
    const { V } = simulateTwoPulses({
      duration: 40, dt: PAIR.dt, Vrest: pair.rest.V, firstStart: 0, secondStart: gap,
      pulseDur: PAIR.width, Iext: PAIR.same * pair.threshold,
    });
    assert.deepEqual(pair.record(gap, PAIR.same).V, V);
  }
});

test('EXCITE: resting threshold is calibrated', () => {
  near(pair.threshold, 13.275, 0.002);
  const peaks = I => {
    const r = simulateTwoPulses({ Vrest: pair.rest.V, firstStart: 0, secondStart: 100, pulseDur: PAIR.width, Iext: I, duration: 20 });
    return detectPeaks(r.t, r.V, 0).length;
  };
  assert.equal(peaks(pair.threshold - 0.01), 0);
  assert.equal(peaks(pair.threshold), 1);
});

test('EXCITE: absolute period ends before relative period', () => {
  near(recovery.absolute, 5.75, 0.02);
  near(recovery.same, 12.34, 0.02);
  near(recovery.relative, 16.16, 0.02);
  assert.ok(PAIR.min < recovery.absolute && recovery.absolute < recovery.same);
  assert.ok(recovery.same < recovery.relative && recovery.relative < PAIR.max);
});

test('EXCITE: no strength fires inside the absolute period, even far above the cap', () => {
  for (const gap of [2, 3, 4, 5, 5.5, 5.7]) {
    assert.equal(pair.measure(gap).phase, 'absolute');
    for (let k = 0.5; k < 400; k *= 1.03) assert.equal(pair.test(gap, k).fired, false, `${k}x at ${gap} ms`);
  }
});

test('EXCITE: voltage dragged above 0 mV by the electrode is not a spike', () => {
  const forced = pair.test(5, 50);
  assert.ok(forced.release > 0 && !forced.fired);
});

test('EXCITE: required strength falls and spike height recovers through the relative period', () => {
  const relative = recovery.points.filter(p => p.phase === 'relative');
  assert.ok(relative.length > 30);
  for (let i = 1; i < relative.length; i++) {
    assert.ok(relative[i].need < relative[i - 1].need);
    assert.ok(relative[i].strongest > relative[i - 1].strongest - 0.01);
    assert.ok(relative[i].h > relative[i - 1].h, 'sodium availability returns');
    assert.ok(relative[i].n < relative[i - 1].n, 'potassium activation decays');
  }
  assert.ok(relative[0].strongest < 0.7 * pair.firstHeight);
  assert.ok(relative.at(-1).strongest > 0.99 * pair.firstHeight);
});

test('EXCITE: every interval past the absolute period reports a spike at the strength shown', () => {
  for (let g = 575; g <= 2000; g += g < 620 ? 1 : 20) {
    const p = pair.measure(g / 100);
    assert.ok(p.strongest > 0, `${p.gap} ms`);
    assert.ok(pair.test(p.gap, p.strong).fired);
  }
});

test('EXCITE: sweeps are deterministic and finite', () => {
  assert.deepEqual(finish(sweepFI(normal)), curves.normal);
  assert.deepEqual(finish(createPairedPulse().sweep()), recovery);
  for (const p of recovery.points) for (const v of [p.same, p.strongest, p.h, p.n]) assert.ok(Number.isFinite(v));
});

test('EXCITE: lab markup is labelled, scoped and inside the Patch Clamp panel', () => {
  const html = read('index.html');
  const lab = html.match(/<section[^>]*id="excitability-lab"[\s\S]*?<\/section>/)[0];
  assert.ok(html.indexOf('id="panel-hh"') < html.indexOf(lab) && html.indexOf(lab) < html.indexOf('id="panel-axon"'));
  for (const id of ['ex-current', 'ex-interval']) {
    assert.ok(lab.includes(`<label for="${id}"`));
    assert.match(lab, new RegExp(`<input type="range" id="${id}"`));
  }
  assert.match(lab, /id="ex-interval" min="2" max="20"/);
  assert.match(lab, /id="ex-current" min="0" max="30"/);
  assert.equal((lab.match(/role="status"/g) || []).length, 2);
  assert.equal((lab.match(/<svg/g) || []).length, (lab.match(/role="img" aria-label="/g) || []).length);
  for (const m of MEMBRANES) assert.ok(lab.includes(`data-membrane="${m.id}"`));
  assert.ok(lab.includes('Sweep Refractory Curve') && lab.includes('Not for clinical or diagnostic use'));
  // Results come from the solver at run time, never from the markup.
  for (const value of ['6.26', '13.88', '5.8 ms', '16.2 ms']) assert.ok(!lab.includes(value));
});

test('EXCITE: every element the view looks up exists', () => {
  const html = read('index.html'), view = read('src/excitability-view.js');
  for (const [, id] of view.matchAll(/\$\('#([\w-]+)'\)/g)) assert.ok(html.includes(`id="${id}"`), id);
  for (const key of ['now', 'first', 'rheobase', 'jump', 'peak']) {
    for (const m of MEMBRANES) assert.ok(html.includes(`id="ex-${key}-${m.id}"`));
  }
});

test('EXCITE: view sets slider value text, uses safe DOM and honors reduced motion', () => {
  const view = read('src/excitability-view.js'), css = read('styles.css');
  assert.equal((view.match(/setAttribute\('aria-valuetext'/g) || []).length, 2);
  assert.ok(view.includes('createElementNS') && !view.includes('innerHTML'));
  assert.ok(view.includes('prefers-reduced-motion: reduce'));
  assert.match(css, /prefers-reduced-motion: reduce\) \{\s*\.excite \.btn \{ transition: none; \}/);
});

test('EXCITE: curve colors reach 3:1 on the card in both themes', () => {
  const css = read('styles.css');
  const luminance = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const rules = [...css.matchAll(/--ex-a: (#\w{6}); --ex-b: (#\w{6}); --ex-c: (#\w{6})/g)];
  assert.equal(rules.length, 2);
  rules.forEach(([, ...colors], i) => {
    const card = luminance(['#ffffff', '#1e293b'][i]);
    for (const c of colors) {
      const [hi, lo] = [luminance(c), card].sort((a, b) => b - a);
      assert.ok((hi + 0.05) / (lo + 0.05) >= 3, c);
    }
  });
});

test('EXCITE: app wires the lab and both modules work offline', () => {
  assert.ok(read('app.js').includes("createExcitabilityLab($('#excitability-lab'))"));
  for (const path of ['excitability.js', 'excitability-view.js']) assert.ok(read('sw.js').includes(`'./src/${path}'`));
});
