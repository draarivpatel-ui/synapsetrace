# SynapseTrace

Interactive Patch-Clamp, Myelinated Axon Conduction & STDP Plasticity Lab

A zero-backend, offline-first static web application for exploring computational neuroscience. Built for the NeuroQuest hackathon.

Live at: https://aariv.xyz/synapsetrace/
Demo video: https://youtu.be/FPy3v5xygBU
Repository: https://github.com/draarivpatel-ui/synapsetrace

## Features

### 1. Hodgkin-Huxley Patch-Clamp Simulator

Pure-JS deterministic RK4 integration of the classic 1952 squid giant axon model:

- 4 coupled ODEs (V, m, h, n) with standard parameters (Cm=1 uF/cm^2, gNa=120, gK=36, gL=0.3 mS/cm^2, ENa=50, EK=-77, EL=-54.387 mV)
- Configurable current clamp protocol (amplitude, onset, duration)
- Temperature scaling via Q10 coefficient
- TTX (sodium channel blocker) and TEA (potassium channel blocker) pharmacology sliders
- Real-time plots: membrane voltage, gating variables (m/h/n), phase portrait (V vs n), ionic currents (rescaled overlay)
- Resting potential, AP peak, and spike count readouts

### 2. Myelinated Axon / Saltatory Conduction Simulator

Multi-compartment axon model with Nodes of Ranvier and internodal myelin:

- IMEX integration scheme: RK4 for ionic currents, implicit (backward Euler) tridiagonal solve for axial cable coupling
- Mammalian Node of Ranvier channel densities (`gNaNode = 1500 mS/cm^2`, `gKNode = 80 mS/cm^2`, `gLeakNode = 2.0 mS/cm^2`) with exact nodal leak reversal `ELNode` computed at initialization so `I_Na(-65) + I_K(-65) + I_L(-65) = 0` (zero resting drift across 50 ms)
- True regenerative saltatory conduction across up to 21 nodes (`21/21` nodes with uniform downstream AP peaks around `+21` to `+24 mV`)
- Internodes are passive RC compartments; demyelination increases internodal capacitance (`Cm`) and leak conductance (`gLeak`)
- Myelin integrity slider (100% healthy to 0% fully demyelinated)
- Focal demyelination: selectable lesion start node and extent (multiple sclerosis model), with lesion bounds clamped dynamically to axon length
- Sub-timestep linearly interpolated conduction velocity (m/s) and conduction block detection
- Charge-based safety factor at each downstream node `i > 0`:
  `SF_i = (Q_cap,i + Q_ion,supra,i) / Q_thr,i`, where `Q_thr,i = C_i * (V_AP - V_rest)` is the capacitive charge required to reach `V_AP = 0 mV`, `Q_cap,i = C_i * max(0, V_peak,i - V_rest)` is peak capacitive charge, and `Q_ion,supra,i` is the trapezoidal integral of net inward ionic current `max(0, -I_Na - I_K - I_L)` while `V_i(t) > V_AP`. Whole-axon SF is `min_{i > 0} SF_i`, satisfying `SF_i >= 1.0` if and only if node `i` fires (`SF < 1.0` on conduction block and passive zero-channel controls).
- Node-by-node voltage traces, space-time heatmap visualization, and live demyelination sweep (CV and Safety Factor vs myelin integrity)

### 3. STDP Plasticity Simulator

Spike-Timing-Dependent Plasticity based on Bi & Poo (1998):

- Asymmetric exponential window with adjustable A+, A-, tau+, tau- parameters
- Default tau+ = 17 ms and tau- = 34 ms follow Bi & Poo (1998)
- Default A+ = 0.005 and A- = 0.00525 are educational model defaults chosen for clear LTP/LTD demonstration
- Pairing protocol simulator (fixed dt, variable number of pairings)
- LTP (dt > 0) vs LTD (dt < 0) direction flip demonstration
- STDP window curve and weight evolution plots

### 4. Show Me Tour

Six-step interactive tour built into the UI:

1. Overview: six experiments, one click each
2. Resting state and action potential generation
3. TTX blocks sodium channels (AP abolished)
4. Demyelination causes conduction slowing and block
5. STDP: timing determines plasticity direction (LTP/LTD flip)
6. CSV/JSON data export

Keyboard navigation (arrow keys, Escape) supported. Click "Show me" to start.

A live takeaway banner at the top of the workspace summarizes the active simulation in one plain-English sentence computed directly from the current simulation state (spike count and peak for patch clamp, conduction velocity and safety factor for the axon, weight change for STDP).

## Technology

- Zero external runtime dependencies (no CDNs, no Google Fonts, no external JS/CSS)
- Pure JavaScript ES modules
- HTML5 Canvas for all plots
- Service worker for offline PWA support
- Responsive design (desktop and mobile)
- Light and dark themes
- CSV and JSON export for all simulation data

## Project Structure

```
synapsetrace/
  index.html          Main application page
  app.js              UI logic, plotting, Show me tour
  styles.css          Design system (light/dark themes)
  sw.js               Service worker for offline PWA
  manifest.json       PWA manifest
  .nojekyll           GitHub Pages configuration
  LICENSE             MIT License
  src/
    hh.js             Hodgkin-Huxley RK4 solver
    axon.js           Myelinated axon / saltatory conduction simulator
    stdp.js           STDP plasticity simulator
    export.js         CSV/JSON export utilities
    takeaway.js       Live takeaway sentence builder
  tests/
    hh.test.js        HH solver unit tests
    axon.test.js      Axon simulator unit tests
    stdp.test.js      STDP simulator unit tests
    export.test.js    Export module unit tests
    integration.test.js  Cross-module integration and benchmark tests
    takeaway.test.js  Live takeaway banner and PWA cache tests
  scripts/
    check.js          Syntax, external URL, and .nojekyll verification
  package.json        npm scripts (test, check)
```

## Running Locally

No build step required. Serve the directory with any static file server:

```bash
# Python
python3 -m http.server 8000

# Node
npx serve .
```

Then open http://localhost:8000 in a browser.

## Testing

```bash
npm test        # Run deterministic unit and integration tests
npm run check   # Verify syntax, zero external URLs, .nojekyll
```

### Test Coverage

- 270 deterministic unit and integration tests across all modules (0 failures)
- RK4 stability, convergence, and `vtrap` singularity continuity verification
- Resting potential (~-65 mV) and AP peak (>+25 mV) benchmarks
- Absolute refractory period measurement
- TTX suppression and TEA broadening verification
- Exact `-65 mV` nodal equilibrium (zero-stimulus 50 ms drift `< 1.0 mV`)
- Healthy 11-node and 21-node regenerative saltatory conduction (`21/21` nodes, no block, charge-based `SF > 1.5`)
- Zero-channel passive control (monotonic decay, no active propagation, `SF < 1.0`)
- Demyelination conduction slowing and 30% MS conduction block (`SF < 1.0`)
- Charge-based safety factor bi-conditional (`SF >= 1.0` iff node fires) and lesion-parameter sweep tests
- STDP LTP (dt > 0) vs LTD (dt < 0) exact math verification
- Bi & Poo window parameter validation
- Canvas DPR idempotency (no height explosion on Retina displays)
- CSV/JSON export round-trip tests (including live pairing-protocol STDP CSV export)
- Live takeaway sentence computed from simulation state for all three tabs, Show me CTA rename, and service worker v4 cache contract (precache paths verified on disk)
- Cross-module determinism verification

## Scientific References

1. Hodgkin, A. L., & Huxley, A. F. (1952). A quantitative description of membrane current and its application to conduction and excitation in nerve. Journal of Physiology, 117(4), 500-544.

2. Bi, G. Q., & Poo, M. M. (1998). Synaptic modifications in cultured hippocampal neurons: dependence on spike timing, synaptic strength, and postsynaptic cell type. Journal of Neuroscience, 18(24), 10464-10472.

3. Waxman, S. G. (1980). Conduction in myelinated, unmyelinated, and demyelinated fibers. Archives of Neurology, 37(12), 745-748.

## AI-Assisted Development Disclosure

This project was developed with AI coding tools as permitted by the NeuroQuest hackathon rules. AI assistants were used for code generation, test writing, and documentation drafting. Automated unit tests verify the numerical equations and simulation behavior. The human developer selected the project scope, chose the scientific models to implement, and made final decisions about features and presentation.

## License

MIT. See LICENSE file for details.
