#!/usr/bin/env node
/**
 * Recompute the SHA-256 hashes recorded in matrix.json and check that every
 * evidence file still matches. Read-only; safe to run at any time.
 *
 * Usage: node verify.mjs [--matrix matrix.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evidenceDigest, sha256 } from './run.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
let matrixPath = path.join(SCRIPT_DIR, 'matrix.json');
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--matrix' && args[i + 1]) {
    matrixPath = path.resolve(args[i + 1]);
    i++;
  } else if (args[i] === '--help' || args[i] === '-h') {
    process.stdout.write('Usage: node verify.mjs [--matrix matrix.json]\n');
    process.exit(0);
  } else {
    process.stderr.write(`verify.mjs: unknown argument ${args[i]}\n`);
    process.exit(2);
  }
}

const matrixDir = path.dirname(matrixPath);
let matrix;
try {
  matrix = JSON.parse(fs.readFileSync(matrixPath, 'utf8'));
} catch (error) {
  process.stderr.write(`verify.mjs: cannot read ${matrixPath}: ${error.message}\n`);
  process.exit(2);
}

const problems = [];
const checked = { files: 0, rows: 0, hashes: 0 };

function shaFile(relOrAbs) {
  const candidates = [path.resolve(matrixDir, relOrAbs), path.resolve(SCRIPT_DIR, relOrAbs), path.resolve(relOrAbs)];
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) return { missing: true, path: candidates[0] };
  return { path: found, sha256: sha256(fs.readFileSync(found)) };
}

if (!Array.isArray(matrix.rows)) problems.push('matrix.rows is missing');

for (const row of matrix.rows || []) {
  checked.rows++;
  for (const [key, entry] of Object.entries(row.evidence || {})) {
    if (!entry || typeof entry !== 'object' || !entry.file || !entry.sha256) {
      problems.push(`${row.id}: evidence.${key} has no file/sha256`);
      continue;
    }
    const actual = shaFile(entry.file);
    checked.files++;
    checked.hashes++;
    if (actual.missing) {
      problems.push(`${row.id}: evidence.${key} file missing: ${entry.file}`);
    } else if (actual.sha256 !== entry.sha256) {
      problems.push(`${row.id}: evidence.${key} hash mismatch: stored ${entry.sha256}, actual ${actual.sha256}`);
    }
  }
  const digest = evidenceDigest(row.evidence || {});
  checked.hashes++;
  if (digest !== row.evidenceDigest) {
    problems.push(`${row.id}: evidenceDigest mismatch: stored ${row.evidenceDigest}, recomputed ${digest}`);
  }
}

const bootstrap = matrix.runtime?.bootstrap;
if (bootstrap?.logFile && bootstrap?.logSha256) {
  const actual = shaFile(bootstrap.logFile);
  checked.files++;
  checked.hashes++;
  if (actual.missing) problems.push(`runtime bootstrap log missing: ${bootstrap.logFile}`);
  else if (actual.sha256 !== bootstrap.logSha256) problems.push(`runtime bootstrap log hash mismatch`);
}

const rows = matrix.rows || [];
const derivedSummary = {
  total: rows.length,
  core: rows.filter((row) => row.role === 'core').length,
  control: rows.filter((row) => row.role === 'control').length,
  installOk: rows.filter((row) => row.install?.status === 'ok').length,
  dumpOk: rows.filter((row) => row.dump?.status === 'ok').length,
  bootOk: rows.filter((row) => row.boot?.status === 'ok').length,
  passed: rows.filter((row) => row.status === 'pass').length,
  failed: rows.filter((row) => row.status === 'fail').length,
};
for (const [key, expected] of Object.entries(derivedSummary)) {
  if (matrix.summary?.[key] !== expected) {
    problems.push(`summary.${key} mismatch: stored ${matrix.summary?.[key]}, derived ${expected}`);
  }
}
if (derivedSummary.core < 10) problems.push(`expected >=10 core rows, found ${derivedSummary.core}`);

if (problems.length) {
  process.stderr.write(`verify.mjs: ${problems.length} problem(s)\n`);
  for (const problem of problems) process.stderr.write(`  - ${problem}\n`);
  process.exit(1);
}
process.stdout.write(
  `verify.mjs: OK — ${checked.rows} rows, ${checked.files} evidence files / ${checked.hashes} hashes verified; `
  + `${derivedSummary.core} core rows (${derivedSummary.core - rows.filter((r) => r.role === 'core' && r.status !== 'pass').length} pass), `
  + `${derivedSummary.control} controls; matrix ${matrix.schema}\n`,
);
