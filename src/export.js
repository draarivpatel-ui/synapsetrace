/**
 * SynapseTrace - Data Export Module
 * CSV and JSON export for all simulation traces.
 * Zero dependencies, works in browser and Node.
 */

/**
 * Convert a simulation result to CSV string.
 * Handles HH traces, axon traces, and STDP traces.
 */
export function toCSV(data, columns) {
  if (!data || !columns || columns.length === 0) return '';

  const header = columns.join(',');
  const rows = [];

  // Determine number of rows from first column
  const firstCol = data[columns[0]];
  const numRows = Array.isArray(firstCol) || firstCol instanceof Float64Array
    ? firstCol.length
    : 0;

  for (let i = 0; i < numRows; i++) {
    const row = columns.map((col) => {
      const arr = data[col];
      if (arr === undefined) return '';
      const val = (Array.isArray(arr) || arr instanceof Float64Array) ? arr[i] : arr;
      if (typeof val === 'number') {
        return Number.isInteger(val) ? val : val.toFixed(6);
      }
      return String(val);
    });
    rows.push(row.join(','));
  }

  return header + '\n' + rows.join('\n');
}

/**
 * Export HH simulation result to CSV.
 */
export function hhToCSV(hhResult) {
  const { t, V, m, h, n, INa, IK, IL } = hhResult;
  return toCSV(
    { t, V, m, h, n, INa, IK, IL },
    ['t', 'V', 'm', 'h', 'n', 'INa', 'IK', 'IL']
  );
}

/**
 * Export axon simulation result to CSV (node voltages).
 */
export function axonToCSV(axonResult) {
  const { t, nodeVoltages, activationTimes, params } = axonResult;
  const columns = ['t'];
  const data = { t };

  for (let i = 0; i < nodeVoltages.length; i++) {
    const colName = `V_node${i}`;
    columns.push(colName);
    data[colName] = nodeVoltages[i];
  }

  return toCSV(data, columns);
}

/**
 * Export STDP curve to CSV.
 */
export function stdpCurveToCSV(curve) {
  return toCSV(curve, ['dt', 'dW']);
}

/**
 * Export STDP weight trace to CSV.
 * Accepts either spike-train traces ({ timeTrace, weightTrace }) or
 * pairing-protocol traces ({ pairingIndex, weightTrace }).
 */
export function stdpTraceToCSV(trace) {
  if (!trace) return '';
  if (trace.timeTrace !== undefined) {
    return toCSV(
      { time: trace.timeTrace, weight: trace.weightTrace },
      ['time', 'weight']
    );
  }
  if (trace.pairingIndex !== undefined) {
    return toCSV(
      { pairing: trace.pairingIndex, weight: trace.weightTrace },
      ['pairing', 'weight']
    );
  }
  return toCSV(
    { time: [], weight: [] },
    ['time', 'weight']
  );
}

/**
 * Convert any simulation result to a JSON string.
 * Float64Arrays are converted to regular arrays.
 */
export function toJSON(data) {
  const replacer = (key, value) => {
    if (value instanceof Float64Array) {
      return Array.from(value);
    }
    return value;
  };
  return JSON.stringify(data, replacer, 2);
}

/**
 * Build a complete export package containing all simulation data
 * and metadata for a given experiment configuration.
 */
export function buildExportPackage(experimentType, result, metadata = {}) {
  return {
    format: 'synapsetrace-export',
    version: '1.0.0',
    experimentType,
    timestamp: new Date().toISOString(),
    metadata,
    data: result,
  };
}

/**
 * Trigger a file download in the browser.
 * No-op in Node (returns the content string instead).
 */
export function downloadFile(content, filename, mimeType = 'text/plain') {
  if (typeof document === 'undefined') {
    // Node environment: return content for testing
    return { content, filename, mimeType };
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return { content, filename, mimeType };
}
