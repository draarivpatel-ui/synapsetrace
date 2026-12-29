#!/usr/bin/env node
/**
 * SynapseTrace Check Script
 * Verifies: (1) JS syntax of all source files, (2) zero external runtime URLs,
 * (3) .nojekyll exists and is 0 bytes, (4) no home directory paths in docs,
 * (5) zero em/en dashes across all source and doc files,
 * (6) zero unseeded Math.random() calls,
 * (7) service worker v14 prefix-scope contract.
 * Exit code 0 = all checks pass, 1 = failure.
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, extname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

let errors = 0;
let warnings = 0;

function error(msg) { console.error('  FAIL: ' + msg); errors++; }
function warn(msg) { console.warn('  WARN: ' + msg); warnings++; }
function ok(msg) { console.log('  ok: ' + msg); }

function walkDir(dir, exts = null) {
  const results = [];
  if (!existsSync(dir)) return results;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (entry === 'node_modules' || entry === '.git') continue;
      results.push(...walkDir(full, exts));
    } else if (exts === null || exts.includes(extname(entry))) {
      results.push(full);
    }
  }
  return results;
}

// ---------- Check 1: JS syntax ----------
console.log('\n[1/7] JavaScript syntax check');
const jsFiles = [
  ...walkDir(join(ROOT, 'src'), ['.js']),
  ...walkDir(join(ROOT, 'scripts'), ['.js']),
  ...walkDir(join(ROOT, 'tests'), ['.js']),
  join(ROOT, 'app.js'),
  join(ROOT, 'sw.js'),
].filter((f) => existsSync(f));

for (const file of jsFiles) {
  const rel = relative(ROOT, file);
  try {
    execSync(`node --check "${file}"`, { stdio: 'pipe' });
    ok(rel);
  } catch (e) {
    const stderr = e.stderr ? e.stderr.toString() : e.message;
    error(`${rel}: syntax error: ${stderr.split('\n')[0]}`);
  }
}

// ---------- Check 2: Zero external runtime URLs ----------
console.log('\n[2/7] External runtime URL check');
const runtimeFiles = [
  ...walkDir(join(ROOT, 'src'), ['.js']),
  join(ROOT, 'app.js'),
  join(ROOT, 'index.html'),
  join(ROOT, 'styles.css'),
  join(ROOT, 'sw.js'),
  join(ROOT, 'manifest.json'),
].filter((f) => existsSync(f));

// Patterns that indicate external runtime dependencies
const EXTERNAL_PATTERNS = [
  { pattern: /https?:\/\/(?!localhost|127\.0\.0\.1|www\.w3\.org)/gi, name: 'http(s) URL' },
  { pattern: /\/\/cdn\./gi, name: 'CDN reference' },
  { pattern: /fonts\.googleapis/gi, name: 'Google Fonts' },
  { pattern: /fonts\.gstatic/gi, name: 'Google Fonts static' },
  { pattern: /cdnjs\./gi, name: 'cdnjs' },
  { pattern: /unpkg\./gi, name: 'unpkg' },
  { pattern: /jsdelivr\./gi, name: 'jsdelivr' },
  { pattern: /@import\s+url\(['"]?https?:/gi, name: 'CSS @import external' },
  { pattern: /<script[^>]+src=['"]https?:/gi, name: 'external script tag' },
  { pattern: /<link[^>]+href=['"]https?:/gi, name: 'external link tag' },
];

// Allowed: SVG namespace, comments referencing literature, schema URLs
const ALLOWED_PATTERNS = [
  /w3\.org\/2000\/svg/,
  /w3\.org\/1999\/xlink/,
  /w3\.org\/1998\/Math\/MathML/,
  /doi\.org/,           // DOI references in comments
  /pubmed/,             // PubMed references in comments
  /nature\.com/,        // Nature references in comments
  /science\.org/,       // Science references in comments
  /example\.com/,       // Example URLs in comments
  /github\.com\/draarivpatel-ui/,  // Our own repo URL in docs
  /aariv\.xyz/,         // Our own live URL in docs
  /devpost\.com/,       // Devpost URL in docs
  /neuro-quest/,        // Hackathon URL in docs
];

for (const file of runtimeFiles) {
  const rel = relative(ROOT, file);
  const content = readFileSync(file, 'utf-8');
  const lines = content.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Skip comment-only lines for URL check (documentation references are fine)
    const trimmed = line.trim();
    const isComment = trimmed.startsWith('//') || trimmed.startsWith('*') ||
                      trimmed.startsWith('/*') || trimmed.startsWith('<!--') ||
                      trimmed.startsWith('#');

    for (const { pattern, name } of EXTERNAL_PATTERNS) {
      const matches = line.match(pattern);
      if (matches) {
        for (const match of matches) {
          const isAllowed = ALLOWED_PATTERNS.some((ap) => ap.test(match));
          if (!isAllowed && !isComment) {
            error(`${rel}:${i + 1}: external ${name} detected: ${match}`);
          }
        }
      }
    }
  }
}

if (errors === 0) ok('No external runtime URLs found');

// ---------- Check 3: .nojekyll ----------
console.log('\n[3/7] .nojekyll check');
const nojekyllPath = join(ROOT, '.nojekyll');
if (!existsSync(nojekyllPath)) {
  error('.nojekyll file is missing');
} else {
  const stat = statSync(nojekyllPath);
  if (stat.size !== 0) {
    error(`.nojekyll must be 0 bytes, found ${stat.size} bytes`);
  } else {
    ok('.nojekyll exists and is 0 bytes');
  }
}

// ---------- Check 4: No home directory paths in docs ----------
console.log('\n[4/7] Absolute path check in docs');
const docFiles = [
  join(ROOT, 'README.md'),
  join(ROOT, 'DEVPOST_SUBMISSION_PACK.md'),
].filter((f) => existsSync(f));

for (const file of docFiles) {
  const rel = relative(ROOT, file);
  const content = readFileSync(file, 'utf-8');
  if (/\/Users\//.test(content)) {
    error(`${rel}: contains absolute home directory path`);
  } else {
    ok(`${rel}: no absolute paths`);
  }
}

// ---------- Check 5: Zero em/en dashes across ALL source and doc files ----------
console.log('\n[5/7] Em/en dash check (all files)');
const allTextFiles = [
  ...walkDir(join(ROOT, 'src'), ['.js']),
  ...walkDir(join(ROOT, 'scripts'), ['.js']),
  ...walkDir(join(ROOT, 'tests'), ['.js']),
  join(ROOT, 'app.js'),
  join(ROOT, 'sw.js'),
  join(ROOT, 'index.html'),
  join(ROOT, 'styles.css'),
  join(ROOT, 'manifest.json'),
  join(ROOT, 'README.md'),
  join(ROOT, 'DEVPOST_SUBMISSION_PACK.md'),
].filter((f) => existsSync(f));

let dashFree = true;
for (const file of allTextFiles) {
  const rel = relative(ROOT, file);
  const content = readFileSync(file, 'utf-8');
  const hasEm = content.includes('\u2014');
  const hasEn = content.includes('\u2013');
  if (hasEm || hasEn) {
    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes('\u2014') || lines[i].includes('\u2013')) {
        error(`${rel}:${i + 1}: contains em/en dash`);
        dashFree = false;
      }
    }
  }
}
if (dashFree) ok(`No em/en dashes in ${allTextFiles.length} files`);

// ---------- Check 6: Zero unseeded Math.random() ----------
console.log('\n[6/7] Unseeded Math.random() check');
const randomFiles = [
  ...walkDir(join(ROOT, 'src'), ['.js']),
  join(ROOT, 'app.js'),
  join(ROOT, 'sw.js'),
].filter((f) => existsSync(f));

let randomFree = true;
for (const file of randomFiles) {
  const rel = relative(ROOT, file);
  const content = readFileSync(file, 'utf-8');
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Allow Math.random in comments
    const trimmed = line.trim();
    const isComment = trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*');
    if (!isComment && line.includes('Math.random(')) {
      // Check if it's the seeded LCG in stdp.js (which uses a custom rand(), not Math.random)
      error(`${rel}:${i + 1}: unseeded Math.random() detected`);
      randomFree = false;
    }
  }
}
if (randomFree) ok('No unseeded Math.random() in runtime code');

// ---------- Check 7: Service worker v14 contract ----------
console.log('\n[7/7] Service worker v14 contract check');
const swPath = join(ROOT, 'sw.js');
if (!existsSync(swPath)) {
  error('sw.js is missing');
} else {
  const swSrc = readFileSync(swPath, 'utf-8');

  if (swSrc.includes("const CACHE_NAME = 'synapsetrace-v14'")) {
    ok('CACHE_NAME is synapsetrace-v14');
  } else {
    error('CACHE_NAME must be synapsetrace-v14');
  }

  if (swSrc.includes("k.startsWith('synapsetrace-') && k !== CACHE_NAME")) {
    ok('activate cleanup is prefix-scoped to synapsetrace-*');
  } else {
    error('activate cleanup must be scoped to synapsetrace-* prefix');
  }

  if (swSrc.includes('ignoreSearch')) {
    ok('fetch handler uses ignoreSearch');
  } else {
    error('fetch handler must use ignoreSearch: true');
  }

  if (swSrc.includes('event.waitUntil(')) {
    ok('install/activate use event.waitUntil()');
  } else {
    error('install/activate must use event.waitUntil()');
  }

  if (!swSrc.includes('caches.match(')) {
    ok('fetch handler does not use global caches.match()');
  } else {
    error('fetch handler must not use global caches.match()');
  }

  // Verify all precached paths exist
  const assetsMatch = swSrc.match(/const ASSETS = \[([\s\S]*?)\];/);
  if (assetsMatch) {
    const paths = [...assetsMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    let allExist = true;
    for (const p of paths) {
      if (!existsSync(join(ROOT, p))) {
        error(`precached path missing on disk: ${p}`);
        allExist = false;
      }
    }
    if (allExist) ok(`All ${paths.length} precached paths exist on disk`);
  } else {
    error('ASSETS array not found in sw.js');
  }
}

// ---------- Summary ----------
console.log('\n' + '='.repeat(50));
if (errors === 0 && warnings === 0) {
  console.log('ALL CHECKS PASSED');
  process.exit(0);
} else if (errors === 0) {
  console.log(`PASSED with ${warnings} warning(s)`);
  process.exit(0);
} else {
  console.log(`FAILED: ${errors} error(s), ${warnings} warning(s)`);
  process.exit(1);
}
