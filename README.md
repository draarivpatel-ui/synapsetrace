# SynapseTrace

Interactive Patch-Clamp, Myelinated Axon Conduction & STDP Plasticity Lab

A zero-backend, offline-first static web application for exploring computational neuroscience. Built for the NeuroQuest hackathon.

Live at: https://aariv.xyz/synapsetrace/
Demo video: https://youtu.be/uLJg9qJGSuw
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
- Dynamic educational note when TEA block exceeds 80%: explains that full K+ block in the simplified 3-current HH model leaves only the weak leak current to repolarize, which can produce non-physiological voltage plateaus above ENa (50 mV)

### 1b. F-I Curve & Double-Pulse Refractory Explorer (v11)

Open **Patch Clamp** and scroll to the explorer. Press **Just below jump**, then **Just above jump**. The normal membrane goes from a few spikes and silence to steady firing within 0.1 µA/cm². Then drag the pulse interval, or press **Sweep Refractory Curve**.

| Membrane | First single spike (µA/cm²) | Rheobase, repetitive firing (µA/cm²) | Jump at rheobase | Peak rate, 0 to 30 µA/cm² |
| --- | ---: | ---: | ---: | ---: |
| Normal squid axon, 6.3 °C | 2.24 | 6.26 | 0 to 50 Hz | 99 Hz |
| Hyperkalemia, EK -70 mV | 1.04 | 1.79 | 0 to 41 Hz | 103 Hz |
| Partial TTX, 20% Na+ block | 3.14 | 13.88 | 0 to 61 Hz | 93 Hz |

| Second pulse, onset to onset | Interval |
| --- | ---: |
| Absolute refractory period ends | 5.8 ms |
| An identical 2× pulse fires again | 12.3 ms |
| Relative refractory period ends | 16.2 ms |

- Each F-I point is a 1000 ms current step from that membrane's own resting voltage. Rate is averaged over the second half, and a train that dies out counts as 0 Hz. Rheobase is refined by bisection to 0.001 µA/cm². This is the threshold for repetitive firing. A single spike needs less current, so the lab reports both.
- The chart draws the Type II onset as a jump. It never joins the silent and firing branches with a ramp.
- The high K+ and TTX doses are milder than in the comparator and Case Lab. At EK -60 mV rest is unstable, and at 50% TTX the model never fires repetitively in this range.
- Both pulses last 0.5 ms and the first is 2× the resting threshold of 13.3 µA/cm². A second spike counts only if voltage climbs above 0 mV and above its value when the pulse ends. This rejects voltage pushed up by the electrode.
- In the absolute period no tested strength fires a second spike. The lab tries up to 50× and the tests go to 400×. In the relative period the required strength falls from 23× to 1× while spike height recovers from 62% to 100% of the first.
- Low sodium availability (h) and leftover potassium activation (n) both contribute. The lab shows each gate at the second pulse. These are cold squid axon times, and warm mammalian axons recover much faster.
- Sweeps run in short slices when the lab first scrolls into view. Sliders, buttons and results work by keyboard. Educational model only, with no dosing or clinical meaning.

### 2. Myelinated Axon / Saltatory Conduction Simulator

Multi-compartment axon model with Nodes of Ranvier and internodal myelin:

- IMEX integration scheme: RK4 for ionic currents, implicit (backward Euler) tridiagonal solve for axial cable coupling
- Mammalian Node of Ranvier channel densities (`gNaNode = 1500 mS/cm^2`, `gKNode = 80 mS/cm^2`, `gLeakNode = 2.0 mS/cm^2`) with exact nodal leak reversal `ELNode` computed at initialization so `I_Na(-65) + I_K(-65) + I_L(-65) = 0` (zero resting drift across 50 ms)
- True regenerative saltatory conduction across up to 21 nodes (`21/21` nodes activated, with downstream AP peaks ranging from about `+21` to `+35 mV`)
- Internodes are passive RC compartments; demyelination increases internodal capacitance (`Cm`) and leak conductance (`gLeak`)
- Myelin integrity slider (100% healthy to 0% fully demyelinated)
- Focal demyelination: selectable lesion start node and extent (multiple sclerosis model), with lesion bounds clamped dynamically to axon length
- Sub-timestep linearly interpolated conduction velocity (m/s) and conduction block detection
- Charge-based safety factor at each downstream node `i > 0`:
  `SF_i = (Q_cap,i + Q_ion,supra,i) / Q_thr,i`, where `Q_thr,i = C_i * (V_AP - V_rest)` is the capacitive charge required to reach `V_AP = 0 mV`, `Q_cap,i = C_i * max(0, V_peak,i - V_rest)` is peak capacitive charge, and `Q_ion,supra,i` is the trapezoidal integral of net inward ionic current `max(0, -I_Na - I_K - I_L)` while `V_i(t) > V_AP`. Whole-axon SF is `min_{i > 0} SF_i`, satisfying `SF_i >= 1.0` if and only if node `i` fires (`SF < 1.0` on conduction block and passive zero-channel controls).
- Node-by-node voltage traces, space-time heatmap visualization, and live demyelination sweep (CV and Safety Factor vs myelin integrity)

### 2b. Live Saltatory Wave & Therapeutic Rescue Lab

Open **Myelinated Axon**, choose **Load Case 4**, then **Play**. Select node 4 and use **Go to peak**. Try **4-AP**, then **Uhthoff**. Switching presets holds the time cursor fixed so you can compare the same sample. Use the arrow keys to step by 0.005 ms or Home and End to reach the ends of the 5 ms recording.

| Case 4 run | Minimum SF | Change in SF | Nodes exceeding 0 mV | Node 4 peak | Node 10 time above 0 mV |
| --- | ---: | ---: | --- | ---: | ---: |
| Baseline at 37 °C | 0.819 | 0 | 0, 5, 6, 7, 8, 9, 10 | -3.24 mV | 0.084 ms |
| 4-AP model | 0.860 | +0.041 | 0, 4, 5, 6, 7, 8, 9, 10 | +1.31 mV | 0.103 ms |
| Uhthoff model at 39 °C | 0.738 | -0.081 | 6, 7, 8, 9, 10 | -9.73 mV | 0.067 ms |

Node 4 recovers with 4-AP, while nodes 1 through 3 still miss threshold. Under heat, even the stimulated node misses 0 mV, yet distal nodes still fire. A crossing measures local voltage. It does not prove uninterrupted conduction.

- Each comparison runs the same coupled cable from the current workbench geometry. The 4-AP preset scales maximal nodal potassium conductance from 80 to 48 mS/cm². The solver rebalances the nodal leak reversal at rest. The heat preset multiplies all gate rates by an additional `3^(2/10)`, including sodium inactivation and potassium activation.
- Each circle reads a solver voltage. The gauges replay the selected node's RK4 gates using each recorded voltage after axial coupling. Signed current densities share a scale across the baseline and selected run. The spike duration uses interpolated crossings of 0 mV. Playback slows around the pulse and starts only on request.
- Axon controls reset the comparison. Workbench plots, shared links, print and exports keep their baseline meaning. This educational model does not map a conductance change to a drug dose or predict a person's response.

### 3. STDP Plasticity Simulator

Spike-Timing-Dependent Plasticity based on Bi & Poo (1998):

- Asymmetric exponential window with adjustable A+, A-, tau+, tau- parameters
- Default tau+ = 17 ms and tau- = 34 ms follow Bi & Poo (1998)
- Default A+ = 0.005 and A- = 0.00525 are educational model defaults chosen for clear LTP/LTD demonstration
- Pairing protocol simulator (fixed dt, variable number of pairings)
- LTP (dt > 0) vs LTD (dt < 0) direction flip demonstration
- STDP window curve and weight evolution plots
- Documented benchmark: `simulatePairingProtocol({pairingDt:10, numPairings:60, wInitial:0.5}).totalChange = +0.166592` (verified by deterministic unit test within 1e-5)

### 3b. Interactive STDP Timing-Window & Spike-Pairing Curve Explorer (v7)

A dedicated interactive explorer for the Bi & Poo (1998) asymmetric learning window across the full causal/anti-causal range:

- Dense sweep of pre-to-post spike timing offsets (dt from -50 ms anti-causal LTD to +50 ms causal LTP) computed live from the STDP engine at every 1 ms step
- Pure-DOM SVG learning-window curve with LTP positive quadrant, LTD negative quadrant, zero crossing at dt = 0, and an active dt marker
- Accessible role="slider" scrubber (ArrowLeft/ArrowRight/Home/End keyboard support, aria-live="polite" readout)
- 5 clickable quick-timing preset buttons (-20ms LTD, -10ms Strong LTD, 0ms Coincident, +10ms Strong LTP, +25ms Weak LTP), each >= 44x44px
- Pairing-count toggle (1 pair, 10 pairs, 30 pairs) showing exact single-pair dW and multi-pair final synaptic weight (w0 -> w_final, % change) with exact clamping to [wMin, wMax]
- OWASP-safe CSV export of the full window curve and pairing accumulation table (formula-injection neutralized, RFC 4180 quoting)
- Compact integration into the @media print lab summary sheet via beforeprint, preserving the non-clinical educational boundary on both screen and print
- WCAG AA contrast (>= 4.5:1 text, >= 3.0:1 lines) verified in both light and dark themes across 6 viewport/theme configurations

### 3c. Pharmacology & Channelopathy Patch-Clamp Comparator (v8)

A dedicated baseline-vs-perturbed comparator that runs the real Hodgkin-Huxley RK4 solver twice under an identical current-clamp protocol (10 uA/cm^2, 5 ms onset, 10 ms pulse, 50 ms window, dt = 0.01 ms):

- 5 clickable presets, each >= 44x44px: Normal Baseline, TTX Partial Na+ Block (ttxBlock = 0.5), TEA Partial K+ Block (teaBlock = 0.5), Hyperkalemia Elevated Extracellular K+ (EK = -60 mV), and Mild Hypothermia Q10 Slowing (6.3 degC to 1.3 degC)
- Pure-DOM SVG overlay of the baseline and perturbed voltage traces V(t), built with createElementNS + textContent only (zero innerHTML), with grid, zero-mV reference, and stimulus pulse window markers
- Exact metrics computed directly from the solver traces (zero fabricated numbers): peak amplitude (mV), action-potential width (FWHM ms, sub-dt linear interpolation referenced to the pre-peak foot), spike count, and stimulus threshold (uA/cm^2) located by deterministic 20-step bisection on the real solver (0 = spontaneous firing, null = no AP up to 100 uA/cm^2)
- Side-by-side metrics table (Metric / Baseline / Perturbed / Delta) with an aria-live="polite" plain-English outcome sentence
- "Resting Vm" disclosure: the pre-pulse baseline mean over the first 2 ms, capturing the early equilibrium shift when EK changes (e.g. hyperkalemia); may include transient drift from the non-equilibrated initial condition rather than a true steady-state equilibrium
- OWASP-safe CSV export (leading = + - @ tab CR LF neutralized, RFC 4180 quoting) reusing the stdp-window sanitizer
- Compact integration into the @media print lab summary sheet via beforeprint (hh tab), preserving the non-clinical educational boundary on screen and print; print sheet remains 1 page on US Letter and A4
- Honors prefers-reduced-motion: reduce; WCAG AA contrast via the existing design tokens in both themes
- Pre-existing solver math untouched: presets only pass parameter overrides simulate() already accepts; 0 diff in hh.js, axon.js, stdp.js, export.js, takeaway.js, and LICENSE

### 3d. Neurophysiology Diagnostic Case Lab (v9)

A dedicated interactive diagnostic mystery lab that turns the live biophysics engines into an active judge-and-student mastery experience. Five authentic electrophysiology / channelopathy / demyelination / plasticity cases are computed LIVE by the real existing solvers (zero hardcoded fake curves):

- 5 deterministic diagnostic cases, each with a clinical-style vignette, a live-computed mystery trace, a quantitative clues table, and 4 mechanistic multiple-choice buttons (each >= 44px, keyboard accessible)
- Case 1 (Pufferfish Exposure / TTX Na+ block): real RK4 membrane trace with blunted peak, elevated threshold, normal rest; computed live via src/hh.js simulate() with ttxBlock = 0.5
- Case 2 (Potassium Channel Blockade / TEA): broadened AP FWHM and repetitive firing; computed live via src/hh.js simulate() with teaBlock = 0.5
- Case 3 (Hyperkalemia): depolarized resting potential and reduced spike amplitude relative to the depolarized resting potential from elevated extracellular K+; computed live via src/hh.js simulate() with channelParams.EK = -60
- Case 4 (Focal Demyelination Conduction Block / MS model): real src/axon.js saltatory conduction failure at focal myelin loss (30% integrity, 3-internode lesion) with CV drop to zero and charge-based safety factor < 1
- Case 5 (Post-Before-Pre Spike Timing Inversion / STDP LTD): real src/stdp.js synaptic depression when dt < 0 vs potentiation when dt > 0, computed live via simulatePairingProtocol()
- Pure evaluation helper gradeCaseAttempt(caseId, choiceId) returning { correct, score, explanation, mechanismTag, remediationPreset } with instant biophysics-grounded feedback
- Progress/mastery tracking (in-memory + safe localStorage try/catch) with completion badges on case selector pills
- "Inspect Live in Workbench" 1-click button that jumps to Patch Clamp / Axon / STDP with those exact parameters loaded
- OWASP-safe CSV export of the completed diagnostic case scorecard (exportCasesCsv())
- Pure-DOM SVG mystery trace charts built with createElementNS + textContent only (zero innerHTML), with grid, zero reference, and axis labels
- Case selector pills with Solved/Open completion badges, scenario card, quantitative clues table (Clue / Value / vs Normal), aria-live="polite" feedback panel
- Honors prefers-reduced-motion: reduce; WCAG AA contrast via the existing design tokens in both themes; 0px horizontal overflow at 390px and 1280px
- Pre-existing solver math untouched: cases only pass parameter overrides the solvers already accept; 0 diff in hh.js, axon.js, myelination.js, stdp.js, export.js, takeaway.js, and LICENSE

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

### 5. Zero-Backend Shareable Experiment Links (v5, unchanged in v9)

Encode the active preset and biophysical stimulation parameters into the URL hash (`#sim=...`) with a Copy Share Link button. The link fully reproduces the experiment on any device with no server, database, or tracking. Strictly sanitized on decode: every value is clamped to its slider range, unknown keys and tabs are rejected, and 75+ hostile/malformed hash payloads (script injection, SQL injection, path traversal, null bytes, format strings, prototype pollution, overlong UTF-8, CRLF injection, XXE, and more) are fuzzed to confirm safe fallback to defaults without errors. The button shows a WCAG AA `.copied` confirmation state.

### 6. Ink-Friendly 1-Page Print Lab Summary Sheet (v5, extended in v7, v8, and v9)

A Print Lab Sheet button triggers a clean `@media print` layout that summarizes the active axonal/synaptic configuration, safety-factor and propagation metrics, STDP protocol result, comparator baseline-vs-perturbed metrics (hh tab), and an explicit educational/non-clinical boundary disclaimer. The print sheet is hidden on screen and renders as a single ink-friendly black-on-white page on US Letter and A4.

## Technology

- Zero external runtime dependencies (no CDNs, no Google Fonts, no external JS/CSS)
- Pure JavaScript ES modules
- HTML5 Canvas and SVG for plots
- Service worker for offline PWA support
- Responsive design (desktop and mobile)
- Light and dark themes
- CSV and JSON export for baseline workbench data

## Project Structure

```
synapsetrace/
  index.html          Main application page
  app.js              UI logic, plotting, Show me tour, share links, print sheet
  styles.css          Design system (light/dark themes, print layout)
  sw.js               Service worker for offline PWA (v14)
  manifest.json       PWA manifest
  .nojekyll           GitHub Pages configuration
  LICENSE             MIT License
  src/
    hh.js             Hodgkin-Huxley RK4 solver
    excitability.js   F-I sweep, rheobase and refractory analysis (v11)
    excitability-view.js  Interactive SVG F-I and double-pulse charts (v11)
    axon.js           Myelinated axon / saltatory conduction simulator
    rescue.js         Cable comparisons, spike durations and current probes
    rescue-view.js    Interactive SVG wave, time cursor and gauges
    stdp.js           STDP plasticity simulator
    export.js         CSV/JSON export utilities
    takeaway.js       Live takeaway sentence builder
    share.js          URL hash encode/decode for shareable experiment links
    printsheet.js     Print lab summary sheet builder
    myelination.js    Myelination trade-off lab pure analysis helpers
    myelination-svg.js  Safe-DOM SVG builder for the myelination lab
    stdp-window.js    STDP timing-window & spike-pairing explorer (v7)
    comparator.js     Pharmacology & channelopathy patch-clamp comparator (v8)
    cases.js          Neurophysiology diagnostic case lab (v9)
  tests/
    hh.test.js        HH solver unit tests
    excitability.test.js  Rheobase, Type II jump, refractory order and wiring tests
    axon.test.js      Axon simulator unit tests
    rescue.test.js    Case 4 interventions and probe current verification
    stdp.test.js      STDP simulator unit tests
    export.test.js    Export module unit tests
    integration.test.js  Cross-module integration and benchmark tests
    takeaway.test.js  Live takeaway banner and PWA cache tests
    share.test.js     URL hash round-trip and 75+ hostile fuzz tests
    printsheet.test.js  Print summary builder and disclaimer tests
    accessibility.test.js  WCAG contrast, touch target, and disclaimer regression tests
    myelination.test.js  Myelination lab sweep, SVG, and accessibility tests
    stdp-window.test.js  STDP window explorer, CSV safety, and v14 parity tests
    comparator.test.js  Comparator solver parity, threshold bisection, CSV safety, and v14 parity tests
    cases.test.js     Case lab solver parity, grading, progress, CSV safety, and v14 parity tests
    docs.test.js       Demo video URL parity and Case 4 narrative regression tests
  scripts/
    check.js          Syntax, external URL, dash, Math.random, SW v14 verification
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

- 651 deterministic unit and integration tests across all modules (0 failures)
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
- Live takeaway sentence computed from simulation state for all three tabs, Show me CTA rename, and service worker v14 cache contract (precache paths verified on disk, `ignoreSearch`, prefix-scoped cleanup)
- URL hash encode/decode round-trip for all three tabs with default and custom values
- 75+ hostile/malformed hash fuzz inputs (script/SQL/LDAP/XPath/command injection, path traversal, null bytes, format strings, prototype pollution, overlong UTF-8, CRLF injection, XXE, numeric edge cases, structural attacks) all falling back safely
- Print summary builder structure, configuration/metrics content, disclaimer presence, and no-dash verification for all three experiment types
- Accessibility regression: footer educational disclaimer, `--border-strong` >= 3.0:1 in both themes (WCAG 1.4.11), range input 44px touch targets with 6px visual track, `.header-right` flex-wrap, button label spans for mobile collapse
- STDP window explorer: exact match against src/stdp.js at every dt in [-50,+50], causal LTP (dt > 0 => dW > 0), anti-causal LTD (dt < 0 => dW < 0), exponential decay monotonicity (|dW@+5ms| > |dW@+20ms| > |dW@+45ms|), weight clamping on 30-pair accumulation, OWASP CSV formula-injection safety, safe-DOM SVG construction (zero innerHTML), role="slider" keyboard accessibility (ArrowLeft/ArrowRight/Home/End), preset buttons >= 44px, and zero diff in pre-existing core biophysics files & LICENSE
- Pharmacology & channelopathy comparator (v8, 67 tests): byte-exact trace parity with src/hh.js simulate() for baseline and all 5 perturbed presets, deterministic 20-step bisection stimulus threshold (fires at T, not at T - 0.001; 0 for spontaneous firing; null for full TTX block), exact FWHM interpolation math on synthetic traces, TTX peak/threshold direction, TEA and hypothermia AP broadening, hyperkalemia resting depolarization and hyperexcitability, OWASP CSV formula-injection neutralization, non-clinical disclaimer on screen/print/CSV, safe-DOM SVG (zero innerHTML), preset buttons >= 44px, prefers-reduced-motion honor, beforeprint print-sheet integration, synapsetrace-v14 SW parity, and zero diff in pre-existing core biophysics files & LICENSE
- Neurophysiology diagnostic case lab (v9, 78 tests): byte-exact trace parity with src/hh.js simulate(), src/axon.js simulateAxon(), and src/stdp.js simulatePairingProtocol() for all 5 cases, biophysics direction verification (TTX blunted peak + elevated threshold, TEA broadened FWHM, hyperkalemia depolarized rest, demyelination block with SF < 1, STDP LTD for dt < 0), grading right/wrong answers with mechanism tags and remediation presets, determinism across repeated calls, zero NaN/Infinity in all trace/clue/chart outputs, progress/mastery tracking with attempt accumulation and best-score retention, OWASP CSV formula-injection neutralization, non-clinical disclaimer on screen and CSV, safe-DOM SVG (zero innerHTML), case pills and choice buttons >= 44px, prefers-reduced-motion honor, workbench target slider parity with simOptions, synapsetrace-v14 SW parity, and zero diff in pre-existing core biophysics files & LICENSE
- F-I and refractory explorer (21 tests) covers rheobase, the Type II jump, TTX and high K+ shifts, time step and duration convergence, exact parity with simulateTwoPulses(), absolute before relative ordering, rejection of electrode-driven voltage, markup, contrast and offline assets.
- Rescue lab (10 tests) covers exact SF, firing sets, duration, Q10 control, current replay against solver charge, geometry changes and offline assets.
- Cross-module determinism verification
- P2-1 regression: zero non-clearing innerHTML assignments across app.js and all src/*.js (only innerHTML = '' clearing allowed)
- P1-2 benchmark: simulatePairingProtocol({pairingDt:10, numPairings:60, wInitial:0.5}).totalChange matches +0.166592 within 1e-5
- Documentation regression (tests/docs.test.js, 9 tests): demo video URL parity (live voiced film referenced in README and DEVPOST pack, superseded video id absent), Case 4 narrative honesty (no copy contradicted by the live activated-node pattern [0,5,6,7,8,9,10] with min SF 0.819), live takeaway block sentence reporting, and zero diff in core biophysics solver files & LICENSE

### F-I and refractory explorer browser verification (SW cache v14)

Headless Chromium passed 1280x800 and 390x844 in light and dark themes, with reduced motion on in the 390x844 dark run. Checks covered both automatic sweeps, both sweep buttons, all three membranes just below and just above their jumps, keyboard control of both sliders, clicking the F-I chart, ten pulse intervals at both strengths, the Case 4 rescue values (0.819 to 0.860 and 0.738), all four tabs and an offline reload. Each run had 0 px horizontal overflow, zero console or page errors, zero external requests, no clipped chart text and no explorer controls below 44 px in either dimension.

### Rescue lab browser verification (SW cache v13)

Headless Chromium passed all six combinations of 1280x800, 390x844 and 320x700 in light and dark themes. Checks covered Play and Pause, keyboard time steps and endpoints, both interventions, node 4 peak and current samples, switching tabs, 21 nodes, the Case 4 workbench jump and offline reload. Each run had 0 px horizontal overflow, zero console or page errors and no rescue controls below 44 px in either dimension.

### Browser Verification (v9.2 release, SW cache v11, 6-config matrix)

Real headless Chromium CDP verification across 6 matrix combinations (320x700, 390x844, 1280x800, each in light and dark themes), performed for the v9.2 release (SW cache v11) via `browser-lock.sh run synapsetrace-v91` with a throwaway profile (`--headless=new --mute-audio`):

| Config | Overflow | Console | Page | External | <44px | Tabs | Comparator | Case Lab | TEA Note | Print | SW v11 | Offline |
|--------|----------|---------|------|----------|-------|------|------------|----------|----------|-------|--------|---------|
| 320x700 light | 0px | 0 | 0 | 0 | 0 | OK | OK | OK | OK | OK | OK | OK |
| 320x700 dark | 0px | 0 | 0 | 0 | 0 | OK | OK | OK | OK | OK | OK | OK |
| 390x844 light | 0px | 0 | 0 | 0 | 0 | OK | OK | OK | OK | OK | OK | OK |
| 390x844 dark | 0px | 0 | 0 | 0 | 0 | OK | OK | OK | OK | OK | OK | OK |
| 1280x800 light | 0px | 0 | 0 | 0 | n/a | OK | OK | OK | OK | OK | OK | OK |
| 1280x800 dark | 0px | 0 | 0 | 0 | n/a | OK | OK | OK | OK | OK | OK | OK |

- 0 console errors, 0 page errors, 0 external requests in all 6 combinations
- 0px horizontal overflow at 320px, 390px, and 1280px (verified live via CDP, not CSS inspection)
- 0 interactive controls < 44x44px at 320px and 390px viewports (all buttons, tabs, range inputs, preset buttons, case pills, choice buttons)
- All 4 tabs (HH, Axon, STDP, Case Lab) clickable and rendering in all 6 configs
- Comparator SVG trace overlay renders and preset buttons are clickable in all 6 configs
- Diagnostic Case Lab SVG mystery trace renders in all 6 configs
- TEA > 80% educational note appears dynamically when TEA slider is set above 80%
- Dark-mode print media emulation shows the print sheet correctly
- Active `synapsetrace-v11` service worker with prefix-scoped cache cleanup and `ignoreSearch`; offline reload serves the full app in all 6 configs
- Footer displays "Educational simulation only. Not for clinical or diagnostic use."
- Print sheet hidden on screen, visible only in `@media print`

v9.2 note: this release fixes all 5 judge findings from the December 28 audit (P1-1 package.json PII, P2-1 innerHTML, P2-2 TEA educational note, P2-3 hyperkalemia baseline disclosure + STDP benchmark test, P5 SW v11 bump + real browser verification). 611 tests, 0 failures. 7/7 checks pass.

## Scientific References

1. Hodgkin, A. L., & Huxley, A. F. (1952). A quantitative description of membrane current and its application to conduction and excitation in nerve. Journal of Physiology, 117(4), 500-544.

2. Bi, G. Q., & Poo, M. M. (1998). Synaptic modifications in cultured hippocampal neurons: dependence on spike timing, synaptic strength, and postsynaptic cell type. Journal of Neuroscience, 18(24), 10464-10472.

3. Waxman, S. G. (1980). Conduction in myelinated, unmyelinated, and demyelinated fibers. Archives of Neurology, 37(12), 745-748.

4. [Dalfampridine prescribing information](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=ed826777-b8c4-4d35-aa64-a4c28452baa8), sections 1 and 12.1. Dalfampridine is approved to improve walking in adults with multiple sclerosis. The mechanism of its clinical benefit is incompletely understood.

5. [Uhthoff's phenomena in MS, clinical features and pathophysiology](https://pubmed.ncbi.nlm.nih.gov/23732530/). Heat can temporarily impair conduction in demyelinated axons.

## AI-Assisted Development Disclosure

This project was developed with AI coding tools as permitted by the NeuroQuest hackathon rules. AI coding tools wrote most of the code and tests under Aariv's direction. They also helped draft the documentation. Automated unit tests verify the numerical equations and simulation behavior. The human developer selected the project scope, chose the scientific models to implement, and made final decisions about features and presentation.

## License

MIT. See LICENSE file for details.
