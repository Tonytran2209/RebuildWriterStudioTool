import { Fragment, useEffect, useState, type ReactNode } from "react"
import type { AIProvider, AppConfig, Article, DocumentFile } from "../types"
import { pingRailway, restartRunner, type BackendStatus } from "../lib/db"
import { PROVIDER_LABELS } from "../lib/defaultData"
import { useI18n } from "../lib/i18n"
import { GATES, STORAGE_GROUPS, type StorageDoc } from "./model"
import { I, toast, toastErr, trackHandoff } from "./ui"

const RAILWAY_URL = "https://rebuildwriterstudiotool-production.up.railway.app"
const Sec = ({ title, desc, children }: { title: ReactNode; desc?: ReactNode; children: ReactNode }) => <section><h2>{title}</h2>{desc ? <p className="desc">{desc}</p> : <div style={{ height: 12 }} />}{children}</section>

type WorkflowProps = { config: AppConfig; files: DocumentFile[]; articles: Article[]; docs?: StorageDoc[]; onChange: (config: AppConfig) => void }
type TaskKey = "review" | "seo" | "inventory"
type Task = { key: string; tag: string; color: string; label: string; desc: string; step?: number; task?: TaskKey; required?: boolean; webSearch?: boolean; fallback?: string }

/** Settings › Workflow AI in the demo layout: one row per AI task that has a model to choose. */
export function WorkflowAiSettings({ config, articles, onChange }: WorkflowProps) {
  const { tr } = useI18n()
  const models = config.models.filter(m => m.enabled)
  // Every AI call the tool makes, in pipeline order. Steps keep their document access (Shipper); only the model changes here.
  const tasks: Task[] = [
    { key: "classify", tag: "Plan", color: "gray", step: 1, required: true, label: tr("Phân loại Content Plan", "Content Plan classification"), desc: tr("Chạy khi Add Plan: xếp từng topic vào Comparison hoặc Editorial.", "Runs on Add Plan: sorts each topic into Comparison or Editorial.") },
    { key: "g1", tag: GATES[0].short, color: GATES[0].color, step: 2, required: true, label: tr("Ý tưởng & Article Spec", "Ideas & Article Spec"), desc: tr("Tạo ý tưởng, chọn title và lập Article Spec cho từng bài.", "Generates ideas, picks the title and writes each article's spec.") },
    { key: "seo", tag: GATES[0].short, color: GATES[0].color, task: "seo", webSearch: true, fallback: "gpt-5.4-mini", label: "SEO keyword research", desc: tr("Tra keyword trên web trước khi lập Article Spec. Cần công cụ web search: model OpenAI hoặc Claude/Codex (Mac CLI).", "Looks up keywords on the web before the spec. Needs web search: an OpenAI model or Claude/Codex (Mac CLI).") },
    { key: "g2", tag: GATES[1].short, color: GATES[1].color, step: 3, required: true, label: tr("Outline", "Outline"), desc: tr("Lập outline theo cấu trúc đã chọn khi tạo batch.", "Builds the outline from the structure chosen for the batch.") },
    { key: "g3", tag: GATES[2].short, color: GATES[2].color, step: 4, required: true, label: tr("Viết draft", "Draft"), desc: tr("Viết bài hoàn chỉnh theo outline.", "Writes the full article from the outline.") },
    { key: "review", tag: GATES[3].short, color: GATES[3].color, task: "review", label: "AI Review", desc: tr("Chấm bài theo checklist và sửa phần chưa đạt. Để trống thì dùng model của G3.", "Scores the draft against the checklist and repairs failures. Empty = the G3 model.") },
    { key: "inventory", tag: "Storage", color: "gray", task: "inventory", fallback: "gpt-5.4-mini", label: tr("Tóm tắt Website Inventory", "Website Inventory summaries"), desc: tr("Tóm tắt từng URL để AI gợi ý internal link.", "Summarizes each URL so AI can suggest internal links.") },
  ]
  const valueOf = (t: Task) => t.step ? config.stepConfigs[t.step]?.modelId ?? "" : config.taskModels?.[t.task!] ?? ""
  const setValue = (t: Task, modelId: string) => onChange(t.step
    ? { ...config, stepConfigs: { ...config.stepConfigs, [t.step]: { ...config.stepConfigs[t.step], modelId } } }
    : { ...config, taskModels: { ...config.taskModels, [t.task!]: modelId } })
  const usage = (step?: number) => {
    if (!step || step === 1) return null
    const calls = articles.flatMap(a => a.aiUsageByStep?.[step as 2 | 3 | 4] ?? [])
    if (!calls.length) return null
    return `${calls.reduce((n, c) => n + Number(c.totalTokens ?? 0), 0).toLocaleString()} tokens · ${calls.length} AI calls`
  }
  const missing = tasks.filter(t => t.required && !models.some(m => m.id === valueOf(t)))
  return <>
    <Sec title="Models per gate" desc={tr("Mỗi bước có gọi AI, theo thứ tự pipeline. Danh sách chỉ gồm model đã bật ở AI Models.", "Every AI call the tool makes, in pipeline order. Shipper decides which documents each gate gets; a model appears here once enabled in AI Models.")}>
      {missing.length > 0 && <div className="box" style={{ marginBottom: 12, borderColor: "var(--c-orange-bg)", background: "var(--c-orange-bg)" }}><div className="box-row" style={{ color: "var(--c-orange)" }}><I n="alert-triangle" /><div className="grow">{tr("Chưa chọn model", "No model selected")}: {missing.map(t => t.label).join(", ")}<div className="s">{tr("Batch sẽ dừng ở bước này cho đến khi có model.", "Batches stop at this step until a model is set.")}</div></div></div></div>}
      <div className="box">{tasks.map(t => {
        const choices = t.webSearch ? models.filter(m => m.provider === "openai" || m.provider.endsWith("-cli")) : models
        const stat = usage(t.step)
        return <div key={t.key} className="box-row" style={{ flexWrap: "wrap" }}>
          <span className={`tag t-${t.color}`}>{t.tag}</span>
          <div className="grow" style={{ minWidth: 200 }}>{t.label}<div className="s">{t.desc}{stat && <> · {stat}</>}</div></div>
          <select className="inp" style={{ width: 170 }} title={!valueOf(t) && t.fallback ? `${tr("Mặc định", "Default")}: ${t.fallback}` : undefined} aria-label={`${t.label} model`} value={valueOf(t)} onChange={e => setValue(t, e.target.value)}>
            <option value="">{t.required ? `— ${tr("Chọn model", "Select model")} —` : t.task === "review" ? tr("Giống model G3", "Same as G3") : tr("Mặc định", "Default")}</option>
            {choices.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </div>
      })}</div>
    </Sec>
  </>
}

/** Diagnostics, kept at the end of Workflow AI: backend health and where documents live. */
export function SystemStatus({ config, docs = [] }: { config: AppConfig; docs?: StorageDoc[] }) {
  const { tr } = useI18n()
  const [status, setStatus] = useState<BackendStatus | null>(null)
  const check = () => { setStatus(null); void pingRailway(config.railwayUrl || RAILWAY_URL).then(setStatus) }
  useEffect(check, [config.railwayUrl])
  const ready = docs.filter(d => d.st !== "missing")
  return <Sec title={tr("Hệ thống", "System")} desc={tr("Chỉ để kiểm tra; không có gì cần cài đặt ở đây.", "For checking only; nothing to set here.")}>
    <div className="box">
      <BackendRows status={status} onRecheck={check} />
      <div className="box-row" style={{ flexWrap: "wrap" }}><I n="folders" /><div className="grow" style={{ minWidth: 220 }}>{tr("Tài liệu", "Documents")}{/* One colored tag per Storage group with its document count; empty groups stay gray. */}
          <div className="s" style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 }}>{STORAGE_GROUPS.map(([g, c]) => { const n = ready.filter(d => d.g === g).length
            return <span key={g} className={`tag t-${n ? c : "gray"}`} style={{ whiteSpace: "nowrap" }} title={tr(`${n} tài liệu`, `${n} documents`)}>{g}<b style={{ marginLeft: 6, fontVariantNumeric: "tabular-nums" }}>{n}</b></span> })}</div></div>
        <a className="btn" href="#/settings/shipper"><I n="truck-delivery" />Shipper</a><a className="btn" href="#/objects/storage"><I n="folders" />Storage</a></div>
    </div>
  </Sec>
}

/**
 * Mac runner status in Settings › AI Models (demo box rows): connection, signed-in CLIs, load, and the remote restart.
 * Refreshes every 15 s while open, and again after a restart.
 */
function RunnerStatus({ onStatus }: { onStatus: (status: BackendStatus["localRunner"] | null) => void }) {
  const { tr } = useI18n()
  const [runner, setRunner] = useState<BackendStatus["localRunner"] | null>(null)
  const [checking, setChecking] = useState(true)
  const [restarting, setRestarting] = useState(false)
  const refresh = () => { setChecking(true); return pingRailway(RAILWAY_URL).then(s => { setRunner(s.localRunner ?? null); onStatus(s.localRunner ?? null) }).finally(() => setChecking(false)) }
  useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh() }, 15_000)
    return () => window.clearInterval(timer)
  }, [])
  const restart = async (eventTimeStamp: number) => {
    setRestarting(true)
    try {
      const next = await trackHandoff(eventTimeStamp, restartRunner)
      setRunner(next); onStatus(next)
      toast(tr("Đã gửi lệnh: runner chạy nốt các lượt đang dở rồi khởi động lại", "Sent: the runner finishes its calls in progress, then restarts"))
    } catch (err) { toastErr(err) } finally { setRestarting(false) }
  }
  const state: "checking" | "unset" | "restarting" | "online" | "offline" = !runner ? "checking" : !runner.configured ? "unset" : runner.restarting ? "restarting" : runner.online ? "online" : "offline"
  const head = {
    checking: [null, tr("Đang kiểm tra", "Checking"), tr("Đang hỏi Railway…", "Asking Railway…")],
    unset: [false, tr("Chưa cấu hình", "Not set up"), tr("Đặt LOCAL_RUNNER_TOKEN (32+ ký tự) trên Railway để dùng Claude/Codex trên Mac.", "Set LOCAL_RUNNER_TOKEN (32+ characters) on Railway to use Claude/Codex on the Mac.")],
    restarting: [null, tr("Đang khởi động lại", "Restarting"), tr("Runner chạy nốt các lượt đang dở rồi tự bật lại, thường trong khoảng 30 giây.", "The runner finishes its calls in progress, then comes back, usually within 30 seconds.")],
    online: [true, "Online", runner?.supervised ? tr("Chạy dạng dịch vụ trên Mac: tự bật khi đăng nhập và sau khi bị tắt.", "Runs as a Mac service: starts at login and after any exit.") : tr("Chạy tay trong Terminal: đóng cửa sổ là runner tắt.", "Running by hand in Terminal: closing the window stops it.")],
    offline: [false, "Offline", tr("Mac đang tắt, ngủ, mất mạng hoặc runner chưa chạy. Các bước dùng Mac CLI sẽ chờ 2 phút rồi báo lỗi.", "The Mac is off, asleep, offline, or the runner is not started. Steps on a Mac CLI wait 2 minutes, then fail.")],
  }[state] as [boolean | null, string, string]
  return <Sec title={<span style={{ display: "flex", alignItems: "center", gap: 8 }}>Mac runner<Light ok={head[0]} on={head[1]} off={head[1]} wait={head[1]} /></span>}
    desc={tr("Máy Mac nhận các lệnh AI dùng Claude Code / Codex CLI (scripts/local-runner.mjs). Một runner phục vụ cả hai.", "The Mac that answers AI calls on Claude Code / Codex CLI (scripts/local-runner.mjs). One runner serves both.")}>
    <div className="box">
      <div className="box-row"><I n="device-laptop" /><div className="grow">{tr("Kết nối", "Connection")}<div className="s">{head[2]}</div></div>
        <button className="icon-btn" aria-label={tr("Kiểm tra lại", "Check again")} title={tr("Kiểm tra lại", "Check again")} disabled={checking} onClick={() => void refresh()}><I n={checking ? "loader-2" : "refresh"} /></button>
        <Light ok={head[0]} on={head[1]} off={head[1]} wait={head[1]} /></div>
      {runner?.online && <>
        <div className="box-row"><I n="terminal-2" /><div className="grow">CLI<div className="s">{tr("CLI đã cài và đăng nhập trên Mac", "CLIs installed and signed in on the Mac")}</div></div>
          {/* A CLI the Mac does not have is not an error (not every team uses both): gray, not red. */}
          {(["claude", "codex"] as const).map(cli => { const has = runner.clis.includes(cli); return <span key={cli} className={`tag t-${has ? "green" : "gray"}`} title={has ? tr("Đã cài và đăng nhập", "Installed and signed in") : tr("Chưa cài hoặc chưa đăng nhập trên Mac", "Not installed or not signed in on the Mac")}>{has && <I n="check" />}{cli}</span> })}</div>
        <div className="box-row"><I n="arrows-split" /><div className="grow">{tr("Tải", "Load")}<div className="s">{tr("Số luồng theo Settings › Pipeline › Max parallel", "Workers follow Settings › Pipeline › Max parallel")}</div></div>
          <span className="tag t-gray">{runner.workers ?? 0} {tr("luồng", "workers")}</span>
          <span className={`tag t-${runner.running ? "blue" : "gray"}`}>{runner.running} {tr("đang chạy", "running")}</span>
          <span className={`tag t-${runner.queued ? "orange" : "gray"}`}>{runner.queued} {tr("chờ", "queued")}</span></div>
      </>}
      {runner?.configured && <div className="box-row"><I n="power" /><div className="grow">{tr("Khởi động lại runner", "Restart runner")}<div className="s">{
        !runner.online ? tr("Cần runner online để nhận lệnh. Dịch vụ trên Mac tự bật lại khi Mac thức và có mạng.", "The runner must be online to receive it. The Mac service comes back by itself once the Mac is awake and online.")
        : runner.supervised ? tr("Chạy nốt các lượt AI đang dở, rồi bật lại runner mới (đọc lại script, kiểm tra lại CLI).", "Finishes the AI calls in progress, then starts a fresh runner (reloads the script, re-checks the CLIs).")
        : <>{tr("Chỉ có khi runner chạy dạng dịch vụ. Cài một lần bằng", "Only for a runner installed as a service. Install once with")} <code>scripts/install-runner-service.sh</code></>}</div></div>
        <button className="btn" disabled={!runner.online || !runner.supervised || runner.restarting || restarting} onClick={e => void restart(e.timeStamp)}><I n="refresh" />{runner.restarting || restarting ? tr("Đang khởi động lại…", "Restarting…") : tr("Khởi động lại", "Restart")}</button></div>}
    </div>
  </Sec>
}

const Light = ({ ok, on, off, wait }: { ok: boolean | null | undefined; on: string; off: string; wait?: string }) =>
  <span className={`tag t-${ok ? "green" : ok === false ? "red" : "gray"}`}>{ok ? on : ok === false ? off : wait ?? "—"}</span>

/** Railway backend health: the server that runs every AI step, its database, sign-in store and AI provider keys. */
function BackendRows({ status, onRecheck }: { status: BackendStatus | null; onRecheck: () => void }) {
  const { tr } = useI18n()
  const checking = tr("Đang kiểm tra", "Checking")
  if (!status) return <div className="box-row"><I n="server" /><div className="grow">AI Backend<div className="s">{tr("Đang kiểm tra Railway…", "Checking Railway…")}</div></div><Light ok={null} on="" off="" wait={checking} /></div>
  const d = status.dependencies
  const keys = Object.entries(status.providers ?? {}).filter(([, on]) => on).map(([p]) => PROVIDER_LABELS[p as AIProvider]?.label ?? p)
  const tables = d && d.relationalContentPlans !== undefined ? d.relationalContentPlans && d.threeStageSessions : undefined
  return <>
    <div className="box-row"><I n="server" /><div className="grow">AI Backend<div className="s">{status.ok
      ? `${tr("Phản hồi", "Responded in")} ${status.latencyMs} ms · ${d ? (d.status === "ok" ? tr("mọi phụ thuộc ổn", "all dependencies healthy") : tr("một số phụ thuộc lỗi", "some dependencies degraded")) : tr("không đọc được chẩn đoán", "diagnostics unavailable")}`
      : tr("Không kết nối được Railway. Pipeline và batch sẽ không chạy.", "Cannot reach Railway. Pipelines and batches will not run.")}</div></div>
      <button className="icon-btn" aria-label={tr("Kiểm tra lại", "Check again")} title={tr("Kiểm tra lại", "Check again")} onClick={onRecheck}><I n="refresh" /></button>
      <Light ok={status.ok ? (d ? d.status === "ok" : true) : false} on="Online" off={status.ok ? tr("Suy giảm", "Degraded") : tr("Mất kết nối", "Offline")} /></div>
    {status.ok && <>
      <div className="box-row"><I n="database" /><div className="grow">{tr("Cơ sở dữ liệu", "Database")}<div className="s">{status.databaseProvider ?? "—"} · {tr("lưu file", "files")}: {status.storageProvider ?? "—"}{tables === false ? ` · ${tr("thiếu bảng, cần chạy migration", "tables missing, run migrations")}` : ""}</div></div><Light ok={d ? Boolean(d.databaseConnected) && tables !== false : undefined} on={tr("Kết nối", "Connected")} off={tr("Lỗi", "Error")} /></div>
      <div className="box-row"><I n="lock" /><div className="grow">{tr("Đăng nhập", "Sign-in")}<div className="s">{tr("Kho tài khoản người dùng", "User account store")}</div></div><Light ok={d ? d.authConnected ?? true : undefined} on={tr("Kết nối", "Connected")} off={tr("Lỗi", "Error")} /></div>
      <div className="box-row"><I n="key" /><div className="grow">AI providers<div className="s">{keys.length ? keys.join(", ") : tr("Chưa đặt API key nào trên Railway", "No API key set on Railway")}</div></div><Light ok={keys.length > 0} on={`${keys.length} ${tr("đã cấu hình", "configured")}`} off={tr("Thiếu key", "No keys")} /></div>
      <div className="box-row"><I n="world-search" /><div className="grow">SEO research<div className="s">{tr("Tra keyword bằng web search ở G1", "Keyword lookup via web search at G1")}</div></div>{/* Optional feature: off is neutral, not an error. */}<Light ok={status.seoResearch || undefined} on={tr("Bật", "On")} off="" wait={tr("Chưa cấu hình", "Not configured")} /></div>
    </>}
  </>
}

const API_KEY_NAMES: Record<AIProvider, string> = { anthropic: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY", google: "GOOGLE_API_KEY", mistral: "MISTRAL_API_KEY", together: "TOGETHER_API_KEY", groq: "GROQ_API_KEY", deepseek: "DEEPSEEK_API_KEY", "claude-cli": "LOCAL_RUNNER_TOKEN", "codex-cli": "LOCAL_RUNNER_TOKEN" }
type PriceField = "inputUsdPerMillion" | "cachedInputUsdPerMillion" | "outputUsdPerMillion"

/** Settings › AI Models in the demo layout: one box per provider, a switch per model. */
export function ModelsSettings({ config, onChange }: { config: AppConfig; onChange: (config: AppConfig) => void }) {
  const { tr, language } = useI18n()
  const toggle = (id: string) => onChange({ ...config, models: config.models.map(m => m.id === id ? { ...m, enabled: !m.enabled } : m) })
  const price = (id: string, field: PriceField, value: string) => {
    const n = Number(value)
    onChange({ ...config, models: config.models.map(m => m.id === id ? { ...m, pricing: { ...m.pricing, inputUsdPerMillion: m.pricing?.inputUsdPerMillion ?? 0, outputUsdPerMillion: m.pricing?.outputUsdPerMillion ?? 0, [field]: Number.isFinite(n) && n >= 0 ? n : 0 } } : m) })
  }
  const providers = [...new Set(config.models.map(m => m.provider))]
  const speed = { fast: tr("Nhanh", "Fast"), medium: tr("Trung bình", "Medium"), slow: tr("Chậm", "Slow") }
  // Prices are edited on demand, keeping each model one row like the demo.
  const [editing, setEditing] = useState<string | null>(null)
  const firstCli = providers.find(p => p.endsWith("-cli"))
  const [runner, setRunner] = useState<BackendStatus["localRunner"] | null>(null)
  // A CLI provider only shows whether its CLI is ready; the runner itself has one status box above them.
  const cliState = (provider: string) => {
    const cli = provider === "codex-cli" ? "codex" : "claude"
    return !runner ? <Light ok={null} on="" off="" wait={tr("Đang kiểm tra", "Checking")} />
      : !runner.online ? <Light ok={false} on="" off={tr("Runner offline", "Runner offline")} />
      : <Light ok={runner.clis.includes(cli)} on={tr(`${cli} sẵn sàng`, `${cli} ready`)} off={tr(`Mac chưa có ${cli}`, `No ${cli} on the Mac`)} />
  }
  return <>{providers.map(provider => {
    const models = config.models.filter(m => m.provider === provider)
    const active = models.some(m => m.enabled)
    const isCli = provider.endsWith("-cli")
    return <Fragment key={provider}>
    {provider === firstCli && <RunnerStatus onStatus={setRunner} />}
    <Sec title={<span style={{ display: "flex", alignItems: "center", gap: 8 }}>{PROVIDER_LABELS[provider]?.label || provider}<span className={`tag t-${active ? "green" : "gray"}`}>{active ? "Active" : "Inactive"}</span>{isCli && cliState(provider)}</span>}
      desc={isCli ? tr("Chạy trên máy Mac qua Mac runner (tình trạng ở khung phía trên). Không tính phí theo token.", "Runs on the Mac through the Mac runner (status in the box above). No per-token cost.") : <>API key: <code>{API_KEY_NAMES[provider as AIProvider]}</code> {tr("(đặt trong biến môi trường Railway)", "(set in Railway environment variables)")}</>}>
      <div className="box">{models.map(m => {
        const p = m.pricing, usd = (v?: number) => v == null ? "–" : `$${v}`
        return <div key={m.id} className="box-row" style={{ flexWrap: "wrap" }}>
          <I n="cpu" />
          <div className="grow" style={{ minWidth: 0 }}>{m.name}<div className="s">{m.contextWindow} · {speed[m.speed]} · input / output per 1M tokens: {usd(p?.inputUsdPerMillion)} / {usd(p?.outputUsdPerMillion)}{p?.cachedInputUsdPerMillion != null && <> · cache {usd(p.cachedInputUsdPerMillion)}</>}</div></div>
          <button className="icon-btn" aria-label={`${tr("Sửa giá", "Edit prices")} ${m.name}`} aria-expanded={editing === m.id} title={tr("Sửa giá", "Edit prices")} onClick={() => setEditing(editing === m.id ? null : m.id)}><I n="pencil" /></button>
          <button role="switch" aria-checked={m.enabled} aria-label={m.name} className={`toggle${m.enabled ? " on" : ""}`} onClick={() => toggle(m.id)} />
          {editing === m.id && <div style={{ display: "flex", gap: 8, flexWrap: "wrap", width: "100%", paddingLeft: 24 }}>
            <span className="s" style={{ width: "100%" }}>{language === "vi" ? m.description : `${m.name} for step-based content workflows.`}</span>
            {([["inputUsdPerMillion", "Input $/1M", "N/A"], ["cachedInputUsdPerMillion", "Cache $/1M", "= input"], ["outputUsdPerMillion", "Output $/1M", "N/A"]] as const).map(([field, label, ph]) =>
              <label key={field} style={{ display: "flex", flexDirection: "column", gap: 4, color: "var(--f3)", fontSize: 12, width: 110 }}>{label}<input className="inp" type="number" min="0" step="0.01" placeholder={ph} value={m.pricing?.[field] ?? ""} onChange={e => price(m.id, field, e.target.value)} /></label>)}
          </div>}
        </div>
      })}</div>
    </Sec>
    </Fragment>
  })}</>
}
