# SynapseTrace

Interactive Patch-Clamp, Myelinated Axon Conduction & STDP Plasticity Lab

A zero-backend, offline-first static web application for exploring computational neuroscience. Built for the NeuroQuest hackathon.

Live at: https://aariv.xyz/synapsetrace/
Repository: https://github.com/draarivpatel-ui/synapsetrace

## Features

### 1. Hodgkin-Huxley Patch-Clamp Simulator

Pure-JS deterministic RK4 integration of the classic 1952 squid giant axon model:

- 4 coupled ODEs (V, m, h, n) with standard parameters (Cm=1 uF/cm^2, gNa=120, gK=36, gL=0.3 mS/cm^2, ENa=50, EK=-77, EL=-54.387 mV)
- Configurable current clamp protocol (amplitude, onset, duration)
- Temperature scaling via Q10 coefficient
- TTX (sodium channel blocker) and TEA (potassium channel blocker) pharmacology sliders
- Real-time plots: membrane voltage, gating variables (m/h/n), phase portrait (V vs n), ionic currents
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
- Demyelination sweep: conduction velocity vs myelin integrity curve

### 3. STDP Plasticity Simulator

Spike-Timing-Dependent Plasticity based on Bi & Poo (1998):

- Asymmetric exponential window: A+=0.005, A-=0.00525, tau+=17 ms, tau-=34 ms
- Adjustable parameters for all four constants
- Pairing protocol simulator (fixed dt, variable number of pairings)
- LTP (dt > 0) vs LTD (dt < 0) direction flip demonstration
- STDP window curve and weight evolution plots
- Poisson spike train generation with deterministic seeding
- Nearest-neighbor and all-to-all spike pairing schemes

### 4. Guided Judge Demo

Six-step interactive tour built into the UI:

1. Welcome and overview
2. Resting state and action potential generation
3. TTX blocks sodium channels (AP abolished)
4. Demyelination causes conduction slowing and block
5. STDP: timing determines plasticity direction (LTP/LTD flip)
6. CSV/JSON data export

Keyboard navigation (arrow keys, Escape) supported.

## Technology

- Zero external runtime dependencies (no CDNs, no Google Fonts, no external JS/CSS)
- Pure JavaScript ES modules
- HTML5 Canvas for all plots
- Service worker for offline PWA support
- Responsive design (desktop and mobile, no horizontal overflow at 390px or 1280px)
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

# PHP
php -S localhost:8000
```

Then open http://localhost:8000 in a browser.

## Testing

```bash
npm test        # Run 237 deterministic unit tests
npm run check   # Verify syntax, zero external URLs, .nojekyll
```

### Test Coverage

- 237 deterministic unit and integration tests
- RK4 stability and convergence verification
- Resting potential (~-65 mV) and AP peak (>+25 mV) benchmarks
- Absolute refractory period measurement
- TTX suppression and TEA broadening verification
- Demyelination conduction slowing and block verification
- STDP LTP (dt > 0) vs LTD (dt < 0) exact math verification
- Bi & Poo window parameter validation
- CSV/JSON export round-trip tests
- Cross-module determinism verification

## Scientific References

1. Hodgkin, A. L., & Huxley, A. F. (1952). A quantitative description of membrane current and its application to conduction and excitation in nerve. Journal of Physiology, 117(4), 500-544.

2. Bi, G. Q., & Poo, M. M. (1998). Synaptic modifications in cultured hippocampal neurons: dependence on spike timing, synaptic strength, and postsynaptic cell type. Journal of Neuroscience, 18(24), 10464-10472.

3. Huxley, A. F., & Stampfli, R. (1949). Evidence for saltatory conduction in peripheral myelinated nerve fibres. Journal of Physiology, 108(3), 315-339.

4. Rasband, S. (2010). Saltatory conduction in myelinated axons. Nature Education, 3(9), 41.

## AI-Assisted Development Disclosure

This project was developed with AI assistance as permitted by the NeuroQuest hackathon rules. All simulation code, mathematical models, and scientific parameters were reviewed and verified against published literature. The AI assistant was used for code generation, test writing, and documentation. All scientific accuracy decisions were made by the human developer.

## License

MIT
