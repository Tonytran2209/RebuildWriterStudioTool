# Mac CLI runner (Claude Code / Codex)

Lets any workflow step use Claude Code CLI or Codex CLI on the owner's Mac instead of a paid API model.

## How it works

- Settings › AI Models lists "Claude Code (Mac CLI)" (`claude-cli-sonnet`, `claude-cli-opus`, Opus 5.5 at a fixed effort: `claude-cli-opus-5-5-low`, `-medium`, `-high`; Sonnet 5.5 `claude-cli-sonnet-5-5-low|medium|high`; Haiku 5.5 `claude-cli-haiku-5-5-low|medium`; Fable 5.2 `claude-cli-fable-5-2-low|medium`) and "Codex (Mac CLI)" (`codex-cli` = Codex's default model, plus fixed models `codex-cli-gpt-6.2-sol`, `codex-cli-gpt-6.1-sol`, `codex-cli-gpt-6-luna`, sent as `codex exec -m <id>`; ids from `codex debug models`, each at Codex's default reasoning level). A trailing `-low|-medium|-high` becomes Claude Code `--effort`; a versioned family (`opus-5-5`) becomes the full model id `claude-opus-5-5` (`runnerTarget`). The Mac needs the updated `scripts/local-runner.mjs` (pull and restart `npm run runner`); an older runner ignores the effort and runs the CLI default. Turn one on, then pick it for any step in Settings › Workflow AI, like any other model.
- When a step calls one of them, `generate()` (`backend/providers.ts`, `callLocalRunner`) puts the call in an in-memory queue (`backend/localRunner.ts`) and waits up to 20 minutes.
- The Mac runs `npm run runner` (`scripts/local-runner.mjs`). It long-polls `GET /runner/next` over HTTPS (25 s per poll, which is also its heartbeat), runs the CLI, and posts `POST /runner/result/:id`. No port is opened on the Mac.
- Online means a poll, heartbeat or result in the last 45 s. The runner sends `POST /runner/heartbeat` every 15 s apart from its workers, so long CLI calls never make it look offline. A call that finds the runner offline waits up to 2 minutes for it (a deploy restarts the backend and forgets the runner for a few seconds) before failing with "Mac runner is offline".
- The runner's worker count (calls at once) follows Settings › Pipeline › Max parallel (1–5, `maxParallelOf` in `backend/index.ts`): every heartbeat answers `{ concurrency }`, the runner starts more workers or lets the extra ones leave between jobs, and reports its count back (`x-runner-concurrency`, shown as "N luồng" in Settings › AI Models). `RUNNER_CONCURRENCY` is only the start value until the first heartbeat.
- `/runner/*` uses its own bearer token `LOCAL_RUNNER_TOKEN` (32+ characters), outside the user-session auth. Without the token on Railway the routes answer 404.
- The runner offers a CLI only when it is installed and signed in (`claude auth status`, `codex login status`). Without `claude` on PATH it uses the newest Claude Code bundled with Claude Desktop (`~/Library/Application Support/Claude/claude-code/<version>/<hash>/claude.app/Contents/MacOS/claude`); that copy needs its own `claude auth login --claudeai`. A Claude Desktop update deletes the old version folder, so before each call the runner looks the bundled copy up again when its path is gone (no restart needed). `CLAUDE_BIN` / `CODEX_BIN` override the paths.
- Settings › AI Models has one "Mac runner" box above the Mac CLI providers (`RunnerStatus` in `src/crm/AiSettings.tsx`, demo box rows), refreshed every 15 s while visible and by its refresh button: Connection (Online / Offline / Not set up / Restarting, and whether it runs as a service), CLI (claude / codex tags, gray when a CLI is missing), Load (workers, running, queued) and Restart (enabled only when online and supervised; otherwise says why). Each Mac CLI provider heading only shows whether its CLI is ready (from `/health` `localRunner`).

## Keeping it running, restarting from Settings

- Install once as a launchd user service: `scripts/install-runner-service.sh install`, run through `railway run … env -i … LOCAL_RUNNER_TOKEN=… RUNNER_URL=…` (exact command at the top of the script) so the token goes from Railway into the login Keychain (`writer-studio-runner`) without showing on screen. The plist `~/Library/LaunchAgents/com.writerstudio.runner.plist` starts `scripts/runner-service.sh` at login and again after any exit (`KeepAlive`, 10 s throttle); log at `~/Library/Logs/writer-studio-runner.log`. `uninstall` removes the service and the Keychain item. Stop any `npm run runner` window first, or two runners share the jobs.
- `runner-service.sh` reads the token from the Keychain, sets `RUNNER_SUPERVISED=1`, and holds `caffeinate -i` while the runner lives (idle sleep only; closing the lid still sleeps the Mac). PATH is frozen at install time: re-run install after moving node / claude / codex or rotating the token.
- Restart: Settings › AI Models › Mac runner › Restart (enabled only when the runner is online and supervised) calls `POST /api/runner/restart` (user session; 409 when offline or not a service). The next heartbeat answers `{ restart: true }`; the runner stops taking jobs, finishes the calls in progress, exits, and launchd starts a fresh one (re-reading the script and re-detecting signed-in CLIs). Heartbeats carry `x-runner-started` and `x-runner-supervised`; the request clears itself once a runner reports a later start time. `/health` `localRunner` adds `supervised` and `restarting`.
- A runner that is offline cannot hear a restart: launchd already brings back a crashed one, so offline means the Mac is asleep, off, or logged out.

## Safety on the Mac

Prompts carry uploaded documents and Content Plan text, so the CLI must not be able to act on the machine:
- every call runs in a fresh empty temp folder that is deleted afterwards;
- Claude: `-p --output-format json --tools "" --strict-mcp-config --no-session-persistence --disable-slash-commands --setting-sources ""` (no built-in tools, MCP servers, skills, saved sessions or personal settings and hooks);
- Codex: `exec --sandbox read-only --ignore-user-config --ignore-rules --ephemeral --disable apps --disable browser_use --disable computer_use`, plus an instruction not to run commands. Codex's read-only sandbox can still read files, so this relies on that instruction too.

## Limits

- `maxTokens`, `temperature` and prompt-cache breakpoints do not apply; reasoning effort applies only through the Opus 5.5 Low/Medium/High choices. Callers that require complete JSON (G1, G2, reviews) still check and retry.
- No token price: cost shows as N/A. Usage comes from the CLI's own report. Codex adds about 16k input tokens of its own instructions per call.
- The Mac must stay awake and online during a batch. Offline, the call fails at once with "Mac runner is offline"; choose an API model for that step.
- Subscription plans have usage windows. Check the Claude / ChatGPT terms before using a personal plan for production work.
- SEO keyword research may use a Mac CLI model: the job carries `web: true` and is the only kind that gets a tool, web search alone (Claude `--tools WebSearch --allowedTools WebSearch`; Codex `--search`). The sourced-keyword checks are the same as for OpenAI web search; keywords are saved with `source: "cli_web_search"`. Measured on the Mac: Claude Sonnet about 16 s, Codex about 31 s for 5 keywords.
- shortcut: the queue is in memory. A backend restart fails the calls in flight; move it to Postgres if the backend runs more than one instance.

## Monitoring

No new sub-job: the restart button is a maintenance action outside the `Writer article` pipeline; its click is measured with `trackHandoff` (ui-kpi-v2). A runner call is an AI call inside an existing step, recorded by `monitoring.trackAI` with provider `claude-cli` / `codex-cli`.

## Claude CLI model per step (suggested, 2026-12-07)

Measured on production Claude CLI runs (Opus 5.5 · Medium, average per call): G1 Core Idea ~18k in / ~10k out, G2 Outline ~30k in / ~24k out, G3 draft ~58k in / ~49k out (~7 min), review/fix calls ~42k in / ~9k out. Output counts include thinking; the finished draft is only a few thousand tokens, so most G3 output is reasoning. Each model's description in Settings › AI Models carries the suggestion; nothing is switched automatically.

| Step | Suggested | Why |
|---|---|---|
| SEO keyword research (web) | Sonnet 5.5 · Low | Search and list keywords; little reasoning |
| G1 Core Idea | Sonnet 5.5 · Medium | Structured plan, short output |
| G2 Outline | Opus 5.5 · Medium (Fable 5.2 · Low for top quality) | Sets structure, evidence and length for the whole article |
| G3 draft and fixes | Opus 5.5 · Low (Sonnet 5.5 · Medium to save quota) | Follows a finished outline; Medium spends most of its output on reasoning |
| AI Review | Codex GPT-6.2 Sol (current choice); Sonnet 5.5 · High if Claude | Claude reviewers at Low effort passed drafts Codex failed |
| Website Inventory classifier | Haiku 5.5 · Low | Short classification |
