#!/usr/bin/env node
/**
 * SynapseTrace Check Script
 * Verifies: (1) JS syntax of all source files, (2) zero external runtime URLs,
 * (3) .nojekyll exists and is 0 bytes, (4) no /Users/ paths in docs.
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
console.log('\n[1/4] JavaScript syntax check');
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
console.log('\n[2/4] External runtime URL check');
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
console.log('\n[3/4] .nojekyll check');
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

// ---------- Check 4: No /Users/ paths in docs ----------
console.log('\n[4/4] Absolute path check in docs');
const docFiles = [
  join(ROOT, 'README.md'),
  join(ROOT, 'DEVPOST_SUBMISSION_PACK.md'),
].filter((f) => existsSync(f));

for (const file of docFiles) {
  const rel = relative(ROOT, file);
  const content = readFileSync(file, 'utf-8');
  if (content.includes('/Users/')) {
    error(`${rel}: contains absolute /Users/ path`);
  } else {
    ok(`${rel}: no absolute paths`);
  }

  // Check for em/en dashes in docs (requirement)
  const emDash = content.includes('\u2014');
  const enDash = content.includes('\u2013');
  if (emDash) error(`${rel}: contains em dash (U+2014)`);
  if (enDash) error(`${rel}: contains en dash (U+2013)`);
  if (!emDash && !enDash) ok(`${rel}: no em/en dashes`);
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
