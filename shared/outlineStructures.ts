/** Outline heading levels. The AI chooses how deep each part goes; H3 sits under an H2 and H4 under an H3. */
export type HeadingLevel = 'h2' | 'h3' | 'h4';
export const HEADING_LEVELS: readonly HeadingLevel[] = ['h2', 'h3', 'h4'];

/** Content definitions live exclusively in uploaded Skills & Rules Markdown. */
export interface OutlineStructure {
  id: string;
  name: string;
  description: string;
  useWhen: string;
  outlineInstructions: string;
  draftInstructions: string;
  requiredHeadings: Array<{ heading: string; level: HeadingLevel }>;
}
export interface OutlineStructureSnapshot extends OutlineStructure {
  schemaVersion: 1;
  sourceId: string;
  sourceName: string;
  sourceHash: string;
}
interface Source { id: string; name: string; category?: string; fileType?: string; content?: string; scanStatus?: string }
export function structureHash(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16).padStart(8, '0');
}
/** Compatibility adapter for the owner's existing prose-only generator MD.
 * Labels and instructions are extracted from explicit headings/list entries, not inferred by AI.
 */
function readGeneratorMarkdown(content: string): OutlineStructure[] {
  const section = (heading: string) => content.match(new RegExp(`^## ${heading}\\s*\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm'))?.[1] ?? '';
  const formSection = section('Select a form');
  const comparisonSection = section('Comparison forms');
  if (!formSection.trim() || !comparisonSection.trim()) return [];
  const sharedFormGuidance = formSection.replace(/^-.*$/gm, '').trim();
  const common = (content.replace(/^## Select a form\s*\n[\s\S]*?(?=^## |$(?![\s\S]))/m, '').replace(/^## Comparison forms\s*\n[\s\S]*?(?=^## |$(?![\s\S]))/m, '').trim() + '\n' + sharedFormGuidance).trim();
  const choices: Array<{ name: string; instructions: string }> = [];
  for (const match of comparisonSection.matchAll(/^### (.+)\n([\s\S]*?)(?=^### |$(?![\s\S]))/gm)) {
    choices.push({ name: match[1].trim(), instructions: match[2].trim() });
  }
  for (const match of formSection.matchAll(/^- ([A-Za-z][\w&-]+)\s+(.+)$/gm)) {
    // A list entry that explicitly delegates to forms below is a group, not a selectable leaf.
    if (/\bselect\b.*\bbelow\b/i.test(match[2])) continue;
    choices.push({ name: match[1], instructions: match[0].slice(2).trim() });
  }
  return choices.map(choice => ({
    id: choice.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    name: choice.name,
    description: choice.instructions,
    useWhen: choice.instructions,
    outlineInstructions: `${common}\n\n## Selected form: ${choice.name}\n${choice.instructions}`,
    draftInstructions: [choice.instructions, section('Preparation').trim(), section('Depth and visuals').trim(), section('Final checks').trim()].filter(Boolean).join('\n\n'),
    requiredHeadings: [],
  }));
}
export function readOutlineStructures(files: Source[], allowedIds?: string[]) {
  const structures: OutlineStructureSnapshot[] = [];
  const errors: string[] = [];
  for (const file of files) {
    if (file.category !== 'rules' || !(file.fileType === 'md' || /\.md$/i.test(file.name)) || file.scanStatus === 'error' || !file.content || (allowedIds && !allowedIds.includes(file.id))) continue;
    const blocks = [...file.content.matchAll(/```outline-structures\s*\n([\s\S]*?)```/g)].map(block => block[1]);
    if (!blocks.length && file.name.toLowerCase() === '02-outline-generator.md') {
      const entries = readGeneratorMarkdown(file.content);
      if (entries.length) blocks.push(JSON.stringify({ version: 1, structures: entries }));
      else errors.push(`${file.name}: missing Select a form / Comparison forms declarations`);
    }
    for (const block of blocks) {
      try {
        const parsed = JSON.parse(block);
        if (parsed.version !== 1 || !Array.isArray(parsed.structures)) throw new Error('Expected version: 1 and structures array');
        for (const entry of parsed.structures) {
          const text = (key: string) => {
            if (typeof entry?.[key] !== 'string' || !entry[key].trim()) throw new Error(`Missing ${key}`);
            return entry[key].trim();
          };
          const id = text('id');
          if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(id)) throw new Error(`Invalid structure id: ${id}`);
          const requiredHeadings = entry.requiredHeadings ?? [];
          if (!Array.isArray(requiredHeadings) || requiredHeadings.some((h: any) => !h || typeof h.heading !== 'string' || !h.heading.trim() || !(HEADING_LEVELS as readonly string[]).includes(h.level))) throw new Error(`Invalid requiredHeadings: ${id}`);
          structures.push({ id, name: text('name'), description: text('description'), useWhen: text('useWhen'), outlineInstructions: text('outlineInstructions'), draftInstructions: text('draftInstructions'), requiredHeadings: requiredHeadings.map((h: any) => ({ heading: h.heading.trim(), level: h.level })), schemaVersion: 1, sourceId: file.id, sourceName: file.name, sourceHash: structureHash(file.content) });
        }
      } catch (error) { errors.push(`${file.name}: ${error instanceof Error ? error.message : String(error)}`); }
    }
  }
  const duplicates = new Set(structures.filter((s, i, all) => all.findIndex(other => other.id === s.id) !== i).map(s => s.id));
  for (const id of duplicates) errors.push(`Duplicate outline structure id: ${id}`);
  // Never choose an arbitrary definition when two documents use the same ID.
  return { structures: structures.filter(s => !duplicates.has(s.id)), errors };
}
export function outlineStructurePrompt(snapshot: OutlineStructureSnapshot | null | undefined, stage: 'outline' | 'draft'): string {
  if (!snapshot) return '';
  return [
    `SELECTED OUTLINE STRUCTURE (frozen MD definition): ${snapshot.id} — ${snapshot.name}`,
    `SOURCE (internal metadata, never print in article): ${snapshot.sourceName} / ${snapshot.sourceHash}`,
    stage === 'outline' ? snapshot.outlineInstructions : snapshot.draftInstructions,
    `Required headings in order: ${JSON.stringify(snapshot.requiredHeadings)}`,
    stage === 'draft' ? 'Preserve every approved body outline heading and its order. Do not add unplanned body headings. The platform appends one closing H2 outside this body outline; its heading is governed by Gate Settings, not the Playbook.' : 'Use this definition for layout; preserve the Article Spec, approved evidence and output JSON contract.',
  ].join('\n');
}
/** Literal headings with explicit [placeholder] slots; all other punctuation stays literal. */
export function requiredHeadingMatches(actual: string, template: string): boolean {
  const normalize = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  const parts = normalize(template).split(/(\[[^\]]+\])/g);
  const pattern = parts.map(part => /^\[[^\]]+\]$/.test(part) ? '.+?' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('');
  return new RegExp(`^${pattern}$`, 'u').test(normalize(actual));
}
export function validateOutlineStructure(sections: Array<{ heading: string; level?: string }>, snapshot?: OutlineStructureSnapshot | null): string[] {
  if (!snapshot) return [];
  let cursor = 0;
  const errors: string[] = [];
  for (const required of snapshot.requiredHeadings) {
    const offset = sections.slice(cursor).findIndex(s => requiredHeadingMatches(s.heading, required.heading) && s.level === required.level);
    if (offset < 0) errors.push(`Missing or out-of-order ${required.level.toUpperCase()}: ${required.heading}`);
    else cursor += offset + 1;
  }
  return errors;
}

export const OUTLINE_OPERATIONAL_STAGES = [
  { id: 'structured-handoff', instruction: 'Lock the selected title, angle, audience, tone and accepted keywords.' },
  { id: 'outline-mapping', instruction: 'Return ordered H2/H3 sections with search intent, keyword mapping and rationale in the JSON schema. Section rules come from the Gate Playbook; layout and required headings come from the selected frozen Markdown structure.' },
  { id: 'evidence-registry', instruction: 'Reuse verified quotes by ID and reject unsupported references.' },
];
export const OUTLINE_RESPONSE_CONTRACT = [
  'Return only one valid JSON object, no Markdown fences or commentary.',
  'Schema: {"evidenceRegistry":{"ev-1":{"source":string,"note":string,"quote":string,"role":"kb"|"content_plan"}},"sections":[{"id":string,"heading":string,"level":"h2"|"h3"|"h4","targetWords":number,"notes":string,"rationale":string,"keywords":string[],"searchIntent":"informational"|"commercial"|"transactional"|"navigational","evidenceRefs":string[],"ruleRefs":string[]}]}',
  'Use actual reader-ready English headings. Give each section relevant keyword mapping, search intent, concise content guidance and rationale for its role, order and source support.',
  'Declare each verbatim quote once in evidenceRegistry; reuse its ID in evidenceRefs. Copy source names and quotes exactly from authorized documents.',
  'Each section needs evidence from Knowledge Base or current Content Plan when available. Skip empty source categories. Never invent or paraphrase evidence.',
  'Do not quote Rules or Standards as evidence: put the codes of the rules that govern a section (for example R-P3) in its ruleRefs; the platform attaches the rule text.',
  'Knowledge Base supplies factual claims. Current activity Content Plan supplies topic and keywords. The frozen selected MD structure supplies layout. Preserve the Article Spec and declared missing evidence.',
].join('\n');
/** Platform rule: a heading states a topic, never an unsourced fact (checked by `unsupportedHeadingClaims`). */
export const HEADING_CLAIM_RULE = 'HEADINGS CARRY NO UNSOURCED FACTS (platform contract): a heading never contains a figure, rating, review-site name, award or client result (for example "5.0 on Clutch", "15,000 learners", "30% cheaper") unless the exact figure appears in a Knowledge Base quote attached to that same section. Put sourced facts in the section notes with their quote. Playbook placeholders such as [rating] are filled only from Knowledge Base; otherwise leave that part out of the heading.';

/**
 * Concrete facts in a heading: decimals (5.0), percentages, money, large numbers, review sites and superlative badges.
 * A leading "1." number, small counts ("10 Examples") and years are not facts.
 */
export function headingClaimTokens(heading: string): string[] {
  const text = String(heading ?? '').replace(/^\s*\d+[.)]\s+/, '');
  const found = [
    ...text.matchAll(/\b\d+\.\d+\b/g),
    ...text.matchAll(/\d+(?:[.,]\d+)?\s*%/g),
    ...text.matchAll(/[$€£]\s?\d[\d,.]*\s*[kKmMbB]?\b/g),
    ...text.matchAll(/\b\d{1,3}(?:,\d{3})+\b|\b\d{5,}\b|\b(?!(?:19|20)\d{2}\b)\d{4}\b/g),
    ...text.matchAll(/\b(?:clutch|trustpilot|goodfirms|g2|capterra)\b/gi),
    ...text.matchAll(/\b(?:top-rated|award-winning|best-rated|number one)\b|#1\b/gi),
  ].map(match => match[0].trim());
  return [...new Set(found)];
}

/** Sections whose heading states a fact that no Knowledge Base quote of that section contains. */
export function unsupportedHeadingClaims(sections: Array<{ id?: string; heading: string; evidence?: Array<{ quote?: string; role?: string }> }>) {
  const plain = (value: string) => value.toLocaleLowerCase().replace(/\s+/g, ' ');
  return sections.flatMap(section => {
    const tokens = headingClaimTokens(section.heading);
    if (!tokens.length) return [];
    const quotes = plain((section.evidence ?? []).filter(item => item?.role === 'kb').map(item => String(item?.quote ?? '')).join(' \n '));
    const missing = tokens.filter(token => !quotes.includes(plain(token)));
    return missing.length ? [{ id: String(section.id ?? ''), heading: section.heading, tokens: missing }] : [];
  });
}

/** Readable outline errors for unsupported heading facts (same wording at G2 and in the G3 heading fix). */
export function headingClaimErrors(claims: ReturnType<typeof unsupportedHeadingClaims>) {
  return claims.map(claim => `Heading states a fact without Knowledge Base evidence in its section: "${claim.heading}" (${claim.tokens.join(', ')}). Remove it from the heading or attach the KB quote.`);
}

/** Platform rule for outline size: the AI decides the number and depth of sections; nothing in code or Settings sets a quota. */
export const OUTLINE_SIZE_CONTRACT = [
  'SECTION COUNT AND DEPTH (platform contract): you decide how many sections this topic needs and how deep each part goes (H2, H3, H4). The platform sets no fixed number. Section counts in the Playbook are references, not quotas: add, merge or drop optional sections by what the reader needs, but keep every required heading in its order and level.',
  'Use H3 only under an H2 and H4 only under an H3. A parent section with children gets a short lead-in; its substance goes to the children.',
  HEADING_CLAIM_RULE,
  'targetWords: the English words of that section\'s own prose, excluding its child sections. Follow the Playbook\'s word estimates for the part (split a parent estimate across its children). The article length is the sum of these values plus the introduction and closing, so set them for the full Playbook format.',
].join('\n');
export function buildOutlineTask(input: { spec: unknown; direction: unknown; structure?: OutlineStructureSnapshot | null }) {
  return [
    OUTLINE_RESPONSE_CONTRACT,
    `ARTICLE SPEC (immutable): ${JSON.stringify(input.spec)}`,
    `Selected direction: ${JSON.stringify(input.direction)}`,
    outlineStructurePrompt(input.structure, 'outline'),
    OUTLINE_SIZE_CONTRACT,
    'Return ordered H2/H3/H4 sections with heading, level, targetWords, notes, rationale, keywords, searchIntent, evidenceRefs and ruleRefs. Use an evidenceRegistry to avoid repeating quotes.',
    'Use only exact quotes from supplied sources; never invent evidence. Preserve required headings in the selected structure in their exact order and level.',
    // Information-gain fields of the Spec (when present) must each land in a section, inside the selected layout.
    'When the Article Spec has questions, contentGaps, informationGain, citationTargets or brandAssets, place each one in the section that answers or delivers it and name it in that section\'s notes. Do not add sections outside the selected structure for them.',
  ].join('\n');
}

/** Levels made consistent: the first section is H2, and a section is at most one level deeper than the one before it. */
export function normalizeHeadingLevels<T extends { level?: string }>(sections: T[]): Array<T & { level: HeadingLevel }> {
  let previous = 1;
  return sections.map(section => {
    const wanted = section.level === 'h4' ? 4 : section.level === 'h3' ? 3 : 2;
    const depth = Math.min(wanted, previous + 1);
    previous = depth;
    return { ...section, level: `h${depth}` as HeadingLevel };
  });
}

/** Words for a section the AI gave no targetWords: a parent gets a lead-in, a leaf a level-based share. */
const FALLBACK_WORDS: Record<HeadingLevel, number> = { h2: 220, h3: 130, h4: 80 };
const depthOf = (level?: string) => level === 'h4' ? 4 : level === 'h3' ? 3 : 2;
export function isParentSection(outline: Array<{ level?: string }>, index: number) {
  return depthOf(outline[index + 1]?.level) > depthOf(outline[index]?.level);
}
export function sectionTargetWords(outline: Array<{ level?: string; targetWords?: number }>, index: number) {
  const section = outline[index];
  const given = Number(section?.targetWords);
  if (Number.isFinite(given) && given > 0) return Math.round(given);
  return isParentSection(outline, index) ? 40 : FALLBACK_WORDS[(section?.level as HeadingLevel) ?? 'h2'] ?? 220;
}

/**
 * Article length from the outline the AI planned with the Playbook: body sections, introduction and closing.
 * There is no user word target; the Playbook (through the outline) sets the length.
 */
export function outlineWordTarget(outline: Array<{ level?: string; targetWords?: number }>, introduction: { min: number; max: number } = { min: 60, max: 85 }, conclusionPercent = 7) {
  const body = outline.reduce((sum, _section, index) => sum + sectionTargetWords(outline, index), 0);
  const intro = Math.round((introduction.min + introduction.max) / 2);
  const total = Math.round((body + intro) / (1 - Math.min(20, Math.max(0, conclusionPercent)) / 100));
  return Math.min(12000, Math.max(300, total));
}

export function resolveOutlineSelection(files: Source[], allowedIds: string[], selection: Pick<OutlineStructureSnapshot, 'id' | 'sourceId' | 'sourceHash'>): OutlineStructureSnapshot {
  const catalog = readOutlineStructures(files, allowedIds);
  const match = catalog.structures.find(item => item.id === selection?.id && item.sourceId === selection?.sourceId && item.sourceHash === selection?.sourceHash);
  if (!match) throw new Error('Outline structure is missing, changed, duplicated or not authorized. Refresh Skills & Rules and select it again.');
  // Resolve content on the server, never trust instructions submitted by a browser.
  return match;
}
/**
 * Page-type tag written on a Content Plan row: "[T3]" (first word of a structure name) or "[fl-t3-comparison]"
 * (a structure id), case-insensitive. Returns the first tag that names one of `structures`, else null.
 */
export function pageTypeTagOf<S extends { id: string; name: string }>(text: string, structures: S[]): { structure: S; tag: string } | null {
  for (const match of text.matchAll(/\[([^\]\n]{1,80})\]/g)) {
    const key = match[1].trim().toLowerCase();
    const structure = structures.find(s => s.id.toLowerCase() === key || s.name.trim().split(/\s+/)[0].toLowerCase() === key);
    if (structure) return { structure, tag: match[0] };
  }
  return null;
}
/** The row text without its page-type tag, for the article title and topic. */
export const withoutPageTypeTag = (text: string, tag: string) => text.replace(tag, '').replace(/\s{2,}/g, ' ').trim();

export function outlineSelectionUpdates(outlineStructure: OutlineStructureSnapshot) {
  return { outlineStructure, outlineNeedsRegeneration: true, draftNeedsRegeneration: true, editorialApproval: null, qualityReport: null, status: 'in_progress' as const, completedAt: null };
}
