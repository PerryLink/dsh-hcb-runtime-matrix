/**
 * Tests for the HCB 0.3.0-rc.2 runtime matrix runner.
 *
 * Run: node --test run.test.mjs
 * These tests only exercise pure functions + the --dry-run CLI. They never
 * install a plugin, boot dsh, call a model, or touch ~/.dsh.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  buildDryRunPlan,
  buildEnv,
  derivedRowStatus,
  detectLayer,
  evidenceDigest,
  extractIgnoredBuilds,
  filterPlugins,
  loadPlugins,
  normalizePlugins,
  parseArgs,
  parseNpmSpec,
  redactSecrets,
  sha256,
  slugify,
  summarizeError,
} from './run.mjs';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const PLUGINS_FILE = path.join(TEST_DIR, 'plugins.json');

test('parseNpmSpec handles scoped, unscoped, pinned and unpinned specs', () => {
  assert.deepEqual(parseNpmSpec('dsh-mobile-plugin'), { name: 'dsh-mobile-plugin', version: null });
  assert.deepEqual(parseNpmSpec('dsh-mobile-plugin@0.5.187'), { name: 'dsh-mobile-plugin', version: '0.5.187' });
  assert.deepEqual(parseNpmSpec('@deepseek-ai/dsh-notion@0.3.0-rc.2'), { name: '@deepseek-ai/dsh-notion', version: '0.3.0-rc.2' });
  assert.deepEqual(parseNpmSpec('@deepseek-ai/dsh-notion'), { name: '@deepseek-ai/dsh-notion', version: null });
  assert.equal(parseNpmSpec('github:user/repo').unsupported, true);
  assert.equal(parseNpmSpec('').name, '');
});

test('slugify produces evidence-safe ids', () => {
  assert.equal(slugify('@deepseek-ai/dsh-feishu'), 'deepseek-ai-dsh-feishu');
  assert.equal(slugify('dsh-mobile-plugin'), 'dsh-mobile-plugin');
  assert.equal(slugify('Some Weird Name!'), 'some-weird-name');
});

test('normalizePlugins validates entries and rejects duplicates', () => {
  const plugins = normalizePlugins([
    'dsh-example',
    { id: 'pinned', spec: '@scope/pkg@1.2.3', allowBuilds: ['dep'], role: 'control' },
  ]);
  assert.equal(plugins.length, 2);
  assert.equal(plugins[0].name, 'dsh-example');
  assert.equal(plugins[1].role, 'control');
  assert.deepEqual(plugins[1].allowBuilds, ['dep']);
  assert.equal(plugins[1].requestedVersion, '1.2.3');
  assert.throws(() => normalizePlugins([{ id: 'dup', spec: 'a' }, { id: 'dup', spec: 'b' }]), /duplicate plugin id/);
  assert.throws(() => normalizePlugins([{ spec: 'github:user/repo' }]), /only npm specs/);
  assert.throws(() => normalizePlugins([{ spec: 'not a valid name!' }]), /invalid npm package name/);
});

test('detectLayer finds the layer header and plugin rows in dump-config output', () => {
  const dump = [
    '# == @deepseek-ai/dsh-base',
    '- id: base',
    "  name: '@deepseek-ai/dsh-base'",
    '# == @deepseek-ai/dsh-notion',
    '- id: notion',
    "  name: '@deepseek-ai/dsh-notion'",
    '- id: notion-helper',
    "  name: '@deepseek-ai/dsh-notion/helper'",
  ].join('\n');
  const hit = detectLayer(dump, '@deepseek-ai/dsh-notion');
  assert.equal(hit.layerPresent, true);
  assert.equal(hit.layerHeader, '# == @deepseek-ai/dsh-notion');
  assert.equal(hit.layerLine, 4);
  assert.equal(hit.pluginRowMatches, 2);
  const miss = detectLayer(dump, 'dsh-absent');
  assert.equal(miss.layerPresent, false);
  assert.equal(miss.layerLine, null);
});

test('redactSecrets removes web tokens, bearer tokens and API-key shapes', () => {
  const raw = 'dsh web: http://127.0.0.1:1234/?token=abcDEF123_- and Authorization: Bearer xyz.123 key sk-abcdefghijklmnop';
  const redacted = redactSecrets(raw);
  assert.match(redacted, /token=\[REDACTED\]/);
  assert.match(redacted, /Bearer \[REDACTED\]/);
  assert.match(redacted, /\[REDACTED_KEY\]/);
  assert.doesNotMatch(redacted, /abcDEF123_-/);
  assert.doesNotMatch(redacted, /sk-abcdefghijklmnop/);
});

test('summarizeError keeps error lines and caps output', () => {
  const raw = 'noise 1\nnoise 2\nError: ERR_PNPM_IGNORED_BUILDS\nIgnored build scripts: @tencentcloud/tmeet\nhelp: run pnpm approve-builds\n';
  const out = summarizeError(raw);
  assert.match(out, /ERR_PNPM_IGNORED_BUILDS/);
  assert.match(out, /@tencentcloud\/tmeet/);
  assert.ok(out.length <= 1800);
  assert.equal(summarizeError(''), '');
});

test('extractIgnoredBuilds collects wrapped pnpm ignored-build-script lists', () => {
  const raw = [
    'Error: ERR_PNPM_IGNORED_BUILDS',
    '  ╰─▶ Ignored build scripts: @deepseek-ai/dsh-subprocess-local@0.3.0-rc.2,',
    '      koffi@3.1.1, node-pty@1.2.0-beta.15',
    '  help: Run "pnpm approve-builds" to pick which dependencies should be allowed',
  ].join('\n');
  assert.deepEqual(extractIgnoredBuilds(raw), [
    '@deepseek-ai/dsh-subprocess-local@0.3.0-rc.2',
    'koffi@3.1.1',
    'node-pty@1.2.0-beta.15',
  ]);
  assert.deepEqual(extractIgnoredBuilds('no build issue here'), []);
  assert.deepEqual(extractIgnoredBuilds(''), []);
});

test('derivedRowStatus classifies pass, partial, fail and no-boot runs', () => {
  assert.equal(derivedRowStatus('ok', 'ok', 'ok', false), 'pass');
  assert.equal(derivedRowStatus('ok', 'ok', 'skipped', true), 'pass-install-dump');
  assert.equal(derivedRowStatus('ok', 'layer-missing', 'ok', false), 'partial');
  assert.equal(derivedRowStatus('ok', 'ok', 'failed', false), 'partial');
  assert.equal(derivedRowStatus('failed', 'skipped', 'skipped', false), 'fail');
  assert.equal(derivedRowStatus('ok', 'ok', 'skipped', false), 'pass-install-dump');
});

test('buildEnv isolates DSH_HOME and strips model API keys', () => {
  const original = { DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY, OPENAI_API_KEY: process.env.OPENAI_API_KEY };
  process.env.DEEPSEEK_API_KEY = 'sk-test-12345678901234567890';
  process.env.OPENAI_API_KEY = 'sk-test-openai';
  try {
    const env = buildEnv('/tmp/some-dsh-home');
    assert.equal(env.DSH_HOME, '/tmp/some-dsh-home');
    assert.equal(env.DSH_TELEMETRY_MODE, 'DISABLED');
    assert.equal(env.DEEPSEEK_API_KEY, undefined);
    assert.equal(env.OPENAI_API_KEY, undefined);
    assert.equal(env.NO_COLOR, '1');
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('evidenceDigest is order-independent and changes with content', () => {
  const a = { bootLog: { sha256: 'b' }, installLog: { sha256: 'a' } };
  const b = { installLog: { sha256: 'a' }, bootLog: { sha256: 'b' } };
  assert.equal(evidenceDigest(a), evidenceDigest(b));
  assert.notEqual(evidenceDigest(a), evidenceDigest({ bootLog: { sha256: 'c' }, installLog: { sha256: 'a' } }));
  assert.equal(sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('parseArgs rejects bad options and enforces runtime exclusivity', () => {
  assert.throws(() => parseArgs(['--unknown']), /unknown argument/);
  assert.throws(() => parseArgs(['--runtime-bin', '/x', '--bootstrap-runtime']), /mutually exclusive/);
  assert.throws(() => parseArgs(['--boot-timeout-ms', '0']), /positive integer/);
  const opts = parseArgs(['--dry-run', '--runtime-bin', '/tmp/dsh', '--only', 'a,b', '--no-boot', '--checkpoint']);
  assert.equal(opts.dryRun, true);
  assert.equal(opts.noBoot, true);
  assert.equal(opts.checkpoint, true);
  assert.deepEqual(opts.only, ['a', 'b']);
});

test('committed plugins.json covers the expanded >=60-row matrix with pinned rows', () => {
  const { plugins, meta } = loadPlugins(PLUGINS_FILE);
  const core = plugins.filter((plugin) => plugin.role === 'core');
  const controls = plugins.filter((plugin) => plugin.role === 'control');
  assert.ok(plugins.length >= 60, `expected >=60 plugin rows, got ${plugins.length}`);
  assert.ok(core.length >= 50, `expected >=50 core plugins, got ${core.length}`);
  assert.ok(controls.length >= 5, 'expected control rows to be preserved');
  assert.equal(new Set(plugins.map((p) => p.id)).size, plugins.length);
  assert.ok(meta.notes);
  assert.ok(meta.observedAt);
  const official = plugins.filter((plugin) => plugin.class.startsWith('official-') && plugin.role === 'core');
  assert.ok(official.length >= 25, `expected expanded official bundle rows, got ${official.length}`);
  for (const plugin of official) {
    assert.match(plugin.spec, /@0\.3\.0-rc\.2$/, `official row should be pinned to 0.3.0-rc.2: ${plugin.spec}`);
  }
  const community = plugins.filter((plugin) => plugin.class === 'community-high-download');
  assert.ok(community.length >= 25, `expected expanded high-download community rows, got ${community.length}`);
  for (const plugin of community) {
    assert.ok(plugin.observed?.weeklyDownloads > 10000, `expected observed weekly downloads for ${plugin.name}`);
  }
  const perry = plugins.filter((plugin) => plugin.class === 'perrylink-hcb-roster');
  assert.ok(perry.length >= 8, `expected expanded HCB roster rows, got ${perry.length}`);
  for (const plugin of plugins) {
    assert.ok(plugin.observed?.npmLatestTag, `expected observed npm latest tag for ${plugin.name}`);
    assert.ok(plugin.observed?.observedAt, `expected observedAt for ${plugin.name}`);
  }
  const linear = plugins.find((plugin) => plugin.id === 'official-linear');
  assert.ok(linear, 'official-linear row missing');
  assert.deepEqual(linear.installArgs, ['--registry=https://registry.npmjs.org']);
  const coreNames = core.map((plugin) => plugin.name);
  assert.equal(new Set(coreNames).size, coreNames.length, 'core plugin package names must be unique (no duplicate coverage)');
});

test('filterPlugins filters by id, name or spec and rejects unknown tokens', () => {
  const { plugins } = loadPlugins(PLUGINS_FILE);
  const selected = filterPlugins(plugins, ['official-notion', 'dsh-mobile-plugin']);
  assert.deepEqual(selected.map((p) => p.id), ['official-notion', 'community-mobile-plugin']);
  assert.throws(() => filterPlugins(plugins, ['does-not-exist']), /matched no plugin/);
});

test('0.3.0-rc.3 input list keeps the 83 rows and only moves official pins to rc.3', () => {
  const { plugins, meta } = loadPlugins(path.join(TEST_DIR, 'plugins.0.3.0-rc.3.json'));
  const rc2 = loadPlugins(PLUGINS_FILE).plugins;
  assert.equal(plugins.length, rc2.length);
  assert.deepEqual(plugins.map((plugin) => plugin.id), rc2.map((plugin) => plugin.id));
  for (const plugin of plugins) {
    const before = rc2.find((candidate) => candidate.id === plugin.id);
    const repinned = (plugin.class.startsWith('official-') && plugin.role === 'core')
      || plugin.id === 'control-tencent-meeting-build-gate';
    if (repinned) {
      assert.match(plugin.spec, /@0\.3\.0-rc\.3$/, `${plugin.id} should be re-pinned to 0.3.0-rc.3`);
    } else {
      assert.equal(plugin.spec, before.spec, `${plugin.id} should keep its 0.3.0-rc.2 list spec`);
    }
  }
  assert.equal(meta.observedAt, '2026-12-15');
  assert.equal(meta.updatedAt, '2026-12-17');
  assert.match(meta.notes, /0\.3\.0-rc\.3/);
});

test('dry-run CLI is side-effect free and reports the full plan', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hcb030-test-'));
  const outDir = path.join(tmp, 'out');
  try {
    const proc = spawnSync(process.execPath, [path.join(TEST_DIR, 'run.mjs'), '--dry-run', '--json', '--out', outDir], {
      cwd: TEST_DIR,
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.equal(proc.status, 0, proc.stderr);
    const plan = JSON.parse(proc.stdout);
    assert.equal(plan.dryRun, true);
    assert.equal(plan.modelCalls, false);
    assert.ok(plan.pluginCount >= 60);
    assert.equal(plan.plugins.length, plan.pluginCount);
    assert.equal(plan.bootEnabled, true);
    assert.match(plan.isolation, /DSH_HOME/);
    assert.equal(fs.existsSync(outDir), false, 'dry-run must not create the output directory');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('dry-run plan includes allowBuilds and per-row commands', () => {
  const opts = parseArgs(['--dry-run', '--bootstrap-runtime', '--boot-settle-ms', '500']);
  const loaded = loadPlugins(PLUGINS_FILE);
  const plan = buildDryRunPlan(opts, loaded.plugins, loaded.meta);
  const feishu = plan.plugins.find((p) => p.id === 'official-feishu');
  assert.ok(feishu);
  assert.deepEqual(feishu.allowBuilds, ['@larksuite/cli']);
  assert.match(feishu.steps.find((s) => s.step === 'install').cmd, /--allow-build=@larksuite\/cli/);
  const linear = plan.plugins.find((p) => p.id === 'official-linear');
  assert.ok(linear);
  assert.match(linear.steps.find((s) => s.step === 'install').cmd, /--registry=https:\/\/registry\.npmjs\.org/);
  assert.match(plan.runtime.command, /npm install --no-audit --no-fund/);
  assert.match(plan.runtime.command, /@deepseek-ai\/dsh@0\.3\.0-rc\.2/);
  assert.match(plan.runtime.bin, /node_modules\/\.bin\/dsh$/);
});
