/**
 * SynapseTrace - Accessibility Regression Tests (v5 fix round)
 * Verifies: footer educational disclaimer, --border-strong WCAG 1.4.11 contrast >= 3.0:1
 * in both themes, range input touch targets >= 44px, header-right flex-wrap for 320px,
 * button label spans for mobile icon-only collapse, and .hh-tea-note CSS token validity
 * with WCAG AA text contrast in both themes.
 */

import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NO_DASHES = /[\u2014\u2013]/;

// WCAG relative luminance and contrast ratio
function luminance(hex) {
  const c = hex.replace('#', '');
  const r = parseInt(c.substr(0, 2), 16) / 255;
  const g = parseInt(c.substr(2, 2), 16) / 255;
  const b = parseInt(c.substr(4, 2), 16) / 255;
  const f = (v) => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function contrast(h1, h2) {
  const l1 = luminance(h1);
  const l2 = luminance(h2);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function extractVar(css, varName, selector) {
  const block = css.match(new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]+)\\}'));
  if (!block) return null;
  const m = block[1].match(new RegExp(varName + ':\\s*([^;]+);'));
  return m ? m[1].trim() : null;
}

test('A11Y: footer contains educational/non-clinical disclaimer', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('Educational simulation only. Not for clinical or diagnostic use.'),
    'footer must contain the educational use disclaimer');
  // Must be inside the footer element
  const footerMatch = html.match(/<footer class="footer">[\s\S]*?<\/footer>/);
  assert.ok(footerMatch, 'footer element must exist');
  assert.ok(footerMatch[0].includes('Educational simulation only'),
    'disclaimer must be inside the footer element');
  assert.ok(!NO_DASHES.test(html), 'index.html must not contain em/en dashes');
});

test('A11Y: --border-strong meets WCAG 1.4.11 >= 3.0:1 in light theme', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  const borderStrong = extractVar(css, '--border-strong', ':root');
  const bgElevated = extractVar(css, '--bg-elevated', ':root');
  const bg = extractVar(css, '--bg', ':root');
  const bgSubtle = extractVar(css, '--bg-subtle', ':root');
  assert.ok(borderStrong, '--border-strong must be defined in :root');
  assert.ok(bgElevated && bg && bgSubtle, 'background vars must be defined in :root');

  const cElevated = contrast(borderStrong, bgElevated);
  const cBg = contrast(borderStrong, bg);
  const cSubtle = contrast(borderStrong, bgSubtle);
  assert.ok(cElevated >= 3.0, `light --border-strong vs --bg-elevated: ${cElevated.toFixed(2)}:1 (need >= 3.0:1)`);
  assert.ok(cBg >= 3.0, `light --border-strong vs --bg: ${cBg.toFixed(2)}:1 (need >= 3.0:1)`);
  assert.ok(cSubtle >= 3.0, `light --border-strong vs --bg-subtle: ${cSubtle.toFixed(2)}:1 (need >= 3.0:1)`);
});

test('A11Y: --border-strong meets WCAG 1.4.11 >= 3.0:1 in dark theme', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  const borderStrong = extractVar(css, '--border-strong', '[data-theme="dark"]');
  const bgElevated = extractVar(css, '--bg-elevated', '[data-theme="dark"]');
  const bg = extractVar(css, '--bg', '[data-theme="dark"]');
  const bgSubtle = extractVar(css, '--bg-subtle', '[data-theme="dark"]');
  assert.ok(borderStrong, '--border-strong must be defined in [data-theme="dark"]');
  assert.ok(bgElevated && bg && bgSubtle, 'background vars must be defined in [data-theme="dark"]');

  const cElevated = contrast(borderStrong, bgElevated);
  const cBg = contrast(borderStrong, bg);
  const cSubtle = contrast(borderStrong, bgSubtle);
  assert.ok(cElevated >= 3.0, `dark --border-strong vs --bg-elevated: ${cElevated.toFixed(2)}:1 (need >= 3.0:1)`);
  assert.ok(cBg >= 3.0, `dark --border-strong vs --bg: ${cBg.toFixed(2)}:1 (need >= 3.0:1)`);
  assert.ok(cSubtle >= 3.0, `dark --border-strong vs --bg-subtle: ${cSubtle.toFixed(2)}:1 (need >= 3.0:1)`);
});

test('A11Y: range inputs have >= 44px touch target height with 6px visual track', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');

  // The input itself must be >= 44px tall (the hit area)
  const rangeBlock = css.match(/input\[type="range"\]\s*\{([^}]+)\}/);
  assert.ok(rangeBlock, 'input[type="range"] block must exist');
  const heightMatch = rangeBlock[1].match(/height:\s*(\d+)px/);
  assert.ok(heightMatch, 'input[type="range"] must have an explicit height');
  const inputHeight = parseInt(heightMatch[1], 10);
  assert.ok(inputHeight >= 44, `input[type="range"] height must be >= 44px, got ${inputHeight}px`);

  // Background must be transparent so the visual track comes from pseudo-elements
  assert.ok(rangeBlock[1].includes('background: transparent'),
    'input[type="range"] must use background: transparent for pseudo-element track');

  // WebKit track must be ~6px
  const webkitTrack = css.match(/::-webkit-slider-runnable-track\s*\{([^}]+)\}/);
  assert.ok(webkitTrack, '::-webkit-slider-runnable-track must exist');
  const trackHeight = webkitTrack[1].match(/height:\s*(\d+)px/);
  assert.ok(trackHeight, 'webkit track must have explicit height');
  assert.ok(parseInt(trackHeight[1], 10) <= 8, `webkit track should be slim (<=8px), got ${trackHeight[1]}px`);

  // Firefox track must be ~6px
  const mozTrack = css.match(/::-moz-range-track\s*\{([^}]+)\}/);
  assert.ok(mozTrack, '::-moz-range-track must exist');
  const mozTrackHeight = mozTrack[1].match(/height:\s*(\d+)px/);
  assert.ok(mozTrackHeight, 'moz track must have explicit height');
  assert.ok(parseInt(mozTrackHeight[1], 10) <= 8, `moz track should be slim (<=8px), got ${mozTrackHeight[1]}px`);

  // Thumbs must be >= 24px
  const webkitThumb = css.match(/::-webkit-slider-thumb\s*\{([^}]+)\}/);
  assert.ok(webkitThumb, '::-webkit-slider-thumb must exist');
  const thumbW = webkitThumb[1].match(/width:\s*(\d+)px/);
  const thumbH = webkitThumb[1].match(/height:\s*(\d+)px/);
  assert.ok(thumbW && thumbH, 'webkit thumb must have explicit width and height');
  assert.ok(parseInt(thumbW[1], 10) >= 24, `webkit thumb width must be >= 24px, got ${thumbW[1]}px`);
  assert.ok(parseInt(thumbH[1], 10) >= 24, `webkit thumb height must be >= 24px, got ${thumbH[1]}px`);

  const mozThumb = css.match(/::-moz-range-thumb\s*\{([^}]+)\}/);
  assert.ok(mozThumb, '::-moz-range-thumb must exist');
  const mozThumbW = mozThumb[1].match(/width:\s*(\d+)px/);
  const mozThumbH = mozThumb[1].match(/height:\s*(\d+)px/);
  assert.ok(mozThumbW && mozThumbH, 'moz thumb must have explicit width and height');
  assert.ok(parseInt(mozThumbW[1], 10) >= 24, `moz thumb width must be >= 24px, got ${mozThumbW[1]}px`);
  assert.ok(parseInt(mozThumbH[1], 10) >= 24, `moz thumb height must be >= 24px, got ${mozThumbH[1]}px`);
});

test('A11Y: .header-right has flex-wrap for 320px narrow viewports', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  const headerRight = css.match(/\.header-right\s*\{([^}]+)\}/);
  assert.ok(headerRight, '.header-right block must exist');
  assert.ok(headerRight[1].includes('flex-wrap: wrap'),
    '.header-right must have flex-wrap: wrap for narrow viewports');
});

test('A11Y: header buttons wrap labels in <span> for mobile icon-only collapse', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');

  // Share button label span
  const shareMatch = html.match(/<button id="share-btn"[\s\S]*?<\/button>/);
  assert.ok(shareMatch, 'share button must exist');
  assert.ok(shareMatch[0].includes('<span'), 'share button label must be wrapped in <span>');

  // Print button label span
  const printMatch = html.match(/<button id="print-btn"[\s\S]*?<\/button>/);
  assert.ok(printMatch, 'print button must exist');
  assert.ok(printMatch[0].includes('<span'), 'print button label must be wrapped in <span>');

  // Demo button label span
  const demoMatch = html.match(/<button id="demo-btn"[\s\S]*?<\/button>/);
  assert.ok(demoMatch, 'demo button must exist');
  assert.ok(demoMatch[0].includes('<span'), 'demo button label must be wrapped in <span>');

  // CSS rule to hide spans at narrow widths
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  assert.ok(css.includes('.header-right .btn span { display: none; }'),
    'CSS must hide .header-right .btn span at narrow widths');
});

test('A11Y: no em/en dashes in styles.css', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  assert.ok(!NO_DASHES.test(css), 'styles.css must not contain em/en dashes');
});

test('A11Y: .hh-tea-note uses only defined CSS tokens and passes WCAG AA contrast in both themes', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');

  // Extract the .hh-tea-note rule block
  const teaNoteBlock = css.match(/\.hh-tea-note\s*\{([^}]+)\}/);
  assert.ok(teaNoteBlock, '.hh-tea-note rule must exist in styles.css');
  const block = teaNoteBlock[1];

  // Collect all var(--*) references in the block
  const varRefs = [...block.matchAll(/var\((--[a-z-]+)/g)].map((m) => m[1]);
  assert.ok(varRefs.length > 0, '.hh-tea-note must reference at least one CSS variable');

  // Every referenced variable must be defined in :root and [data-theme="dark"]
  const rootBlock = css.match(/:root\s*\{([^}]+)\}/);
  const darkBlock = css.match(/\[data-theme="dark"\]\s*\{([^}]+)\}/);
  assert.ok(rootBlock, ':root block must exist');
  assert.ok(darkBlock, '[data-theme="dark"] block must exist');

  for (const varName of varRefs) {
    const inRoot = rootBlock[1].includes(varName + ':');
    const inDark = darkBlock[1].includes(varName + ':');
    assert.ok(inRoot, `.hh-tea-note references ${varName} which is not defined in :root`);
    assert.ok(inDark, `.hh-tea-note references ${varName} which is not defined in [data-theme="dark"]`);
  }

  // Specific regression: --bg-tertiary and --bg-secondary must NOT appear (they are undefined)
  assert.ok(!block.includes('--bg-tertiary'), '.hh-tea-note must not reference undefined --bg-tertiary');
  assert.ok(!block.includes('--bg-secondary'), '.hh-tea-note must not reference undefined --bg-secondary');

  // The background must be var(--bg-subtle)
  assert.ok(block.includes('background: var(--bg-subtle)'),
    '.hh-tea-note background must be var(--bg-subtle)');

  // WCAG AA contrast: --text-secondary on --bg-subtle >= 4.5:1 in both themes
  const lightText = extractVar(css, '--text-secondary', ':root');
  const lightBg = extractVar(css, '--bg-subtle', ':root');
  const darkText = extractVar(css, '--text-secondary', '[data-theme="dark"]');
  const darkBg = extractVar(css, '--bg-subtle', '[data-theme="dark"]');
  assert.ok(lightText && lightBg, 'light theme --text-secondary and --bg-subtle must be defined');
  assert.ok(darkText && darkBg, 'dark theme --text-secondary and --bg-subtle must be defined');

  const cLight = contrast(lightText, lightBg);
  const cDark = contrast(darkText, darkBg);
  assert.ok(cLight >= 4.5, `light .hh-tea-note contrast: ${cLight.toFixed(2)}:1 (need >= 4.5:1 WCAG AA)`);
  assert.ok(cDark >= 4.5, `dark .hh-tea-note contrast: ${cDark.toFixed(2)}:1 (need >= 4.5:1 WCAG AA)`);
});
