#!/usr/bin/env node
/**
 * Writer Studio local runner: answers AI calls with Claude Code / Codex CLI on this Mac.
 *
 *   RUNNER_URL=https://rebuildwriterstudiotool-production.up.railway.app \
 *   LOCAL_RUNNER_TOKEN=<same value as on Railway> \
 *   node scripts/local-runner.mjs
 *
 * The number of calls run at once follows Settings › Pipeline › Max parallel (sent back on every heartbeat).
 * As a launchd service (kept running, restartable from Settings): scripts/install-runner-service.sh.
 * Optional: RUNNER_CONCURRENCY (start value until the first heartbeat answers, default 2), CLAUDE_BIN, CODEX_BIN.
 * Only outbound HTTPS to RUNNER_URL; no port is opened on the Mac.
 * Each call runs in a fresh empty temp folder with tools, MCP servers and user config turned off where the CLI
 * allows it, because prompts carry uploaded documents that must never act on this machine.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = (process.env.RUNNER_URL ?? '').replace(/\/$/, '');
const TOKEN = process.env.LOCAL_RUNNER_TOKEN ?? '';
let target = Math.max(1, Math.min(5, Number(process.env.RUNNER_CONCURRENCY) || 2));
/** Claude Desktop ships Claude Code inside its support folder; use the newest copy when `claude` is not on PATH. */
function desktopClaude() {
  const root = path.join(os.homedir(), 'Library/Application Support/Claude/claude-code');
  try {
    const found = fs.readdirSync(root).flatMap(v => { try { return fs.readdirSync(path.join(root, v)).map(h => path.join(root, v, h, 'claude.app/Contents/MacOS/claude')); } catch { return []; } })
      .filter(f => fs.existsSync(f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    return found[0];
  } catch { return undefined; }
}
const onPath = bin => spawnSync(bin, ['--version'], { stdio: 'ignore' }).status === 0;
const fixedClaude = process.env.CLAUDE_BIN || (onPath('claude') ? 'claude' : '');
let desktopPath = fixedClaude ? '' : desktopClaude() ?? '';
// Claude Desktop updates delete the old version folder, so the desktop copy is looked up again once it is gone.
function claudeBin() {
  if (fixedClaude) return fixedClaude;
  if (!desktopPath || !fs.existsSync(desktopPath)) desktopPath = desktopClaude() ?? desktopPath;
  return desktopPath || 'claude';
}
const BIN = { get claude() { return claudeBin(); }, codex: process.env.CODEX_BIN || 'codex' };
const CALL_TIMEOUT_MS = 18 * 60_000;
const STARTED_AT = Date.now();
// Set by scripts/runner-service.sh: launchd restarts the runner when it exits, so a restart from Settings is safe.
const SUPERVISED = process.env.RUNNER_SUPERVISED === '1';
let draining = false;

if (!BASE || TOKEN.length < 32) {
  console.error('Set RUNNER_URL and LOCAL_RUNNER_TOKEN (32+ characters, same as on Railway).');
  process.exit(1);
}

// A CLI counts only when it is installed and signed in, so the backend never sends it work it cannot do.
const signedIn = { claude: bin => /"loggedIn":\s*true/.test(spawnSync(bin, ['auth', 'status'], { encoding: 'utf8' }).stdout ?? ''), codex: bin => spawnSync(bin, ['login', 'status'], { encoding: 'utf8' }).status === 0 };
const clis = Object.entries(BIN).filter(([name, bin]) => onPath(bin) && signedIn[name](bin)).map(([name]) => name);
if (!clis.length) { console.error('No signed-in claude or codex CLI found. Run `claude auth login` or `codex login` first.'); process.exit(1); }
console.log(`Writer Studio runner → ${BASE} · CLIs: ${clis.join(', ')}`);

const headers = { authorization: `Bearer ${TOKEN}`, 'x-runner-clis': clis.join(','), 'x-runner-started': String(STARTED_AT), 'x-runner-supervised': SUPERVISED ? '1' : '0', 'content-type': 'application/json' };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function run(bin, args, input, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('CLI timed out')); }, CALL_TIMEOUT_MS);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => { clearTimeout(timer); code === 0 ? resolve(out) : reject(new Error(`${path.basename(bin)} exited ${code}: ${err.trim().slice(-400)}`)); });
    child.stdin.end(input);
  });
}

async function callClaude(job, dir) {
  // A web job (SEO research) gets WebSearch and nothing else; every other job gets no tool at all.
  const tools = job.web ? ['--tools', 'WebSearch', '--allowedTools', 'WebSearch'] : ['--tools', ''];
  const args = ['-p', '--output-format', 'json', ...tools, '--strict-mcp-config', '--no-session-persistence', '--disable-slash-commands', '--setting-sources', '', '--system-prompt', job.systemPrompt || 'You are a precise writing assistant.'];
  if (job.model) args.push('--model', job.model);
  // Claude Code reasoning effort (low | medium | high), set by the model choice in Settings.
  if (job.effort) args.push('--effort', job.effort);
  const parsed = JSON.parse(await run(BIN.claude, args, job.prompt, dir));
  if (parsed.is_error) throw new Error(String(parsed.result ?? 'Claude returned an error').slice(0, 400));
  const u = parsed.usage ?? {};
  return {
    content: String(parsed.result ?? ''),
    usage: { inputTokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), cachedInputTokens: u.cache_read_input_tokens ?? 0, outputTokens: u.output_tokens ?? 0 },
  };
}

async function callCodex(job, dir) {
  const outFile = path.join(dir, 'answer.txt');
  const args = [...(job.web ? ['--search'] : []), 'exec', '--json', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--sandbox', 'read-only',
    '--disable', 'apps', '--disable', 'browser_use', '--disable', 'computer_use', '-C', dir, '-o', outFile];
  if (job.model) args.push('-m', job.model);
  args.push('-');
  // Codex has no system-prompt flag: the system text leads the prompt.
  const input = [`SYSTEM INSTRUCTIONS:\n${job.systemPrompt}`, job.web ? 'Use only web search. Do not run commands or read files.' : 'Answer directly from the text below. Do not run commands, read files or use tools.', job.prompt].join('\n\n');
  const events = await run(BIN.codex, args, input, dir);
  let usage = { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 };
  for (const line of events.split('\n')) {
    try {
      const e = JSON.parse(line);
      if (e.type === 'turn.completed' && e.usage) usage = { inputTokens: e.usage.input_tokens ?? 0, cachedInputTokens: e.usage.cached_input_tokens ?? 0, outputTokens: (e.usage.output_tokens ?? 0) + (e.usage.reasoning_output_tokens ?? 0) };
    } catch { /* not a JSON event line */ }
  }
  return { content: fs.readFileSync(outFile, 'utf8'), usage };
}

async function worker(n) {
  for (;;) {
    // Fewer workers wanted: the highest-numbered ones leave between jobs, never in the middle of one.
    // A restart from Settings: every worker leaves after its current call; the last one out exits and launchd starts a fresh runner.
    if (n > target || draining) {
      workers.delete(n);
      if (draining && !workers.size) { console.log('Restarting (requested from Settings)'); process.exit(0); }
      return;
    }
    let job;
    try {
      const res = await fetch(`${BASE}/runner/next`, { headers, signal: AbortSignal.timeout(40_000) });
      if (res.status === 204) continue;
      if (res.status === 401) { console.error('Runner token rejected by the backend.'); process.exit(1); }
      if (!res.ok) throw new Error(`poll ${res.status}`);
      job = await res.json();
    } catch (error) {
      console.error(`[${n}] poll failed: ${error.message}; retrying in 5s`);
      await sleep(5000);
      continue;
    }
    const started = Date.now();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'writer-runner-'));
    let body;
    try {
      body = await (job.cli === 'codex' ? callCodex : callClaude)(job, dir);
      console.log(`[${n}] ${job.cli}${job.model ? ':' + job.model : ''}${job.effort ? '/' + job.effort : ''} done in ${Math.round((Date.now() - started) / 1000)}s · out ${body.usage.outputTokens} tok`);
    } catch (error) {
      body = { error: error.message };
      console.error(`[${n}] ${job.cli} failed: ${error.message}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    await fetch(`${BASE}/runner/result/${job.id}`, { method: 'POST', headers, body: JSON.stringify(body) }).catch(e => console.error(`[${n}] could not send result: ${e.message}`));
  }
}

const workers = new Set();
function ensureWorkers() {
  for (let n = 1; n <= target; n++) if (!workers.has(n)) { workers.add(n); worker(n); }
}
// Heartbeat apart from the workers: busy workers do not poll, and the backend must still see the Mac online.
// Its answer carries the worker count from Settings › Pipeline › Max parallel.
async function heartbeat() {
  try {
    const res = await fetch(`${BASE}/runner/heartbeat`, { method: 'POST', headers: { ...headers, 'x-runner-concurrency': String(target) }, signal: AbortSignal.timeout(10_000) });
    const answer = res.ok && res.status !== 204 ? await res.json() : {};
    if (answer.restart && SUPERVISED && !draining) { draining = true; console.log('Restart requested: finishing the calls in progress'); return; }
    const wanted = Number(answer.concurrency);
    if (Number.isFinite(wanted) && wanted >= 1 && wanted <= 5 && wanted !== target) {
      console.log(`Workers ${target} → ${wanted} (Settings › Pipeline › Max parallel)`);
      target = wanted;
    }
  } catch { /* offline or older backend: keep the current count */ }
  if (!draining) ensureWorkers();
}
await heartbeat();
console.log(`${target} at a time`);
setInterval(heartbeat, 15_000);
