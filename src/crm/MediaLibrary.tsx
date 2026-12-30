import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { addMediaVideos, approveMediaItems, deleteMediaItem, fetchMediaLibrary, importWordPressMedia, proposeArticleMedia, suggestArticleMedia, updateMediaItem } from "../lib/db"
import { draftSections, draftWithoutMedia, insertMedia, mediaMarkdown, parseWordPressMediaExport, rankMedia, removeMedia, type MediaItem } from "../lib/mediaLibrary"
import { useI18n } from "../lib/i18n"
import { I, confirmDiscard, toast, toastErr, trackHandoff } from "./ui"

/* One Media Library list for the whole CRM (this screen and the Final Article media panel), loaded once per session. */
let shared: { items: MediaItem[]; loaded: boolean } = { items: [], loaded: false }
const listeners = new Set<() => void>()
const publish = (items: MediaItem[]) => { shared = { items, loaded: true }; listeners.forEach(listener => listener()) }
let loading: Promise<void> | null = null
export function useMediaLibrary(railwayUrl?: string) {
  const state = useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => shared)
  useEffect(() => {
    if (shared.loaded || loading) return
    loading = fetchMediaLibrary(railwayUrl).then(publish, error => { publish([]); toastErr(error) }).finally(() => { loading = null })
  }, [railwayUrl])
  return { items: state.items, loaded: state.loaded, setItems: publish }
}

const ROW_PAGE = 100
const thumbOf = (item: MediaItem) => item.kind === "image" ? item.url : item.thumbnailUrl
export function MediaThumb({ item, size = 40 }: { item: MediaItem; size?: number }) {
  const src = thumbOf(item)
  return <span className="media-thumb" style={{ width: size * 1.5, height: size }}>
    {src ? <img src={src} alt="" loading="lazy" /> : <I n={item.kind === "video" ? "brand-youtube" : "photo"} />}
    {item.kind === "video" && <I n="player-play-filled" s={{ position: "absolute", color: "#fff", fontSize: 14, textShadow: "0 0 3px #000" }} />}
  </span>
}

/** Media Library screen: WordPress images (export file) and YouTube / Wistia links, reviewed before articles may use them. */
export default function MediaLibraryPage({ railwayUrl, isAdmin, header }: { railwayUrl: string; isAdmin: boolean; header: (actions: ReactNode) => ReactNode }) {
  const { tr } = useI18n()
  const { items, loaded, setItems } = useMediaLibrary(railwayUrl)
  const [kind, setKind] = useState<"all" | "image" | "video">("all")
  const [state, setState] = useState<"all" | "approved" | "pending">("all")
  const [filter, setFilter] = useState("")
  const [limit, setLimit] = useState(ROW_PAGE)
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const [bulk, setBulk] = useState(false)
  const file = useRef<HTMLInputElement>(null)

  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return items
      .filter(item => (kind === "all" || item.kind === kind) && (state === "all" || item.approved === (state === "approved")))
      .filter(item => !q || [item.title, item.alt, item.caption, item.url, ...item.topics].some(value => String(value ?? "").toLowerCase().includes(q)))
      .sort((a, b) => b.addedAt.localeCompare(a.addedAt))
  }, [items, kind, state, filter])
  const approvedCount = items.filter(item => item.approved).length
  const filtered = kind !== "all" || state !== "all" || filter.trim() !== ""

  const importFile = async (selected: File | undefined, eventTimeStamp: number) => {
    if (!selected || importing) return
    setImporting(true)
    try {
      // Read here: a full media export is tens of MB, only the image list (a few MB) goes to the server.
      const parsed = parseWordPressMediaExport(await selected.text())
      if (!parsed.length) throw new Error(tr("File không có ảnh nào (chỉ đọc ảnh jpg, png, gif, webp, avif, svg).", "The file has no images (jpg, png, gif, webp, avif, svg)."))
      const result = await trackHandoff(eventTimeStamp, () => importWordPressMedia(parsed, selected.name, railwayUrl))
      setItems(result.items)
      toast(tr(`Đã đọc ${result.found} ảnh: thêm ${result.added}, cập nhật ${result.updated}.`, `Read ${result.found} images: ${result.added} added, ${result.updated} updated.`))
    } catch (error) { toastErr(error) }
    finally { setImporting(false); if (file.current) file.current.value = "" }
  }
  const approveFiltered = async (eventTimeStamp: number, approved: boolean) => {
    const ids = rows.filter(item => item.approved !== approved).map(item => item.id)
    if (!ids.length) return
    if (!window.confirm(approved ? tr(`Duyệt ${ids.length} media đang lọc? AI và gợi ý sẽ được dùng chúng cho bài viết.`, `Approve ${ids.length} filtered items for articles?`) : tr(`Bỏ duyệt ${ids.length} media đang lọc?`, `Unapprove ${ids.length} filtered items?`))) return
    setBulk(true)
    try { setItems(await trackHandoff(eventTimeStamp, () => approveMediaItems(ids, approved, railwayUrl))) }
    catch (error) { toastErr(error) }
    finally { setBulk(false) }
  }
  const save = async (item: MediaItem, patch: Partial<MediaItem>) => {
    const before = items
    setItems(items.map(entry => entry.id === item.id ? { ...entry, ...patch } : entry))
    try { const next = await updateMediaItem(item.id, patch, railwayUrl); setItems(shared.items.map(entry => entry.id === next.id ? next : entry)) }
    catch (error) { setItems(before); toastErr(error) }
  }

  const actions = isAdmin && <>
    <input ref={file} type="file" accept=".xml,text/xml,application/xml" hidden onChange={event => void importFile(event.target.files?.[0], event.timeStamp)} />
    <button className="btn" disabled={importing} onClick={() => file.current?.click()} title={tr("WP Admin › Tools › Export › Media, rồi chọn file XML vừa tải", "WP Admin › Tools › Export › Media, then pick the downloaded XML")}>
      <I n={importing ? "loader-2" : "brand-wordpress"} /><span>{importing ? tr("Đang nhập…", "Importing…") : tr("Nhập ảnh WordPress", "Import WordPress images")}</span></button>
    <button className="btn primary" onClick={() => setAdding(true)}><I n="video-plus" /><span>{tr("Thêm video", "Add videos")}</span></button>
  </>
  const openItem = items.find(item => item.id === open)
  return <>
    {header(actions)}
    <div className="card">
      <div className="vbar">
        <span className="btn ghost" style={{ cursor: "default" }}><I n="photo" />Media Library<span className="count">· {rows.length}</span></span>
        <span className="muted" style={{ color: "var(--f3)", marginLeft: 6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tr(`${approvedCount}/${items.length} đã duyệt. Chỉ media đã duyệt được gợi ý cho bài viết.`, `${approvedCount}/${items.length} approved. Only approved media is suggested for articles.`)}</span>
        <span className="grow" />
        <select aria-label={tr("Loại media", "Media type")} value={kind} onChange={event => { setKind(event.target.value as typeof kind); setLimit(ROW_PAGE) }}>
          <option value="all">{tr("Ảnh và video", "Images and videos")}</option><option value="image">{tr("Ảnh", "Images")}</option><option value="video">Video</option>
        </select>
        <select aria-label={tr("Trạng thái duyệt", "Review state")} value={state} onChange={event => { setState(event.target.value as typeof state); setLimit(ROW_PAGE) }}>
          <option value="all">{tr("Mọi trạng thái", "Any state")}</option><option value="approved">{tr("Đã duyệt", "Approved")}</option><option value="pending">{tr("Chưa duyệt", "Not approved")}</option>
        </select>
        <span className="btn ghost" style={{ cursor: "text" }}><I n="filter" /><input aria-label="Filter" placeholder="Filter…" value={filter} onChange={event => { setFilter(event.target.value); setLimit(ROW_PAGE) }} /></span>
      </div>
      {isAdmin && filtered && rows.length > 0 && <div className="bulk-bar" role="region" aria-label={tr("Duyệt hàng loạt", "Bulk review")}>
        <span>{tr(`${rows.length} media đang lọc`, `${rows.length} filtered`)}</span>
        <button className="btn" disabled={bulk} onClick={event => void approveFiltered(event.timeStamp, true)}><I n="check" />{tr("Duyệt tất cả", "Approve all")}</button>
        <button className="btn" disabled={bulk} onClick={event => void approveFiltered(event.timeStamp, false)}><I n="x" />{tr("Bỏ duyệt tất cả", "Unapprove all")}</button>
      </div>}
      {!loaded ? <div className="empty-state"><I n="loader-2" /><h3>{tr("Đang tải Media Library…", "Loading the Media Library…")}</h3></div>
        : !items.length ? <div className="empty-state"><I n="photo" /><h3>{tr("Chưa có media", "No media yet")}</h3>
          <div style={{ maxWidth: 460 }}>{tr("Ảnh: vào WP Admin › Tools › Export, chọn Media, tải file XML rồi bấm Nhập ảnh WordPress. Video: bấm Thêm video và dán link YouTube hoặc Wistia.", "Images: WP Admin › Tools › Export › Media, download the XML and click Import WordPress images. Videos: click Add videos and paste YouTube or Wistia links.")}</div></div>
        : <>
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th className="first"><span className="th-btn"><I n="photo" />Media</span></th><th><span className="th-btn"><I n="category" />{tr("Loại", "Type")}</span></th><th><span className="th-btn"><I n="text-caption" />Alt · caption</span></th><th><span className="th-btn"><I n="circle-check" />{tr("Duyệt", "Approved")}</span></th></tr></thead>
            <tbody>{rows.slice(0, limit).map(item => <tr key={item.id} tabIndex={0} style={{ cursor: "pointer" }} onClick={() => setOpen(item.id)} onKeyDown={event => { if (event.key === "Enter" && event.target === event.currentTarget) setOpen(item.id) }}>
              <td className="first"><span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}><MediaThumb item={item} /><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 360 }}>{item.title}</span></span></td>
              <td><span className={`tag t-${item.kind === "video" ? "purple" : "blue"}`}>{item.kind === "video" ? (item.provider === "wistia" ? "Wistia" : "YouTube") : tr("Ảnh", "Image")}</span></td>
              <td><span className="muted" style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 420 }}>{[item.alt, item.caption].filter(Boolean).join(" · ") || (item.kind === "image" ? <span style={{ color: "var(--c-orange)" }}>{tr("Thiếu alt", "No alt text")}</span> : "—")}</span></td>
              <td onClick={event => event.stopPropagation()}><button role="switch" aria-checked={item.approved} aria-label={tr(`Duyệt ${item.title}`, `Approve ${item.title}`)} disabled={!isAdmin} className={`toggle${item.approved ? " on" : ""}`} onClick={() => void save(item, { approved: !item.approved })} /></td>
            </tr>)}</tbody>
          </table></div>
          {rows.length > limit && <button type="button" className="foot" style={{ width: "100%", textAlign: "left", border: 0, background: "none", font: "inherit" }} onClick={() => setLimit(value => value + ROW_PAGE)}><I n="chevron-down" /> {tr(`Hiện thêm · còn ${rows.length - limit}`, `Show more · ${rows.length - limit} left`)}</button>}
          {!rows.length && <div className="empty-state"><I n="filter-off" /><h3>{tr("Không có media khớp bộ lọc", "No media matches the filter")}</h3></div>}
        </>}
    </div>
    {openItem && <Panel title={tr("Media", "Media")} icon="photo" onClose={() => setOpen(null)}><MediaDetails item={openItem} canEdit={isAdmin} onSave={patch => void save(openItem, patch)} onDelete={async () => {
      if (!window.confirm(tr(`Xoá "${openItem.title}" khỏi Media Library? Bài đã chèn media này không bị đổi.`, `Remove "${openItem.title}" from the Media Library? Articles that already use it are not changed.`))) return
      try { await deleteMediaItem(openItem.id, railwayUrl); setItems(shared.items.filter(entry => entry.id !== openItem.id)); setOpen(null) } catch (error) { toastErr(error) }
    }} /></Panel>}
    {adding && <Panel title={tr("Thêm video", "Add videos")} icon="video-plus" onClose={() => setAdding(false)}><AddVideos railwayUrl={railwayUrl} onAdded={next => { setItems(next); setAdding(false) }} /></Panel>}
  </>
}

function Panel({ title, icon, onClose, children }: { title: string; icon: string; onClose: () => void; children: ReactNode }) {
  const close = () => { if (confirmDiscard()) onClose() }
  return <>
    <div className="sp-overlay" onClick={close} />
    <div className="sp" role="dialog" aria-label={title}>
      <div className="sp-head"><span className="t"><I n={icon} />{title}</span><button className="icon-btn" aria-label="Close" onClick={close}><I n="x" /></button></div>
      <div className="sp-body">{children}</div>
    </div>
  </>
}

function MediaDetails({ item, canEdit, onSave, onDelete }: { item: MediaItem; canEdit: boolean; onSave: (patch: Partial<MediaItem>) => void; onDelete: () => void }) {
  const { tr } = useI18n()
  const [title, setTitle] = useState(item.title)
  const [alt, setAlt] = useState(item.alt ?? "")
  const [caption, setCaption] = useState(item.caption ?? "")
  const [topics, setTopics] = useState(item.topics.join(", "))
  useEffect(() => { setTitle(item.title); setAlt(item.alt ?? ""); setCaption(item.caption ?? ""); setTopics(item.topics.join(", ")) }, [item.id])
  const field = (label: string, icon: string, value: string, set: (value: string) => void, key: "title" | "alt" | "caption") =>
    <div className="frow"><div className="flabel"><I n={icon} />{label}</div><div className="fval"><input aria-label={label} disabled={!canEdit} value={value} onChange={event => set(event.target.value)} onBlur={() => { if (value.trim() !== ((item[key] as string | undefined) ?? "")) onSave({ [key]: value.trim() }) }} /></div></div>
  const preview = thumbOf(item)
  return <>
    {preview && <a href={item.url} target="_blank" rel="noreferrer" style={{ display: "block", marginBottom: 8 }}><img src={preview} alt={item.alt ?? ""} style={{ width: "100%", maxHeight: 260, objectFit: "contain", borderRadius: 6, background: "var(--bg3)" }} /></a>}
    <div className="fields" style={{ paddingTop: 0 }}>
      {field(tr("Tiêu đề", "Title"), "heading", title, setTitle, "title")}
      {item.kind === "image" && field("Alt", "text-caption", alt, setAlt, "alt")}
      {field("Caption", "message", caption, setCaption, "caption")}
      <div className="frow"><div className="flabel"><I n="tags" />Topics</div><div className="fval"><input aria-label="Topics" disabled={!canEdit} value={topics} placeholder={tr("cách nhau bằng dấu phẩy", "comma separated")} onChange={event => setTopics(event.target.value)} onBlur={() => { const next = topics.split(",").map(t => t.trim()).filter(Boolean); if (next.join(",") !== item.topics.join(",")) onSave({ topics: next }) }} /></div></div>
      <div className="frow"><div className="flabel"><I n="circle-check" />{tr("Duyệt", "Approved")}</div><div className="fval"><button role="switch" aria-checked={item.approved} aria-label={tr("Cho phép dùng trong bài viết", "Allow in articles")} disabled={!canEdit} className={`toggle${item.approved ? " on" : ""}`} onClick={() => onSave({ approved: !item.approved })} /></div></div>
      <div className="frow"><div className="flabel"><I n="link" />URL</div><div className="fval"><a href={item.url} target="_blank" rel="noreferrer" title={item.url} style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{item.url}</a></div></div>
      {item.wpId && <div className="frow"><div className="flabel"><I n="brand-wordpress" />WordPress ID</div><div className="fval">{item.wpId}</div></div>}
      {item.width && item.height ? <div className="frow"><div className="flabel"><I n="dimensions" />{tr("Kích thước", "Size")}</div><div className="fval">{item.width} × {item.height}</div></div> : null}
    </div>
    {item.kind === "image" && !item.alt && <p className="s" style={{ color: "var(--c-orange)" }}>{tr("Ảnh chưa có alt: nên thêm alt trước khi dùng trong bài.", "No alt text yet: add one before using the image in an article.")}</p>}
    <div style={{ display: "flex", gap: 6, marginTop: 14 }}>
      <button className="btn" onClick={() => void navigator.clipboard.writeText(mediaMarkdown(item)).then(() => toast(tr("Đã copy", "Copied")), toastErr)}><I n="copy" />{tr("Copy để dán vào bài", "Copy for the article")}</button>
      {canEdit && <button className="btn" style={{ marginLeft: "auto", color: "var(--danger)" }} onClick={onDelete}><I n="trash" />{tr("Xoá", "Delete")}</button>}
    </div>
  </>
}

function AddVideos({ railwayUrl, onAdded }: { railwayUrl: string; onAdded: (items: MediaItem[]) => void }) {
  const { tr } = useI18n()
  const [input, setInput] = useState("")
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const urls = input.split(/[\s,]+/).map(value => value.trim()).filter(Boolean)
  const add = async (eventTimeStamp: number) => {
    if (!urls.length || busy) return
    setBusy(true)
    setErrors([])
    try {
      const result = await trackHandoff(eventTimeStamp, () => addMediaVideos(urls, railwayUrl))
      toast(tr(`Đã thêm ${result.added} video, cập nhật ${result.updated}.`, `${result.added} videos added, ${result.updated} updated.`))
      // Links that failed stay listed in the open panel; the ones that worked are already in the list.
      if (result.errors?.length) { setErrors(result.errors); publish(result.items) }
      else onAdded(result.items)
    } catch (error) { toastErr(error) }
    finally { setBusy(false) }
  }
  return <>
    <div className="fsec" style={{ paddingTop: 4 }}><I n="clipboard-text" />&nbsp;{tr("Link YouTube hoặc Wistia", "YouTube or Wistia links")}</div>
    <textarea rows={6} className="inp" style={{ height: 140, padding: 8, resize: "vertical", width: "100%" }} aria-label={tr("Link video", "Video links")} value={input} disabled={busy} onChange={event => setInput(event.target.value)} placeholder={"https://www.youtube.com/watch?v=…\nhttps://<account>.wistia.com/medias/…"} />
    <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
      <span className="grow muted" style={{ fontSize: 12 }}>{tr("Mỗi dòng một link. Tiêu đề và ảnh đại diện lấy từ YouTube / Wistia. Video thêm vào được duyệt sẵn.", "One link per line. Title and thumbnail come from YouTube / Wistia. Added videos are approved.")}</span>
      <button type="button" className="btn primary" disabled={busy || !urls.length} onClick={event => void add(event.timeStamp)}><I n={busy ? "loader-2" : "video-plus"} />{busy ? tr("Đang thêm…", "Adding…") : tr(`Thêm ${urls.length || ""} video`, `Add ${urls.length || ""} videos`)}</button>
    </div>
    {errors.length > 0 && <div className="box" style={{ marginTop: 8 }} aria-live="polite">{errors.map(error => <div key={error} className="box-row s" style={{ color: "var(--danger)" }}>{error}</div>)}</div>}
  </>
}

/**
 * Final Article › Media: for every heading of the draft, the media already placed there and up to two suggestions the
 * AI chose from code-ranked approved candidates (H1–H3). Insert puts the media after the section's first paragraph and
 * saves the draft; a search replaces the suggestions with word matches. The AI is asked again only when the text
 * changes (placing media does not), and the server answers repeats from its cache.
 */
export function ArticleMediaPanel({ articleId, draft, canEdit, onSaveDraft }: { articleId: string; draft: string; canEdit: boolean; onSaveDraft: (draft: string) => Promise<boolean> }) {
  const { tr } = useI18n()
  const { items, loaded } = useMediaLibrary()
  const [query, setQuery] = useState("")
  const [busy, setBusy] = useState(false)
  const sections = useMemo(() => draftSections(draft), [draft])
  const byUrl = useMemo(() => new Map(items.map(item => [item.url, item])), [items])
  const placed = useMemo(() => new Set(sections.flatMap(section => section.media)), [sections])
  const approved = items.filter(item => item.approved).length
  const byId = useMemo(() => new Map(items.map(item => [item.id, item])), [items])
  const text = useMemo(() => draftWithoutMedia(draft), [draft])
  const [ai, setAi] = useState<{ status: "loading" | "ready" | "error"; byIndex: Map<number, string[]>; error?: string }>({ status: "loading", byIndex: new Map() })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!loaded || !approved) return
    let stale = false
    setAi({ status: "loading", byIndex: new Map() })
    trackHandoff(performance.now(), () => suggestArticleMedia(articleId, draft)).then(
      result => { if (!stale) setAi({ status: "ready", byIndex: new Map(result.suggestions.map(entry => [entry.section, entry.mediaIds])) }) },
      error => { if (!stale) setAi({ status: "error", byIndex: new Map(), error: error instanceof Error ? error.message : String(error) }) },
    )
    return () => { stale = true }
    // Keyed on the text without media: inserting or removing media keeps the suggestions.
  }, [articleId, text, loaded, approved, attempt])
  const change = async (eventTimeStamp: number, next: string) => {
    if (busy || next === draft) return
    setBusy(true)
    try { await trackHandoff(eventTimeStamp, () => onSaveDraft(next)) } finally { setBusy(false) }
  }
  // Same picker as the G3 "Chọn media" step: the server offers candidates, AI picks, the result is saved like a hand edit.
  const autoPick = async (eventTimeStamp: number) => {
    if (busy) return
    setBusy(true)
    try {
      const result = await trackHandoff(eventTimeStamp, () => proposeArticleMedia(articleId))
      if (result.full) toast(tr(`Bài đã có đủ ${result.max} media (Settings › G3 › Số media tối đa mỗi bài).`, `The article already has ${result.max} media (Settings › G3 › Max media per article).`))
      else if (!result.slots) toast(tr("Không có heading nào có media phù hợp trong thư viện.", "No heading has matching media in the library."))
      else if (!result.placed.length) toast(tr("AI không thấy media nào đủ khớp để chèn.", "AI found no media close enough to insert."))
      else if (await onSaveDraft(result.draft)) toast(tr(`Đã chèn ${result.placed.length} media.`, `${result.placed.length} media inserted.`))
    } catch (error) { toastErr(error) }
    finally { setBusy(false) }
  }
  if (!loaded) return <div className="muted" style={{ padding: 8 }}><I n="loader-2" /> {tr("Đang tải Media Library…", "Loading the Media Library…")}</div>
  if (!approved) return <div className="muted" style={{ padding: 8 }}>{tr("Media Library chưa có media nào được duyệt.", "No approved media in the Media Library yet.")} <a href="#/objects/media">Media Library</a></div>
  return <>
    <div style={{ padding: "0 0 8px" }}><input className="inp" aria-label={tr("Tìm media", "Search media")} placeholder={tr("Tìm media (để trống = AI gợi ý theo heading)", "Search media (empty = AI suggestions per heading)")} value={query} onChange={event => setQuery(event.target.value)} /></div>
    {canEdit && <button className="btn" style={{ marginBottom: 8 }} disabled={busy} onClick={event => void autoPick(event.timeStamp)} title={tr("AI chọn tối đa một media cho mỗi H2 và đầu bài, trong các media đã duyệt", "AI picks at most one approved media per H2 and the top")}><I n={busy ? "loader-2" : "sparkles"} />{busy ? tr("Đang chọn…", "Picking…") : tr("Tự chọn media", "Pick media automatically")}</button>}
    {!canEdit && <div className="muted" style={{ padding: "0 0 8px" }}>{tr("Chỉ người được sửa bài mới chèn được media.", "Only editors can insert media.")}</div>}
    {!query.trim() && ai.status === "loading" && <div className="muted" style={{ padding: "0 0 8px" }}><I n="loader-2" /> {tr("AI đang chọn gợi ý cho từng heading…", "AI is choosing suggestions for each heading…")}</div>}
    {!query.trim() && ai.status === "error" && <div style={{ padding: "0 0 8px", color: "var(--danger)" }}>{ai.error} <button className="btn" onClick={() => setAttempt(n => n + 1)}><I n="refresh" />{tr("Thử lại", "Retry")}</button></div>}
    {sections.map((section, index) => {
      const suggestions = query.trim()
        ? rankMedia(items, query, 2, placed)
        : (ai.byIndex.get(index) ?? []).map(id => byId.get(id)).filter((item): item is MediaItem => Boolean(item) && !placed.has(item!.url))
      return <div key={section.line} className="media-sec">
        <div className="media-sec-head" title={section.heading}>{section.level === 1 ? tr("Đầu bài", "Top of article") : section.heading}</div>
        {section.media.map(url => { const item = byUrl.get(url); return <div key={url} className="media-row placed">
          {item ? <MediaThumb item={item} size={28} /> : <I n="photo" />}
          <span className="grow" title={url}>{item?.title ?? url}</span>
          {canEdit && <button className="btn" disabled={busy} onClick={event => void change(event.timeStamp, removeMedia(draft, url))}><I n="x" />{tr("Gỡ", "Remove")}</button>}
        </div> })}
        {suggestions.map(item => <div key={item.id} className="media-row">
          <MediaThumb item={item} size={28} />
          <span className="grow" title={[item.title, item.alt].filter(Boolean).join(" · ")}>{item.title}</span>
          {canEdit && <button className="btn" disabled={busy} onClick={event => void change(event.timeStamp, insertMedia(draft, section.line, item))}><I n="plus" />{tr("Chèn", "Insert")}</button>}
        </div>)}
        {!section.media.length && !suggestions.length && (query.trim() || ai.status === "ready") && <div className="muted media-none">{tr("Không có media phù hợp", "No matching media")}</div>}
      </div>
    })}
    <div className="muted" style={{ fontSize: 12, padding: "8px 0" }}>{tr("Ảnh dán sang WordPress thành block Image; link YouTube đứng riêng một dòng thành video nhúng.", "Images paste into WordPress as Image blocks; a YouTube link on its own line becomes an embed.")}</div>
  </>
}
