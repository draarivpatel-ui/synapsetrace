/**
 * SynapseTrace - Export Module Tests
 * Tests for CSV/JSON export formatting and correctness.
 */

import { test } from 'node:test';
import assert from 'node:assert';
import {
  toCSV, hhToCSV, axonToCSV, stdpCurveToCSV, stdpTraceToCSV,
  toJSON, buildExportPackage, downloadFile,
} from '../src/export.js';
import { simulate } from '../src/hh.js';
import { stdpCurve, simulatePairingProtocol } from '../src/stdp.js';

// ---------- toCSV tests ----------

test('toCSV produces header row', () => {
  const csv = toCSV({ a: [1, 2, 3], b: [4, 5, 6] }, ['a', 'b']);
  const lines = csv.split('\n');
  assert.strictEqual(lines[0], 'a,b');
});

test('toCSV produces correct number of rows', () => {
  const csv = toCSV({ a: [1, 2, 3], b: [4, 5, 6] }, ['a', 'b']);
  const lines = csv.split('\n');
  assert.strictEqual(lines.length, 4); // header + 3 rows
});

test('toCSV formats numbers correctly', () => {
  const csv = toCSV({ a: [1.5, 2.333333], b: [3, 4] }, ['a', 'b']);
  const lines = csv.split('\n');
  assert.ok(lines[1].includes('1.500000'));
  assert.ok(lines[1].includes('3'));
});

test('toCSV handles integer values without decimals', () => {
  const csv = toCSV({ a: [1, 2, 3] }, ['a']);
  const lines = csv.split('\n');
  assert.strictEqual(lines[1], '1');
  assert.strictEqual(lines[2], '2');
});

test('toCSV handles empty data', () => {
  const csv = toCSV({}, ['a']);
  const lines = csv.split('\n');
  assert.strictEqual(lines[0], 'a');
});

test('toCSV handles Float64Array', () => {
  const arr = new Float64Array([1.1, 2.2, 3.3]);
  const csv = toCSV({ x: arr }, ['x']);
  const lines = csv.split('\n');
  assert.strictEqual(lines.length, 4);
});

// ---------- HH CSV export tests ----------

test('hhToCSV includes all required columns', () => {
  const r = simulate({ duration: 10, dt: 0.1 });
  const csv = hhToCSV(r);
  const header = csv.split('\n')[0];
  assert.ok(header.includes('t'));
  assert.ok(header.includes('V'));
  assert.ok(header.includes('m'));
  assert.ok(header.includes('h'));
  assert.ok(header.includes('n'));
  assert.ok(header.includes('INa'));
  assert.ok(header.includes('IK'));
  assert.ok(header.includes('IL'));
});

test('hhToCSV row count matches simulation steps', () => {
  const r = simulate({ duration: 10, dt: 0.1 });
  const csv = hhToCSV(r);
  const lines = csv.split('\n');
  assert.strictEqual(lines.length, r.t.length + 1); // +1 for header
});

// ---------- Axon CSV export tests ----------

test('axonToCSV includes time and node voltage columns', () => {
  const t = new Float64Array([0, 1, 2]);
  const nodeVoltages = [
    new Float64Array([-65, -60, -55]),
    new Float64Array([-65, -65, -60]),
  ];
  const csv = axonToCSV({ t, nodeVoltages, activationTimes: [0, 1], params: {} });
  const header = csv.split('\n')[0];
  assert.ok(header.includes('t'));
  assert.ok(header.includes('V_node0'));
  assert.ok(header.includes('V_node1'));
});

// ---------- STDP CSV export tests ----------

test('stdpCurveToCSV has dt and dW columns', () => {
  const curve = stdpCurve({ dtMin: -10, dtMax: 10, dtStep: 1 });
  const csv = stdpCurveToCSV(curve);
  const header = csv.split('\n')[0];
  assert.strictEqual(header, 'dt,dW');
});

test('stdpTraceToCSV has time and weight columns', () => {
  const trace = simulatePairingProtocol({ pairingDt: 10, numPairings: 5 });
  const csv = stdpTraceToCSV({
    timeTrace: trace.pairingIndex,
    weightTrace: trace.weightTrace,
  });
  const header = csv.split('\n')[0];
  assert.strictEqual(header, 'time,weight');
});

test('REGRESSION P0-3: stdpTraceToCSV accepts simulatePairingProtocol result directly', () => {
  const trace = simulatePairingProtocol({ pairingDt: 10, numPairings: 60, wInitial: 0.5 });
  const csv = stdpTraceToCSV(trace);
  const lines = csv.split('\n').filter((l) => l.length > 0);
  assert.strictEqual(lines[0], 'pairing,weight');
  assert.strictEqual(lines.length, 62); // header + 61 points (0..60)
  assert.ok(lines[1].startsWith('0,0.500000'));
  assert.ok(lines[61].startsWith('60,'));
});

// ---------- JSON export tests ----------

test('toJSON converts Float64Array to regular array', () => {
  const data = { arr: new Float64Array([1, 2, 3]) };
  const json = toJSON(data);
  const parsed = JSON.parse(json);
  assert.ok(Array.isArray(parsed.arr));
  assert.deepStrictEqual(parsed.arr, [1, 2, 3]);
});

test('toJSON produces valid JSON', () => {
  const data = { a: 1, b: 'test', c: [1, 2, 3] };
  const json = toJSON(data);
  const parsed = JSON.parse(json);
  assert.strictEqual(parsed.a, 1);
  assert.strictEqual(parsed.b, 'test');
});

test('toJSON is pretty-printed with 2 spaces', () => {
  const json = toJSON({ a: 1 });
  assert.ok(json.includes('\n  '));
});

// ---------- Export package tests ----------

test('buildExportPackage includes required fields', () => {
  const pkg = buildExportPackage('test-type', { data: 1 }, { key: 'value' });
  assert.strictEqual(pkg.format, 'synapsetrace-export');
  assert.strictEqual(pkg.version, '1.0.0');
  assert.strictEqual(pkg.experimentType, 'test-type');
  assert.ok('timestamp' in pkg);
  assert.deepStrictEqual(pkg.metadata, { key: 'value' });
  assert.deepStrictEqual(pkg.data, { data: 1 });
});

test('buildExportPackage timestamp is valid ISO string', () => {
  const pkg = buildExportPackage('test', {});
  const date = new Date(pkg.timestamp);
  assert.ok(!isNaN(date.getTime()));
});

// ---------- downloadFile tests (Node environment) ----------

test('downloadFile in Node returns content object', () => {
  const result = downloadFile('hello', 'test.txt', 'text/plain');
  assert.strictEqual(result.content, 'hello');
  assert.strictEqual(result.filename, 'test.txt');
  assert.strictEqual(result.mimeType, 'text/plain');
});

test('downloadFile preserves CSV content', () => {
  const csv = 'a,b\n1,2\n3,4';
  const result = downloadFile(csv, 'test.csv', 'text/csv');
  assert.strictEqual(result.content, csv);
});

// ---------- Round-trip tests ----------

test('CSV round-trip: exported HH data can be parsed back', () => {
  const r = simulate({ duration: 5, dt: 0.1, Iext: 20, pulseStart: 1, pulseDuration: 2 });
  const csv = hhToCSV(r);
  const lines = csv.split('\n');
  const header = lines[0].split(',');
  const firstRow = lines[1].split(',');
  assert.strictEqual(header.length, firstRow.length);
  assert.ok(header.includes('V'));
  const vIdx = header.indexOf('V');
  assert.ok(Math.abs(parseFloat(firstRow[vIdx]) - (-65)) < 5);
});

test('JSON round-trip: exported data can be parsed back', () => {
  const r = simulate({ duration: 5, dt: 0.1 });
  const pkg = buildExportPackage('hh', { V: r.V, t: r.t });
  const json = toJSON(pkg);
  const parsed = JSON.parse(json);
  assert.ok(Array.isArray(parsed.data.V));
  assert.strictEqual(parsed.data.V.length, r.V.length);
});

// ---------- Edge cases ----------

test('toCSV handles single column', () => {
  const csv = toCSV({ x: [1, 2, 3] }, ['x']);
  const lines = csv.split('\n');
  assert.strictEqual(lines[0], 'x');
  assert.strictEqual(lines[1], '1');
});

test('toCSV handles negative numbers', () => {
  const csv = toCSV({ x: [-1.5, -2.0] }, ['x']);
  const lines = csv.split('\n');
  assert.ok(lines[1].includes('-1.500000'));
});

test('toCSV handles zero', () => {
  const csv = toCSV({ x: [0] }, ['x']);
  const lines = csv.split('\n');
  assert.strictEqual(lines[1], '0');
});

test('toJSON handles nested objects', () => {
  const data = { a: { b: { c: [1, 2, 3] } } };
  const json = toJSON(data);
  const parsed = JSON.parse(json);
  assert.deepStrictEqual(parsed.a.b.c, [1, 2, 3]);
});

test('toJSON handles null values', () => {
  const json = toJSON({ a: null });
  const parsed = JSON.parse(json);
  assert.strictEqual(parsed.a, null);
});

test('buildExportPackage with empty metadata', () => {
  const pkg = buildExportPackage('test', {});
  assert.deepStrictEqual(pkg.metadata, {});
});
