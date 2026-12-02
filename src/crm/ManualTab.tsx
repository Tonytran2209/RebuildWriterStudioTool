import { useEffect, useRef, useState, type ReactNode } from "react"
import type { AppConfig, Article, DocumentFile, PipelineSettings } from "../types"
import type { RerunGate } from "../lib/pipeline"
import { useI18n } from "../lib/i18n"
import { isArticleCompleted } from "../lib/workflowGuards"
import { isLegacyArticle } from "../lib/legacyCompatibility"
import StructureSelect from "./StructureSelect"
import StepLog from "./StepLog"
import { selectIdeaPatch } from "./model"
import { gateReviewState } from "../lib/gateReview"
import { seoMetadataOf } from "../lib/specMaps"
import { writerBriefMarkdown } from "../lib/writerBrief"
import { I, markUnsaved, toast, toastErr, trackHandoff } from "./ui"

type Props = {
  article: Article
  settings: PipelineSettings
  files: DocumentFile[]
  config: AppConfig
  onUpdateArticle: (id: string, updates: Partial<Article>) => Promise<boolean>
  onRerun: (article: Article, gate: RerunGate) => Promise<void>
  onToggleComplete: (article: Article) => void
  onMigrateLegacy: (article: Article) => void
}

/** Long AI text made scannable: quoted passages stand out instead of hiding inside the sentence. */
function Quoted({ text }: { text: string }) {
  // A quote opens after a space, "(" or ":" and may hold apostrophes inside words ("F.Learning's").
  const parts = text.split(/(?<=^|[\s(:])'((?:[^']|'(?=[a-z]))+?)'(?=[\s).,;:]|$)/g)
  return <>{parts.map((part, i) => i % 2 ? <q key={i} className="rv-quote">{part}</q> : part)}</>
}

/** One labelled group of Spec items, collapsed to its count so the panel reads as a list of headings. */
function SpecGroup({ label, count, open, children }: { label: string; count: number; open?: boolean; children: ReactNode }) {
  return <details className="spec-group" open={open}>
    <summary><I n="chevron-right" />{label}<span className="tag t-gray">{count}</span></summary>
    <div className="spec-body">{children}</div>
  </details>
}

/** G1 research shown under the Gate: overlap warning, competitor analysis and the Spec's information-gain fields. */
export function ResearchBox({ article }: { article: Article }) {
  const { tr } = useI18n()
  const [allMatches, setAllMatches] = useState(false)
  const spec = article.articleSpec
  const matches = article.cannibalisation?.matches ?? []
  const analysis = article.competitorAnalysis
  const lists: Array<[string, string[] | undefined, boolean?]> = [
    [tr("Câu hỏi người đọc", "Reader questions"), spec?.questions],
    [tr("Khoảng trống của đối thủ", "Competitor gaps"), spec?.contentGaps],
    [tr("Điểm khác biệt của thương hiệu", "Brand information gain"), spec?.informationGain, true],
    [tr("Câu đáng được trích dẫn", "Citation targets"), spec?.citationTargets],
  ]
  const entities = spec?.entityMap?.length ? spec.entityMap : (spec?.entities ?? []).map(name => ({ name, attributes: [] as string[], related: [] as string[] }))
  const assets = spec?.brandAssets ?? []
  const citations = spec?.citations ?? []
  const hasSpec = Boolean(spec?.pageType || lists.some(([, items]) => items?.length) || entities.length || assets.length || citations.length)
  if (!matches.length && !analysis && !hasSpec) return null
  const shownMatches = allMatches ? matches : matches.slice(0, 3)
  return <div className="box" style={{ margin: "8px 0" }}>
    {matches.length > 0 && <div className="box-row rv-block">
      <div className="rv-head"><I n="alert-triangle" /><span className="grow">{tr("Có thể trùng keyword với nội dung đã có", "May overlap existing content")}<span className="s"> · {matches.length} {tr("trang/bài", "pages/articles")}</span></span><span className="tag t-orange">{tr("Cảnh báo", "Warning")}</span></div>
      <div className="rv-list">
        {shownMatches.map(m => <div key={`${m.kind}-${m.id}`} className="rv-match">
          <span className="tag t-gray">{m.kind === "page" ? "Website" : tr("Bài", "Article")}</span>
          <span className="grow ell">{m.url ? <a href={m.url} target="_blank" rel="noreferrer">{m.title}</a> : m.title}</span>
          <span className="rchip plain" title="Keyword">{m.keyword}</span>
          <span className={`tag t-${m.score >= 0.9 ? "red" : "orange"}`}>{Math.round(m.score * 100)}%</span>
        </div>)}
        {matches.length > 3 && <button className="link-btn" onClick={() => setAllMatches(v => !v)}>{allMatches ? tr("Thu gọn", "Show less") : tr(`Xem thêm ${matches.length - 3}`, `Show ${matches.length - 3} more`)}</button>}
      </div>
    </div>}
    {analysis && <div className="box-row" style={{ alignItems: "flex-start" }}>
      <I n="users" /><div className="grow">{tr("Phân tích đối thủ", "Competitor analysis")}
        <div className="s">{analysis.status === "error" ? analysis.error : `${analysis.pages.filter(p => p.status === "analyzed").length}/${analysis.pages.length} ${tr("trang đã phân tích", "pages analysed")}`}</div>
        {analysis.status === "done" && <details style={{ marginTop: 4 }}><summary className="s" style={{ cursor: "pointer" }}>{tr("Xem chi tiết", "Details")}</summary>
          {analysis.summary?.commonSections.length ? <div className="s" style={{ marginTop: 4 }}><b>{tr("Đối thủ đều có", "Most pages cover")}:</b> {analysis.summary.commonSections.join(" · ")}</div> : null}
          {analysis.summary?.contentGaps.length ? <div className="s"><b>{tr("Khoảng trống", "Gaps")}:</b> {analysis.summary.contentGaps.join(" · ")}</div> : null}
          {analysis.pages.map(p => <div key={p.url} className="s" style={{ marginTop: 4 }}><a href={p.url} target="_blank" rel="noreferrer">{p.title || p.url}</a>{p.status === "analyzed" ? ` · ${p.pageType ?? ""}${p.wordCount ? ` · ${p.wordCount} ${tr("từ", "words")}` : ""}` : ` · ${tr("không đọc được", "not readable")}${p.error ? `: ${p.error}` : ""}`}</div>)}
        </details>}
      </div><span className={`tag t-${analysis.status === "done" ? "green" : "red"}`}>{analysis.status === "done" ? tr("Xong", "Done") : tr("Lỗi", "Failed")}</span>
    </div>}
    {hasSpec && <div className="box-row rv-block">
      <div className="rv-head"><I n="bulb" /><span className="grow">{tr("Information gain trong Article Spec", "Information gain in the Article Spec")}</span>{spec?.pageType && <span className="tag t-blue">{spec.pageType}</span>}</div>
      {spec?.pageTypeReason && <div className="rv-note"><b>{tr("Lý do chọn page type", "Why this page type")}</b>{spec.pageTypeReason}</div>}
      <div className="rv-list">
        {lists.filter(([, items]) => items?.length).map(([label, items, open]) => <SpecGroup key={label} label={label} count={items!.length} open={open}>
          <ul>{items!.map((item, i) => <li key={i}>{item}</li>)}</ul>
        </SpecGroup>)}
        {entities.length > 0 && <SpecGroup label="Entities" count={entities.length}>
          <ul>{entities.map(e => <li key={e.name}><b>{e.name}</b>{e.attributes.length > 0 && <span className="s"> · {e.attributes.join("; ")}</span>}
            {e.related.length > 0 && <div className="spec-chips">{e.related.map(r => <span key={r} className="rchip">{r}</span>)}</div>}</li>)}</ul>
        </SpecGroup>}
        {assets.length > 0 && <SpecGroup label={tr("Tài sản thương hiệu nên xuất hiện", "Brand assets to show")} count={assets.length}>
          <ul>{assets.map((b, i) => <li key={i}><b>{b.asset}</b>{b.use && <div className="s">{b.use}</div>}</li>)}</ul>
        </SpecGroup>}
        {citations.length > 0 && <SpecGroup label={tr("Nguồn & thực thể của câu trích dẫn", "Citation sources")} count={citations.length}>
          <ul>{citations.map((c, i) => <li key={i}><q className="rv-quote">{c.statement}</q>{(c.source || c.entity) && <div className="spec-chips">{c.source && <span className="rchip"><I n="file-description" />{c.source}</span>}{c.entity && <span className="rchip">{c.entity}</span>}</div>}</li>)}</ul>
        </SpecGroup>}
      </div>
    </div>}
  </div>
}

/** SEO metadata (title from the draft H1, G1 meta description, slug, schema) and the Writer Brief download. */
function SeoBriefBox({ article }: { article: Article }) {
  const { tr } = useI18n()
  const meta = seoMetadataOf(article)
  if (!meta) return null
  const copy = (text: string) => void navigator.clipboard?.writeText(text).then(() => toast(tr("Đã copy", "Copied")), () => toastErr(new Error(tr("Không copy được", "Copy failed"))))
  const download = () => {
    const url = URL.createObjectURL(new Blob([writerBriefMarkdown(article)], { type: "text/markdown;charset=utf-8" }))
    const link = document.createElement("a"); link.href = url; link.download = `writer-brief-${meta.slug || "article"}.md`; link.click(); URL.revokeObjectURL(url)
  }
  // Value wraps in its own column; the length counter and copy button stay pinned on the right of the first line.
  const row = (icon: string, label: string, value: string, note?: string, warn?: boolean) => <div className="frow seo-row"><div className="flabel"><I n={icon} />{label}</div><div className="fval seo-val">
    <span className="seo-text">{value || <span className="empty">—</span>}</span>
    <span className="seo-meta">{note && <span className={warn ? "tag t-orange" : "s"}>{note}</span>}{value && <button className="icon-btn" aria-label={`Copy ${label}`} title={tr("Copy", "Copy")} onClick={() => copy(value)}><I n="copy" /></button>}</span>
  </div></div>
  return <>
    <div className="fsec"><I n="tags" />&nbsp;SEO Metadata<span className="grow" /><button className="btn" onClick={download}><I n="download" />{tr("Tải Writer Brief", "Download Writer Brief")}</button></div>
    <div className="fields" style={{ paddingTop: 0 }}>
      {row("heading", "Title", meta.title, `${meta.titleLength}/60`, meta.titleLength > 60)}
      {row("align-left", "Meta description", meta.metaDescription, meta.metaDescription ? `${meta.metaLength}/160` : tr("Spec cũ, chạy lại G1 để có", "older Spec; rerun G1"), meta.metaLength > 160)}
      {row("link", "Slug", `/${meta.slug}`)}
      {row("code", "Schema", meta.schemaTypes.join(", "), article.articleSpec?.schemaTypes?.length ? undefined : tr("gợi ý theo page type", "from the page type"))}
    </div>
  </>
}

/** "WARN — R-E2: text … PASS — text" from the reviewer: one finding per status marker, with its rule or section label. */
export function splitFindings(reason: string): Array<{ status: "pass" | "warning" | "fail" | "note"; ref?: string; text: string }> {
  const parts = reason.split(/(?:^|\s)(PASS|WARN(?:ING)?|FAIL)\s*[—–-]\s+/)
  const out: Array<{ status: "pass" | "warning" | "fail" | "note"; ref?: string; text: string }> = []
  if (parts[0].trim()) out.push({ status: "note", text: parts[0].trim() })
  for (let i = 1; i < parts.length; i += 2) {
    const status = parts[i] === "PASS" ? "pass" : parts[i] === "FAIL" ? "fail" : "warning"
    const body = (parts[i + 1] ?? "").trim()
    // A short lead label before the first colon ("R-GEO1/R-E2", "Section 0.4") becomes a chip.
    const m = body.match(/^([^:]{2,40}?):\s+([\s\S]*)$/)
    out.push(m && !/\.\s/.test(m[1]) ? { status, ref: m[1].trim(), text: m[2] } : { status, text: body })
  }
  return out
}

/** G1/G2 AI self-review result (Settings › Workflow rules): shown under the Gate, never blocks it. */
export function GateReviewBox({ article, step }: { article: Article; step: 2 | 3 }) {
  const { tr } = useI18n()
  const state = gateReviewState(article, step)
  if (!state) return null
  const { review, stale } = state
  const color = review.status === "pass" ? "green" : review.status === "warning" ? "orange" : "red"
  const label = review.status === "error" ? tr("Tự duyệt lỗi", "Self-review failed") : review.status === "pass" ? tr("Đạt Standards", "Meets Standards") : review.status === "warning" ? tr("Có cảnh báo", "Warnings") : tr("Còn lỗi", "Issues left")
  const issues = review.checks.filter(check => check.status !== "pass")
  const passed = review.checks.length - issues.length
  // Outline ids ("batch-section-17") read as the section's heading.
  const headingOf = (id: string) => article.outline?.find(sec => sec.id === id)?.heading
  // "batch-section-22.notes" reads as “Heading” (notes); an unknown id stays as written.
  const named = (text: string) => text.replace(/(batch-section-\d+)(?:\.(\w+))?/g, (all, id, part) => headingOf(id) ? `“${headingOf(id)}”${part ? ` (${part})` : ""}` : all)
  /** "batch-section-22.heading; batch-section-22.notes, intro" → one chip per section (with the parts named) plus other places as written. */
  const placesOf = (location?: string) => {
    const sections = new Map<string, Set<string>>(), other: string[] = []
    for (const token of (location ?? "").split(/[,;]\s*/).map(t => t.trim()).filter(Boolean)) {
      const m = token.match(/^(batch-section-\d+)(?:\.(\w+))?$/)
      if (m) { const parts = sections.get(m[1]) ?? new Set<string>(); if (m[2]) parts.add(m[2]); sections.set(m[1], parts) }
      else if (!other.includes(token)) other.push(token)
    }
    return [...[...sections].map(([id, parts]) => ({ key: id, label: headingOf(id) ?? id, parts: [...parts], title: id })), ...other.map(t => ({ key: t, label: named(t), parts: [] as string[], title: t }))]
  }
  const statusTag = { fail: ["red", "FAIL"], warning: ["orange", "WARN"], pass: ["green", "PASS"], note: ["gray", tr("Ghi chú", "Note")] } as const
  return <div className="box" style={{ margin: "8px 0" }}>
    <div className="box-row" style={{ flexWrap: "wrap" }}>
      <I n="list-check" /><span className="grow">{tr("AI tự duyệt theo Standards", "AI self-review against Standards")}<span className="s"> · {review.standards.join(", ")}{review.rounds ? ` · ${tr(`đã sửa ${review.rounds} lượt`, `${review.rounds} fix round(s)`)}` : ""}</span></span>
      <span className="s">{issues.length} {tr("cần xem", "to check")} · {passed} {tr("đạt", "passed")}</span>
      {stale && <span className="tag t-gray" title={tr("Nội dung đã đổi sau lần duyệt này.", "The output changed after this review.")}>{tr("Đã cũ", "Stale")}</span>}
      <span className={`tag t-${color}`}>{label}</span>
    </div>
    {review.error && <div className="box-row"><span className="s" style={{ color: "var(--danger)" }}>{review.error}</span></div>}
    {issues.map((check, i) => {
      const findings = splitFindings(check.reason)
      const open = findings.filter(f => f.status !== "pass"), ok = findings.filter(f => f.status === "pass")
      const locations = placesOf(check.location)
      return <div key={i} className="box-row rv-block">
        <div className="rv-head"><span className={`tag t-${check.status === "fail" ? "red" : "orange"}`}>{check.status === "fail" ? "FAIL" : "WARN"}</span><b className="grow">{check.item}</b></div>
        <ul className="rv-findings">{open.map((f, j) => <li key={j}>
          <span className={`tag t-${statusTag[f.status][0]}`}>{statusTag[f.status][1]}</span>
          <span className="grow">{f.ref && <span className="rchip plain rv-ref">{f.ref}</span>}<Quoted text={named(f.text)} /></span>
        </li>)}</ul>
        {ok.length > 0 && <details className="rv-pass"><summary>{ok.length} {tr("ý đạt", "passing points")}</summary>
          <ul className="rv-findings">{ok.map((f, j) => <li key={j}><span className="tag t-green">PASS</span><span className="grow">{f.ref && <span className="rchip plain rv-ref">{f.ref}</span>}<Quoted text={named(f.text)} /></span></li>)}</ul>
        </details>}
        {locations.length > 0 && <div className="spec-chips"><span className="s">{tr("Vị trí", "Where")}:</span>{locations.map(loc => <span key={loc.key} className="rchip" title={loc.title}><I n="list-tree" />{loc.label}{loc.parts.length > 0 && <span className="s">&nbsp;· {loc.parts.join(", ")}</span>}</span>)}</div>}
      </div>
    })}
  </div>
}

/** Demo "Chế độ thủ công" (pipeline-crm.html manualTab) on the real article: edits save, regenerations run through the pipeline. */
/** Outline row indent by heading level (H2, H3, H4). */
const indent = (level: string) => level === "h4" ? 60 : level === "h3" ? 36 : 12

export default function ManualTab({ article: a, settings, files, config, onUpdateArticle, onRerun, onToggleComplete, onMigrateLegacy }: Props) {
  const { tr } = useI18n()
  const [draft, setDraft] = useState(a.draft ?? "")
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState<RerunGate | null>(null)
  // Take a newer server draft only while there are no local edits (polling must not wipe typing).
  const serverDraft = useRef(a.draft ?? "")
  useEffect(() => {
    setDraft(current => current === serverDraft.current ? a.draft ?? "" : current)
    serverDraft.current = a.draft ?? ""
  }, [a.id, a.draft])
  const dirty = draft !== (a.draft ?? "")
  useEffect(() => { markUnsaved(`draft:${a.id}`, dirty); return () => markUnsaved(`draft:${a.id}`, false) }, [a.id, dirty])

  if (isLegacyArticle(a)) return <div className="empty-state"><I n="archive" /><h3>{tr("Bài theo quy trình cũ", "Legacy article")}</h3><span>{a.legacyReason || tr("Bài này được tạo trước khi có pipeline 3 gate và chỉ đọc được.", "This article predates the 3-gate pipeline and is read-only.")}</span><button className="btn primary" onClick={() => onMigrateLegacy(a)}><I n="copy" />{tr("Tạo bản theo quy trình mới", "Copy into the new workflow")}</button></div>

  const completed = isArticleCompleted(a)
  const running = a.batchStatus === "running" || a.batchStatus === "queued"
  const locked = completed || running
  const ideas = a.coreIdeaSuggestions ?? []
  const outline = a.outline ?? []
  const rerun = async (gate: RerunGate, eventTimeStamp: number, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return
    setBusy(gate)
    try { await trackHandoff(eventTimeStamp, () => onRerun(a, gate)); toast(tr(`Đã gửi pipeline chạy lại từ ${gate === 4 ? "AI Review" : "G" + gate}`, `Pipeline re-running from ${gate === 4 ? "AI Review" : "G" + gate}`)) }
    catch (err) { toastErr(err) }
    finally { setBusy(null) }
  }
  const pick = async (id: string) => {
    if (locked || id === a.selectedCoreIdeaId) return
    if ((outline.length || a.draft?.trim()) && !window.confirm(tr("Đổi ý tưởng sẽ xoá outline và draft hiện tại. Tiếp tục?", "Changing the idea clears the current outline and draft. Continue?"))) return
    if (await onUpdateArticle(a.id, selectIdeaPatch(a, id))) toast(tr("Đã chọn ý tưởng. Bấm Tạo lại G2 để viết outline mới.", "Idea selected. Use Regenerate G2 to write a new outline."))
  }
  const saveDraft = async (eventTimeStamp: number) => {
    if (locked || draft === (a.draft ?? "")) return
    // Edited text needs a fresh AI review before it can be approved again.
    if (await trackHandoff(eventTimeStamp, () => onUpdateArticle(a.id, { draft, qualityReport: null, semanticReviewChecks: null, semanticReviewFingerprint: null }))) toast(tr("Đã lưu draft. Bấm Chấm lại AI để có điểm mới.", "Draft saved. Use Re-check AI for a new score."))
  }
  const btn = (gate: RerunGate, label: string, confirmText?: string, disabled = false) =>
    <button className="btn" style={{ marginLeft: gate === 4 || gate === 1 || gate === 2 ? "auto" : 6 }} disabled={locked || busy !== null || disabled} onClick={e => void rerun(gate, e.timeStamp, confirmText)}><I n={busy === gate ? "loader-2" : "refresh"} />{label}</button>

  return <>
    <div style={{ background: "var(--accent-bg)", color: "var(--accent)", borderRadius: 6, padding: "8px 12px", marginBottom: 16 }}>
      <I n="info-circle" /> {running ? tr("Pipeline đang chạy bài này. Các thao tác mở lại khi lượt chạy xong.", "The pipeline is running this article. Actions unlock when the run ends.")
        : completed ? tr("Bài đã được đánh dấu hoàn thành. Mở lại để chỉnh sửa hoặc chạy lại.", "This article is marked complete. Reopen it to edit or re-run.")
        : tr("Sửa ý tưởng, outline hoặc draft rồi lưu; các nút Tạo lại gửi bài cho pipeline chạy lại từ gate đó.", "Edit the idea, outline or draft; Regenerate sends the article back to the pipeline from that gate.")}
      {completed && <button className="btn" style={{ marginLeft: 8 }} onClick={() => onToggleComplete(a)}><I n="lock-open" />{tr("Mở lại bài", "Reopen")}</button>}
    </div>

    <div className="fsec"><I n="bulb" />&nbsp;{tr("Bước 1 — Article Spec & Hướng nội dung", "Step 1 — Article Spec & direction")}{btn(1, tr("Tạo lại G1", "Regenerate G1"), tr("Tạo lại G1 sẽ xoá ý tưởng, outline và draft hiện tại. Tiếp tục?", "Regenerating G1 clears the ideas, outline and draft. Continue?"))}</div>
    {a.articleSpec && <div className="frow" style={{ marginBottom: 6 }}><div className="flabel"><I n="key" />Keyword</div><div className="fval">{a.articleSpec.primaryQuery}<span className="muted" style={{ color: "var(--f3)" }}>&nbsp;· {a.articleSpec.primaryIntent}</span></div></div>}
    {ideas.length ? ideas.map((o, i) => <div key={o.id} className="list-row plog-in" role="radio" aria-checked={a.selectedCoreIdeaId === o.id} tabIndex={0} onClick={() => void pick(o.id)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); void pick(o.id) } }} style={{ animationDelay: `${i * 90}ms`, background: a.selectedCoreIdeaId === o.id ? "var(--accent-bg)" : undefined, cursor: locked ? "default" : "pointer" }}>
      <input type="radio" tabIndex={-1} readOnly checked={a.selectedCoreIdeaId === o.id} aria-hidden="true" /><span className="grow">{o.title}{o.angleLabel && <span className="muted" style={{ color: "var(--f3)" }}> · {o.angleLabel}</span>}</span>
      <span className={`tag t-${(o.rating?.overall ?? 0) * 10 >= settings.threshold ? "green" : "gray"}`}>{(o.rating?.overall ?? 0).toFixed(1)}</span>
    </div>) : <p className="muted" style={{ color: "var(--f3)" }}>{running ? <><I n="loader-2" /> {tr("AI đang tạo ý tưởng…", "AI is generating ideas…")}</> : tr("Chưa có ý tưởng. Bấm Tạo lại G1.", "No ideas yet. Use Regenerate G1.")}</p>}
    <StepLog article={a} step={2} />
    <ResearchBox article={a} />
    <GateReviewBox article={a} step={2} />

    <div className="fsec"><I n="list-tree" />&nbsp;{tr("Bước 2 — Dàn bài nháp", "Step 2 — Draft outline")}{a.outlineStructure && <span className="tag t-gray" style={{ marginLeft: 8 }}>{a.outlineStructure.name}</span>}{btn(2, tr("Tạo lại G2", "Regenerate G2"), outline.length ? tr("Tạo lại G2 sẽ xoá outline và draft hiện tại. Tiếp tục?", "Regenerating G2 clears the outline and draft. Continue?") : undefined, !a.selectedCoreIdeaId || !a.outlineStructure)}</div>
    {(!a.outlineStructure || !outline.length) && !locked && <div style={{ marginBottom: 8 }}><StructureSelect files={files} allowedIds={config.stepConfigs[3]?.fileAccess?.rules ?? []} value={a.outlineStructure ?? null} onChange={value => { if (value !== "auto") void onUpdateArticle(a.id, { outlineStructure: value }) }} /></div>}
    {outline.length ? outline.map((s, i) => <div key={s.id} className="plog-in" style={{ animationDelay: `${Math.min(i, 12) * 60}ms` }}>
      <div className="list-row" style={{ paddingLeft: indent(s.level) }} onClick={() => setOpen(open === s.id ? null : s.id)} role="button" tabIndex={0} aria-expanded={open === s.id} onKeyDown={e => { if (e.key === "Enter") setOpen(open === s.id ? null : s.id) }}>
        <span className="tag t-gray">{s.level.toUpperCase()}</span><span className="grow">{s.heading}</span>{s.targetWords ? <span className="plog-meta" title={tr("Số từ AI đặt cho mục này theo Playbook", "Words the AI planned for this section from the Playbook")}>~{s.targetWords} {tr("từ", "words")}</span> : null}<I n={open === s.id ? "chevron-up" : "chevron-down"} />
      </div>
      {open === s.id && <div style={{ border: "1px solid var(--b2)", borderTop: 0, padding: "8px 12px 10px", paddingLeft: indent(s.level) + 24, color: "var(--f2)", lineHeight: 1.5 }}>{s.notes || <span className="empty" style={{ color: "var(--f4)" }}>Empty</span>}{s.keywords?.length ? <div style={{ marginTop: 6, display: "flex", gap: 4, flexWrap: "wrap" }}>{s.keywords.map(k => <span key={k} className="tag t-blue">{k}</span>)}</div> : null}</div>}
    </div>) : <p className="muted" style={{ color: "var(--f3)" }}>{running && a.selectedCoreIdeaId ? <><I n="loader-2" /> {tr("AI đang lập outline…", "AI is writing the outline…")}</> : tr("Chưa có outline.", "No outline yet.")}</p>}
    {!outline.length && !running && a.outlineRejected?.sections?.length ? <details className="box plog" style={{ margin: "8px 0 4px" }}>
      <summary style={{ display: "flex", alignItems: "center", gap: 8, padding: "9px 12px", cursor: "pointer", listStyle: "none", color: "var(--f2)" }}><I n="file-x" s={{ color: "var(--danger)" }} /><span className="grow">{tr("Outline AI đã viết nhưng bị từ chối", "Outline the AI wrote but was refused")}</span><span className="plog-meta">{a.outlineRejected.sections.length} {tr("mục", "sections")}</span><I n="chevron-down" /></summary>
      <div className="plog-body">{a.outlineRejected.sections.map(s => <div key={s.id} style={{ display: "flex", gap: 8, alignItems: "center", padding: "3px 0", paddingLeft: indent(s.level) - 12 }}><span className="tag t-gray">{s.level.toUpperCase()}</span><span className="grow">{s.heading}</span>{s.targetWords ? <span className="plog-meta">~{s.targetWords}</span> : null}</div>)}</div>
    </details> : null}
    <StepLog article={a} step={3} />
    <GateReviewBox article={a} step={3} />

    <div className="fsec"><I n="file-text" />&nbsp;{tr("Bước 3 — Bản nháp & Kiểm tra", "Step 3 — Draft & QC")}{btn(4, tr("Chấm lại AI", "Re-check AI"), undefined, !a.draft?.trim() || !outline.length)}{btn(3, tr("Tạo lại Draft", "Regenerate draft"), a.draft?.trim() ? tr("Tạo lại Draft sẽ thay bản nháp hiện tại. Tiếp tục?", "Regenerating replaces the current draft. Continue?") : undefined, !outline.length)}</div>
    {running && !a.draft?.trim() && outline.length > 0 && <p className="muted" style={{ color: "var(--accent)", margin: "0 0 6px" }}><I n="loader-2" /> {tr("AI đang viết draft…", "AI is writing the draft…")}</p>}
    <textarea key={a.draft?.trim() ? "draft" : "empty"} className="inp plog-in" aria-label={tr("Bản nháp", "Draft")} style={{ height: 320, padding: 10, lineHeight: 1.6, fontFamily: "inherit" }} disabled={locked} value={draft} onChange={e => setDraft(e.target.value)} placeholder={tr("Bắt đầu viết thủ công…", "Start writing manually…")} />
    {draft !== (a.draft ?? "") && !locked && <div style={{ display: "flex", justifyContent: "flex-end", gap: 6, marginTop: 8 }}><button className="btn" onClick={() => setDraft(a.draft ?? "")}>{tr("Huỷ", "Discard")}</button><button className="btn primary" onClick={e => void saveDraft(e.timeStamp)}><I n="device-floppy" />{tr("Lưu draft", "Save draft")}</button></div>}
    <StepLog article={a} step={4} />
    <SeoBriefBox article={a} />
  </>
}
