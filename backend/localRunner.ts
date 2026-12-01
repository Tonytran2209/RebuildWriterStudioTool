import crypto from 'node:crypto';
import express from 'express';

/**
 * Local runner: AI calls answered by Claude Code / Codex CLI on the owner's Mac.
 * The Mac polls this backend over HTTPS (no inbound port); the backend never reaches into the Mac.
 * shortcut: the queue lives in memory, so a backend restart drops jobs in flight (their callers fail with it);
 * move it to Postgres if the backend ever runs more than one instance.
 */
export type RunnerCli = 'claude' | 'codex';
/** `web`: the only tool a job may get is web search (SEO research); every other job runs with no tools. */
export type RunnerEffort = 'low' | 'medium' | 'high';
export interface RunnerJob { id: string; cli: RunnerCli; model?: string; effort?: RunnerEffort; systemPrompt: string; prompt: string; jsonMode: boolean; web?: boolean }
export interface RunnerResult { content: string; usage?: { inputTokens: number; outputTokens: number; cachedInputTokens?: number }; error?: string }

const ONLINE_MS = 45_000;
const POLL_WAIT_MS = 25_000;
const JOB_TIMEOUT_MS = 20 * 60_000;
// A backend restart (deploy) or a network blip forgets the runner for a few seconds; wait this long before failing.
const OFFLINE_GRACE_MS = 2 * 60_000;

const queue: RunnerJob[] = [];
const pending = new Map<string, { resolve: (r: RunnerResult) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
const pollers: Array<{ clis: Set<RunnerCli>; give: (job: RunnerJob | null) => void }> = [];
let lastSeen = 0;
let lastClis: RunnerCli[] = [];
let lastConcurrency = 0;
// Remote restart: the runner reports when it started and whether launchd supervises it (only then does exiting bring it back).
let lastStartedAt = 0;
let lastSupervised = false;
let restartRequestedAt = 0;

export function runnerConfigured() { return (process.env.LOCAL_RUNNER_TOKEN ?? '').length >= 32; }
export function runnerStatus() {
  const online = Date.now() - lastSeen < ONLINE_MS;
  return { configured: runnerConfigured(), online, clis: online ? lastClis : [], workers: online ? lastConcurrency : 0, queued: queue.length, running: pending.size - queue.length,
    supervised: online && lastSupervised, restarting: restartRequestedAt > lastStartedAt };
}

/** Settings › AI Models › Restart: the next heartbeat tells the runner to finish its calls and exit; launchd starts it again. */
export function requestRunnerRestart() {
  const status = runnerStatus();
  if (!status.online) throw new Error('Mac runner is offline: it cannot receive a restart. Start it on the Mac.');
  if (!status.supervised) throw new Error('Mac runner is not running as a service, so it would not come back after a restart. Install it with scripts/install-runner-service.sh.');
  restartRequestedAt = Date.now();
  return runnerStatus();
}

/**
 * `claude-cli-sonnet` → claude / sonnet, `codex-cli` → codex / CLI default model,
 * `claude-cli-opus-5-5-high` → claude / claude-opus-5-5 with `--effort high` (a trailing -low/-medium/-high is the effort).
 */
export function runnerTarget(provider: string, modelId: string): { cli: RunnerCli; model?: string; effort?: RunnerEffort } {
  const cli: RunnerCli = provider === 'codex-cli' ? 'codex' : 'claude';
  let model = modelId.replace(/^(claude|codex)-cli-?/, '');
  const effortMatch = cli === 'claude' ? /^(.+)-(low|medium|high)$/.exec(model) : null;
  const effort = effortMatch?.[2] as RunnerEffort | undefined;
  if (effortMatch) model = effortMatch[1];
  // A versioned family ("opus-5-5") is a full Claude model id; bare aliases ("opus", "sonnet") stay aliases.
  if (cli === 'claude' && /^(opus|sonnet|haiku|fable)-\d/.test(model)) model = `claude-${model}`;
  return { cli, ...(model ? { model } : {}), ...(effort ? { effort } : {}) };
}

export async function runOnLocalRunner(input: Omit<RunnerJob, 'id'>, options: { timeoutMs?: number; graceMs?: number } = {}): Promise<RunnerResult> {
  const timeoutMs = options.timeoutMs ?? JOB_TIMEOUT_MS;
  if (!runnerConfigured()) throw new Error('Mac runner is not set up: set LOCAL_RUNNER_TOKEN (32+ characters) on Railway.');
  const graceUntil = Date.now() + (options.graceMs ?? OFFLINE_GRACE_MS);
  while (!runnerStatus().online && Date.now() < graceUntil) await new Promise(r => setTimeout(r, 1000));
  const status = runnerStatus();
  if (!status.online) throw new Error('Mac runner is offline (waited 2 minutes). Start scripts/local-runner.mjs on the Mac, or choose an API model for this step.');
  if (!status.clis.includes(input.cli)) throw new Error(`Mac runner has no ${input.cli} CLI installed or signed in.`);
  const job: RunnerJob = { ...input, id: crypto.randomUUID() };
  return new Promise<RunnerResult>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(job.id);
      const at = queue.indexOf(job);
      if (at >= 0) queue.splice(at, 1);
      reject(new Error(`Mac runner did not answer within ${Math.round(timeoutMs / 60_000)} minutes.`));
    }, timeoutMs);
    pending.set(job.id, { resolve: result => { clearTimeout(timer); resolve(result); }, reject: error => { clearTimeout(timer); reject(error); }, timer });
    const poller = pollers.findIndex(p => p.clis.has(job.cli));
    if (poller >= 0) pollers.splice(poller, 1)[0].give(job);
    else queue.push(job);
  });
}

function takeJob(clis: Set<RunnerCli>) {
  const at = queue.findIndex(job => clis.has(job.cli));
  return at >= 0 ? queue.splice(at, 1)[0] : null;
}

function authorized(req: express.Request) {
  const token = process.env.LOCAL_RUNNER_TOKEN ?? '';
  const given = req.header('authorization')?.replace(/^Bearer\s+/i, '').trim() ?? '';
  const a = crypto.createHash('sha256').update(given).digest(), b = crypto.createHash('sha256').update(token).digest();
  return runnerConfigured() && crypto.timingSafeEqual(a, b);
}

/** Mounted at /runner, outside the user-session auth: the runner authenticates with LOCAL_RUNNER_TOKEN. */
/**
 * `concurrency`: how many calls the Mac should run at once. It follows Settings › Pipeline › Max parallel,
 * so every article running in parallel gets its own runner worker instead of waiting in the queue.
 */
export function localRunnerRouter(concurrency: () => Promise<number> = async () => 2) {
  const router = express.Router();
  router.use((req, res, next) => {
    if (!runnerConfigured()) return res.status(404).end();
    if (!authorized(req)) return res.status(401).json({ error: 'Invalid runner token.' });
    next();
  });
  // Long poll: answers with a job as soon as one is queued, or 204 after POLL_WAIT_MS. Each poll is a heartbeat.
  router.get('/next', (req, res) => {
    const clis = new Set(String(req.header('x-runner-clis') ?? '').split(',').map(s => s.trim()).filter((s): s is RunnerCli => s === 'claude' || s === 'codex'));
    lastSeen = Date.now();
    lastClis = [...clis];
    const job = takeJob(clis);
    if (job) return res.json(job);
    const entry = { clis, give: (next: RunnerJob | null) => { clearTimeout(wait); next ? res.json(next) : res.status(204).end(); } };
    const wait = setTimeout(() => { const at = pollers.indexOf(entry); if (at >= 0) pollers.splice(at, 1); lastSeen = Date.now(); entry.give(null); }, POLL_WAIT_MS);
    pollers.push(entry);
    req.on('close', () => {
      const at = pollers.indexOf(entry);
      if (at >= 0) { pollers.splice(at, 1); clearTimeout(wait); }
    });
  });
  // Sent every 15 s by the runner, apart from its workers, so long CLI calls never make it look offline.
  router.post('/heartbeat', (req, res) => {
    lastSeen = Date.now();
    lastClis = String(req.header('x-runner-clis') ?? '').split(',').map(s => s.trim()).filter((s): s is RunnerCli => s === 'claude' || s === 'codex');
    lastConcurrency = Math.max(0, Math.min(5, Number(req.header('x-runner-concurrency')) || 0));
    lastStartedAt = Number(req.header('x-runner-started')) || 0;
    lastSupervised = req.header('x-runner-supervised') === '1';
    // Cleared by itself: a runner that started after the request answers with a later start time.
    const restart = lastSupervised && restartRequestedAt > lastStartedAt;
    concurrency().then(n => res.json({ concurrency: n, restart }), () => res.json({ concurrency: 2, restart }));
  });
  router.post('/result/:id', (req, res) => {
    const waiter = pending.get(req.params.id);
    if (!waiter) return res.status(404).json({ error: 'Unknown or expired job.' });
    pending.delete(req.params.id);
    lastSeen = Date.now();
    const body = req.body ?? {};
    if (body.error) waiter.reject(new Error(`Mac runner: ${String(body.error).slice(0, 500)}`));
    else waiter.resolve({ content: String(body.content ?? ''), usage: body.usage });
    res.json({ ok: true });
  });
  return router;
}

/** Test hook: forget runner state between tests. */
export function resetLocalRunner() { queue.length = 0; pollers.length = 0; for (const p of pending.values()) clearTimeout(p.timer); pending.clear(); lastSeen = 0; lastClis = []; lastConcurrency = 0; lastStartedAt = 0; lastSupervised = false; restartRequestedAt = 0; }
