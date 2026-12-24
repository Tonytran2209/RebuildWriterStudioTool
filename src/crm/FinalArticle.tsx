import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react"
import type { Article, ArticleComment, CommentReply } from "../types"
import { useI18n } from "../lib/i18n"
import * as db from "../lib/db"
import { markdownToHtml, normalizeDraftOutput } from "../lib/draftExport"
import { draftWithoutImagePlaceholders, primaryKeyword } from "../lib/qualityPolicy"
import { ArticleMediaPanel } from "./MediaLibrary"
import { htmlToMarkdown } from "../lib/htmlToMarkdown"
import { Av, I, markUnsaved, person, toast, toastErr, trackHandoff, useStoredFlag } from "./ui"

const squash = (s: string) => s.replace(/\s+/g, " ")

const strip = (s: string) => s.replace(/\s+/g, "")

/**
 * Wraps each comment's passage in <mark data-cid>. Text is matched with all whitespace removed, because a browser
 * selection adds line breaks between blocks that the page text does not have. When the passage appears more than
 * once, the context before it decides. Returns the ids whose passage is no longer in the text (edited away).
 */
export function markComments(root: HTMLElement, comments: ArticleComment[]): Set<string> {
  const map: Array<{ node: Text; offset: number }> = []
  let full = ""
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    for (let i = 0; i < node.data.length; i++) if (!/\s/.test(node.data[i])) { full += node.data[i]; map.push({ node, offset: i }) }
  }
  const missing = new Set<string>()
  const segments = new Map<Text, Array<{ start: number; end: number; id: string }>>()
  for (const c of comments) {
    const quote = strip(c.quote), prefix = strip(c.prefix ?? "")
    if (!quote) { missing.add(c.id); continue }
    let at = -1
    for (let i = full.indexOf(quote); i >= 0; i = full.indexOf(quote, i + 1)) {
      if (at < 0) at = i
      if (prefix && full.slice(0, i).endsWith(prefix)) { at = i; break }
    }
    if (at < 0) { missing.add(c.id); continue }
    for (let i = at; i < at + quote.length; ) {
      const { node, offset } = map[i]
      let j = i
      while (j + 1 < at + quote.length && map[j + 1].node === node) j++
      const list = segments.get(node) ?? []
      // Overlapping passages: the first comment keeps the highlight.
      if (!list.some(s => offset < s.end && map[j].offset + 1 > s.start)) list.push({ start: offset, end: map[j].offset + 1, id: c.id })
      segments.set(node, list)
      i = j + 1
    }
  }
  for (const [node, list] of segments) {
    // From the end of the node backwards, so earlier offsets stay valid after each split.
    for (const s of list.sort((p, q) => q.start - p.start)) {
      const mid = node.splitText(s.start)
      mid.splitText(s.end - s.start)
      const mark = document.createElement("mark")
      mark.className = "cmt-mark"
      mark.dataset.cid = s.id
      mid.parentNode?.insertBefore(mark, mid)
      mark.appendChild(mid)
    }
  }
  return missing
}

/** H2/H3 of the rendered article, in order (same Markdown the article view renders). */
export function tocOf(markdown: string): Array<{ level: 2 | 3; text: string }> {
  return markdown.split("\n").flatMap(line => {
    const m = line.trim().match(/^(#{2,3})\s+(.+)$/)
    return m ? [{ level: m[1].length as 2 | 3, text: m[2].replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_`]/g, "").trim() }] : []
  })
}

function Toc({ items }: { items: Array<{ level: 2 | 3; text: string }> }) {
  const { tr } = useI18n()
  if (items.length < 2) return null
  return <details className="box final-toc" open>
    <summary><I n="list" />{tr("Mục lục", "Table of contents")}<span className="tag t-gray">{items.filter(i => i.level === 2).length} H2</span></summary>
    <ol>{items.map((item, i) => <li key={i} className={item.level === 3 ? "sub" : ""}><a href={`#toc-${i}`} onClick={e => { e.preventDefault(); document.getElementById(`toc-${i}`)?.scrollIntoView({ behavior: "smooth", block: "start" }) }}>{item.text}</a></li>)}</ol>
  </details>
}

type Pending = { quote: string; prefix: string; suffix: string; top: number }
type Me = { email: string; role: string }
const POLL_MS = 15_000
const IMAGE_PLACEHOLDER = /^!\[([^\]]*)\]\(image-placeholder:\/\/[^)\s]+\)$/

function useAgo() {
  const { tr } = useI18n()
  return (d?: string | null) => {
    if (!d) return "—"
    const s = (Date.now() - new Date(d).getTime()) / 1000
    if (s < 60) return tr("vừa xong", "just now")
    if (s < 3600) return Math.floor(s / 60) + tr(" phút trước", " min ago")
    if (s < 86400) return Math.floor(s / 3600) + tr(" giờ trước", "h ago")
    return new Date(d).toLocaleDateString()
  }
}

/** The rendered article with comment highlights. Re-marks only when the text or the set of passages changes. */
const ArticleView = memo(function ArticleView({ html, anchors, comments, active, onSelect, onMarkClick, onMissing }: {
  html: string; anchors: string; comments: ArticleComment[]; active: string | null
  onSelect: (p: Pending | null) => void; onMarkClick: (id: string) => void; onMissing: (ids: Set<string>) => void
}) {
  const art = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = art.current
    if (!el) return
    el.innerHTML = html
    // Table of contents targets: H2/H3 in document order, matching tocOf().
    el.querySelectorAll("h2, h3").forEach((h, i) => { h.id = `toc-${i}` })
    onMissing(markComments(el, comments))
  }, [html, anchors])
  useEffect(() => {
    const el = art.current
    if (!el) return
    el.querySelectorAll("mark.cmt-mark.on").forEach(m => m.classList.remove("on"))
    if (active) el.querySelectorAll(`mark[data-cid="${CSS.escape(active)}"]`).forEach(m => m.classList.add("on"))
  }, [active, anchors, html])
  const onMouseUp = () => {
    const sel = window.getSelection(), el = art.current, box = el?.closest(".final-wrap")
    if (!sel || sel.isCollapsed || !el || !box || !el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) return onSelect(null)
    const range = sel.getRangeAt(0), quote = squash(sel.toString()).trim()
    if (!quote) return onSelect(null)
    const before = document.createRange(); before.setStart(el, 0); before.setEnd(range.startContainer, range.startOffset)
    const after = document.createRange(); after.setStart(range.endContainer, range.endOffset); after.setEnd(el, el.childNodes.length)
    onSelect({ quote, prefix: squash(before.toString()).trim().slice(-60), suffix: squash(after.toString()).trim().slice(0, 60), top: range.getBoundingClientRect().top - box.getBoundingClientRect().top })
  }
  const onClick = (e: ReactMouseEvent) => {
    const cid = (e.target as HTMLElement).closest<HTMLElement>("mark[data-cid]")?.dataset.cid
    if (cid) onMarkClick(cid)
  }
  return <article ref={art} className="crm-draft" onMouseUp={onMouseUp} onClick={onClick} />
})

/** Google-Docs-style editing of the rendered article; Save turns the edited HTML back into Markdown. */
function RichEditor({ draft, articleId, header, saving, onSave, onCancel }: { draft: string; articleId: string; header: ReactNode; saving: boolean; onSave: (markdown: string, eventTimeStamp: number) => void; onCancel: () => void }) {
  const { tr } = useI18n()
  const ed = useRef<HTMLDivElement>(null)
  const [dirty, setDirty] = useState(false)
  useLayoutEffect(() => {
    const el = ed.current
    if (!el) return
    el.innerHTML = markdownToHtml(normalizeDraftOutput(draft))
    // Image placeholders stay in the Markdown untouched: shown as a locked chip, written back as stored.
    el.querySelectorAll("p").forEach(p => {
      const m = (p.textContent ?? "").trim().match(IMAGE_PLACEHOLDER)
      if (!m) return
      const chip = document.createElement("div")
      chip.className = "img-ph"; chip.contentEditable = "false"; chip.dataset.md = m[0]; chip.textContent = `🖼 ${m[1] || tr("Ảnh minh hoạ", "Image")}`
      p.replaceWith(chip)
    })
    // Media Library images and videos are locked blocks too: moved or deleted whole, never half-edited.
    el.querySelectorAll<HTMLElement>("[data-md]").forEach(node => { node.contentEditable = "false" })
    document.execCommand("defaultParagraphSeparator", false, "p")
    el.focus()
  }, [draft])
  useEffect(() => { markUnsaved(`final-${articleId}`, dirty); return () => markUnsaved(`final-${articleId}`, false) }, [dirty, articleId])
  const cmd = (name: string, value?: string) => { ed.current?.focus(); document.execCommand(name, false, value); setDirty(true) }
  const link = () => {
    const url = window.prompt(tr("Dán link (https://…)", "Paste a link (https://…)"), "https://")
    if (url && /^https?:\/\/\S+$/.test(url)) cmd("createLink", url)
  }
  const save = (t: number) => { if (ed.current) onSave(htmlToMarkdown(ed.current), t) }
  const tool = (icon: string, label: string, run: () => void) =>
    <button key={label} type="button" className="icon-btn" title={label} aria-label={label} onMouseDown={e => e.preventDefault()} onClick={run}><I n={icon} /></button>
  return <>
    <div className="rte-bar" role="toolbar" aria-label={tr("Định dạng", "Formatting")}>
      <select aria-label={tr("Kiểu đoạn", "Block style")} defaultValue="" onMouseDown={e => e.stopPropagation()} onChange={e => { cmd("formatBlock", e.target.value); e.target.value = "" }}>
        <option value="" disabled>{tr("Kiểu đoạn", "Style")}</option>
        <option value="p">{tr("Đoạn văn", "Paragraph")}</option>
        <option value="h1">H1</option><option value="h2">H2</option><option value="h3">H3</option><option value="h4">H4</option>
      </select>
      {tool("bold", tr("Đậm (Ctrl+B)", "Bold (Ctrl+B)"), () => cmd("bold"))}
      {tool("italic", tr("Nghiêng (Ctrl+I)", "Italic (Ctrl+I)"), () => cmd("italic"))}
      {tool("link", tr("Chèn link", "Insert link"), link)}
      {tool("unlink", tr("Bỏ link", "Remove link"), () => cmd("unlink"))}
      {tool("list", tr("Danh sách chấm", "Bulleted list"), () => cmd("insertUnorderedList"))}
      {tool("list-numbers", tr("Danh sách số", "Numbered list"), () => cmd("insertOrderedList"))}
      {tool("clear-formatting", tr("Xoá định dạng", "Clear formatting"), () => cmd("removeFormat"))}
      {tool("arrow-back-up", tr("Hoàn tác (Ctrl+Z)", "Undo (Ctrl+Z)"), () => cmd("undo"))}
      {tool("arrow-forward-up", tr("Làm lại", "Redo"), () => cmd("redo"))}
      <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
        <button className="btn" disabled={saving} onClick={() => { if (!dirty || window.confirm(tr("Bỏ các thay đổi chưa lưu?", "Discard unsaved changes?"))) onCancel() }}>{tr("Huỷ", "Cancel")}</button>
        <button className="btn primary" disabled={saving || !dirty} onClick={e => save(e.timeStamp)}><I n="device-floppy" />{saving ? tr("Đang lưu…", "Saving…") : tr("Lưu", "Save")}</button>
      </span>
    </div>
    <div className="final-main">
      {header}
      <div ref={ed} className="crm-draft rte" contentEditable suppressContentEditableWarning spellCheck
        onInput={() => setDirty(true)}
        onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); if (dirty) save(e.timeStamp) } }} />
    </div>
  </>
}

/** Text box with its own state, so typing never re-renders the article. */
function Composer({ placeholder, submit, onSend, onCancel, autoFocus }: { placeholder: string; submit: string; onSend: (body: string, eventTimeStamp: number) => Promise<boolean>; onCancel: () => void; autoFocus?: boolean }) {
  const { tr } = useI18n()
  const [body, setBody] = useState("")
  const [busy, setBusy] = useState(false)
  const send = async (t: number) => { if (!body.trim() || busy) return; setBusy(true); if (await onSend(body, t)) setBody(""); setBusy(false) }
  return <div className="cmt-compose" onClick={e => e.stopPropagation()}>
    <textarea autoFocus={autoFocus} value={body} onChange={e => setBody(e.target.value)} placeholder={placeholder} rows={2}
      onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") void send(e.timeStamp); if (e.key === "Escape") onCancel() }} />
    <div className="cmt-acts"><button className="btn primary" disabled={!body.trim() || busy} onClick={e => void send(e.timeStamp)}>{submit}</button><button className="btn" onClick={onCancel}>{tr("Huỷ", "Cancel")}</button></div>
  </div>
}

const Who = ({ email, role, at }: { email: string; role: string; at: string }) => {
  const ago = useAgo()
  return <div className="cmt-head"><Av name={person(email)} round /><b>{person(email)}</b><span className="tag t-gray">{role}</span><span className="muted" style={{ marginLeft: "auto" }} title={new Date(at).toLocaleString()}>{ago(at)}</span></div>
}

const CommentCard = memo(function CommentCard({ c, articleId, me, active, missing, onFocus, onAct }: {
  c: ArticleComment; articleId: string; me: Me; active: boolean; missing: boolean; onFocus: (id: string) => void
  onAct: (t: number, optimistic: (list: ArticleComment[]) => ArticleComment[], job: () => Promise<ArticleComment[]>, done?: string) => Promise<boolean>
}) {
  const { tr } = useI18n()
  const ago = useAgo()
  const [replying, setReplying] = useState(false)
  const read = c.readBy?.includes(me.email)
  const patch = (fn: (x: ArticleComment) => ArticleComment) => (list: ArticleComment[]) => list.map(x => x.id === c.id ? fn(x) : x)
  const now = () => new Date().toISOString()
  const canDelete = (author: string) => author === me.email || me.role === "admin"
  return <div id={`cmt-${c.id}`} className={`cmt${active ? " on" : ""}${c.resolvedAt ? " done" : ""}${!read && !c.resolvedAt ? " unread" : ""}`} onClick={() => onFocus(c.id)}>
    <Who email={c.author} role={c.authorRole} at={c.createdAt} />
    {c.kind === "revision" ? <div><span className="tag t-orange">Request Revision</span></div> : <div className="cmt-quote">“{c.quote}”{missing && <div className="cmt-gone">{tr("Đoạn này không còn trong bài (đã sửa)", "Passage no longer in the text (edited)")}</div>}</div>}
    <div className="cmt-body">{c.body}</div>
    {(c.replies ?? []).map((r: CommentReply) => <div key={r.id} className="cmt-reply">
      <Who email={r.author} role={r.authorRole} at={r.createdAt} />
      <div className="cmt-body">{r.body}</div>
      {canDelete(r.author) && !r.id.startsWith("tmp-") && <button className="link-btn" onClick={e => { e.stopPropagation(); if (window.confirm(tr("Xoá trả lời này?", "Delete this reply?"))) void onAct(e.timeStamp, patch(x => ({ ...x, replies: (x.replies ?? []).filter(y => y.id !== r.id) })), () => db.deleteCommentReply(articleId, c.id, r.id)) }}>{tr("Xoá", "Delete")}</button>}
    </div>)}
    {c.resolvedAt && <div className="muted">{tr("Đã giải quyết bởi", "Resolved by")} {person(c.resolvedBy ?? "")} · {ago(c.resolvedAt)}</div>}
    {replying
      ? <Composer autoFocus placeholder={tr("Trả lời… (Ctrl+Enter để gửi)", "Reply… (Ctrl+Enter to send)")} submit={tr("Trả lời", "Reply")} onCancel={() => setReplying(false)}
          onSend={async (body, t) => { const ok = await onAct(t, patch(x => ({ ...x, readBy: [me.email], replies: [...(x.replies ?? []), { id: `tmp-${Date.now()}`, body, author: me.email, authorRole: me.role, createdAt: now() }] })), () => db.addCommentReply(articleId, c.id, body)); if (ok) setReplying(false); return ok }} />
      : !c.id.startsWith("tmp-") && <div className="cmt-acts" onClick={e => e.stopPropagation()}>
        <button className="btn" onClick={() => setReplying(true)}><I n="message-reply" />{tr("Trả lời", "Reply")}{c.replies?.length ? ` (${c.replies.length})` : ""}</button>
        {!read && !c.resolvedAt && <button className="btn" onClick={e => void onAct(e.timeStamp, patch(x => ({ ...x, readBy: [...(x.readBy ?? []), me.email] })), () => db.updateArticleComment(articleId, c.id, { read: true }))}><I n="eye-check" />{tr("Đã đọc", "Read")}</button>}
        {c.resolvedAt
          ? <button className="btn" onClick={e => void onAct(e.timeStamp, patch(x => ({ ...x, resolvedAt: null, resolvedBy: null })), () => db.updateArticleComment(articleId, c.id, { resolved: false }))}><I n="arrow-back-up" />{tr("Mở lại", "Reopen")}</button>
          : <button className="btn" onClick={e => void onAct(e.timeStamp, patch(x => ({ ...x, resolvedAt: now(), resolvedBy: me.email, readBy: [...new Set([...(x.readBy ?? []), me.email])] })), () => db.updateArticleComment(articleId, c.id, { resolved: true }), tr("Đã đánh dấu giải quyết", "Marked resolved"))}><I n="circle-check" />{tr("Giải quyết", "Resolve")}</button>}
        {canDelete(c.author) && <button className="icon-btn" aria-label={tr("Xoá comment", "Delete comment")} onClick={e => { if (window.confirm(tr("Xoá comment này?", "Delete this comment?"))) void onAct(e.timeStamp, list => list.filter(x => x.id !== c.id), () => db.deleteArticleComment(articleId, c.id)) }}><I n="trash" /></button>}
      </div>}
  </div>
})

export default function FinalArticle({ article, title, me, canEdit, onSaveDraft }: {
  article: Article
  title: string
  me: Me
  canEdit: boolean
  onSaveDraft: (draft: string) => Promise<boolean>
}) {
  const { tr } = useI18n()
  const ago = useAgo()
  const draft = article.draft ?? ""
  const h1 = draft.match(/^#\s+(.+)$/m)?.[1]?.trim() || title
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [comments, setCommentsState] = useState<ArticleComment[]>(article.comments ?? [])
  const latest = useRef(comments)
  const setComments = (list: ArticleComment[]) => { latest.current = list; setCommentsState(list) }
  const [showResolved, setShowResolved] = useState(false)
  const [pending, setPending] = useState<Pending | null>(null)
  const [composing, setComposing] = useState<Pending | null>(null)
  const [active, setActive] = useState<string | null>(null)
  const [missing, setMissing] = useState<Set<string>>(new Set())
  // Kept per browser: a viewing preference, not shared state.
  const [sideHidden, setSideHidden] = useStoredFlag("writer:final-comments-hidden")
  // The right column shows comments or, while placing images and videos, the Media Library panel.
  const [mediaOpen, setMediaOpen] = useState(false)

  // Shared between accounts: poll while the page is visible, refresh on focus, and only re-render when something changed.
  useEffect(() => {
    let alive = true, last = ""
    const load = () => {
      if (document.visibilityState !== "visible") return
      void db.listArticleComments(article.id).then(list => {
        const key = JSON.stringify(list)
        if (alive && key !== last && !latest.current.some(c => c.id.startsWith("tmp-") || c.replies?.some(r => r.id.startsWith("tmp-")))) { last = key; setComments(list) }
      }).catch(() => {})
    }
    load()
    const timer = window.setInterval(load, POLL_MS)
    window.addEventListener("focus", load)
    return () => { alive = false; window.clearInterval(timer); window.removeEventListener("focus", load) }
  }, [article.id])

  const html = useMemo(() => markdownToHtml(normalizeDraftOutput(draftWithoutImagePlaceholders(draft))), [draft])
  const visible = useMemo(() => comments.filter(c => showResolved || !c.resolvedAt), [comments, showResolved])
  const passages = useMemo(() => visible.filter(c => c.kind !== "revision"), [visible])
  const anchors = useMemo(() => passages.map(c => `${c.id}\u0001${c.quote}\u0001${c.prefix}`).join("\u0002"), [passages])

  // Optimistic: the change shows at once; the server's list replaces it, or the old list comes back on error.
  const act = async (t: number, optimistic: (list: ArticleComment[]) => ArticleComment[], job: () => Promise<ArticleComment[]>, done?: string) => {
    const before = latest.current
    setComments(optimistic(before))
    try { setComments(await trackHandoff(t, job)); if (done) toast(done); return true }
    catch (err) { setComments(before); toastErr(err); return false }
  }
  const actRef = useRef(act); actRef.current = act
  const stableAct = useMemo(() => (...args: Parameters<typeof act>) => actRef.current(...args), [])
  const focusComment = useMemo(() => (id: string) => {
    setActive(id)
    document.querySelector(`.final-main mark[data-cid="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" })
  }, [])
  const onMarkClick = useMemo(() => (id: string) => { setActive(id); setSideHidden(false); document.getElementById(`cmt-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }) }, [])

  const save = async (markdown: string, t: number) => {
    if (markdown.trim() === draft.trim()) { setEditing(false); return }
    setSaving(true)
    try { if (await trackHandoff(t, () => onSaveDraft(markdown))) { setEditing(false); toast(tr("Đã lưu bài đã sửa", "Edited article saved")) } }
    finally { setSaving(false) }
  }
  const sendComment = async (body: string, t: number) => {
    if (!composing) return false
    const c = composing
    const ok = await act(t, list => [...list, { id: `tmp-${Date.now()}`, kind: "passage" as const, quote: c.quote, prefix: c.prefix, suffix: c.suffix, body, author: me.email, authorRole: me.role, createdAt: new Date().toISOString(), readBy: [me.email] }],
      () => db.addArticleComment(article.id, { quote: c.quote, prefix: c.prefix, suffix: c.suffix, body }))
    if (ok) { setComposing(null); window.getSelection()?.removeAllRanges() }
    return ok
  }

  const review = article.humanReview
  const open = comments.filter(c => !c.resolvedAt).length
  const unread = comments.filter(c => !c.resolvedAt && !c.readBy?.includes(me.email)).length
  const meta = <div className="box" style={{ marginBottom: 12 }}>
    <div className="box-row"><div className="grow"><div className="s">Meta title · {h1.length} chars</div>{h1}</div></div>
  </div>
  const toc = useMemo(() => tocOf(normalizeDraftOutput(draftWithoutImagePlaceholders(draft))), [draft])
  const sideLabel = sideHidden ? tr("Hiện comment", "Show comments") : tr("Ẩn comment", "Hide comments")
  const sideToggle = <button className="btn" aria-pressed={!sideHidden && !mediaOpen} title={sideLabel} aria-label={sideLabel} onClick={() => { if (mediaOpen) { setMediaOpen(false); setSideHidden(false) } else setSideHidden(!sideHidden) }}>
    <I n={sideHidden ? "layout-sidebar-right-expand" : "layout-sidebar-right-collapse"} />Comments{open ? <span className={`tag t-${unread ? "blue" : "gray"}`}>{open}</span> : null}</button>
  return <div className={`final-wrap${sideHidden ? " no-side" : ""}`}>
    {editing
      // The toolbar spans the whole tab and sticks right under the tab bar while the article scrolls.
      ? <RichEditor draft={draft} articleId={article.id} header={meta} saving={saving} onSave={(md, t) => void save(md, t)} onCancel={() => setEditing(false)} />
      : <>
        {/* Same sticky bar as the editor toolbar: Edit and the comments switch stay reachable while reading. */}
        <div className="rte-bar final-viewbar">
          {canEdit && <button className="btn" onClick={() => { setPending(null); setEditing(true) }}><I n="pencil" />{tr("Sửa bài", "Edit")}</button>}
          <span className="muted final-hint">{tr("Bôi đen một đoạn để comment", "Select a passage to comment")}</span>
          <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
            {article.manualDraftEdit && <span className="muted">{tr("Sửa tay bởi", "Edited by")} {person(article.manualDraftEdit.by)} · {ago(article.manualDraftEdit.at)}</span>}
            {canEdit && <button className="btn" aria-pressed={mediaOpen && !sideHidden} onClick={() => { const next = !(mediaOpen && !sideHidden); setMediaOpen(next); if (next) setSideHidden(false) }}><I n="photo" />Media</button>}
            {sideToggle}
          </span>
        </div>
        <div className="final-main">
          {meta}
          <Toc items={toc} />
          <ArticleView html={html} anchors={anchors} comments={passages} active={active} onSelect={setPending} onMarkClick={onMarkClick} onMissing={setMissing} />
          {pending && <button className="btn primary final-add" style={{ top: pending.top - 36 }} onMouseDown={e => e.preventDefault()} onClick={() => { setComposing(pending); setPending(null); setSideHidden(false) }}><I n="message-plus" />Comment</button>}
        </div>
      </>}
    {!sideHidden && mediaOpen && !editing && <aside className="final-side">
      <div className="final-side-head"><b>Media</b><span className="muted">{tr("Gợi ý ảnh và video theo từng heading", "Images and videos suggested per heading")}</span>
        <button className="icon-btn" style={{ marginLeft: "auto" }} aria-label={tr("Đóng Media", "Close Media")} onClick={() => setMediaOpen(false)}><I n="x" /></button></div>
      <ArticleMediaPanel articleId={article.id} draft={draft} keywords={[primaryKeyword(article), article.keywords].filter(Boolean).join(" ")} canEdit={canEdit} onSaveDraft={onSaveDraft} />
    </aside>}
    {!sideHidden && !(mediaOpen && !editing) && <aside className="final-side">
      <div className="final-side-head"><b>Comments</b><span className="muted">{open} {tr("mở", "open")}{unread ? ` · ${unread} ${tr("chưa đọc", "unread")}` : ""}</span>
        <label className="muted" style={{ marginLeft: "auto" }}><input type="checkbox" checked={showResolved} onChange={e => setShowResolved(e.target.checked)} /> {tr("Hiện đã giải quyết", "Show resolved")}</label></div>
      {review && <div className="final-review">
        <span className={`tag t-${review.status === "approved" ? "green" : "orange"}`}>{review.status === "approved" ? tr("Đã duyệt", "Approved") : tr("Cần sửa", "Needs Revision")}</span>
        {review.reviewer && <span className="rchip"><Av name={person(review.reviewer)} round />{person(review.reviewer)}</span>}
        <span className="muted">{ago(review.reviewedAt)}</span>
      </div>}
      {composing && <div className="cmt on">
        <Who email={me.email} role={me.role} at={new Date().toISOString()} />
        <div className="cmt-quote">“{composing.quote}”</div>
        <Composer autoFocus placeholder={tr("Viết feedback… (Ctrl+Enter để gửi)", "Write feedback… (Ctrl+Enter to send)")} submit={tr("Gửi", "Send")} onSend={sendComment} onCancel={() => setComposing(null)} />
      </div>}
      {!visible.length && !composing && <div className="muted" style={{ padding: 8 }}>{tr("Chưa có comment.", "No comments yet.")}</div>}
      {[...visible].sort((x, y) => Number(y.kind === "revision") - Number(x.kind === "revision")).map(c => <CommentCard key={c.id} c={c} articleId={article.id} me={me} active={active === c.id} missing={missing.has(c.id)} onFocus={focusComment} onAct={stableAct} />)}
    </aside>}
  </div>
}
