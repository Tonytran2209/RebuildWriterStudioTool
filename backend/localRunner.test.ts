import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { localRunnerRouter, resetLocalRunner, runOnLocalRunner, runnerStatus, runnerTarget } from './localRunner.ts'
import { getAvailableProviders } from './providers.ts'

const TOKEN = 'x'.repeat(40)

async function server() {
  process.env.LOCAL_RUNNER_TOKEN = TOKEN
  resetLocalRunner()
  const app = express()
  app.use(express.json())
  app.use('/runner', localRunnerRouter())
  const http = app.listen(0)
  await new Promise(r => http.once('listening', r))
  const base = `http://127.0.0.1:${(http.address() as any).port}/runner`
  return { base, close: () => new Promise(r => http.close(r)) }
}
const auth = (clis = 'codex') => ({ authorization: `Bearer ${TOKEN}`, 'x-runner-clis': clis, 'content-type': 'application/json' })

test('model ids map to a CLI and its model', () => {
  assert.deepEqual(runnerTarget('claude-cli', 'claude-cli-sonnet'), { cli: 'claude', model: 'sonnet' })
  assert.deepEqual(runnerTarget('codex-cli', 'codex-cli'), { cli: 'codex' })
  assert.deepEqual(runnerTarget('codex-cli', 'codex-cli-gpt-6.2-sol'), { cli: 'codex', model: 'gpt-6.2-sol' })
  assert.deepEqual(runnerTarget('codex-cli', 'codex-cli-gpt-6.1-sol'), { cli: 'codex', model: 'gpt-6.1-sol' })
  assert.deepEqual(runnerTarget('codex-cli', 'codex-cli-gpt-6-luna'), { cli: 'codex', model: 'gpt-6-luna' })
  assert.deepEqual(runnerTarget('claude-cli', 'claude-cli-opus'), { cli: 'claude', model: 'opus' })
  assert.deepEqual(runnerTarget('claude-cli', 'claude-cli-opus-5-5-low'), { cli: 'claude', model: 'claude-opus-5-5', effort: 'low' })
  assert.deepEqual(runnerTarget('claude-cli', 'claude-cli-opus-5-5-medium'), { cli: 'claude', model: 'claude-opus-5-5', effort: 'medium' })
  assert.deepEqual(runnerTarget('claude-cli', 'claude-cli-opus-5-5-high'), { cli: 'claude', model: 'claude-opus-5-5', effort: 'high' })
  assert.deepEqual(runnerTarget('claude-cli', 'claude-cli-sonnet-5-5-medium'), { cli: 'claude', model: 'claude-sonnet-5-5', effort: 'medium' })
  assert.deepEqual(runnerTarget('claude-cli', 'claude-cli-haiku-5-5-low'), { cli: 'claude', model: 'claude-haiku-5-5', effort: 'low' })
  assert.deepEqual(runnerTarget('claude-cli', 'claude-cli-fable-5-2-low'), { cli: 'claude', model: 'claude-fable-5-2', effort: 'low' })
})

test('runner: wrong token is refused, offline runner fails fast, a polled job round-trips', async () => {
  const s = await server()
  try {
    assert.equal((await fetch(`${s.base}/next`, { headers: { authorization: 'Bearer wrong' } })).status, 401)
    await assert.rejects(runOnLocalRunner({ cli: 'codex', systemPrompt: '', prompt: 'hi', jsonMode: false }, { graceMs: 0 }), /offline/)
    assert.equal(getAvailableProviders()['codex-cli'], true)

    // The runner polls first (heartbeat), then a job arrives while it waits.
    const poll = fetch(`${s.base}/next`, { headers: auth() })
    await new Promise(r => setTimeout(r, 50))
    assert.equal(runnerStatus().online, true)
    await assert.rejects(runOnLocalRunner({ cli: 'claude', systemPrompt: '', prompt: 'hi', jsonMode: false }), /no claude CLI/)
    const answer = runOnLocalRunner({ cli: 'codex', systemPrompt: 'sys', prompt: 'say ok', jsonMode: true })
    const job = await (await poll).json()
    assert.equal(job.prompt, 'say ok')
    await fetch(`${s.base}/result/${job.id}`, { method: 'POST', headers: auth(), body: JSON.stringify({ content: '{"ok":true}', usage: { inputTokens: 10, outputTokens: 2 } }) })
    assert.deepEqual(await answer, { content: '{"ok":true}', usage: { inputTokens: 10, outputTokens: 2 } })

    // A runner-side error reaches the caller; an unknown job id is 404.
    const failing = assert.rejects(runOnLocalRunner({ cli: 'codex', systemPrompt: '', prompt: 'x', jsonMode: false }), /Mac runner: codex exited 1/)
    const queued = await (await fetch(`${s.base}/next`, { headers: auth() })).json()
    await fetch(`${s.base}/result/${queued.id}`, { method: 'POST', headers: auth(), body: JSON.stringify({ error: 'codex exited 1' }) })
    await failing
    assert.equal((await fetch(`${s.base}/result/nope`, { method: 'POST', headers: auth(), body: '{}' })).status, 404)

    // No answer in time: the caller fails and the job leaves the queue.
    await assert.rejects(runOnLocalRunner({ cli: 'codex', systemPrompt: '', prompt: 'slow', jsonMode: false }, { timeoutMs: 30 }), /did not answer/)
    assert.equal(runnerStatus().queued, 0)
  } finally {
    resetLocalRunner()
    await s.close()
    delete process.env.LOCAL_RUNNER_TOKEN
  }
})

test('runner routes are hidden when no token is configured', async () => {
  const s = await server()
  delete process.env.LOCAL_RUNNER_TOKEN
  try { assert.equal((await fetch(`${s.base}/next`)).status, 404) } finally { await s.close() }
})

test('SEO research on a Mac CLI model is a web job and keeps the sourced-keyword checks', async () => {
  const { researchSeoKeywords } = await import('./seoResearch.ts')
  const s = await server()
  try {
    const poll = fetch(`${s.base}/next`, { headers: auth('claude') })
    await new Promise(r => setTimeout(r, 50))
    const research = researchSeoKeywords(['medical animation'], 5, { provider: 'claude-cli', id: 'claude-cli-sonnet' })
    const job = await (await poll).json()
    assert.equal(job.web, true)
    assert.equal(job.cli, 'claude')
    const items = ['a', 'b', 'c', 'd', 'e'].map(k => ({ keyword: `kw ${k}`, intent: 'commercial', sources: [`https://example.com/${k}`], marketEvidence: 'seen in results' }))
    await fetch(`${s.base}/result/${job.id}`, { method: 'POST', headers: auth('claude'), body: JSON.stringify({ content: JSON.stringify(items), usage: { inputTokens: 5, outputTokens: 5 } }) })
    const result = await research
    assert.equal(result.keywords.length, 5)
    assert.equal(result.keywords[0].source, 'cli_web_search')
  } finally {
    resetLocalRunner()
    await s.close()
    delete process.env.LOCAL_RUNNER_TOKEN
  }
})

test('runner: a heartbeat keeps it online while workers are busy, and a call waits for a runner that comes back', async () => {
  const s = await server()
  try {
    // Offline at first: the call waits, then the runner's heartbeat arrives and a worker takes the job.
    const answer = runOnLocalRunner({ cli: 'claude', systemPrompt: '', prompt: 'late', jsonMode: false }, { graceMs: 5000 })
    await new Promise(r => setTimeout(r, 300))
    assert.equal((await fetch(`${s.base}/heartbeat`, { method: 'POST', headers: auth('claude') })).status, 200)
    assert.equal(runnerStatus().online, true)
    await new Promise(r => setTimeout(r, 1200))
    const job = await (await fetch(`${s.base}/next`, { headers: auth('claude') })).json()
    assert.equal(job.prompt, 'late')
    await fetch(`${s.base}/result/${job.id}`, { method: 'POST', headers: auth('claude'), body: JSON.stringify({ content: 'ok' }) })
    assert.equal((await answer).content, 'ok')
  } finally {
    resetLocalRunner()
    await s.close()
    delete process.env.LOCAL_RUNNER_TOKEN
  }
})

test('runner worker count follows the configured Max parallel and is reported back', async () => {
  process.env.LOCAL_RUNNER_TOKEN = TOKEN
  resetLocalRunner()
  const app = express()
  app.use(express.json())
  app.use('/runner', localRunnerRouter(async () => 3))
  const http = app.listen(0)
  await new Promise(r => http.once('listening', r))
  try {
    const res = await fetch(`http://127.0.0.1:${(http.address() as any).port}/runner/heartbeat`, { method: 'POST', headers: { ...auth('claude'), 'x-runner-concurrency': '2' } })
    assert.deepEqual(await res.json(), { concurrency: 3, restart: false })
    assert.equal(runnerStatus().workers, 2)
  } finally {
    resetLocalRunner()
    await new Promise(r => http.close(r))
    delete process.env.LOCAL_RUNNER_TOKEN
  }
})

test('restart from Settings: only a supervised online runner gets it, and it clears once the runner restarts', async () => {
  const { requestRunnerRestart } = await import('./localRunner.ts')
  const s = await server()
  const beat = async (started: number, supervised: string) => (await fetch(`${s.base}/heartbeat`, { method: 'POST', headers: { ...auth('claude'), 'x-runner-started': String(started), 'x-runner-supervised': supervised } })).json()
  try {
    assert.throws(() => requestRunnerRestart(), /offline/)
    assert.equal((await beat(1000, '0')).restart, false)
    assert.throws(() => requestRunnerRestart(), /not running as a service/)
    assert.equal((await beat(1000, '1')).restart, false)
    assert.equal(requestRunnerRestart().restarting, true)
    assert.equal((await beat(1000, '1')).restart, true)
    // The fresh process reports a later start time: no more restart, status back to normal.
    assert.equal((await beat(Date.now() + 1, '1')).restart, false)
    assert.equal(runnerStatus().restarting, false)
  } finally {
    resetLocalRunner()
    await s.close()
    delete process.env.LOCAL_RUNNER_TOKEN
  }
})

test('SEO research log lists its seed keywords and the pages web search cited', async () => {
  const { webResearchTraceSources } = await import('./seoResearch.ts')
  const trace = webResearchTraceSources(['medical animation', '3d'], [{ sources: ['https://a.com/x', 'https://b.com'] }, { sources: ['https://a.com/x'] }, {}])
  assert.deepEqual(trace.sources, ['Seed · medical animation', 'Seed · 3d', 'https://a.com/x', 'https://b.com'])
  assert.equal(trace.rules.length, 1)
})
