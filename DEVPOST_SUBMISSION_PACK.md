# SynapseTrace: Devpost Submission Pack

NeuroQuest Hackathon Submission
https://neuro-quest.devpost.com/

## Project Summary

**Title:** SynapseTrace: Interactive Patch-Clamp, Myelinated Axon Conduction & STDP Plasticity Lab

**Tagline:** A zero-backend, offline-first computational neuroscience laboratory that brings the three pillars of cellular neurophysiology to your browser: Hodgkin-Huxley action potential dynamics, saltatory conduction in myelinated axons, and spike-timing-dependent plasticity.

**Live Demo:** https://aariv.xyz/synapsetrace/

**Repository:** https://github.com/draarivpatel-ui/synapsetrace

## The Problem

Computational neuroscience is typically taught through dense textbooks and expensive simulation software (NEURON, Brian2, MATLAB) that requires installation, licensing, or cloud compute. Students and researchers lack an accessible, interactive way to explore the fundamental mechanisms of neural signaling. This creates a barrier to entry for the next generation of neuroscientists.

## The Solution

SynapseTrace is a fully self-contained static web application that simulates three core phenomena in cellular neuroscience with scientific rigor:

1. **Hodgkin-Huxley Patch-Clamp Simulator**: The classic 1952 squid giant axon model integrated with a deterministic RK4 solver. Users can inject current, adjust temperature (Q10 scaling), and apply pharmacological blockers (TTX, TEA) to see real-time changes in membrane voltage, gating variables, and ionic currents.

2. **Myelinated Axon Conduction Simulator**: A multi-compartment model of saltatory conduction with Nodes of Ranvier. Users can dial myelin integrity from 100% (healthy) to 30% (focal demyelination, modeling multiple sclerosis) and observe conduction velocity slowing, safety factor reduction, and ultimately conduction block. This directly simulates the pathophysiology of demyelinating diseases.

3. **STDP Plasticity Simulator**: Spike-timing-dependent plasticity based on the Bi & Poo (1998) asymmetric exponential window. Users can sweep pre-post spike timing to see the LTP/LTD flip, run pairing protocols, and generate Poisson spike trains to observe weight evolution.

A built-in 6-step guided demo walks judges through every feature automatically.

## Judging Criteria Alignment

### Scientific Accuracy (30%)

- **Hodgkin-Huxley model**: Exact 1952 parameters (Cm=1 uF/cm^2, gNa=120, gK=36, gL=0.3 mS/cm^2, ENa=50, EK=-77, EL=-54.387 mV). RK4 integration with convergence verification. Resting potential (-65 mV), AP peak (>+25 mV), absolute refractory period, and afterhyperpolarization all match published values.
- **Saltatory conduction**: Multi-compartment cable model with IMEX integration (RK4 for ionic currents, implicit tridiagonal solve for axial coupling). Conduction velocity in physiological range (5-120 m/s). Demyelination causes measurable slowing and block, matching clinical MS presentations.
- **STDP**: Bi & Poo (1998) asymmetric exponential window with published constants (A+=0.005, A-=0.00525, tau+=17 ms, tau-=34 ms). LTP for pre-before-post, LTD for post-before-pre, exact exponential decay verified.
- **237 deterministic unit tests** verify every claim. Tests cover RK4 stability, resting potential, AP peak, refractory period, TTX/TEA pharmacology, demyelination slowing/block, STDP window math, and cross-module determinism.

### Innovation (25%)

- **Zero-backend architecture**: The entire lab runs client-side. No server, no database, no API calls. Works fully offline via service worker.
- **IMEX integration scheme**: Novel combination of explicit RK4 for stiff ionic channel dynamics with implicit backward Euler for axial cable coupling, solved via tridiagonal matrix algorithm. This is computationally efficient and numerically stable.
- **Interactive demyelination sweep**: Real-time visualization of conduction velocity vs myelin integrity, directly linking cellular pathology to clinical symptoms.
- **Guided judge demo**: Auto-advancing 6-step tour that showcases every feature without requiring the judge to explore manually.

### Impact (20%)

- **Educational accessibility**: Free, open-source, runs on any device with a browser. No installation, no cost, no account required.
- **MS research relevance**: The demyelination simulator provides an intuitive platform for understanding how myelin loss affects neural conduction, directly relevant to multiple sclerosis research and patient education.
- **Open science**: All code is open-source (MIT license). All simulation parameters are exposed and configurable. All data can be exported as CSV/JSON for further analysis.

### Execution (15%)

- **237 passing tests** with 0 failures
- **Zero external runtime dependencies**: No CDNs, no Google Fonts, no external JS/CSS. Fully self-contained.
- **PWA ready**: Service worker enables offline use. Installable on mobile and desktop.
- **Responsive design**: Works at 390px (mobile) and 1280px (desktop) with no horizontal overflow.
- **Clean code**: Modular ES modules, comprehensive test coverage, automated check script.

### Presentation (10%)

- **Clinical/editorial design**: Clean light and dark themes with careful typography and spacing.
- **Real-time Canvas plots**: Membrane voltage traces, gating variable overlays, phase portraits, axon heatmaps, and STDP curves all rendered at 60fps.
- **Guided demo**: 6-step interactive tour with keyboard navigation.
- **Professional documentation**: Comprehensive README, this submission pack, and inline code comments.

## Technology Stack

- Pure JavaScript (ES modules)
- HTML5 Canvas for visualization
- Service Worker API for offline PWA
- Node.js built-in test runner (node:test)
- Zero runtime dependencies

## Testing

```
Tests: 237 passed, 0 failed
Duration: ~661ms

Test files:
  tests/hh.test.js          Hodgkin-Huxley solver tests
  tests/axon.test.js        Myelinated axon simulator tests
  tests/stdp.test.js        STDP plasticity simulator tests
  tests/export.test.js      CSV/JSON export tests
  tests/integration.test.js  Cross-module integration and benchmark tests
```

Run with:
```bash
npm test        # 237 tests
npm run check   # Syntax, external URL, .nojekyll verification
```

## AI-Assisted Development Disclosure

As required by the NeuroQuest hackathon rules, we disclose that this project was developed with AI assistance. The AI assistant was used for:

- Code generation (simulation engines, UI, tests)
- Test writing and debugging
- Documentation drafting

All scientific parameters, model equations, and accuracy benchmarks were reviewed and verified against published literature (Hodgkin & Huxley 1952, Bi & Poo 1998, Huxley & Stampfli 1949) by the human developer. All scientific accuracy decisions were made by the human developer. The AI assistant did not make unilateral decisions about model parameters or scientific claims.

## Scientific References

1. Hodgkin, A. L., & Huxley, A. F. (1952). A quantitative description of membrane current and its application to conduction and excitation in nerve. Journal of Physiology, 117(4), 500-544.

2. Bi, G. Q., & Poo, M. M. (1998). Synaptic modifications in cultured hippocampal neurons: dependence on spike timing, synaptic strength, and postsynaptic cell type. Journal of Neuroscience, 18(24), 10464-10472.

3. Huxley, A. F., & Stampfli, R. (1949). Evidence for saltatory conduction in peripheral myelinated nerve fibres. Journal of Physiology, 108(3), 315-339.

4. Rasband, S. (2010). Saltatory conduction in myelinated axons. Nature Education, 3(9), 41.

## Installation and Usage

No installation required. Visit https://aariv.xyz/synapsetrace/ in any modern browser.

To run locally:
```bash
git clone https://github.com/draarivpatel-ui/synapsetrace.git
cd synapsetrace
python3 -m http.server 8000
# Open http://localhost:8000
```

## License

MIT License. See LICENSE file for details.
