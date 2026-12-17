#!/usr/bin/env node
/**
 * HCB runtime-tested matrix runner (used for 0.3.0-rc.2 and 0.3.0-rc.3).
 *
 * For every plugin in plugins.json (a list of real npm DSH plugin specs) this
 * script:
 *   1. creates an isolated temporary DSH_HOME under a fresh mkdtemp directory,
 *   2. initializes a profile from the shipped `web` template,
 *   3. installs + enables the plugin with `dsh plugin --profile hcb add <spec>`,
 *   4. composes the profile with `dsh --profile hcb --dump-config`,
 *   5. boots the profile (`dsh --profile hcb --no-open --port 0`) and waits for
 *      the web startup line, which the CLI prints only after the Loader tree
 *      is complete; then shuts it down again.
 *
 * No model/API calls are made. No real ~/.dsh is touched: every row gets its
 * own DSH_HOME and every command runs with cwd inside the temp work directory.
 *
 * Usage:
 *   node run.mjs --dry-run
 *   node run.mjs --bootstrap-runtime
 *   node run.mjs --runtime-bin /path/to/dsh
 *   node run.mjs --plugins plugins.json --out . --keep-work
 *
 * The script never publishes, pushes, or modifies the DSH checkout.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DSH_VERSION = '0.3.0-rc.2';
const DEFAULT_TEMPLATE = 'web';
const DEFAULT_PLUGINS = path.join(SCRIPT_DIR, 'plugins.json');
const DEFAULT_OUT = SCRIPT_DIR;
const STARTUP_RE = /dsh web: (https?:\/\/\S+)/;
const MAX_CAPTURE = 4 * 1024 * 1024;
const MODEL_ENV_KEYS = [
  'DEEPSEEK_API_KEY', 'DEEPSEEK_SEARCH_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY',
  'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'MISTRAL_API_KEY', 'OPENROUTER_API_KEY',
  'DASHSCOPE_API_KEY', 'MOONSHOT_API_KEY', 'ZHIPU_API_KEY', 'QWEN_API_KEY',
  'GROQ_API_KEY', 'XAI_API_KEY', 'ARK_API_KEY',
];

// ---------------------------------------------------------------------------
// Small pure helpers (exported for run.test.mjs)
// ---------------------------------------------------------------------------

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function slugify(value) {
  return String(value)
    .toLowerCase()
    .replace(/@/g, '')
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Parse an npm package spec (`name`, `name@1.2.3`, `@scope/name@1.2.3`). */
function parseNpmSpec(spec) {
  const raw = String(spec ?? '').trim();
  if (!raw) return { name: '', version: null };
  // npm package names never contain a scheme prefix; anything like
  // github:, git+https:, file:, link:, npm: is outside the supported input.
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    return { name: raw, version: null, unsupported: true };
  }
  if (raw.startsWith('@')) {
    const at = raw.indexOf('@', 1);
    if (at > 0) return { name: raw.slice(0, at), version: raw.slice(at + 1) };
    return { name: raw, version: null };
  }
  const at = raw.indexOf('@');
  if (at > 0) return { name: raw.slice(0, at), version: raw.slice(at + 1) };
  return { name: raw, version: null };
}

/** Locate a plugin bundle layer in `dsh --dump-config` output. */
function detectLayer(dumpText, packageName) {
  const escaped = escapeRegExp(packageName);
  const layerMatches = [...dumpText.matchAll(new RegExp(`^# == ${escaped}(?:,|$)`, 'gm'))];
  const rowMatches = [...dumpText.matchAll(
    new RegExp(`^\\s*name:\\s*['"]?${escaped}(?:[/'"]|$)`, 'gm'),
  )];
  return {
    layerPresent: layerMatches.length > 0,
    layerLine: layerMatches.length ? dumpText.slice(0, layerMatches[0].index).split('\n').length : null,
    layerHeader: layerMatches.length ? layerMatches[0][0] : null,
    pluginRowMatches: rowMatches.length,
  };
}

/** Redact ephemeral tokens and obvious credentials from logs before storing. */
function redactSecrets(text) {
  return String(text ?? '')
    .replace(/([?&]token=)[A-Za-z0-9._~%-]+/g, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/g, '$1[REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED_KEY]')
    .replace(/\b(ghp|gho|github_pat)_[A-Za-z0-9_]{12,}\b/g, '[REDACTED_TOKEN]');
}

/** Produce a short, human-readable tail/summary of command output. */
function summarizeError(text, maxLines = 8, maxChars = 1800) {
  const clean = String(text ?? '').replace(/\x1b\[[0-9;]*m/g, '');
  const lines = clean.split(/\r?\n/).map((line) => line.trimEnd()).filter((line) => line.trim() !== '');
  if (lines.length === 0) return '';
  const interesting = lines.filter((line) => /error|incompatible|fail|refus|not found|ENOENT|ERR_|unmet|cannot|missing|ignored build/i.test(line));
  const picked = interesting.length ? interesting : lines.slice(-maxLines);
  const unique = [...new Set(picked)];
  return unique.slice(0, maxLines).join('\n').slice(0, maxChars);
}

function extractWarnings(text) {
  const lines = String(text ?? '').replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/).map((line) => line.trim());
  const picked = lines.filter((line) => /agent skills awaiting approval|warn|deprecated|peer dependenc/i.test(line));
  return [...new Set(picked)].slice(0, 8);
}

/** Collect every package listed after pnpm's `Ignored build scripts:` (may wrap lines). */
function extractIgnoredBuilds(text) {
  const clean = String(text ?? '').replace(/\x1b\[[0-9;]*m/g, '');
  const match = clean.match(/Ignored build scripts:\s*([\s\S]*?)(?:\n\s*\n|\n\s*help:|\n\s*Run "pnpm approve-builds"|$)/);
  if (!match) return [];
  return [...new Set(match[1]
    .replace(/\r?\n\s*/g, ' ')
    .split(/,\s*/)
    .map((value) => value.trim().replace(/[.\s]+$/, ''))
    .filter(Boolean))];
}

function derivedRowStatus(install, dump, boot, noBoot) {
  if (install !== 'ok') return 'fail';
  if (dump !== 'ok') return 'partial';
  if (noBoot) return 'pass-install-dump';
  if (boot === 'ok') return 'pass';
  if (boot === 'skipped') return 'pass-install-dump';
  return 'partial';
}

// ---------------------------------------------------------------------------
// CLI + plugin list
// ---------------------------------------------------------------------------

function usage() {
  return `HCB runtime-tested matrix runner

Usage:
  node run.mjs --dry-run [--plugins plugins.json] [--json]
  node run.mjs [--bootstrap-runtime | --runtime-bin <path>] [options]

Runtime selection (pick one):
  (default)                    use \`dsh\` from PATH (or $HCB_DSH_BIN)
  --runtime-bin <path>         run this dsh executable (or a .js bin via node)
  --bootstrap-runtime          \`npm install --prefix <workdir>/runtime @deepseek-ai/dsh@<version>\`
                               and run that Linux-native copy (workaround for a
                               Windows npm \`dsh\` under WSL; read-only to the host)

Options:
  --plugins <file>             plugin list JSON (default: <script>/plugins.json)
  --out <dir>                  output dir for matrix.json + evidence/ (default: <script>)
  --work-dir <dir>             temp work root (default: mktemp under $TMPDIR)
  --keep-work                  keep the temp work root (contains DSH_HOMEs)
  --template <name>            shipped profile template (default: web; boot needs web)
  --no-boot                    skip the web boot step
  --only <id,id>               run only these plugin ids (or plugin names)
  --install-timeout-ms <ms>    default 180000
  --dump-timeout-ms <ms>       default 60000
  --boot-timeout-ms <ms>       default 60000
  --boot-settle-ms <ms>        default 1500
  --checkpoint                 write matrix.json after each completed row so a
                               timeout/interrupt keeps finished rows
  --strict                     exit 1 if any non-control row is not "pass"
  --json                       print machine-readable summary to stdout
  --help                       show this help

The run never calls a model/API provider, publishes, pushes, or touches ~/.dsh.`;
}

function parseArgs(argv) {
  const opts = {
    plugins: DEFAULT_PLUGINS,
    out: DEFAULT_OUT,
    workDir: null,
    keepWork: false,
    runtimeBin: null,
    bootstrapRuntime: false,
    dshVersion: DEFAULT_DSH_VERSION,
    template: DEFAULT_TEMPLATE,
    noBoot: false,
    dryRun: false,
    only: null,
    json: false,
    strict: false,
    help: false,
    installTimeoutMs: 180000,
    dumpTimeoutMs: 60000,
    bootTimeoutMs: 60000,
    bootSettleMs: 1500,
    checkpoint: false,
  };
  const value = (i, flag) => {
    if (i + 1 >= argv.length) throw new Error(`missing value for ${flag}`);
    return argv[i + 1];
  };
  const positiveInt = (raw, flag) => {
    const n = Number(raw);
    if (!Number.isInteger(n) || n <= 0) throw new Error(`${flag} must be a positive integer`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '--help':
      case '-h':
        opts.help = true;
        break;
      case '--dry-run':
        opts.dryRun = true;
        break;
      case '--json':
        opts.json = true;
        break;
      case '--keep-work':
        opts.keepWork = true;
        break;
      case '--no-boot':
        opts.noBoot = true;
        break;
      case '--bootstrap-runtime':
        opts.bootstrapRuntime = true;
        break;
      case '--strict':
        opts.strict = true;
        break;
      case '--checkpoint':
        opts.checkpoint = true;
        break;
      case '--plugins':
        opts.plugins = path.resolve(value(i, arg));
        i++;
        break;
      case '--out':
        opts.out = path.resolve(value(i, arg));
        i++;
        break;
      case '--work-dir':
        opts.workDir = path.resolve(value(i, arg));
        i++;
        break;
      case '--runtime-bin':
        opts.runtimeBin = path.resolve(value(i, arg));
        i++;
        break;
      case '--dsh-version':
        opts.dshVersion = value(i, arg);
        i++;
        break;
      case '--template':
        opts.template = value(i, arg);
        i++;
        break;
      case '--only':
        opts.only = value(i, arg).split(',').map((s) => s.trim()).filter(Boolean);
        i++;
        break;
      case '--install-timeout-ms':
        opts.installTimeoutMs = positiveInt(value(i, arg), arg);
        i++;
        break;
      case '--dump-timeout-ms':
        opts.dumpTimeoutMs = positiveInt(value(i, arg), arg);
        i++;
        break;
      case '--boot-timeout-ms':
        opts.bootTimeoutMs = positiveInt(value(i, arg), arg);
        i++;
        break;
      case '--boot-settle-ms':
        opts.bootSettleMs = positiveInt(value(i, arg), arg);
        i++;
        break;
      default:
        throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (opts.runtimeBin && opts.bootstrapRuntime) {
    throw new Error('--runtime-bin and --bootstrap-runtime are mutually exclusive');
  }
  if (opts.only && opts.only.length === 0) throw new Error('--only needs at least one id/name');
  return opts;
}

function normalizePlugins(raw) {
  const entries = Array.isArray(raw) ? raw : raw?.plugins;
  if (!Array.isArray(entries)) throw new Error('plugins file must be an array or an object with a plugins array');
  const plugins = entries.map((entry, index) => {
    const input = typeof entry === 'string' ? { spec: entry } : { ...entry };
    const spec = String(input.spec ?? input.name ?? '').trim();
    if (!spec) throw new Error(`plugin #${index + 1}: missing spec`);
    const parsed = parseNpmSpec(spec);
    if (parsed.unsupported) throw new Error(`plugin #${index + 1}: only npm specs are supported, got ${spec}`);
    const name = parsed.name;
    if (!/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name)) {
      throw new Error(`plugin #${index + 1}: invalid npm package name in ${spec}`);
    }
    const id = input.id ? String(input.id) : slugify(parsed.version ? `${name}-${parsed.version}` : name);
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(id)) throw new Error(`plugin #${index + 1}: invalid id ${JSON.stringify(id)}`);
    const allowBuilds = Array.isArray(input.allowBuilds) ? input.allowBuilds.map(String) : [];
    const installArgs = Array.isArray(input.installArgs) ? input.installArgs.map(String) : [];
    return {
      index: index + 1,
      id,
      spec,
      name,
      requestedVersion: parsed.version,
      role: input.role === 'control' ? 'control' : 'core',
      class: input.class || (input.role === 'control' ? 'control' : 'community'),
      selection: input.selection || null,
      note: input.note || null,
      sourceUrl: input.sourceUrl || null,
      allowBuilds,
      installArgs,
      observed: input.observed || null,
    };
  });
  const ids = new Set();
  for (const plugin of plugins) {
    if (ids.has(plugin.id)) throw new Error(`duplicate plugin id: ${plugin.id}`);
    ids.add(plugin.id);
  }
  return plugins;
}

function loadPlugins(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    throw new Error(`cannot read plugins file ${file}: ${error.message}`);
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new Error(`invalid JSON in ${file}: ${error.message}`);
  }
  const plugins = normalizePlugins(raw);
  return { raw, plugins, meta: Array.isArray(raw) ? {} : raw };
}

function filterPlugins(plugins, only) {
  if (!only) return plugins;
  const wanted = new Set(only);
  const selected = plugins.filter((plugin) => wanted.has(plugin.id) || wanted.has(plugin.name) || wanted.has(plugin.spec));
  const missing = only.filter((token) => !plugins.some((plugin) => plugin.id === token || plugin.name === token || plugin.spec === token));
  if (missing.length) throw new Error(`--only matched no plugin: ${missing.join(', ')}`);
  return selected;
}

// ---------------------------------------------------------------------------
// Process helpers
// ---------------------------------------------------------------------------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function killTree(child, signal, detached) {
  try {
    if (detached && child?.pid) process.kill(-child.pid, signal);
    else child?.kill(signal);
  } catch {
    // Process may already be gone.
  }
}

function runProcess({ command, args, cwd, env, timeoutMs, detached = process.platform !== 'win32' }) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let stdout = '';
    let stderr = '';
    let stdoutTruncated = false;
    let stderrTruncated = false;
    let timedOut = false;
    let settled = false;
    let hardTimer = null;
    let killTimer = null;
    let forceTimer = null;
    let child = null;
    const finish = (extra = {}) => {
      if (settled) return;
      settled = true;
      if (hardTimer) clearTimeout(hardTimer);
      if (killTimer) clearTimeout(killTimer);
      if (forceTimer) clearTimeout(forceTimer);
      resolve({
        command,
        args,
        exitCode: null,
        signal: null,
        timedOut,
        spawnError: null,
        durationMs: Date.now() - startedAt,
        stdout,
        stderr,
        stdoutTruncated,
        stderrTruncated,
        ...extra,
      });
    };
    try {
      child = spawn(command, args, {
        cwd,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached,
      });
    } catch (error) {
      finish({ spawnError: error.message });
      return;
    }
    child.stdout.on('data', (chunk) => {
      if (stdout.length < MAX_CAPTURE) stdout += chunk.toString('utf8');
      else stdoutTruncated = true;
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.length < MAX_CAPTURE) stderr += chunk.toString('utf8');
      else stderrTruncated = true;
    });
    child.once('error', (error) => finish({ spawnError: error.message }));
    child.once('close', (code, signal) => finish({ exitCode: code, signal }));
    hardTimer = setTimeout(() => {
      timedOut = true;
      killTree(child, 'SIGTERM', detached);
      killTimer = setTimeout(() => killTree(child, 'SIGKILL', detached), 3000);
      forceTimer = setTimeout(() => finish({ exitCode: null, signal: null }), 9000);
    }, timeoutMs);
  });
}

/**
 * Boot a profile and wait for the web startup line. The startup line is printed
 * only after the complete Loader tree mounted, so seeing it (and the process
 * still being alive after the settle window) is the boot/smoke assertion.
 */
function bootProfile({ command, baseArgs, cwd, env, timeoutMs, settleMs, shutdownGraceMs = 6000 }) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let stdout = '';
    let stderr = '';
    let stdoutTruncated = false;
    let stderrTruncated = false;
    let startupUrl = null;
    let startupMs = null;
    let exitCode = null;
    let exitSignal = null;
    let closed = false;
    let spawnError = null;
    let closing = false;
    let finished = false;
    let settleTimer = null;
    let timeoutTimer = null;
    let child = null;
    const detached = process.platform !== 'win32';

    const finish = (result) => {
      if (finished) return;
      finished = true;
      if (settleTimer) clearTimeout(settleTimer);
      if (timeoutTimer) clearTimeout(timeoutTimer);
      resolve({
        stdout,
        stderr,
        stdoutTruncated,
        stderrTruncated,
        startupUrl,
        startupMs,
        exitCode,
        exitSignal,
        closed,
        spawnError,
        durationMs: Date.now() - startedAt,
        ...result,
      });
    };

    const shutdown = (status, extra = {}) => {
      if (closing) return;
      closing = true;
      if (settleTimer) clearTimeout(settleTimer);
      if (timeoutTimer) clearTimeout(timeoutTimer);
      const waitClose = new Promise((resolveClose) => {
        if (closed) resolveClose();
        else child.once('close', () => resolveClose());
      });
      killTree(child, 'SIGTERM', detached);
      waitClose.then(() => finish({ status, phase: extra.phase || status, ...extra }));
      setTimeout(() => {
        if (!closed) killTree(child, 'SIGKILL', detached);
      }, shutdownGraceMs);
      setTimeout(() => {
        if (!closed) finish({ status, phase: extra.phase || status, forced: true, ...extra });
      }, shutdownGraceMs + 4000);
    };

    try {
      child = spawn(command, [...baseArgs, '--profile', 'hcb', '--no-open', '--port', '0'], {
        cwd,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached,
      });
    } catch (error) {
      finish({ status: 'failed', phase: 'spawn', error: error.message });
      return;
    }

    child.stdout.on('data', (chunk) => {
      if (stdout.length < MAX_CAPTURE) stdout += chunk.toString('utf8');
      else stdoutTruncated = true;
      if (!startupUrl) {
        const match = stdout.match(STARTUP_RE);
        if (match) {
          startupUrl = match[1];
          startupMs = Date.now() - startedAt;
          if (timeoutTimer) {
            clearTimeout(timeoutTimer);
            timeoutTimer = null;
          }
          settleTimer = setTimeout(() => {
            if (closed || closing) return;
            shutdown('ok', { phase: 'settled' });
          }, settleMs);
        }
      }
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.length < MAX_CAPTURE) stderr += chunk.toString('utf8');
      else stderrTruncated = true;
    });
    child.once('error', (error) => {
      spawnError = error.message;
      if (!closing) finish({ status: 'failed', phase: 'spawn', error: error.message });
      else finish({ status: 'failed', phase: 'spawn', error: error.message });
    });
    child.once('close', (code, signal) => {
      closed = true;
      exitCode = code;
      exitSignal = signal;
      if (closing) return; // shutdown() resolves through its own waitClose/force timer
      if (settleTimer) clearTimeout(settleTimer);
      if (timeoutTimer) clearTimeout(timeoutTimer);
      if (startupUrl) finish({ status: 'failed', phase: 'settle', error: `process exited after startup line (exit=${code}, signal=${signal})` });
      else finish({ status: 'failed', phase: 'startup', error: spawnError || `process exited before startup line (exit=${code}, signal=${signal})` });
    });
    timeoutTimer = setTimeout(() => {
      if (startupUrl) return;
      shutdown('timeout', { phase: 'startup' });
    }, timeoutMs);
  });
}

// ---------------------------------------------------------------------------
// Runtime + environment
// ---------------------------------------------------------------------------

function makeRuntime({ source, bin, bootstrap }) {
  const abs = path.isAbsolute(bin) ? bin : bin;
  const isJs = /\.(?:[cm]?js)$/.test(abs);
  return {
    source,
    bin: abs,
    command: isJs ? process.execPath : abs,
    baseArgs: isJs ? [abs] : [],
    bootstrap: bootstrap || null,
    display: isJs ? `node ${abs}` : abs,
  };
}

async function probeRuntime(runtime, cwd, env) {
  const proc = await runProcess({
    command: runtime.command,
    args: [...runtime.baseArgs, '--version'],
    cwd,
    env,
    timeoutMs: 20000,
    detached: process.platform !== 'win32',
  });
  const versionMatch = `${proc.stdout}\n${proc.stderr}`.match(/\b(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\b/);
  return {
    version: versionMatch ? versionMatch[1] : null,
    exitCode: proc.exitCode,
    timedOut: proc.timedOut,
    spawnError: proc.spawnError,
    durationMs: proc.durationMs,
  };
}

function buildEnv(dshHome) {
  const env = { ...process.env };
  for (const key of MODEL_ENV_KEYS) delete env[key];
  delete env.DSH_HOME;
  delete env.DSH_PROFILE;
  env.DSH_HOME = dshHome;
  env.DSH_TELEMETRY_MODE = 'DISABLED';
  env.DSH_TELEMETRY_DISABLED = '1';
  env.CI = '1';
  env.NO_COLOR = '1';
  env.TERM = 'dumb';
  return env;
}

async function resolveRuntime(opts, workDir, evidenceDir) {
  const probeCwd = workDir;
  // Even for `--version`, never let the runtime fall back to the real ~/.dsh.
  const probeHome = path.join(workDir, 'probe-home');
  fs.mkdirSync(probeHome, { recursive: true });
  const probeEnv = buildEnv(probeHome);
  if (opts.runtimeBin) {
    const runtime = makeRuntime({ source: 'explicit', bin: opts.runtimeBin });
    const probe = await probeRuntime(runtime, probeCwd, probeEnv);
    return { runtime, probe };
  }
  if (opts.bootstrapRuntime) {
    const prefix = path.join(workDir, 'runtime');
    fs.mkdirSync(prefix, { recursive: true });
    const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const npmArgs = ['install', '--no-audit', '--no-fund', '--prefix', prefix, `@deepseek-ai/dsh@${opts.dshVersion}`];
    process.stderr.write(`[runtime] bootstrapping Linux-native dsh ${opts.dshVersion} into ${prefix} ...\n`);
    const install = await runProcess({
      command: npmCommand,
      args: npmArgs,
      cwd: workDir,
      env: { ...process.env, NO_COLOR: '1' },
      timeoutMs: 300000,
      detached: process.platform !== 'win32',
    });
    const installLog = [
      `$ ${npmCommand} ${npmArgs.join(' ')}`,
      `exit=${install.exitCode} timedOut=${install.timedOut}`,
      '--- stdout ---',
      install.stdout,
      '--- stderr ---',
      install.stderr,
    ].join('\n');
    saveEvidenceFile(evidenceDir, 'runtime-install.log', installLog);
    if (install.exitCode !== 0 || install.timedOut) {
      throw new Error(`runtime bootstrap failed (exit=${install.exitCode}, timedOut=${install.timedOut}):\n${summarizeError(install.stderr || install.stdout)}`);
    }
    const bin = path.join(prefix, 'node_modules', '.bin', process.platform === 'win32' ? 'dsh.cmd' : 'dsh');
    if (!fs.existsSync(bin)) throw new Error(`runtime bootstrap did not produce ${bin}`);
    const runtime = makeRuntime({
      source: 'bootstrap-npm',
      bin,
      bootstrap: {
        package: '@deepseek-ai/dsh',
        version: opts.dshVersion,
        command: `${npmCommand} ${npmArgs.join(' ')}`,
        durationMs: install.durationMs,
        logFile: 'evidence/runtime-install.log',
        logSha256: sha256(installLog),
      },
    });
    const probe = await probeRuntime(runtime, workDir, probeEnv);
    return { runtime, probe };
  }
  const bin = process.env.HCB_DSH_BIN || 'dsh';
  const runtime = makeRuntime({ source: process.env.HCB_DSH_BIN ? 'env' : 'path', bin });
  const probe = await probeRuntime(runtime, probeCwd, probeEnv);
  return { runtime, probe };
}

async function readToolVersion(command, args) {
  const proc = await runProcess({ command, args, cwd: SCRIPT_DIR, env: { ...process.env, NO_COLOR: '1' }, timeoutMs: 10000, detached: process.platform !== 'win32' });
  if (proc.exitCode !== 0 || proc.timedOut) return null;
  return (proc.stdout || proc.stderr).trim().split(/\r?\n/)[0] || null;
}

// ---------------------------------------------------------------------------
// Evidence helpers
// ---------------------------------------------------------------------------

function saveEvidenceFile(evidenceDir, name, content) {
  fs.mkdirSync(evidenceDir, { recursive: true });
  const target = path.join(evidenceDir, name);
  fs.writeFileSync(target, content);
  const parent = path.basename(path.dirname(target));
  const file = parent === 'evidence' ? `evidence/${name}` : `evidence/${parent}/${name}`;
  return {
    file,
    sha256: sha256(content),
    bytes: Buffer.byteLength(content),
  };
}

function evidenceDigest(evidenceMap) {
  const lines = Object.entries(evidenceMap)
    .filter(([, value]) => value && value.sha256)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}:${value.sha256}`);
  return sha256(lines.join('\n'));
}

// ---------------------------------------------------------------------------
// One row
// ---------------------------------------------------------------------------

async function runRow(plugin, ctx) {
  const { runtime, workDir, evidenceRoot, outDir, template, noBoot, timeouts } = ctx;
  const rowDir = path.join(workDir, 'rows', plugin.id);
  const dshHome = path.join(rowDir, 'dsh-home');
  const profileDir = path.join(dshHome, 'profiles', 'hcb');
  const evDir = path.join(evidenceRoot, plugin.id);
  fs.mkdirSync(dshHome, { recursive: true });
  fs.mkdirSync(rowDir, { recursive: true });
  fs.mkdirSync(evDir, { recursive: true });
  const env = buildEnv(dshHome);
  const evidence = {};
  const errors = [];
  const warnings = [];
  const row = {
    id: plugin.id,
    role: plugin.role,
    class: plugin.class,
    spec: plugin.spec,
    name: plugin.name,
    requestedVersion: plugin.requestedVersion,
    selection: plugin.selection,
    note: plugin.note,
    sourceUrl: plugin.sourceUrl,
    buildPolicy: plugin.allowBuilds.length ? { allowBuilds: plugin.allowBuilds } : { allowBuilds: [] },
    startedAt: new Date().toISOString(),
    resolved: null,
    install: { status: 'not-run' },
    dump: { status: 'not-run' },
    boot: { status: 'not-run' },
    status: 'fail',
    errors,
    warnings,
    evidence,
  };

  const runDsh = (args, timeoutMs, cwd = rowDir) => runProcess({
    command: runtime.command,
    args: [...runtime.baseArgs, ...args],
    cwd,
    env,
    timeoutMs,
    detached: process.platform !== 'win32',
  });

  const saveProfileSnapshot = () => {
    const pkgPath = path.join(profileDir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      const content = fs.readFileSync(pkgPath, 'utf8');
      evidence.profilePackageJson = saveEvidenceFile(evDir, 'profile-package.json', content);
    }
    const workspacePath = path.join(profileDir, 'pnpm-workspace.yaml');
    if (fs.existsSync(workspacePath)) {
      const content = fs.readFileSync(workspacePath, 'utf8');
      evidence.profilePnpmWorkspace = saveEvidenceFile(evDir, 'pnpm-workspace.yaml', content);
    }
  };

  // 1. Initialize a fresh profile from the shipped web template.
  const init = await runDsh(['--profile', 'hcb', '--from-default-profile', template, '--dump-config'], timeouts.init);
  row.setup = {
    profileInit: {
      exitCode: init.exitCode,
      timedOut: init.timedOut,
      durationMs: init.durationMs,
      error: init.exitCode === 0 && !init.timedOut ? null : summarizeError(init.stderr || init.stdout || init.spawnError || ''),
    },
  };
  if (init.exitCode !== 0 || init.timedOut) {
    const error = `profile init failed (exit=${init.exitCode}, timedOut=${init.timedOut}): ${row.setup.profileInit.error || 'unknown error'}`;
    errors.push(error);
    row.install = { status: 'skipped', reason: 'profile init failed' };
    row.dump = { status: 'skipped', reason: 'profile init failed' };
    row.boot = { status: 'skipped', reason: 'profile init failed' };
    saveEvidenceFile(evDir, 'init.log', `exit=${init.exitCode}\n--- stdout ---\n${init.stdout}\n--- stderr ---\n${init.stderr}`);
    saveProfileSnapshot();
    row.status = 'fail';
    row.finishedAt = new Date().toISOString();
    return finalizeRow(row, evDir, outDir);
  }

  // 2. Install + enable the plugin through the profile's plugin manager.
  const addArgs = [
    'plugin', '--profile', 'hcb', 'add', plugin.spec,
    ...plugin.installArgs,
    ...plugin.allowBuilds.map((name) => `--allow-build=${name}`),
  ];
  const install = await runDsh(addArgs, timeouts.install);
  const installLog = [
    `$ ${runtime.display} ${addArgs.join(' ')}`,
    `exit=${install.exitCode} timedOut=${install.timedOut} durationMs=${install.durationMs}`,
    '--- stdout ---',
    install.stdout,
    '--- stderr ---',
    install.stderr,
  ].join('\n');
  evidence.installLog = saveEvidenceFile(evDir, 'install.log', installLog);
  const installCombined = `${install.stderr}\n${install.stdout}`;
  const installErrors = summarizeError(installCombined);
  const installWarnings = extractWarnings(installCombined);
  const attemptedVersionMatch = installCombined.match(new RegExp(`Plugin\\s+${escapeRegExp(plugin.name)}@([^\\s]+)\\s+is incompatible`));
  const blockedBuildScripts = extractIgnoredBuilds(installCombined);
  warnings.push(...installWarnings.map((line) => `install: ${line}`));
  row.install = {
    status: install.exitCode === 0 && !install.timedOut && !install.spawnError ? 'ok' : (install.timedOut ? 'timeout' : 'failed'),
    exitCode: install.exitCode,
    signal: install.signal,
    timedOut: install.timedOut,
    durationMs: install.durationMs,
    command: `${runtime.display} ${addArgs.join(' ')}`,
    allowBuilds: plugin.allowBuilds,
    attemptedVersion: attemptedVersionMatch ? attemptedVersionMatch[1] : null,
    blockedBuildScripts,
    error: install.exitCode === 0 && !install.timedOut && !install.spawnError ? null : (install.spawnError || installErrors || `exit=${install.exitCode}`),
  };
  if (row.install.status !== 'ok') {
    errors.push(`install: ${row.install.error}`);
  }

  // Inspect the profile manifest and the installed package manifest.
  saveProfileSnapshot();
  let profilePkg = null;
  try {
    profilePkg = JSON.parse(fs.readFileSync(path.join(profileDir, 'package.json'), 'utf8'));
  } catch {
    // Missing profile manifest is itself recorded via evidence/errors below.
  }
  const bundles = profilePkg?.dsh?.profile?.bundles || [];
  const dependencySpec = profilePkg?.dependencies?.[plugin.name] ?? null;
  const enabled = bundles.includes(plugin.name);
  const pluginManifestPath = path.join(profileDir, 'node_modules', plugin.name, 'package.json');
  let pluginManifest = null;
  if (fs.existsSync(pluginManifestPath)) {
    try {
      pluginManifest = JSON.parse(fs.readFileSync(pluginManifestPath, 'utf8'));
      const manifestText = fs.readFileSync(pluginManifestPath, 'utf8');
      evidence.pluginPackageJson = saveEvidenceFile(evDir, 'plugin-package.json', manifestText);
    } catch (error) {
      warnings.push(`plugin manifest unreadable: ${error.message}`);
    }
  }
  const dshPeers = Object.fromEntries(
    Object.entries(pluginManifest?.peerDependencies || {}).filter(([key]) => key === '@deepseek-ai/dsh' || key.startsWith('@deepseek-ai/dsh-')),
  );
  row.resolved = pluginManifest ? {
    name: pluginManifest.name,
    version: pluginManifest.version,
    description: pluginManifest.description || null,
    license: pluginManifest.license || null,
    bundleDeclared: Boolean(pluginManifest.dsh?.bundle),
    engines: pluginManifest.engines || {},
    dshPeers,
    dependencySpec,
    enabled,
    profileBundles: bundles,
  } : {
    name: plugin.name,
    version: plugin.requestedVersion,
    bundleDeclared: null,
    dependencySpec,
    enabled,
    profileBundles: bundles,
    installedManifest: false,
  };
  if (row.install.status !== 'ok' && (enabled || dependencySpec || pluginManifest)) {
    // Defensive: a failed install should roll back; record any residue rather than hide it.
    warnings.push('failed install left profile/plugin residue; inspect evidence');
  }

  // 3. Compose the profile with --dump-config.
  if (row.install.status !== 'ok') {
    row.dump = { status: 'skipped', reason: 'install failed' };
    row.boot = { status: 'skipped', reason: 'install failed' };
    row.status = derivedRowStatus(row.install.status, row.dump.status, row.boot.status, noBoot);
    row.finishedAt = new Date().toISOString();
    return finalizeRow(row, evDir, outDir);
  }

  const dump = await runDsh(['--profile', 'hcb', '--dump-config'], timeouts.dump);
  const dumpStdout = dump.stdout;
  const layer = detectLayer(dumpStdout, plugin.name);
  evidence.dumpConfig = saveEvidenceFile(evDir, 'dump-config.yml', dumpStdout);
  if (dump.stderr.trim()) {
    evidence.dumpConfigStderr = saveEvidenceFile(evDir, 'dump-config.stderr.log', dump.stderr);
  }
  const dumpOk = dump.exitCode === 0 && !dump.timedOut && !dump.spawnError;
  const bundleDeclared = row.resolved?.bundleDeclared;
  let dumpStatus;
  if (!dumpOk) dumpStatus = dump.timedOut ? 'timeout' : 'failed';
  else if (layer.layerPresent) dumpStatus = 'ok';
  else if (bundleDeclared === false) dumpStatus = 'ok'; // plain dependency, no layer expected
  else dumpStatus = 'layer-missing';
  row.dump = {
    status: dumpStatus,
    exitCode: dump.exitCode,
    signal: dump.signal,
    timedOut: dump.timedOut,
    durationMs: dump.durationMs,
    layerPresent: layer.layerPresent,
    layerLine: layer.layerLine,
    layerHeader: layer.layerHeader,
    pluginRowMatches: layer.pluginRowMatches,
    bundleDeclared,
    sha256: evidence.dumpConfig.sha256,
    error: dumpStatus === 'ok' ? null : (dump.spawnError || summarizeError(dump.stderr || dump.stdout) || `status=${dumpStatus}`),
  };
  if (dumpStatus !== 'ok') errors.push(`dump: ${row.dump.error}`);
  if (dumpStatus === 'ok' && bundleDeclared === false) warnings.push('package declares no dsh.bundle; installed as plain dependency (no layer)');

  // 4. Boot the web profile and wait for the Loader-complete startup line.
  if (noBoot) {
    row.boot = { status: 'skipped', reason: '--no-boot' };
  } else if (template !== 'web') {
    row.boot = { status: 'skipped', reason: `unsupported boot template ${template}` };
  } else if (bundleDeclared === false) {
    row.boot = { status: 'skipped', reason: 'plugin is not a bundle' };
  } else {
    const boot = await bootProfile({
      command: runtime.command,
      baseArgs: runtime.baseArgs,
      cwd: rowDir,
      env,
      timeoutMs: timeouts.boot,
      settleMs: timeouts.settle,
    });
    const redactedStdout = redactSecrets(boot.stdout);
    const redactedStderr = redactSecrets(boot.stderr);
    const bootLog = [
      `$ ${runtime.display} --profile hcb --no-open --port 0`,
      `status=${boot.status || 'unknown'} phase=${boot.phase || ''} startupMs=${boot.startupMs ?? ''} exit=${boot.exitCode ?? ''} signal=${boot.exitSignal ?? ''}`,
      '--- stdout ---',
      redactedStdout,
      '--- stderr ---',
      redactedStderr,
    ].join('\n');
    evidence.bootLog = saveEvidenceFile(evDir, 'boot.log', bootLog);
    const bootWarnings = extractWarnings(`${redactedStdout}\n${redactedStderr}`);
    warnings.push(...bootWarnings.map((line) => `boot: ${line}`));

    let diagnostics = null;
    if (boot.status !== 'ok') {
      const logsDir = path.join(dshHome, 'logs');
      if (fs.existsSync(logsDir)) {
        const files = fs.readdirSync(logsDir).filter((name) => /^startup-.*\.log$/.test(name)).sort();
        if (files.length) {
          const latest = files[files.length - 1];
          const content = redactSecrets(fs.readFileSync(path.join(logsDir, latest), 'utf8'));
          evidence.startupDiagnostics = saveEvidenceFile(evDir, 'startup-diagnostics.log', content);
          diagnostics = { file: evidence.startupDiagnostics.file, sha256: evidence.startupDiagnostics.sha256 };
        }
      }
    }
    row.boot = {
      status: boot.status || 'failed',
      phase: boot.phase || null,
      startupMs: boot.startupMs,
      durationMs: boot.durationMs,
      exitCode: boot.exitCode,
      exitSignal: boot.exitSignal,
      forcedKill: Boolean(boot.forced),
      startupUrl: boot.startupUrl ? redactSecrets(boot.startupUrl) : null,
      sha256: evidence.bootLog.sha256,
      diagnostics,
      error: boot.status === 'ok' ? null : (boot.error || (boot.status === 'timeout' ? `no startup line within ${timeouts.boot}ms` : summarizeError(redactedStderr || redactedStdout) || `exit=${boot.exitCode}`)),
    };
    if (boot.status !== 'ok') errors.push(`boot: ${row.boot.error}`);
    if (boot.status === 'ok' && row.boot.forcedKill) warnings.push('boot: graceful shutdown required SIGKILL');
  }

  row.status = derivedRowStatus(row.install.status, row.dump.status, row.boot.status, noBoot);
  row.finishedAt = new Date().toISOString();
  return finalizeRow(row, evDir, outDir);
}

function finalizeRow(row, evDir, outDir) {
  row.evidenceDigest = evidenceDigest(row.evidence);
  // Persist a per-row JSON snapshot without the rowSha256 field, then hash it.
  fs.mkdirSync(evDir, { recursive: true });
  const snapshotPath = path.join(evDir, 'row.json');
  fs.writeFileSync(snapshotPath, `${JSON.stringify(row, null, 2)}\n`);
  row.evidence.rowJson = {
    file: `evidence/${path.basename(evDir)}/row.json`,
    sha256: sha256(fs.readFileSync(snapshotPath)),
  };
  row.evidenceDigest = evidenceDigest(row.evidence);
  return row;
}

// ---------------------------------------------------------------------------
// Dry run + metadata
// ---------------------------------------------------------------------------

function runtimePlan(opts) {
  if (opts.runtimeBin) return { source: 'explicit', bin: opts.runtimeBin, note: 'use this dsh executable' };
  if (opts.bootstrapRuntime) {
    return {
      source: 'bootstrap-npm',
      command: `npm install --no-audit --no-fund --prefix <workdir>/runtime @deepseek-ai/dsh@${opts.dshVersion}`,
      bin: '<workdir>/runtime/node_modules/.bin/dsh',
    };
  }
  return { source: process.env.HCB_DSH_BIN ? 'env' : 'path', bin: process.env.HCB_DSH_BIN || 'dsh' };
}

function buildDryRunPlan(opts, plugins, meta) {
  const plan = {
    dryRun: true,
    runtime: runtimePlan(opts),
    template: opts.template,
    bootEnabled: !opts.noBoot,
    checkpoint: opts.checkpoint,
    modelCalls: false,
    isolation: 'one fresh DSH_HOME per row under a mkdtemp work root; system ~/.dsh is not written',
    timeouts: {
      installMs: opts.installTimeoutMs,
      dumpMs: opts.dumpTimeoutMs,
      bootMs: opts.bootTimeoutMs,
      bootSettleMs: opts.bootSettleMs,
    },
    pluginCount: plugins.length,
    coreCount: plugins.filter((p) => p.role === 'core').length,
    controlCount: plugins.filter((p) => p.role === 'control').length,
    plugins: plugins.map((plugin) => {
      const addArgs = ['plugin', '--profile', 'hcb', 'add', plugin.spec, ...plugin.installArgs, ...plugin.allowBuilds.map((n) => `--allow-build=${n}`)];
      const base = `<workdir>/rows/${plugin.id}`;
      return {
        id: plugin.id,
        role: plugin.role,
        class: plugin.class,
        spec: plugin.spec,
        allowBuilds: plugin.allowBuilds,
        selection: plugin.selection,
        steps: [
          { step: 'profile-init', cmd: `DSH_HOME=${base}/dsh-home <dsh> --profile hcb --from-default-profile ${opts.template} --dump-config` },
          { step: 'install', cmd: `DSH_HOME=${base}/dsh-home <dsh> ${addArgs.join(' ')}` },
          { step: 'dump', cmd: `DSH_HOME=${base}/dsh-home <dsh> --profile hcb --dump-config` },
          ...(opts.noBoot || opts.template !== 'web'
            ? [{ step: 'boot', cmd: 'skipped (--no-boot or non-web template)' }]
            : [{ step: 'boot', cmd: `DSH_HOME=${base}/dsh-home <dsh> --profile hcb --no-open --port 0  # expect "dsh web: http://..."` }]),
        ],
      };
    }),
    notes: [
      'Each row installs the plugin as a bundle into a web-template profile.',
      'dump-config checks layer composition; boot smokes the full Loader tree via the web startup line.',
      'No model/API call is made. Control rows document expected compatibility/build-gate refusals.',
    ],
    selectionNotes: meta.notes || null,
  };
  return plan;
}

function printDryRun(plan) {
  const lines = [];
  lines.push('HCB runtime matrix — DRY RUN (no filesystem/network/runtime side effects)');
  lines.push(`runtime: ${plan.runtime.source} ${plan.runtime.bin}${plan.runtime.command ? `  (${plan.runtime.command})` : ''}`);
  lines.push(`template: ${plan.template}; boot: ${plan.bootEnabled ? 'enabled' : 'disabled'}; model calls: none`);
  lines.push(`plugins: ${plan.pluginCount} (core=${plan.coreCount}, control=${plan.controlCount})`);
  lines.push(`timeouts: install=${plan.timeouts.installMs}ms dump=${plan.timeouts.dumpMs}ms boot=${plan.timeouts.bootMs}ms settle=${plan.timeouts.bootSettleMs}ms`);
  lines.push('');
  for (const plugin of plan.plugins) {
    lines.push(`${plugin.id}  [${plugin.role}/${plugin.class}]  ${plugin.spec}${plugin.allowBuilds.length ? `  allowBuilds=${plugin.allowBuilds.join(',')}` : ''}`);
    for (const step of plugin.steps) lines.push(`    ${step.step.padEnd(12)} ${step.cmd}`);
  }
  lines.push('');
  lines.push('Selection:');
  for (const note of plan.notes) lines.push(`  - ${note}`);
  process.stdout.write(`${lines.join('\n')}\n`);
}

async function collectEnvironmentMetadata(runtime, probe, opts) {
  let pnpmVersion = null;
  let npmVersion = null;
  let registry = null;
  try { pnpmVersion = await readToolVersion('pnpm', ['--version']); } catch { /* optional */ }
  try { npmVersion = await readToolVersion('npm', ['--version']); } catch { /* optional */ }
  try { registry = await readToolVersion('npm', ['config', 'get', 'registry']); } catch { /* optional */ }
  const osLabel = `${os.platform()} ${os.release()} ${os.arch()}`;
  return {
    generatedAt: new Date().toISOString(),
    runtime: {
      source: runtime.source,
      bin: runtime.display,
      version: probe.version,
      versionExitCode: probe.exitCode,
      versionCommand: `${runtime.display} --version`,
      bootstrap: runtime.bootstrap,
    },
    dshVersion: probe.version || opts.dshVersion,
    node: process.version,
    nodeExecPath: process.execPath,
    os: osLabel,
    platform: os.platform(),
    kernel: os.release(),
    arch: os.arch(),
    osVersion: typeof os.version === 'function' ? os.version() : null,
    pnpmVersion,
    npmVersion,
    npmRegistry: registry,
    template: opts.template,
    bootEnabled: !opts.noBoot,
    modelCalls: 'none (install + dump-config + web boot only; model credentials stripped from child env)',
    isolation: 'one isolated DSH_HOME per plugin under a fresh mkdtemp work root; system ~/.dsh untouched',
  };
}

function summarizeMatrix(rows) {
  const count = (fn) => rows.filter(fn).length;
  return {
    total: rows.length,
    core: count((row) => row.role === 'core'),
    control: count((row) => row.role === 'control'),
    installOk: count((row) => row.install.status === 'ok'),
    dumpOk: count((row) => row.dump.status === 'ok'),
    bootOk: count((row) => row.boot.status === 'ok'),
    bootFailed: count((row) => ['failed', 'timeout'].includes(row.boot.status)),
    bootSkipped: count((row) => row.boot.status === 'skipped'),
    passed: count((row) => row.status === 'pass'),
    partial: count((row) => row.status === 'partial'),
    failed: count((row) => row.status === 'fail'),
    corePassed: count((row) => row.role === 'core' && row.status === 'pass'),
    coreFailed: count((row) => row.role === 'core' && row.status !== 'pass'),
  };
}

function printSummary(matrix) {
  const s = matrix.summary;
  const lines = [];
  lines.push('');
  lines.push(`HCB ${matrix.environment.dshVersion} runtime matrix: ${s.total} rows (core=${s.core}, control=${s.control})`);
  lines.push(`install ok=${s.installOk}, dump ok=${s.dumpOk}, boot ok=${s.bootOk} (failed=${s.bootFailed}, skipped=${s.bootSkipped})`);
  lines.push(`pass=${s.passed}, partial=${s.partial}, fail=${s.failed}, corePassed=${s.corePassed}/${s.core}`);
  lines.push('');
  for (const row of matrix.rows) {
    const version = row.resolved?.version || row.install?.attemptedVersion || row.requestedVersion || '?';
    lines.push(`  ${row.status.padEnd(19)} ${row.id.padEnd(38)} ${row.name}@${version}  install=${row.install.status}${row.install.durationMs != null ? `(${row.install.durationMs}ms)` : ''} dump=${row.dump.status} boot=${row.boot.status}${row.boot.startupMs != null ? `(${row.boot.startupMs}ms)` : ''}`);
    for (const error of row.errors.slice(0, 1)) lines.push(`      ! ${error.split('\n')[0].slice(0, 180)}`);
  }
  process.stdout.write(`${lines.join('\n')}\n`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(argv = process.argv.slice(2)) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`run.mjs: ${error.message}\n`);
    return 2;
  }
  if (opts.help) {
    process.stdout.write(`${usage()}\n`);
    return 0;
  }
  let loaded;
  let plugins;
  try {
    loaded = loadPlugins(opts.plugins);
    plugins = filterPlugins(loaded.plugins, opts.only);
  } catch (error) {
    process.stderr.write(`run.mjs: ${error.message}\n`);
    return 2;
  }
  if (plugins.length === 0) {
    process.stderr.write('run.mjs: plugin list is empty\n');
    return 2;
  }
  if (opts.dryRun) {
    const plan = buildDryRunPlan(opts, plugins, loaded.meta);
    if (opts.json) process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`);
    else printDryRun(plan);
    return 0;
  }

  const runStarted = Date.now();
  const outDir = path.resolve(opts.out);
  fs.mkdirSync(outDir, { recursive: true });
  const evidenceRoot = path.join(outDir, 'evidence');
  // Evidence is owned by this runner; only clear the directory this script writes.
  if (fs.existsSync(evidenceRoot) && path.dirname(path.resolve(evidenceRoot)) === outDir && path.basename(evidenceRoot) === 'evidence') {
    fs.rmSync(evidenceRoot, { recursive: true, force: true });
  }
  fs.mkdirSync(evidenceRoot, { recursive: true });

  const workDir = opts.workDir
    ? path.resolve(opts.workDir)
    : fs.mkdtempSync(path.join(os.tmpdir(), 'hcb030-'));
  fs.mkdirSync(workDir, { recursive: true });
  process.stderr.write(`[run] DSH_HOME roots: ${workDir}/rows/<id>/dsh-home (isolated per row)\n`);
  process.stderr.write(`[run] evidence: ${evidenceRoot}\n`);

  let runtimeInfo;
  try {
    runtimeInfo = await resolveRuntime(opts, workDir, evidenceRoot);
  } catch (error) {
    process.stderr.write(`run.mjs: ${error.message}\n`);
    if (!opts.keepWork && !opts.workDir) safeRemoveTempWork(workDir);
    return 1;
  }
  const { runtime, probe } = runtimeInfo;
  if (probe.version !== opts.dshVersion) {
    process.stderr.write(`[warn] runtime version ${probe.version ?? '<unknown>'} does not equal requested ${opts.dshVersion}\n`);
  }
  const environment = await collectEnvironmentMetadata(runtime, probe, opts);

  const ctx = {
    runtime,
    workDir,
    evidenceRoot,
    outDir,
    template: opts.template,
    noBoot: opts.noBoot,
    timeouts: {
      init: opts.dumpTimeoutMs,
      install: opts.installTimeoutMs,
      dump: opts.dumpTimeoutMs,
      boot: opts.bootTimeoutMs,
      settle: opts.bootSettleMs,
    },
  };

  const rows = [];
  let fatalError = null;
  const matrixPath = path.join(outDir, 'matrix.json');
  const buildMatrix = (currentRows, inProgress) => ({
    schema: 'hcb-runtime-matrix/0.3.0-mvp/1',
    task: `HCB ${opts.dshVersion} runtime-tested slice`,
    generatedAt: new Date().toISOString(),
    runDurationMs: Date.now() - runStarted,
    ...(inProgress ? { inProgress: true } : {}),
    environment,
    method: {
      isolation: 'fresh DSH_HOME per row; fresh web-template profile per row; empty temp cwd per row',
      steps: [
        'profile-init: dsh --profile hcb --from-default-profile web --dump-config',
        'install: dsh plugin --profile hcb add <spec> [--allow-build=...]',
        'dump: dsh --profile hcb --dump-config (assert # == <package> layer present)',
        'boot: dsh --profile hcb --no-open --port 0; wait for "dsh web: http://..." after the Loader tree mounts, settle, then SIGTERM',
      ],
      bootAssertion: 'web startup line observed and process still alive after settle window; startup line is documented as printed after the complete Loader tree mounts',
      modelCalls: 'none; model API key environment variables are removed from child processes; no task or provider request is issued',
      buildScripts: 'pnpm blocks dependency build scripts by default. Plugins that need it declare allowBuilds in plugins.json and the exact pnpm --allow-build flags are recorded per row. Controls without allowBuilds document the default refusal.',
      redaction: 'web startup token, Bearer tokens and common API-key shapes are redacted before evidence is written',
      limitation: 'A passing boot proves install + layer composition + Loader-tree mount on the tested Linux host; it does not exercise plugin features, credentials, connectors against real SaaS services, or model-backed behavior.',
    },
    runtime: {
      ...environment.runtime,
      workDir: opts.keepWork || opts.workDir ? workDir : '<auto mkdtemp; cleaned after run>',
      workDirCleaned: !(opts.keepWork || opts.workDir),
    },
    selection: {
      file: path.relative(outDir, opts.plugins) || path.basename(opts.plugins),
      notes: loaded.meta.notes || null,
      observedAt: loaded.meta.observedAt || null,
    },
    summary: summarizeMatrix(currentRows),
    rows: currentRows,
    ...(fatalError ? { fatalError: fatalError.message } : {}),
  });
  const checkpoint = () => {
    if (!opts.checkpoint) return;
    fs.writeFileSync(matrixPath, `${JSON.stringify(buildMatrix(rows, true), null, 2)}\n`);
  };
  for (let i = 0; i < plugins.length; i++) {
    const plugin = plugins[i];
    process.stderr.write(`[${i + 1}/${plugins.length}] ${plugin.id} (${plugin.spec}) ...\n`);
    try {
      const row = await runRow(plugin, ctx);
      rows.push(row);
      process.stderr.write(`      -> ${row.status} (install=${row.install.status}, dump=${row.dump.status}, boot=${row.boot.status})\n`);
    } catch (error) {
      fatalError = error;
      process.stderr.write(`      -> runner error: ${error.stack || error.message}\n`);
      rows.push({
        id: plugin.id,
        role: plugin.role,
        class: plugin.class,
        spec: plugin.spec,
        name: plugin.name,
        status: 'error',
        errors: [`runner: ${error.message}`],
        install: { status: 'error' },
        dump: { status: 'error' },
        boot: { status: 'error' },
        evidence: {},
      });
    }
    checkpoint();
  }

  const matrix = buildMatrix(rows, false);
  fs.writeFileSync(matrixPath, `${JSON.stringify(matrix, null, 2)}\n`);

  if (!opts.keepWork && !opts.workDir) safeRemoveTempWork(workDir);
  else process.stderr.write(`[run] kept work dir: ${workDir}\n`);

  if (opts.json) process.stdout.write(`${JSON.stringify(matrix, null, 2)}\n`);
  else {
    printSummary(matrix);
    process.stdout.write(`\nmatrix written to ${matrixPath}\n`);
    process.stdout.write(`evidence written under ${evidenceRoot}\n`);
  }

  if (fatalError) return 1;
  if (opts.strict && rows.some((row) => row.role === 'core' && row.status !== 'pass')) return 1;
  return 0;
}

function safeRemoveTempWork(workDir) {
  const resolved = path.resolve(workDir);
  const tmpRoot = path.resolve(os.tmpdir());
  if (path.dirname(resolved) !== tmpRoot || !path.basename(resolved).startsWith('hcb030-')) {
    process.stderr.write(`[warn] refusing to remove non-runner work dir: ${resolved}\n`);
    return;
  }
  try {
    fs.rmSync(resolved, { recursive: true, force: true });
  } catch (error) {
    process.stderr.write(`[warn] could not remove ${resolved}: ${error.message}\n`);
  }
}

export {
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
};

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  main().then((code) => {
    process.exitCode = code;
  }).catch((error) => {
    process.stderr.write(`run.mjs: fatal: ${error.stack || error.message}\n`);
    process.exitCode = 1;
  });
}
