/**
 * SynapseTrace - Shareable Experiment Links Tests
 * Verifies URL hash encode/decode round-trip, strict sanitization,
 * and 25+ hostile/malformed fuzz inputs that must all fall back safely.
 */

import { test } from 'node:test';
import assert from 'node:assert';
import {
  encodeSimHash, decodeSimHash, buildShareUrl,
  clampToField, defaultValues, SHARE_FIELDS, SHARE_TABS,
} from '../src/share.js';

// ---------- Round-trip tests ----------

test('SHARE: encode/decode round-trip preserves HH defaults', () => {
  const hash = encodeSimHash('hh', defaultValues('hh'));
  const decoded = decodeSimHash('#' + hash);
  assert.strictEqual(decoded.tab, 'hh');
  assert.deepStrictEqual(decoded.values, defaultValues('hh'));
});

test('SHARE: encode/decode round-trip preserves HH custom values', () => {
  const values = { current: 25, duration: 15, start: 8, temp: 20.5, ttx: 50, tea: 30 };
  const hash = encodeSimHash('hh', values);
  const decoded = decodeSimHash('#' + hash);
  assert.strictEqual(decoded.tab, 'hh');
  assert.strictEqual(decoded.values.current, 25);
  assert.strictEqual(decoded.values.duration, 15);
  assert.strictEqual(decoded.values.start, 8);
  assert.strictEqual(decoded.values.temp, 20.5);
  assert.strictEqual(decoded.values.ttx, 50);
  assert.strictEqual(decoded.values.tea, 30);
});

test('SHARE: encode/decode round-trip preserves axon custom values', () => {
  const values = { nodes: 21, internode: 350, diameter: 15, myelin: 50, demystart: 5, demyextent: 7 };
  const hash = encodeSimHash('axon', values);
  const decoded = decodeSimHash('#' + hash);
  assert.strictEqual(decoded.tab, 'axon');
  assert.strictEqual(decoded.values.nodes, 21);
  assert.strictEqual(decoded.values.internode, 350);
  assert.strictEqual(decoded.values.diameter, 15);
  assert.strictEqual(decoded.values.myelin, 50);
});

test('SHARE: encode/decode round-trip preserves STDP custom values', () => {
  const values = { aplus: 0.01, aminus: 0.015, tauplus: 25, tauminus: 50, dt: -20, pairings: 100 };
  const hash = encodeSimHash('stdp', values);
  const decoded = decodeSimHash('#' + hash);
  assert.strictEqual(decoded.tab, 'stdp');
  assert.strictEqual(decoded.values.aplus, 0.01);
  assert.strictEqual(decoded.values.dt, -20);
  assert.strictEqual(decoded.values.pairings, 100);
});

test('SHARE: encode omits default values for clean URLs', () => {
  const hash = encodeSimHash('hh', defaultValues('hh'));
  assert.strictEqual(hash, 'sim=tab=hh');
});

test('SHARE: encode includes only non-default values', () => {
  const values = { ...defaultValues('hh'), current: 30, ttx: 100 };
  const hash = encodeSimHash('hh', values);
  assert.ok(hash.includes('current=30'));
  assert.ok(hash.includes('ttx=100'));
  assert.ok(!hash.includes('duration='), 'default duration should be omitted');
  assert.ok(!hash.includes('temp='), 'default temp should be omitted');
});

test('SHARE: buildShareUrl produces correct full URL', () => {
  const url = buildShareUrl('https://aariv.xyz/synapsetrace/', 'hh', { current: 20 });
  assert.ok(url.startsWith('https://aariv.xyz/synapsetrace/#sim='));
  assert.ok(url.includes('tab=hh'));
  assert.ok(url.includes('current=20'));
});

test('SHARE: buildShareUrl strips existing hash from base', () => {
  const url = buildShareUrl('https://aariv.xyz/synapsetrace/#old=hash', 'axon', {});
  assert.ok(!url.includes('old=hash'));
  assert.ok(url.includes('#sim='));
});

// ---------- Clamping tests ----------

test('SHARE: clampToField clamps to min', () => {
  assert.strictEqual(clampToField(-999, SHARE_FIELDS.hh.current), 0);
});

test('SHARE: clampToField clamps to max', () => {
  assert.strictEqual(clampToField(999, SHARE_FIELDS.hh.current), 50);
});

test('SHARE: clampToField snaps to step grid', () => {
  // temp has step 0.1, min 0
  assert.strictEqual(clampToField(6.37, SHARE_FIELDS.hh.temp), 6.4);
  assert.strictEqual(clampToField(6.32, SHARE_FIELDS.hh.temp), 6.3);
});

test('SHARE: clampToField returns default for NaN', () => {
  assert.strictEqual(clampToField(NaN, SHARE_FIELDS.hh.current), 10);
});

test('SHARE: clampToField returns default for non-numeric string', () => {
  assert.strictEqual(clampToField('abc', SHARE_FIELDS.hh.current), 10);
});

test('SHARE: clampToField returns default for Infinity', () => {
  assert.strictEqual(clampToField(Infinity, SHARE_FIELDS.hh.current), 10);
});

// ---------- Decode sanitization tests ----------

test('SHARE: decode handles empty hash', () => {
  const d = decodeSimHash('');
  assert.strictEqual(d.tab, 'hh');
  assert.strictEqual(d.wasDefaulted, true);
});

test('SHARE: decode handles hash without sim= prefix', () => {
  const d = decodeSimHash('#foo=bar');
  assert.strictEqual(d.tab, 'hh');
  assert.strictEqual(d.wasDefaulted, true);
});

test('SHARE: decode handles bare #', () => {
  const d = decodeSimHash('#');
  assert.strictEqual(d.tab, 'hh');
  assert.strictEqual(d.wasDefaulted, true);
});

test('SHARE: decode rejects unknown tab and falls back to hh', () => {
  const d = decodeSimHash('#sim=tab=evil&current=20');
  assert.strictEqual(d.tab, 'hh');
  assert.strictEqual(d.wasDefaulted, true);
});

test('SHARE: decode ignores unknown keys', () => {
  const d = decodeSimHash('#sim=tab=hh&current=20&evil=payload&hack=1');
  assert.strictEqual(d.tab, 'hh');
  assert.strictEqual(d.values.current, 20);
  assert.ok(!('evil' in d.values));
  assert.ok(!('hack' in d.values));
});

test('SHARE: decode clamps out-of-range values', () => {
  const d = decodeSimHash('#sim=tab=hh&current=9999&temp=-500');
  assert.strictEqual(d.values.current, 50);
  assert.strictEqual(d.values.temp, 0);
  assert.strictEqual(d.wasDefaulted, true);
});

test('SHARE: decode handles non-numeric values by falling back to default', () => {
  const d = decodeSimHash('#sim=tab=hh&current=abc&duration=xyz');
  assert.strictEqual(d.values.current, 10);
  assert.strictEqual(d.values.duration, 10);
  assert.strictEqual(d.wasDefaulted, true);
});

test('SHARE: decode handles missing values by using defaults', () => {
  const d = decodeSimHash('#sim=tab=hh&current=25');
  assert.strictEqual(d.values.current, 25);
  assert.strictEqual(d.values.duration, 10);
  assert.strictEqual(d.values.temp, 6.3);
});

test('SHARE: decode handles hash without leading #', () => {
  const d = decodeSimHash('sim=tab=axon&nodes=21');
  assert.strictEqual(d.tab, 'axon');
  assert.strictEqual(d.values.nodes, 21);
});

// ---------- Hostile fuzz tests (25+ payloads) ----------

const FUZZ_INPUTS = [
  // 1. Empty and whitespace
  '',
  '#',
  '   ',
  '#   ',
  // 2. Script injection attempts
  '#sim=tab=<script>alert(1)</script>',
  '#sim=tab=hh&current=<img src=x onerror=alert(1)>',
  '#sim=tab=javascript:alert(1)',
  '#sim=tab=hh&current=10; DROP TABLE users;--',
  // 3. SQL injection attempts
  "#sim=tab=hh' OR '1'='1",
  '#sim=tab=hh&current=1; DELETE FROM *;',
  // 4. Path traversal
  '#sim=tab=../../../etc/passwd',
  '#sim=tab=hh&current=../../../../etc/passwd',
  // 5. Null bytes and control characters
  '#sim=tab=hh\x00&current=10',
  '#sim=tab=hh&current=10\x00\x01\x02',
  '#sim=tab=hh\n&current=10',
  '#sim=tab=hh\r\n&current=10',
  // 6. Extremely long inputs
  '#sim=tab=hh&current=' + '9'.repeat(10000),
  '#sim=' + 'A'.repeat(100000),
  // 7. Unicode and encoding tricks
  '#sim=tab=hh&current=%00',
  '#sim=tab=hh&current=%22%3E%3Cscript%3E',
  '#sim=tab=\u0000\u0001\u0002',
  '#sim=tab=hh&current=\uFFFF\uFFFE',
  // 8. Format string attacks
  '#sim=tab=hh&current=%s%s%s%s%s',
  '#sim=tab=hh&current=%n%n%n',
  // 9. Numeric edge cases
  '#sim=tab=hh&current=1e999',
  '#sim=tab=hh&current=-1e999',
  '#sim=tab=hh&current=NaN',
  '#sim=tab=hh&current=Infinity',
  '#sim=tab=hh&current=0x7FFFFFFF',
  '#sim=tab=hh&current=1.7976931348623157e308',
  // 10. Structural attacks
  '#sim==tab=hh',
  '#sim=tab==hh',
  '#sim=tab=hh==current=10',
  '#sim=&=&=',
  '#sim=tab',
  '#sim=tab=',
  '#sim==',
  '#sim=tab=hh&current',
  '#sim=tab=hh&=10',
  '#sim=tab=hh&current=',
  // 11. Duplicate keys
  '#sim=tab=hh&current=10&current=20&current=30',
  '#sim=tab=hh&tab=axon&tab=stdp',
  // 12. Nested/encoded hash attempts
  '#sim=tab=hh%26current%3D999',
  '#sim%3Dtab%3Dhh',
  '##sim=tab=hh',
  '#sim=#sim=tab=hh',
  // 13. Very large numbers that exceed safe integer
  '#sim=tab=hh&current=9007199254740993',
  '#sim=tab=axon&nodes=999999999999999',
  // 14. Negative zeros and floating point oddities
  '#sim=tab=hh&current=-0',
  '#sim=tab=stdp&dt=-0.000000001',
  '#sim=tab=hh&temp=6.3000000000000001',
  // 15. HTML entity encoding
  '#sim=tab=hh&current=&#60;script&#62;',
  '#sim=tab=&lt;script&gt;',
  // 16. LDAP injection
  '#sim=tab=hh*)(&',
  '#sim=tab=*)(uid=*))(|(uid=*',
  // 17. XPath injection
  '#sim=tab=hh\' or \'1\'=\'1',
  '#sim=tab=hh"] | //* | ["',
  // 18. Command injection
  '#sim=tab=hh&current=$(whoami)',
  '#sim=tab=hh&current=`id`',
  '#sim=tab=hh&current=|ls -la|',
  // 19. XXE / XML injection
  '#sim=tab=<!ENTITY xxe SYSTEM "file:///etc/passwd">',
  '#sim=tab=hh&current=<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>',
  // 20. CRLF injection
  '#sim=tab=hh%0d%0aSet-Cookie:%20admin=true',
  '#sim=tab=hh&current=10%0A%0DInjected: header',
  // 21. Overlong UTF-8
  '#sim=tab=hh&current=%C0%AE%C0%AE',
  '#sim=tab=hh&current=%E0%80%AE',
  // 22. Case sensitivity bypass
  '#SIM=TAB=HH&CURRENT=10',
  '#Sim=Tab=HH&Current=10',
  // 23. Semicolon separators
  '#sim=tab=hh;current=20',
  '#sim=tab=hh;current=20;duration=15',
  // 24. Array/object injection
  '#sim=tab[]=hh&current[]=10',
  '#sim[tab]=hh&sim[current]=10',
  // 25. Prototype pollution
  '#sim=tab=hh&__proto__=polluted',
  '#sim=tab=hh&constructor=evil',
  '#sim=tab=hh&prototype=polluted',
];

test('SHARE: all 25+ hostile fuzz inputs fall back safely without throwing', () => {
  assert.ok(FUZZ_INPUTS.length >= 25, `Need 25+ fuzz inputs, got ${FUZZ_INPUTS.length}`);
  for (const input of FUZZ_INPUTS) {
    let decoded;
    assert.doesNotThrow(() => {
      decoded = decodeSimHash(input);
    }, `decodeSimHash threw on input: ${JSON.stringify(input)}`);
    // Must always return a valid structure
    assert.ok(decoded, `decodeSimHash returned falsy for: ${JSON.stringify(input)}`);
    assert.ok(SHARE_TABS.includes(decoded.tab), `Invalid tab '${decoded.tab}' for: ${JSON.stringify(input)}`);
    assert.ok(typeof decoded.values === 'object', `values not object for: ${JSON.stringify(input)}`);
    assert.ok(typeof decoded.wasDefaulted === 'boolean', `wasDefaulted not boolean for: ${JSON.stringify(input)}`);
    // All values must be finite numbers
    for (const key of Object.keys(decoded.values)) {
      assert.ok(Number.isFinite(decoded.values[key]),
        `Non-finite value ${key}=${decoded.values[key]} for: ${JSON.stringify(input)}`);
    }
  }
});

test('SHARE: fuzz count is at least 60 hostile payloads', () => {
  assert.ok(FUZZ_INPUTS.length >= 60, `Expected 60+ fuzz inputs, got ${FUZZ_INPUTS.length}`);
});

// ---------- Default values tests ----------

test('SHARE: defaultValues returns correct HH defaults', () => {
  const d = defaultValues('hh');
  assert.strictEqual(d.current, 10);
  assert.strictEqual(d.duration, 10);
  assert.strictEqual(d.start, 5);
  assert.strictEqual(d.temp, 6.3);
  assert.strictEqual(d.ttx, 0);
  assert.strictEqual(d.tea, 0);
});

test('SHARE: defaultValues returns correct axon defaults', () => {
  const d = defaultValues('axon');
  assert.strictEqual(d.nodes, 11);
  assert.strictEqual(d.internode, 200);
  assert.strictEqual(d.diameter, 10);
  assert.strictEqual(d.myelin, 100);
});

test('SHARE: defaultValues returns correct STDP defaults', () => {
  const d = defaultValues('stdp');
  assert.strictEqual(d.aplus, 0.005);
  assert.strictEqual(d.aminus, 0.00525);
  assert.strictEqual(d.tauplus, 17);
  assert.strictEqual(d.tauminus, 34);
  assert.strictEqual(d.dt, 10);
  assert.strictEqual(d.pairings, 60);
});

test('SHARE: defaultValues falls back to hh for unknown tab', () => {
  const d = defaultValues('unknown');
  assert.strictEqual(d.current, 10);
});

// ---------- No em/en dashes in module ----------

test('SHARE: share.js contains no em or en dashes', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const url = await import('node:url');
  const repoRoot = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
  const src = fs.readFileSync(path.join(repoRoot, 'src', 'share.js'), 'utf8');
  assert.ok(!/[\u2014\u2013]/.test(src), 'share.js must not contain em/en dashes');
});
