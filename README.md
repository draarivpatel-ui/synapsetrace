# SynapseTrace

Interactive Patch-Clamp, Myelinated Axon Conduction & STDP Plasticity Lab

A zero-backend, offline-first static web application for exploring computational neuroscience. Built for the NeuroQuest hackathon.

Live at: https://aariv.xyz/synapsetrace/
Demo video: https://youtu.be/HSiGZ9GvOZk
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
- Nodes run full Hodgkin-Huxley dynamics; internodes are passive RC compartments
- Myelin integrity slider (100% healthy to 0% fully demyelinated)
- Focal demyelination: selectable lesion start node and extent (multiple sclerosis model)
- Real conduction velocity (m/s) computed from node activation times
- Conduction block detection and safety factor calculation
- Node-by-node voltage traces and space-time heatmap visualization
- Demyelination sweep: conduction velocity and safety factor vs myelin integrity curve

### 3. STDP Plasticity Simulator

Spike-Timing-Dependent Plasticity based on Bi & Poo (1998):

- Asymmetric exponential window with adjustable A+, A-, tau+, tau- parameters
- Default tau+ = 17 ms and tau- = 34 ms follow Bi & Poo (1998)
- Default A+ = 0.005 and A- = 0.00525 are educational model defaults chosen for clear LTP/LTD demonstration
- Pairing protocol simulator (fixed dt, variable number of pairings)
- LTP (dt > 0) vs LTD (dt < 0) direction flip demonstration
- STDP window curve and weight evolution plots

### 4. Guided Demo

Six-step interactive tour built into the UI:

1. Welcome and overview
2. Resting state and action potential generation
3. TTX blocks sodium channels (AP abolished)
4. Demyelination causes conduction slowing and block
5. STDP: timing determines plasticity direction (LTP/LTD flip)
6. CSV/JSON data export

Keyboard navigation (arrow keys, Escape) supported. Click "Guided Demo" to start.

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
  app.js              UI logic, plotting, guided demo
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
  tests/
    hh.test.js        HH solver unit tests
    axon.test.js      Axon simulator unit tests
    stdp.test.js      STDP simulator unit tests
    export.test.js    Export module unit tests
    integration.test.js  Cross-module integration and benchmark tests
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

- Deterministic unit and integration tests across all modules
- RK4 stability and convergence verification
- Resting potential (~-65 mV) and AP peak (>+25 mV) benchmarks
- Absolute refractory period measurement
- TTX suppression and TEA broadening verification
- Healthy 11-node saltatory conduction (11/11 nodes, no block, SF > 1.5)
- Zero-channel passive control (no active propagation)
- Demyelination conduction slowing and block (SF < 1.0)
- STDP LTP (dt > 0) vs LTD (dt < 0) exact math verification
- Bi & Poo window parameter validation
- Canvas DPR idempotency (no height explosion on Retina displays)
- CSV/JSON export round-trip tests
- Cross-module determinism verification

## Scientific References

1. Hodgkin, A. L., & Huxley, A. F. (1952). A quantitative description of membrane current and its application to conduction and excitation in nerve. Journal of Physiology, 117(4), 500-544.

2. Bi, G. Q., & Poo, M. M. (1998). Synaptic modifications in cultured hippocampal neurons: dependence on spike timing, synaptic strength, and postsynaptic cell type. Journal of Neuroscience, 18(24), 10464-10472.

3. Waxman, S. G. (1980). Conduction in myelinated, unmyelinated, and demyelinated fibers. Archives of Neurology, 37(12), 745-748.

## AI-Assisted Development Disclosure

This project was developed with AI coding tools as permitted by the NeuroQuest hackathon rules. AI assistants were used for code generation, test writing, and documentation drafting. Automated unit tests verify the numerical equations and simulation behavior. The human developer selected the project scope, chose the scientific models to implement, and made final decisions about features and presentation.

## License

MIT. See LICENSE file for details.
