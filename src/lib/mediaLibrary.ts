/**
 * Media Library: WordPress images and YouTube / Wistia videos that can be placed in an article.
 * Shared by the backend (import, storage) and the CRM (list, per-section suggestions, insertion).
 * Media goes into the draft as its own paragraph, in a form the WordPress editor understands on paste:
 * an image as `![alt](url "caption")` (rendered as <figure><img><figcaption>), a video as its bare URL
 * (WordPress turns a pasted paragraph holding only a YouTube URL into an embed).
 */

export type MediaKind = 'image' | 'video'
export type MediaProvider = 'wordpress' | 'youtube' | 'wistia'
export type MediaItem = {
  id: string
  kind: MediaKind
  provider: MediaProvider
  /** Image file URL, or the canonical video page URL. */
  url: string
  title: string
  alt?: string
  caption?: string
  description?: string
  thumbnailUrl?: string
  width?: number
  height?: number
  /** WordPress attachment ID (images from a WordPress export). */
  wpId?: number
  topics: string[]
  /** Only approved media is suggested for articles. */
  approved: boolean
  addedAt: string
  updatedAt: string
}

const IMAGE_FILE = /\.(?:jpe?g|png|gif|webp|avif|svg)(?:\?.*)?$/i

function decodeXml(value: string) {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, '&')
    .trim()
}
const tag = (xml: string, name: string) => {
  const match = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'))
  return match ? decodeXml(match[1]) : ''
}
const plain = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

export function mediaId(url: string) {
  let hash = 2166136261
  for (let index = 0; index < url.length; index++) { hash ^= url.charCodeAt(index); hash = Math.imul(hash, 16777619) }
  return `media-${(hash >>> 0).toString(36)}`
}

/**
 * Images from a WordPress export file (WP Admin › Tools › Export › Media, WXR XML): one item per image attachment,
 * with its title, caption (excerpt), description (content) and alt text (`_wp_attachment_image_alt`).
 */
export function parseWordPressMediaExport(xml: string, now = new Date().toISOString()): MediaItem[] {
  if (!/<rss[\s>]/i.test(xml) || !/<wp:/i.test(xml)) throw new Error('Không phải file Export của WordPress (WXR XML).')
  const items: MediaItem[] = []
  for (const [, block] of xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    if (tag(block, 'wp:post_type') !== 'attachment') continue
    const url = tag(block, 'wp:attachment_url') || tag(block, 'guid')
    if (!/^https?:\/\//i.test(url) || !IMAGE_FILE.test(url)) continue
    const meta = [...block.matchAll(/<wp:postmeta>([\s\S]*?)<\/wp:postmeta>/gi)].map(([, m]) => [tag(m, 'wp:meta_key'), tag(m, 'wp:meta_value')] as const)
    const alt = meta.find(([key]) => key === '_wp_attachment_image_alt')?.[1] ?? ''
    const wpId = Number(tag(block, 'wp:post_id')) || undefined
    items.push({
      id: mediaId(url), kind: 'image', provider: 'wordpress', url,
      title: plain(tag(block, 'title')) || url.split('/').pop()!.replace(IMAGE_FILE, ''),
      alt: plain(alt) || undefined, caption: plain(tag(block, 'excerpt:encoded')) || undefined,
      description: plain(tag(block, 'content:encoded')).slice(0, 500) || undefined,
      wpId, topics: [],
      // An image someone gave alt text or a caption was curated; the rest wait for review.
      approved: Boolean(plain(alt) || plain(tag(block, 'excerpt:encoded'))),
      addedAt: now, updatedAt: now,
    })
  }
  return items
}

/**
 * One image item parsed in the browser (large exports are read there and only the items are sent), checked again on
 * the server: http(s) image URL, trimmed fields, the ID from the URL and the approval rule recomputed.
 */
export function sanitizeWordPressItem(raw: any, now = new Date().toISOString()): MediaItem | null {
  const url = String(raw?.url ?? '').trim()
  if (!/^https?:\/\/\S+$/i.test(url) || !IMAGE_FILE.test(url) || url.length > 2000) return null
  const text = (value: unknown, max: number) => plain(String(value ?? '')).slice(0, max) || undefined
  const alt = text(raw.alt, 300), caption = text(raw.caption, 500)
  return {
    id: mediaId(url), kind: 'image', provider: 'wordpress', url,
    title: text(raw.title, 300) ?? url.split('/').pop()!, alt, caption, description: text(raw.description, 500),
    wpId: Number.isInteger(raw.wpId) && raw.wpId > 0 ? raw.wpId : undefined,
    topics: [], approved: Boolean(alt || caption), addedAt: now, updatedAt: now,
  }
}

/** YouTube or Wistia video in a canonical form, or null for any other URL. */
export function videoFromUrl(raw: string): { provider: 'youtube' | 'wistia'; videoId: string; url: string } | null {
  let url: URL
  try { url = new URL(raw.trim()) } catch { return null }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.replace(/^(www|m)\./, '')
  const youtube = (id: string | null | undefined) => id && /^[\w-]{11}$/.test(id) ? { provider: 'youtube' as const, videoId: id, url: `https://www.youtube.com/watch?v=${id}` } : null
  if (host === 'youtu.be') return youtube(url.pathname.split('/')[1])
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') return youtube(url.searchParams.get('v'))
    const match = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{11})/)
    return youtube(match?.[1])
  }
  if (host === 'wistia.com' || host.endsWith('.wistia.com') || host === 'wistia.net' || host.endsWith('.wistia.net') || host === 'wi.st') {
    const id = url.pathname.match(/\/(?:medias|embed\/iframe|embed\/medias)\/([a-z0-9]{6,})/i)?.[1]
    // Kept on the account's own host when the link has one (https://<account>.wistia.com/medias/<id>).
    if (id) return { provider: 'wistia', videoId: id, url: host.endsWith('.wistia.com') && !host.startsWith('fast.') ? `https://${url.hostname}/medias/${id}` : `https://fast.wistia.net/embed/iframe/${id}` }
  }
  return null
}

/** Provider oEmbed endpoint for a canonical video URL (title and thumbnail). */
export function oembedEndpoint(video: { provider: 'youtube' | 'wistia'; url: string }) {
  return video.provider === 'youtube'
    ? `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(video.url)}`
    : `https://fast.wistia.com/oembed?url=${encodeURIComponent(video.url)}`
}

/** New imports join the library by URL; a known item keeps its review and edits and only fills empty fields. */
export function mergeMedia(existing: MediaItem[], incoming: MediaItem[]) {
  const byUrl = new Map(existing.map(item => [item.url, item]))
  let added = 0, updated = 0
  for (const item of incoming) {
    const known = byUrl.get(item.url)
    if (!known) { byUrl.set(item.url, item); added++; continue }
    const filled = { ...known, wpId: known.wpId ?? item.wpId, thumbnailUrl: known.thumbnailUrl || item.thumbnailUrl, description: known.description || item.description,
      alt: known.alt || item.alt, caption: known.caption || item.caption, title: known.title || item.title }
    if (JSON.stringify(filled) !== JSON.stringify(known)) { byUrl.set(item.url, { ...filled, updatedAt: item.updatedAt }); updated++ }
  }
  return { items: [...byUrl.values()], added, updated }
}

const STOP = new Set('a an and are as at be by for from how in into is it of on or our the this to vs what when which why with your you'.split(' '))
const terms = (text: string) => new Set(text.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 2 && !STOP.has(word)))
// Words of each media item, worked out once per item object (a library can hold over 10,000 images).
const itemTerms = new WeakMap<MediaItem, Set<string>>()
const termsOf = (item: MediaItem) => {
  let own = itemTerms.get(item)
  if (!own) itemTerms.set(item, own = terms([item.title, item.alt, item.caption, item.description, ...item.topics].filter(Boolean).join(' ')))
  return own
}

// How much each word counts in one library: a word few items share (onboarding) outweighs one most items share (video).
const libraryWeights = new WeakMap<MediaItem[], Map<string, number>>()
function wordWeights(items: MediaItem[]) {
  let weights = libraryWeights.get(items)
  if (!weights) {
    const seen = new Map<string, number>()
    for (const item of items) for (const word of termsOf(item)) seen.set(word, (seen.get(word) ?? 0) + 1)
    libraryWeights.set(items, weights = new Map([...seen].map(([word, count]) => [word, Math.log(1 + items.length / count)])))
  }
  return weights
}

/**
 * Approved media ranked for one section: words shared between the section text (heading, keywords) and the
 * media's title, alt, caption, description and topics, rare words of the library counting more. Only media with at
 * least one shared word is returned.
 */
export function rankMedia(items: MediaItem[], text: string, limit = 3, exclude: Set<string> = new Set()) {
  const wanted = terms(text)
  const weights = wordWeights(items)
  return items
    .filter(item => item.approved && !exclude.has(item.url))
    .map(item => {
      const own = termsOf(item)
      let score = 0
      for (const word of wanted) if (own.has(word)) score += weights.get(word) ?? 0
      return { item, score }
    })
    .filter(entry => entry.score > 0)
    .sort((a, b) => b.score - a.score || Number(b.item.kind === 'video') - Number(a.item.kind === 'video'))
    .slice(0, limit)
    .map(entry => entry.item)
}

const quote = (text: string) => text.replace(/[\r\n]+/g, ' ').replace(/"/g, "'").trim()
/** The draft paragraph for one media item. */
export function mediaMarkdown(item: MediaItem) {
  if (item.kind === 'video') return item.url
  const alt = quote(item.alt || item.title).replace(/[[\]]/g, '')
  return item.caption ? `![${alt}](${item.url} "${quote(item.caption)}")` : `![${alt}](${item.url})`
}

const IMAGE_LINE = /^!\[([^\]\r\n]*)\]\((https?:\/\/[^\s)]+)(?:\s+"([^"\r\n]*)")?\)$/
/** A draft line holding one media item: an image paragraph or a bare YouTube / Wistia URL. */
export function parseMediaLine(line: string): { kind: 'image'; alt: string; url: string; caption: string } | { kind: 'video'; url: string } | null {
  const text = line.trim()
  const image = text.match(IMAGE_LINE)
  if (image) return { kind: 'image', alt: image[1], url: image[2], caption: image[3] ?? '' }
  return videoFromUrl(text) && /^https?:\/\/\S+$/.test(text) ? { kind: 'video', url: text } : null
}

/** Draft text without media paragraphs, for word counts and link checks. */
export function draftWithoutMedia(draft: string) {
  const lines = draft.split(/\r?\n/)
  // A draft without media comes back unchanged, so QC fingerprints of existing articles stay valid.
  if (!lines.some(line => parseMediaLine(line))) return draft
  return lines.filter(line => !parseMediaLine(line)).join('\n').replace(/\n{3,}/g, '\n\n')
}

/** Section headings of a draft (H1–H4 line index) and the media URLs already placed under each one. */
export function draftSections(draft: string) {
  const lines = draft.split(/\r?\n/)
  const sections: Array<{ line: number; level: number; heading: string; media: string[] }> = []
  lines.forEach((line, index) => {
    const heading = line.match(/^(#{1,4})\s+(.+)$/)
    if (heading) return void sections.push({ line: index, level: heading[1].length, heading: heading[2].replace(/\*\*/g, '').trim(), media: [] })
    const media = parseMediaLine(line)
    if (media && sections.length) sections[sections.length - 1].media.push(media.url)
  })
  return sections
}

/** Puts a media paragraph after the first paragraph under the heading on `headingLine` (or straight after the heading). */
export function insertMedia(draft: string, headingLine: number, item: MediaItem) {
  const lines = draft.split(/\r?\n/)
  let at = headingLine + 1
  while (at < lines.length && !lines[at].trim()) at++
  const first = lines[at] ?? ''
  if (at < lines.length && !/^#{1,4}\s/.test(first) && !parseMediaLine(first)) {
    // Skip to the end of that first paragraph (a list or table block counts as one paragraph).
    while (at < lines.length && lines[at].trim()) at++
  } else at = headingLine + 1
  lines.splice(at, 0, '', mediaMarkdown(item), '')
  return lines.join('\n').replace(/\n{3,}/g, '\n\n')
}

/** Removes every paragraph of the draft that holds this media URL. */
export function removeMedia(draft: string, url: string) {
  return draft.split(/\r?\n/).filter(line => parseMediaLine(line)?.url !== url).join('\n').replace(/\n{3,}/g, '\n\n')
}

/* ─── Automatic placement (G3, after AI Review approves the draft) ─── */

export type MediaSlot = { index: number; line: number; heading: string; excerpt: string; candidates: MediaItem[] }

/**
 * Sections that may receive media and their candidates: the H1 (top of article) and every H2 without media yet,
 * each with up to `perSection` approved items ranked on its heading and first words. Images need alt text.
 * The AI later picks at most one candidate per section; nothing outside these lists can be placed.
 */
export function mediaSlots(draft: string, items: MediaItem[], keywords: string, perSection = 5, options: { maxLevel?: number; includePlaced?: boolean } = {}): MediaSlot[] {
  const usable = items.filter(item => item.approved && (item.kind === 'video' || Boolean(item.alt)))
  const lines = draft.split(/\r?\n/)
  // Suggestions (includePlaced) keep sections that have media and their media as candidates, so placing or removing
  // media never changes the prompt and the cached answer stays valid.
  const placed = new Set(options.includePlaced ? [] : draftSections(draft).flatMap(section => section.media))
  return draftSections(draft).flatMap((section, index, all) => {
    if (section.level > (options.maxLevel ?? 2) || (!options.includePlaced && section.media.length)) return []
    const end = all.find((next, i) => i > index && next.level <= Math.max(section.level, 2))?.line ?? lines.length
    const excerpt = lines.slice(section.line + 1, end).filter(line => line.trim() && !/^#{1,4}\s/.test(line) && !parseMediaLine(line)).join(' ').replace(/[*_|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300)
    const text = `${section.heading} ${section.level === 1 ? keywords : ''} ${excerpt.split(' ').slice(0, 30).join(' ')}`
    const candidates = rankMedia(usable, text, perSection, placed)
    return candidates.length ? [{ index, line: section.line, heading: section.level === 1 ? `${section.heading} (top of article)` : section.heading, excerpt, candidates }] : []
  })
}

/** Prompt input for the picker: sections with their candidate IDs and descriptions, nothing else. */
export function mediaSlotsPrompt(slots: MediaSlot[], max: number) {
  return [
    `Choose images and videos for this article from the candidates below. Pick at most one candidate per section and at most ${max} in total.`,
    'Pick a candidate only when it clearly shows what that section explains. Leaving a section without media is better than a loose match.',
    'Do not pick logos, screenshots or work of other companies unless the section is about that company. Prefer a video when it shows the process the section explains.',
    `SECTIONS: ${JSON.stringify(slots.map(slot => ({ section: slot.index, heading: slot.heading, excerpt: slot.excerpt, candidates: slot.candidates.map(item => ({ id: item.id, type: item.kind, title: item.title, alt: item.alt, caption: item.caption })) })))}`,
    'Return only JSON: {"placements":[{"section":number,"mediaId":string}]}. Use only section numbers and candidate ids listed for that section.',
  ].join('\n\n')
}

export const mediaPlacementJsonSchema: Record<string, unknown> = {
  type: 'object', additionalProperties: false, required: ['placements'],
  properties: { placements: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['section', 'mediaId'], properties: { section: { type: 'integer' }, mediaId: { type: 'string' } } } } },
}

/** How many media the article can still take: `max` counts media already in the draft, placed by hand or earlier. */
export function mediaRoom(draft: string, max: number) {
  return Math.max(0, max - draftSections(draft).reduce((sum, section) => sum + section.media.length, 0))
}

/** Applies the picks the code can verify (listed section, listed candidate, one per section, no repeat, article total at most `max`). */
export function applyMediaPlacements(draft: string, slots: MediaSlot[], picks: unknown, max: number) {
  const chosen: Array<{ slot: MediaSlot; item: MediaItem }> = []
  const used = new Set<string>()
  const room = mediaRoom(draft, max)
  for (const pick of Array.isArray(picks) ? picks : []) {
    if (chosen.length >= room) break
    const slot = slots.find(entry => entry.index === Number((pick as any)?.section))
    const item = slot?.candidates.find(candidate => candidate.id === String((pick as any)?.mediaId ?? ''))
    if (!slot || !item || used.has(item.url) || chosen.some(entry => entry.slot === slot)) continue
    used.add(item.url)
    chosen.push({ slot, item })
  }
  // Bottom-up, so inserting never moves a heading line still to be used.
  let next = draft
  for (const { slot, item } of [...chosen].sort((a, b) => b.slot.line - a.slot.line)) next = insertMedia(next, slot.line, item)
  return { draft: next, placed: chosen.map(({ slot, item }) => ({ heading: slot.heading, mediaId: item.id, url: item.url })) }
}

/* ─── AI suggestions under each heading (Final Article › Media) ─── */

/** Prompt for the panel suggestions: up to two candidates per section, best first, or none. */
export function mediaSuggestionsPrompt(slots: MediaSlot[]) {
  return [
    'For each section of this article, choose up to 2 candidates that best illustrate what the section explains, best first. Return an empty list for a section when no candidate fits.',
    'Judge by what the section says, not by shared words alone. Do not choose logos, screenshots or work of other companies unless the section is about that company. A video that shows the process the section explains ranks high.',
    `SECTIONS: ${JSON.stringify(slots.map(slot => ({ section: slot.index, heading: slot.heading, excerpt: slot.excerpt, candidates: slot.candidates.map(item => ({ id: item.id, type: item.kind, title: item.title, alt: item.alt, caption: item.caption })) })))}`,
    'Return only JSON: {"suggestions":[{"section":number,"mediaIds":[string]}]}. Use only section numbers and candidate ids listed for that section.',
  ].join('\n\n')
}

export const mediaSuggestionsJsonSchema: Record<string, unknown> = {
  type: 'object', additionalProperties: false, required: ['suggestions'],
  properties: { suggestions: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['section', 'mediaIds'], properties: { section: { type: 'integer' }, mediaIds: { type: 'array', items: { type: 'string' } } } } } },
}

/** Suggestions the code can verify: a listed section, ids from its own candidates, no repeat, at most two each. */
export function verifiedMediaSuggestions(slots: MediaSlot[], raw: unknown) {
  const out: Array<{ section: number; mediaIds: string[] }> = []
  for (const entry of Array.isArray(raw) ? raw : []) {
    const slot = slots.find(item => item.index === Number((entry as any)?.section))
    if (!slot || out.some(item => item.section === slot.index)) continue
    const allowed = new Set(slot.candidates.map(item => item.id))
    const ids = [...new Set((Array.isArray((entry as any)?.mediaIds) ? (entry as any).mediaIds : []).map(String))].filter(id => allowed.has(id as string)).slice(0, 2) as string[]
    out.push({ section: slot.index, mediaIds: ids })
  }
  return out
}
