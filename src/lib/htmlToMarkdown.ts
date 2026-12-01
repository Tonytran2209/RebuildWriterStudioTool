/**
 * Turns the visual editor's HTML (Final Article › Edit) back into the Markdown subset `markdownToHtml` renders:
 * H1–H4, paragraphs, bold, italic, http(s) links, flat bullet / numbered lists, tables and horizontal rules.
 * Rich text pasted from Google Docs or Word arrives as styled spans; bold and italic styles are kept, the rest dropped.
 * An element with `data-md` (an image placeholder chip) is written back exactly as stored.
 */
const BLOCK = new Set(["P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "LI", "TABLE", "HR", "BLOCKQUOTE", "PRE", "SECTION", "ARTICLE"])

function wrapMark(text: string, mark: string) {
  // "** bold **" is not bold in Markdown: keep the spaces outside the markers.
  const m = text.match(/^(\s*)([\s\S]*?)(\s*)$/)!
  return m[2] ? `${m[1]}${mark}${m[2]}${mark}${m[3]}` : text
}

function inline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? "").replace(/[\s ]+/g, " ")
  if (node.nodeType !== Node.ELEMENT_NODE) return ""
  const el = node as HTMLElement
  if (el.dataset.md) return el.dataset.md
  const tag = el.tagName
  if (tag === "BR") return "\n"
  let text = Array.from(el.childNodes).map(inline).join("")
  const weight = el.style?.fontWeight, italicStyle = el.style?.fontStyle === "italic"
  const bold = tag === "STRONG" || tag === "B" || weight === "bold" || Number(weight) >= 600
  // Google Docs wraps a whole paste in <b style="font-weight:normal">.
  const notBold = tag === "B" && (weight === "normal" || Number(weight) > 0 && Number(weight) < 600)
  if (tag === "A") {
    const href = el.getAttribute("href") ?? ""
    return /^https?:\/\//.test(href) && text.trim() ? `[${text.trim()}](${href})` : text
  }
  if (italicStyle || tag === "EM" || tag === "I") text = wrapMark(text, "*")
  if (bold && !notBold) text = wrapMark(text, "**")
  return text
}

const cleanLine = (text: string) => text.replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").trim()

function cellText(cell: Element) {
  return cleanLine(inline(cell)).replace(/\n+/g, " ").replace(/\|/g, "\\|")
}

function table(el: HTMLTableElement): string {
  const rows = Array.from(el.rows)
  if (!rows.length) return ""
  const width = Math.max(...rows.map(r => r.cells.length))
  const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`
  const head = Array.from(rows[0].cells)
  const align = Array.from({ length: width }, (_, i) => {
    const a = (head[i] as HTMLElement | undefined)?.style.textAlign
    return a === "center" ? ":---:" : a === "right" ? "---:" : "---"
  })
  return [line(head.map(cellText)), `| ${align.join(" | ")} |`, ...rows.slice(1).map(r => line(Array.from(r.cells).map(cellText)))].join("\n")
}

function blocks(parent: Node, out: string[]) {
  let run: Node[] = []
  // Loose inline content between blocks (text typed straight into the editor) becomes its own paragraph.
  const flush = () => {
    const text = cleanLine(run.map(inline).join(""))
    if (text) out.push(text)
    run = []
  }
  for (const node of Array.from(parent.childNodes)) {
    const el = node as HTMLElement
    if (node.nodeType !== Node.ELEMENT_NODE || (!BLOCK.has(el.tagName) && !el.dataset?.md)) { run.push(node); continue }
    flush()
    if (el.dataset.md) { out.push(el.dataset.md); continue }
    const tag = el.tagName
    if (/^H[1-6]$/.test(tag)) {
      const text = cleanLine(inline(el)).replace(/\n+/g, " ").replace(/^\*\*(.*)\*\*$/, "$1")
      if (text) out.push(`${"#".repeat(Math.min(4, Number(tag[1])))} ${text}`)
    } else if (tag === "UL" || tag === "OL") {
      const items: string[] = []
      el.querySelectorAll(":scope > li").forEach(li => {
        const text = cleanLine(inline(li)).replace(/\n+/g, " ")
        if (text) items.push(`${tag === "OL" ? `${items.length + 1}.` : "-"} ${text}`)
      })
      if (items.length) out.push(items.join("\n"))
    } else if (tag === "TABLE") {
      const md = table(el as HTMLTableElement)
      if (md) out.push(md)
    } else if (tag === "HR") {
      out.push("---")
    } else if (Array.from(el.childNodes).some(child => child.nodeType === Node.ELEMENT_NODE && (BLOCK.has((child as HTMLElement).tagName) || (child as HTMLElement).dataset?.md))) {
      blocks(el, out)
    } else {
      const text = cleanLine(inline(el))
      // Each line is its own paragraph in this renderer.
      if (text) out.push(...text.split("\n").filter(Boolean))
    }
  }
  flush()
}

export function htmlToMarkdown(root: Node): string {
  const out: string[] = []
  blocks(root, out)
  return out.join("\n\n") + "\n"
}
