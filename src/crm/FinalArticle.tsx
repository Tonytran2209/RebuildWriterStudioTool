import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react"
import type { Article, ArticleComment } from "../types"
import { useI18n } from "../lib/i18n"
import * as db from "../lib/db"
import { markdownToHtml, normalizeDraftOutput } from "../lib/draftExport"
import { draftWithoutImagePlaceholders } from "../lib/qualityPolicy"
import { I, markUnsaved, person, toast, toastErr, trackHandoff } from "./ui"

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

type Pending = { quote: string; prefix: string; suffix: string; top: number }

export default function FinalArticle({ article, title, me, canEdit, onSaveDraft }: {
  article: Article
  title: string
  me: { email: string; role: string }
  canEdit: boolean
  onSaveDraft: (draft: string) => Promise<boolean>
}) {
  const { tr } = useI18n()
  const ago = (d?: string | null) => d ? new Date(d).toLocaleString() : "—"
  const draft = article.draft ?? ""
  const h1 = draft.match(/^#\s+(.+)$/m)?.[1]?.trim() || title
  const [editing, setEditing] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [comments, setComments] = useState<ArticleComment[]>(article.comments ?? [])
  const [showResolved, setShowResolved] = useState(false)
  const [pending, setPending] = useState<Pending | null>(null)
  const [composing, setComposing] = useState<Pending | null>(null)
  const [body, setBody] = useState("")
  const [active, setActive] = useState<string | null>(null)
  const [missing, setMissing] = useState<Set<string>>(new Set())
  const wrap = useRef<HTMLDivElement>(null)
  const art = useRef<HTMLElement>(null)

  // Comments are shared between roles: load the latest on open and whenever the tab comes back into focus.
  useEffect(() => {
    let alive = true
    const load = () => void db.listArticleComments(article.id).then(list => { if (alive) setComments(list) }).catch(() => {})
    load()
    window.addEventListener("focus", load)
    return () => { alive = false; window.removeEventListener("focus", load) }
  }, [article.id])
  useEffect(() => { markUnsaved(`final-${article.id}`, editing !== null && editing !== draft); return () => markUnsaved(`final-${article.id}`, false) }, [editing, draft, article.id])

  const visible = comments.filter(c => showResolved || !c.resolvedAt)
  const html = markdownToHtml(normalizeDraftOutput(draftWithoutImagePlaceholders(draft)))
  useLayoutEffect(() => {
    const el = art.current
    if (!el) return
    el.innerHTML = html
    setMissing(markComments(el, visible))
    el.querySelectorAll<HTMLElement>(`mark[data-cid="${active}"]`).forEach(m => m.classList.add("on"))
  }, [html, JSON.stringify(visible.map(c => [c.id, c.quote])), active, editing])

  const onMouseUp = () => {
    const sel = window.getSelection(), el = art.current, box = wrap.current
    if (!sel || sel.isCollapsed || !el || !box || !el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) return setPending(null)
    const range = sel.getRangeAt(0), quote = squash(sel.toString()).trim()
    if (!quote) return setPending(null)
    const before = document.createRange(); before.setStart(el, 0); before.setEnd(range.startContainer, range.startOffset)
    const after = document.createRange(); after.setStart(range.endContainer, range.endOffset); after.setEnd(el, el.childNodes.length)
    setPending({ quote, prefix: squash(before.toString()).trim().slice(-60), suffix: squash(after.toString()).trim().slice(0, 60), top: range.getBoundingClientRect().top - box.getBoundingClientRect().top })
  }
  const onArticleClick = (e: ReactMouseEvent) => {
    const cid = (e.target as HTMLElement).closest<HTMLElement>("mark[data-cid]")?.dataset.cid
    if (cid) { setActive(cid); document.getElementById(`cmt-${cid}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }) }
  }
  const focusComment = (id: string) => {
    setActive(id)
    art.current?.querySelector(`mark[data-cid="${id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" })
  }
  const act = async (eventTimeStamp: number, job: () => Promise<ArticleComment[]>, done?: string) => {
    try { setComments(await trackHandoff(eventTimeStamp, job)); if (done) toast(done) } catch (err) { toastErr(err) }
  }
  const send = async (eventTimeStamp: number) => {
    if (!composing || !body.trim()) return
    await act(eventTimeStamp, () => db.addArticleComment(article.id, { quote: composing.quote, prefix: composing.prefix, suffix: composing.suffix, body }), tr("Đã thêm comment", "Comment added"))
    setComposing(null); setBody(""); window.getSelection()?.removeAllRanges()
  }
  const save = async (eventTimeStamp: number) => {
    if (editing === null) return
    setSaving(true)
    try {
      if (await trackHandoff(eventTimeStamp, () => onSaveDraft(editing))) { setEditing(null); toast(tr("Đã lưu bài đã sửa", "Edited article saved")) }
    } finally { setSaving(false) }
  }

  const open = comments.filter(c => !c.resolvedAt).length
  const unread = comments.filter(c => !c.resolvedAt && !c.readBy?.includes(me.email)).length
  return <div className="final-wrap" ref={wrap}>
    <div className="final-main">
      <div className="box" style={{ marginBottom: 12 }}>
        <div className="box-row"><div className="grow"><div className="s">Meta title · {h1.length} chars</div>{h1}</div></div>
      </div>
      <div className="final-bar">
        {editing === null
          ? <>{canEdit && <button className="btn" onClick={() => { setPending(null); setEditing(draft) }}><I n="pencil" />{tr("Sửa bài", "Edit")}</button>}
            <span className="muted">{tr("Bôi đen một đoạn để comment", "Select a passage to comment")}</span></>
          : <><button className="btn primary" disabled={saving || editing === draft || !editing.trim()} onClick={e => void save(e.timeStamp)}><I n="device-floppy" />{saving ? tr("Đang lưu…", "Saving…") : tr("Lưu", "Save")}</button>
            <button className="btn" disabled={saving} onClick={() => setEditing(null)}>{tr("Huỷ", "Cancel")}</button>
            <span className="muted">Markdown: <code>## H2</code> · <code>**bold**</code> · <code>[link](url)</code></span></>}
        {article.manualDraftEdit && <span className="muted" style={{ marginLeft: "auto" }}>{tr("Sửa tay bởi", "Edited by")} {person(article.manualDraftEdit.by)} · {ago(article.manualDraftEdit.at)}</span>}
      </div>
      {editing !== null
        ? <textarea className="final-edit" value={editing} onChange={e => setEditing(e.target.value)} aria-label={tr("Nội dung bài (Markdown)", "Article text (Markdown)")} />
        : <article ref={art} className="crm-draft" onMouseUp={onMouseUp} onClick={onArticleClick} />}
      {pending && editing === null && <button className="btn primary final-add" style={{ top: pending.top - 36 }} onMouseDown={e => e.preventDefault()} onClick={() => { setComposing(pending); setPending(null); setBody("") }}><I n="message-plus" />Comment</button>}
    </div>
    <aside className="final-side">
      <div className="final-side-head"><b>Comments</b><span className="muted">{open} {tr("mở", "open")}{unread ? ` · ${unread} ${tr("chưa đọc", "unread")}` : ""}</span>
        <label className="muted" style={{ marginLeft: "auto" }}><input type="checkbox" checked={showResolved} onChange={e => setShowResolved(e.target.checked)} /> {tr("Hiện đã giải quyết", "Show resolved")}</label></div>
      {composing && <div className="cmt on">
        <div className="cmt-quote">“{composing.quote}”</div>
        <textarea autoFocus value={body} onChange={e => setBody(e.target.value)} placeholder={tr("Viết feedback…", "Write feedback…")} rows={3} />
        <div className="cmt-acts"><button className="btn primary" disabled={!body.trim()} onClick={e => void send(e.timeStamp)}>{tr("Gửi", "Send")}</button><button className="btn" onClick={() => setComposing(null)}>{tr("Huỷ", "Cancel")}</button></div>
      </div>}
      {!visible.length && !composing && <div className="muted" style={{ padding: 8 }}>{tr("Chưa có comment.", "No comments yet.")}</div>}
      {visible.map(c => {
        const read = c.readBy?.includes(me.email)
        return <div key={c.id} id={`cmt-${c.id}`} className={`cmt${active === c.id ? " on" : ""}${c.resolvedAt ? " done" : ""}`} onClick={() => focusComment(c.id)}>
          <div className="cmt-head"><b>{person(c.author)}</b><span className="tag t-gray">{c.authorRole}</span>{!read && !c.resolvedAt && <span className="tag t-blue">{tr("mới", "new")}</span>}<span className="muted" style={{ marginLeft: "auto" }}>{ago(c.createdAt)}</span></div>
          <div className="cmt-quote">“{c.quote}”{missing.has(c.id) && <div className="cmt-gone">{tr("Đoạn này không còn trong bài (đã sửa)", "Passage no longer in the text (edited)")}</div>}</div>
          <div className="cmt-body">{c.body}</div>
          {c.resolvedAt && <div className="muted">{tr("Đã giải quyết bởi", "Resolved by")} {person(c.resolvedBy ?? "")} · {ago(c.resolvedAt)}</div>}
          <div className="cmt-acts" onClick={e => e.stopPropagation()}>
            {!read && !c.resolvedAt && <button className="btn" onClick={e => void act(e.timeStamp, () => db.updateArticleComment(article.id, c.id, { read: true }))}><I n="eye-check" />{tr("Đã đọc", "Mark read")}</button>}
            {c.resolvedAt
              ? <button className="btn" onClick={e => void act(e.timeStamp, () => db.updateArticleComment(article.id, c.id, { resolved: false }))}><I n="arrow-back-up" />{tr("Mở lại", "Reopen")}</button>
              : <button className="btn" onClick={e => void act(e.timeStamp, () => db.updateArticleComment(article.id, c.id, { resolved: true }), tr("Đã đánh dấu giải quyết", "Marked resolved"))}><I n="circle-check" />{tr("Giải quyết", "Resolve")}</button>}
            {(c.author === me.email || me.role === "admin") && <button className="icon-btn" aria-label={tr("Xoá comment", "Delete comment")} onClick={e => { if (window.confirm(tr("Xoá comment này?", "Delete this comment?"))) void act(e.timeStamp, () => db.deleteArticleComment(article.id, c.id)) }}><I n="trash" /></button>}
          </div>
        </div>
      })}
    </aside>
  </div>
}
