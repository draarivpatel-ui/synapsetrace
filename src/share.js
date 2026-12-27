/**
 * SynapseTrace - Zero-Backend Shareable Experiment Links
 * Encodes/decodes the active simulation configuration into the URL hash
 * (#sim=...) so any experiment can be shared as a plain link. No server,
 * no database, no tracking. Strictly sanitized on decode: every value is
 * clamped to its slider range and unknown keys/tabs are rejected, so
 * hostile or malformed hashes always fall back safely to defaults.
 *
 * Hash format: #sim=tab=<tab>&<key>=<value>&<key>=<value>...
 * Example:     #sim=tab=hh&current=10&duration=10&start=5&temp=6.3&ttx=0&tea=0
 */

// Slider range definitions mirror index.html exactly. Each entry:
//   [min, max, step, defaultValue]
export const SHARE_FIELDS = Object.freeze({
  hh: Object.freeze({
    current:  [0, 50, 1, 10],
    duration: [1, 30, 1, 10],
    start:    [0, 20, 1, 5],
    temp:     [0, 40, 0.1, 6.3],
    ttx:      [0, 100, 1, 0],
    tea:      [0, 100, 1, 0],
  }),
  axon: Object.freeze({
    nodes:    [5, 21, 2, 11],
    internode: [50, 500, 10, 200],
    diameter: [2, 20, 1, 10],
    myelin:   [0, 100, 5, 100],
    demystart: [0, 19, 1, 2],
    demyextent: [0, 20, 1, 3],
  }),
  stdp: Object.freeze({
    aplus:    [0.001, 0.02, 0.001, 0.005],
    aminus:   [0.001, 0.02, 0.00005, 0.00525],
    tauplus:  [5, 50, 1, 17],
    tauminus: [5, 80, 1, 34],
    dt:       [-100, 100, 1, 10],
    pairings: [10, 200, 10, 60],
  }),
});

export const SHARE_TABS = Object.freeze(['hh', 'axon', 'stdp']);

// Map share-field keys to the DOM slider ids in index.html
export const SHARE_TO_SLIDER = Object.freeze({
  hh: Object.freeze({
    current: 'hh-current', duration: 'hh-duration', start: 'hh-start',
    temp: 'hh-temp', ttx: 'hh-ttx', tea: 'hh-tea',
  }),
  axon: Object.freeze({
    nodes: 'axon-nodes', internode: 'axon-internode', diameter: 'axon-diameter',
    myelin: 'axon-myelin', demystart: 'axon-demy-start', demyextent: 'axon-demy-extent',
  }),
  stdp: Object.freeze({
    aplus: 'stdp-aplus', aminus: 'stdp-aminus', tauplus: 'stdp-tauplus',
    tauminus: 'stdp-tauminus', dt: 'stdp-dt', pairings: 'stdp-pairings',
  }),
});

/**
 * Clamp a numeric value to [min, max] and snap to the nearest step.
 * Returns the default when the input is not a finite number.
 */
export function clampToField(value, field) {
  const [min, max, step, def] = field;
  const n = typeof value === 'number' ? value : parseFloat(value);
  if (!Number.isFinite(n)) return def;
  const clamped = Math.min(max, Math.max(min, n));
  // Snap to step grid relative to min
  const snapped = min + Math.round((clamped - min) / step) * step;
  // Floating-point cleanup: round to a sane precision based on step
  const precision = Math.max(0, -Math.floor(Math.log10(step)) + 1);
  return parseFloat(Math.min(max, Math.max(min, snapped)).toFixed(precision));
}

/**
 * Encode a simulation configuration into a URL hash string (without '#').
 *
 * @param {string} tab  One of 'hh', 'axon', 'stdp'
 * @param {object} values  Map of share-field key -> number
 * @returns {string} Hash string like 'sim=tab=hh&current=10&...'
 */
export function encodeSimHash(tab, values = {}) {
  if (!SHARE_TABS.includes(tab)) {
    tab = 'hh';
  }
  const fields = SHARE_FIELDS[tab];
  const parts = [`tab=${tab}`];
  for (const key of Object.keys(fields)) {
    const [min, max, step, def] = fields[key];
    const raw = values[key];
    const v = raw === undefined ? def : clampToField(raw, fields[key]);
    // Only include non-default values to keep the URL clean
    if (v !== def) {
      parts.push(`${key}=${v}`);
    }
  }
  return 'sim=' + parts.join('&');
}

/**
 * Decode a URL hash string into a sanitized simulation configuration.
 * Always returns a valid object; never throws. Invalid/missing values
 * fall back to defaults. Unknown tabs fall back to 'hh'. Unknown keys
 * are ignored. Out-of-range values are clamped.
 *
 * @param {string} hash  Raw location.hash (with or without '#')
 * @returns {{tab: string, values: object, wasDefaulted: boolean}}
 */
export function decodeSimHash(hash) {
  const result = { tab: 'hh', values: {}, wasDefaulted: false };
  if (typeof hash !== 'string' || hash.length === 0) {
    result.wasDefaulted = true;
    result.values = defaultValues('hh');
    return result;
  }

  // Strip leading '#' and anything before 'sim='
  let cleaned = hash.replace(/^#/, '');
  const simIdx = cleaned.indexOf('sim=');
  if (simIdx === -1) {
    result.wasDefaulted = true;
    result.values = defaultValues('hh');
    return result;
  }
  cleaned = cleaned.slice(simIdx + 4);

  // Parse key=value pairs separated by '&'
  const pairs = cleaned.split('&');
  let tab = 'hh';
  const rawValues = {};

  for (const pair of pairs) {
    if (!pair || pair.length === 0) continue;
    const eqIdx = pair.indexOf('=');
    if (eqIdx === -1) continue;
    const key = pair.slice(0, eqIdx).trim();
    const val = pair.slice(eqIdx + 1).trim();
    if (key === 'tab') {
      if (SHARE_TABS.includes(val)) {
        tab = val;
      } else {
        result.wasDefaulted = true;
      }
    } else {
      rawValues[key] = val;
    }
  }

  result.tab = tab;
  const fields = SHARE_FIELDS[tab];
  const values = {};
  for (const key of Object.keys(fields)) {
    const field = fields[key];
    const def = field[3];
    if (key in rawValues) {
      const parsed = parseFloat(rawValues[key]);
      if (Number.isFinite(parsed)) {
        const clamped = clampToField(parsed, field);
        values[key] = clamped;
        if (clamped !== parsed) result.wasDefaulted = true;
      } else {
        values[key] = def;
        result.wasDefaulted = true;
      }
    } else {
      values[key] = def;
    }
  }
  result.values = values;
  return result;
}

/**
 * Return the default values object for a given tab.
 */
export function defaultValues(tab) {
  const fields = SHARE_FIELDS[tab] || SHARE_FIELDS.hh;
  const values = {};
  for (const key of Object.keys(fields)) {
    values[key] = fields[key][3];
  }
  return values;
}

/**
 * Build a full shareable URL for the current configuration.
 *
 * @param {string} baseUrl  e.g. 'https://aariv.xyz/synapsetrace/'
 * @param {string} tab
 * @param {object} values
 * @returns {string} Full URL with #sim= hash
 */
export function buildShareUrl(baseUrl, tab, values) {
  const hash = encodeSimHash(tab, values);
  const clean = baseUrl.replace(/#.*$/, '');
  return `${clean}#${hash}`;
}
