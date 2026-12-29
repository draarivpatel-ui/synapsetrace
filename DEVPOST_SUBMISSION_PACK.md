# SynapseTrace: Devpost Submission Pack

NeuroQuest Hackathon Submission
https://neuro-quest.devpost.com/

## Project Summary

**Title:** SynapseTrace: Interactive Patch-Clamp, Myelinated Axon Conduction & STDP Plasticity Lab

**Tagline:** A zero-backend, offline-first computational neuroscience laboratory that brings the three pillars of cellular neurophysiology to your browser: Hodgkin-Huxley action potential dynamics, saltatory conduction in myelinated axons, and spike-timing-dependent plasticity.

**Live Demo:** https://aariv.xyz/synapsetrace/

**Demo Video:** https://youtu.be/uLJg9qJGSuw

**Repository:** https://github.com/draarivpatel-ui/synapsetrace

## The Problem

Computational neuroscience is typically taught through dense textbooks and expensive simulation software (NEURON, Brian2, MATLAB) that requires installation, licensing, or cloud compute. Students and researchers lack an accessible, interactive way to explore the fundamental mechanisms of neural signaling. This creates a barrier to entry for the next generation of neuroscientists.

## The Solution

SynapseTrace is a fully self-contained static web application that simulates three core phenomena in cellular neuroscience with scientific rigor:

1. **Hodgkin-Huxley Patch-Clamp Simulator**: The classic 1952 squid giant axon model integrated with a deterministic RK4 solver. Users can inject current, adjust temperature (Q10 scaling), and apply pharmacological blockers (TTX, TEA) to see real-time changes in membrane voltage, gating variables, and ionic currents.

2. **Myelinated Axon Conduction Simulator**: A multi-compartment model of saltatory conduction with Nodes of Ranvier. Users can dial myelin integrity from 100% (healthy) to 0% (fully demyelinated) and observe conduction velocity slowing, safety factor reduction, and ultimately conduction block. A demyelination sweep visualizes CV and safety factor across the full range of myelin integrity. This directly simulates the pathophysiology of demyelinating diseases.

3. **STDP Plasticity Simulator**: Spike-timing-dependent plasticity based on the Bi & Poo (1998) asymmetric exponential window. Users can sweep pre-post spike timing to see the LTP/LTD flip and run pairing protocols to observe weight evolution.

4. **Interactive STDP Timing-Window & Spike-Pairing Curve Explorer (v7)**: A dedicated pure-DOM SVG explorer for the Bi & Poo learning window across dt in [-50ms, +50ms]. An accessible role="slider" scrubber (ArrowLeft/ArrowRight/Home/End), 5 quick-timing preset buttons, and a pairing-count toggle (1/10/30 pairs) let users explore causal LTP vs anti-causal LTD with exact multi-pair weight accumulation and clamping. OWASP-safe CSV export and print-sheet integration included.

5. **Pharmacology & Channelopathy Patch-Clamp Comparator (v8)**: A baseline-vs-perturbed comparator that runs the real Hodgkin-Huxley RK4 solver twice under an identical current-clamp protocol. 5 clickable presets (Normal Baseline, TTX Partial Na+ Block, TEA Partial K+ Block, Hyperkalemia Elevated Extracellular K+, Mild Hypothermia Q10 Slowing) overlay the perturbed voltage trace against the normal baseline in pure-DOM SVG and compute exact peak amplitude (mV), AP width (FWHM ms), spike count, and stimulus threshold (uA/cm^2, deterministic bisection on the real solver) with side-by-side deltas. Zero fabricated numbers, OWASP-safe CSV export, beforeprint print-sheet integration, and the non-clinical educational boundary preserved on screen and print.

6. **Neurophysiology Diagnostic Case Lab (v9)**: An interactive diagnostic mystery lab that turns the live biophysics engines into an active judge-and-student mastery experience. 5 authentic clinical-style cases (Pufferfish/TTX Na+ block, TEA K+ block, Hyperkalemia, Focal Demyelination MS conduction block, STDP LTD timing inversion) are computed LIVE by the real solvers with zero hardcoded fake curves. Each case presents a vignette, a live-computed mystery trace SVG, a quantitative clues table, and 4 mechanistic multiple-choice buttons. Instant biophysics-grounded feedback via gradeCaseAttempt(), progress/mastery tracking with completion badges, "Inspect Live in Workbench" 1-click jump with exact parameters loaded, and OWASP-safe CSV scorecard export.

7. **Live Saltatory Wave & Therapeutic Rescue Lab**. Open Myelinated Axon, load Case 4 and probe node 4. Play or scrub the cable, then compare the same instant under 4-AP and Uhthoff heat stress. The 40% reduction in nodal potassium conductance restores node 4 and raises minimum SF from 0.819 to 0.860. Nodes 1 through 3 still miss threshold. Warming by 2 °C through Q10 kinetics lowers SF to 0.738 and removes crossings at nodes 0 and 5. This is a model experiment with no clinical dosing interpretation.

8. **F-I Curve & Double-Pulse Refractory Explorer (v11)**. Sweep injected current from 0 to 30 µA/cm² through the real Hodgkin-Huxley solver and see the Type II jump. The normal membrane goes from no sustained firing to 50 Hz at 6.26 µA/cm². Raised extracellular K+ (EK -70 mV) lowers that rheobase to 1.79 and a 20% sodium channel block raises it to 13.88. Then fire two pulses and change the interval. No tested strength produces a second spike before 5.8 ms. From there to 16.2 ms a spike needs extra current and its height recovers. These are cold squid axon values from an educational model.

A built-in 6-step Show me tour walks judges through key experiments. Click "Show me" to start. A live takeaway banner at the top of the workspace summarizes the active simulation in one plain-English sentence computed from the current results.

## Judging Criteria Alignment

### Scientific Accuracy (30%)

- **Hodgkin-Huxley model**: Exact 1952 parameters (Cm=1 uF/cm^2, gNa=120, gK=36, gL=0.3 mS/cm^2, ENa=50, EK=-77, EL=-54.387 mV). RK4 integration with convergence verification. Resting potential (-65 mV), AP peak (>+25 mV), absolute refractory period, and afterhyperpolarization all match published values.
- **Saltatory conduction**: Multi-compartment cable model with IMEX integration (RK4 for ionic currents, implicit tridiagonal solve for axial coupling) and mammalian Ranvier nodal conductances (`gNaNode = 1500 mS/cm^2`, `gKNode = 80 mS/cm^2`, `gLeakNode = 2.0 mS/cm^2`) with exact nodal `ELNode` equilibrium at `-65 mV` (zero resting drift across 50 ms). Healthy 11-node and 21-node axons propagate regeneratively across all nodes (`21/21`, `CV ~ 26-32 m/s`, `SF ~ 4.25`). Safety factor is computed from nodal charge balance at each node `i > 0`: `SF_i = (Q_cap,i + Q_ion,supra,i) / Q_thr,i`, where `Q_thr,i = C_i * (V_AP - V_rest)`, `Q_cap,i = C_i * max(0, V_peak,i - V_rest)`, and `Q_ion,supra,i` is the trapezoidal integral of net inward ionic current `max(0, -I_Na - I_K - I_L)` above `V_AP = 0 mV` (`SF_i >= 1.0` iff node `i` fires; `SF < 1.0` on 30% MS conduction block and passive zero-channel controls).
- **STDP**: Bi & Poo (1998) asymmetric exponential window. Default tau+ = 17 ms and tau- = 34 ms follow Bi & Poo (1998). Default A+ = 0.005 and A- = 0.00525 are educational model defaults. LTP for pre-before-post, LTD for post-before-pre, exact exponential decay verified.
- **651 deterministic unit and integration tests** verify every claim with 0 failures. Tests cover RK4 stability, `vtrap` continuity, resting potential, AP peak, refractory period, TTX/TEA pharmacology, zero-drift 50 ms axon equilibrium, 11-node and 21-node regenerative saltatory conduction, passive control, demyelination slowing/block, charge-based safety factor bi-conditional, lesion-aware sweep, STDP window math, STDP timing-window explorer (exact engine match at every dt, LTP/LTD direction, exponential decay monotonicity, 30-pair clamping, OWASP CSV safety), comparator solver parity (byte-exact traces for all 5 presets, bisection threshold properties, exact FWHM interpolation, TTX/TEA/hyperkalemia/hypothermia biophysics directions, OWASP CSV neutralization), case lab solver parity (byte-exact traces for all 5 diagnostic cases across HH/axon/STDP solvers, biophysics direction verification, grading right/wrong, determinism, zero NaN/Infinity, progress tracking, OWASP CSV safety), CSV/JSON export, canvas DPR idempotency, URL hash round-trip with 75+ hostile fuzz inputs, print summary builder, cross-module determinism, zero non-clearing innerHTML assignments (P2-1 regression), and the STDP +0.166592 benchmark (P1-2), plus documentation regression (demo video URL parity, Case 4 narrative honesty, hyperkalemia amplitude wording, core solver zero-diff guard). **651 tests total, 0 failures.**

### Innovation (25%)

- **Zero-backend architecture**: The entire lab runs client-side. No server, no database, no API calls. Works fully offline via service worker.
- **Zero-backend shareable experiment links (v5)**: Encode the full experiment configuration into the URL hash. Anyone with the link reproduces the exact experiment. Strictly sanitized against 75+ hostile payloads. No server, no tracking.
- **Ink-friendly print lab sheet (v5, extended v7, v8, and v9)**: One-click `@media print` summary sheet with configuration, metrics, and explicit educational/non-clinical disclaimer. Perfect for classroom handouts and judge review. v7 adds the STDP window pairing accumulation table; v8 adds the comparator baseline-vs-perturbed metrics table (hh tab), still strictly 1 page on US Letter and A4 via beforeprint.
- **Interactive STDP timing-window explorer (v7)**: Pure-DOM SVG learning-window curve with accessible role="slider" scrubber, 5 quick-timing presets, pairing-count toggle (1/10/30), and OWASP-safe CSV export. Every value computed live from the Bi & Poo engine.
- **Pharmacology & channelopathy comparator (v8)**: Pure-DOM SVG baseline-vs-perturbed voltage trace overlay with 5 clickable >= 44px presets (TTX, TEA, hyperkalemia, hypothermia, baseline). Exact peak amplitude, FWHM, spike count, and bisection-located stimulus threshold computed live from the real HH solver with zero fabricated numbers. OWASP-safe CSV export and print-sheet integration.
- **Neurophysiology diagnostic case lab (v9)**: Interactive diagnostic mystery lab with 5 authentic cases computed live from the real HH, axon, and STDP solvers. Clinical-style vignettes, live mystery trace SVGs, quantitative clues tables, 4 mechanistic multiple-choice buttons per case, instant biophysics-grounded feedback, progress/mastery tracking with completion badges, 1-click "Inspect Live in Workbench" jump, and OWASP-safe CSV scorecard export. Zero fabricated numbers.
- **F-I and refractory explorer (v11)**: Three membranes on one F-I plot with computed rheobase, jump and peak rate, plus a double-pulse lab that separates true spikes from voltage pushed up by the electrode.
- **IMEX integration scheme**: Combination of explicit RK4 for stiff ionic channel dynamics with implicit backward Euler for axial cable coupling, solved via tridiagonal matrix algorithm. Computationally efficient and numerically stable.
- **Interactive demyelination sweep**: Real-time visualization of conduction velocity and safety factor vs myelin integrity, directly linking cellular pathology to clinical symptoms.
- **Show me tour**: 6-step interactive walkthrough with keyboard navigation.

### Impact (20%)

- **Educational accessibility**: Free, open-source, runs on any device with a browser. No installation, no cost, no account required.
- **MS research relevance**: The demyelination simulator provides an intuitive platform for understanding how myelin loss affects neural conduction, directly relevant to multiple sclerosis research and patient education.
- **Open science**: All code is open-source (MIT license). All simulation parameters are exposed and configurable. All data can be exported as CSV/JSON for further analysis.

### Execution (15%)

- **651 deterministic tests** passing with 0 failures (`npm test`) and 7/7 automated verification checks (`npm run check`)
- **Zero external runtime dependencies**: No CDNs, no Google Fonts, no external JS/CSS. Fully self-contained.
- **PWA ready**: Service worker v14 (cache synapsetrace-v14) enables offline use with prefix-scoped cache cleanup and `ignoreSearch`. Installable on mobile and desktop.
- **Responsive design**: Works on mobile and desktop. Verified 0px overflow at 320px, 390px, and 1280px via real headless Chromium CDP across 6 viewport/theme combinations (v9.2 release, SW cache v11).
- **WCAG AA accessible**: All text contrast >= 4.5:1 in both light and dark modes. All touch targets >= 44x44px at 320px and 390px. Verified via headless Chromium CDP across 6 viewport/theme combinations (320x700, 390x844, 1280x800, each in light and dark).
- **Clean code**: Modular ES modules, comprehensive test coverage, automated check script.

### Presentation (10%)

- **Clinical/editorial design**: Clean light and dark themes with careful typography and spacing.
- **Real-time Canvas plots**: Membrane voltage traces, gating variable overlays, phase portraits, axon heatmaps, demyelination sweep curves, and STDP curves.
- **Live takeaway banner**: one plain-English sentence at the top of the workspace computed directly from the active simulation state.
- **Show me tour**: 6-step interactive walkthrough with keyboard navigation.
- **Professional documentation**: Comprehensive README, this submission pack, and inline code comments.

## Technology Stack

- Pure JavaScript (ES modules)
- HTML5 Canvas for visualization
- Service Worker API for offline PWA
- Node.js built-in test runner (node:test)
- Zero runtime dependencies

## Testing

```
Run with:
npm test        # 651 deterministic unit and integration tests (0 failures)
npm run check   # 7/7 checks: syntax, external URL, .nojekyll, paths, dashes, Math.random, SW v14
```

Test files:
- tests/hh.test.js: Hodgkin-Huxley solver tests
- tests/excitability.test.js: Rheobase, Type II jump, refractory ordering, solver parity and wiring tests (21 tests)
- tests/axon.test.js: Myelinated axon simulator tests
- tests/rescue.test.js covers intervention effects, spike durations, current replay and offline assets (10 tests)
- tests/stdp.test.js: STDP plasticity simulator tests (including +0.166592 benchmark)
- tests/export.test.js: CSV/JSON export tests
- tests/integration.test.js: Cross-module integration and benchmark tests (including zero non-clearing innerHTML regression)
- tests/takeaway.test.js: Live takeaway banner and PWA cache tests
- tests/share.test.js: URL hash round-trip and 75+ hostile fuzz tests
- tests/printsheet.test.js: Print summary builder and disclaimer tests
- tests/accessibility.test.js: WCAG contrast, touch target, and disclaimer regression tests
- tests/myelination.test.js: Myelination lab sweep, SVG, and accessibility tests
- tests/stdp-window.test.js: STDP window explorer, CSV safety, and v14 parity tests
- tests/comparator.test.js: Comparator solver parity, bisection threshold, FWHM math, CSV safety, and v14 parity tests (67 tests)
- tests/cases.test.js: Case lab solver parity, grading, progress, CSV safety, and v14 parity tests (78 tests)
- tests/docs.test.js: Demo video URL parity and Case 4 narrative regression tests (9 tests)

## AI-Assisted Development Disclosure

As required by the NeuroQuest hackathon rules, we disclose that this project was developed with AI coding tools. AI coding tools wrote most of the code and tests under Aariv's direction. They also helped debug the simulations and draft the documentation. Automated unit tests verify the numerical equations and simulation behavior against expected values. The human developer selected the project scope, chose which scientific models to implement, and made final decisions about features and presentation.

## Scientific References

1. Hodgkin, A. L., & Huxley, A. F. (1952). A quantitative description of membrane current and its application to conduction and excitation in nerve. Journal of Physiology, 117(4), 500-544.

2. Bi, G. Q., & Poo, M. M. (1998). Synaptic modifications in cultured hippocampal neurons: dependence on spike timing, synaptic strength, and postsynaptic cell type. Journal of Neuroscience, 18(24), 10464-10472.

3. Waxman, S. G. (1980). Conduction in myelinated, unmyelinated, and demyelinated fibers. Archives of Neurology, 37(12), 745-748.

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
