import { kvGet, kvGetByPrefix, kvSet } from './supabase.ts';
import { APPROVED_INDEX_KEY, approvedRefOf, exampleContent, examplesForStep, pickExamples, type ApprovedRef } from './approvedExamples.ts';
import { extractStructuredSections, type StructuredSection } from './documentStructure.ts';
import { CACHEABLE_ROLES, GATE_DOCUMENT_CONTRACT, ROLE_ORDER, RULE_ROLES, WHOLE_ROLES, kbRoleOf, ruleRoleOf, type GateRole } from '../shared/gateDocuments.ts';

type Role = GateRole;

interface StoredDocument {
  id: string;
  name: string;
  content?: string;
  contentHash?: string;
  scanStatus?: string;
  category?: string;
  storageGroup?: string;
  structuredSections?: StructuredSection[];
  knowledgeMetadata?: { type?: string; topics?: string[]; service?: string; audience?: string; approvedForExternalUse?: boolean };
}

const MAX_CONTEXT_CHARS = 400_000;

function isReady(document: StoredDocument | undefined): document is StoredDocument & { content: string } {
  return Boolean(
    document &&
    typeof document.content === 'string' &&
    document.content.trim() &&
    document.scanStatus !== 'error',
  );
}

function wrapDocument(role: Role, document: StoredDocument & { content: string }): string {
  const knowledgeMeta = (role === 'KNOWLEDGE_BASE' || role === 'BRAND_CONTEXT') && document.knowledgeMetadata
    ? ` knowledge_type="${document.knowledgeMetadata.type ?? 'reference'}" topics="${(document.knowledgeMetadata.topics ?? []).join(', ')}" service="${document.knowledgeMetadata.service ?? ''}" audience="${document.knowledgeMetadata.audience ?? ''}" external_use="${Boolean(document.knowledgeMetadata.approvedForExternalUse)}"`
    : '';
  return [
    `<<<DOCUMENT role="${role}" id="${document.id}" name="${document.name}" hash="${document.contentHash ?? 'legacy'}"${knowledgeMeta}>>>`,
    document.content,
    '<<<END_DOCUMENT>>>',
  ].join('\n');
}

export interface StepContextResult {
  contextDocs: string[];
  /** Leading contextDocs that are identical for every article of the Gate (contract, Playbooks, Standards, Brand context): the provider cache prefix. */
  cacheableDocs: number;
  contentPlanText: string;
  summary: { stepNumber: number; kb: string[]; contentPlan: string[]; rules: string[]; playbook?: string; totalChars: number; sourceFingerprint: string };
}

export interface StepWaveContext extends StepContextResult {
  wave: string;
  timeframe?: string;
  scopeKey: string;
  expectedTypeGroups: Array<'A' | 'B' | 'C'>;
  expectedItemCount: number;
  expectedRows: string[];
}

function extractExpectedRows(content: string): string[] {
  const seen = new Set<string>();
  return content
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line => line.replace(/\s+/g, ' ').trim())
    // Topic rows in the imported Content Plan may use an explicit [Type X] marker. Plain
    // mentions such as "feeds Type B" or "use the Type A template" are
    // references, not additional deliverables.
    .filter(line => /\[\s*(?:content\s*)?type\s*[ABC]\b/i.test(line))
    .filter(line => {
      const key = line.toLocaleLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map(line => line.slice(0, 500));
}

export interface PublishingScope {
  wave: string;
  timeframe: string;
  content: string;
}

function normalizeTimeframe(value: string): string {
  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized.replace(/^(tháng|month)\b/i, match => match[0].toLocaleUpperCase() + match.slice(1).toLocaleLowerCase());
}

function canonicalScopePart(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Step 1 scopes must come from explicit publishing headings, not inherited
 * mentions inside tables, feed notes, TOCs or unrelated action groups.
 */
export function extractStep1PublishingScopes(content: string): PublishingScope[] {
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  const headingPattern = /^\s*(?:#{1,6}\s*)?(?:publishing\s+)?wave\s*(\d+)\s*[–—-]\s*((?:tháng|month)\s+\d{1,2}(?:\s*[/-]\s*(?:19|20)\d{2})?|Q[1-4]\s*[/-]?\s*(?:19|20)\d{2}|(?:19|20)\d{2}\s*[/-]?\s*Q[1-4])\b/i;
  const groupPattern = /^\s*(?:#{1,6}\s*)?group\s+\d+\b/i;
  const starts = lines.flatMap((line, index) => {
    const match = line.match(headingPattern);
    // Long TOC lines can contain several waves but are not publishing scopes.
    if (!match || line.trim().length > 180) return [];
    return [{ index, wave: `Wave ${match[1]}`, timeframe: normalizeTimeframe(match[2]) }];
  });

  return starts.map((start, index) => {
    const nextScope = starts[index + 1]?.index ?? lines.length;
    let end = nextScope;
    for (let lineIndex = start.index + 1; lineIndex < nextScope; lineIndex += 1) {
      if (groupPattern.test(lines[lineIndex])) {
        end = lineIndex;
        break;
      }
    }
    return {
      wave: start.wave,
      timeframe: start.timeframe,
      content: lines.slice(start.index, end).join('\n').trim(),
    };
  }).filter(scope => scope.content);
}

function sourceFingerprint(items: Array<{ role: Role; document: StoredDocument }>): string {
  return items
    .map(item => `${item.role}:${item.document.id}:${item.document.contentHash ?? 'legacy'}`)
    .sort()
    .join('|');
}

function buildResult(stepNumber: number, resolved: Array<{ role: Role; document: StoredDocument & { content: string } }>): StepContextResult {
  const totalChars = resolved.reduce((sum, item) => sum + item.document.content.length, 0);
  if (totalChars > MAX_CONTEXT_CHARS) {
    throw new Error(`Context Step ${stepNumber} quá lớn (${totalChars} ký tự). Giới hạn là ${MAX_CONTEXT_CHARS}.`);
  }
  const ordered = [...resolved].sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));
  return {
    contextDocs: [GATE_DOCUMENT_CONTRACT, ...ordered.map(item => wrapDocument(item.role, item.document))],
    cacheableDocs: 1 + ordered.filter(item => CACHEABLE_ROLES.has(item.role)).length,
    contentPlanText: resolved.filter(item => item.role === 'CONTENT_PLAN').map(item => item.document.content).join('\n'),
    summary: {
      stepNumber,
      kb: resolved.filter(item => item.role === 'KNOWLEDGE_BASE' || item.role === 'BRAND_CONTEXT').map(item => item.document.name),
      contentPlan: resolved.filter(item => item.role === 'CONTENT_PLAN').map(item => item.document.name),
      rules: resolved.filter(item => RULE_ROLES.has(item.role)).map(item => item.document.name),
      playbook: resolved.find(item => item.role === 'PLAYBOOK')?.document.name,
      totalChars,
      sourceFingerprint: sourceFingerprint(resolved),
    },
  };
}

async function resolveDocuments(stepNumber: number, articleId?: string) {
  const [config, filesValue, article] = await Promise.all([
    kvGet<Record<string, any>>('writer:config'),
    kvGet<StoredDocument[]>('writer:files'),
    articleId ? kvGet<Record<string, any>>(`writer:article:${articleId}`) : Promise.resolve(null),
  ]);
  if (!config) throw new Error('Không tìm thấy writer:config trong Supabase.');
  const stepConfig = config.stepConfigs?.[stepNumber];
  if (!stepConfig) throw new Error(`Chưa cấu hình quyền tài liệu cho Step ${stepNumber}.`);
  const files = Array.isArray(filesValue) ? filesValue : [];
  const readyFiles = files.filter(isReady);
  // `fileAccess` is a permission boundary, not merely a UI preference.  The
  // previous implementation read every ready KB/Rules file at every step,
  // which both leaked unrelated context and needlessly inflated prompts.
  const allowedKb = new Set(
    Array.isArray(stepConfig.fileAccess?.kb) ? stepConfig.fileAccess.kb : [],
  );
  const allowedRules = new Set(
    Array.isArray(stepConfig.fileAccess?.rules) ? stepConfig.fileAccess.rules : [],
  );
  if (!article?.contentPlanInput || !String(article.contentPlanInput).trim()) {
    throw new Error(`Article ${articleId ?? ''} chưa có Content Plan của activity. Hãy mở bài từ kết quả phân loại Content Plan.`);
  }
  const resolved: Array<{ role: Role; document: StoredDocument & { content: string } }> = [
    ...readyFiles.filter(file => file.category === 'kb' && allowedKb.has(file.id)).map((document, index) => ({ role: kbRoleOf(document), document: {
      ...document,
      name: document.knowledgeMetadata?.approvedForExternalUse ? document.name : `Internal knowledge source ${index + 1}`,
    } })),
    { role: 'CONTENT_PLAN' as Role, document: { id: `content-plan-${articleId}`, name: 'Current activity Content Plan', content: String(article.contentPlanInput), contentHash: `article-${article.updatedAt ?? 'current'}` } },
    ...readyFiles.filter(file => file.category === 'rules' && allowedRules.has(file.id)).map(document => ({ role: ruleRoleOf(document, config, stepNumber), document })),
  ];
  if (!resolved.length) throw new Error(`Step ${stepNumber} chưa được cấp quyền đọc tài liệu nào.`);
  resolved.push(...await approvedExampleDocs(stepNumber, article));
  // G2/G3 already receive the article's frozen structure definition, so the page-type catalog is not sent again.
  if ((stepNumber === 3 || stepNumber === 4) && article.outlineStructure) {
    return resolved.flatMap(item => {
      const content = withoutStructureCatalog(item.document.content);
      if (content === item.document.content) return [item];
      return content ? [{ ...item, document: { ...item.document, content, contentHash: `${item.document.contentHash ?? 'legacy'}:no-catalog` } }] : [];
    });
  }
  return resolved;
}

/** The Approved Articles index; built once from the stored articles when it does not exist yet. */
async function approvedIndex(): Promise<ApprovedRef[]> {
  const saved = await kvGet<ApprovedRef[]>(APPROVED_INDEX_KEY);
  if (Array.isArray(saved)) return saved;
  const built = (await kvGetByPrefix('writer:article:')).map(row => approvedRefOf(row.value)).filter((ref): ref is ApprovedRef => Boolean(ref));
  await kvSet(APPROVED_INDEX_KEY, built).catch(() => {});
  return built;
}

/** G2 / G3: Approved Articles of the same structure (else type) as examples. A failure here never blocks the Gate. */
async function approvedExampleDocs(stepNumber: number, article: Record<string, any>) {
  const limit = examplesForStep(stepNumber);
  if (!limit) return [];
  try {
    const refs = pickExamples(await approvedIndex(), article, limit);
    const examples = await Promise.all(refs.map(ref => kvGet<Record<string, any>>(`writer:article:${ref.id}`)));
    return examples.flatMap((example, index) => {
      const content = example?.approvedArticle ? exampleContent(example, stepNumber) : '';
      return content ? [{ role: 'APPROVED_EXAMPLE' as Role, document: { id: `approved-${example!.id}`, name: `Approved Article ${index + 1}`, content, contentHash: `approved-${example!.updatedAt ?? 'current'}` } }] : [];
    });
  } catch (error) {
    console.warn('[approved-examples]', error instanceof Error ? error.message : error);
    return [];
  }
}

const STRUCTURE_CATALOG = /```outline-structures[\s\S]*?```/g;
/** The document without its outline-structures blocks; empty when only headings would remain. */
export function withoutStructureCatalog(content: string): string {
  if (!content.includes('```outline-structures')) return content;
  const rest = content.replace(STRUCTURE_CATALOG, '').trim();
  return rest.split('\n').some(line => line.trim() && !/^#{1,6}\s/.test(line.trim())) ? rest : '';
}

function relevantTerms(query: string): string[] {
  const stopWords = new Set(['the', 'and', 'for', 'with', 'from', 'this', 'that', 'của', 'và', 'cho', 'với', 'trong', 'các', 'một']);
  return [...new Set(query.normalize('NFKC').toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u)
    .filter(term => term.length >= 3 && !stopWords.has(term)))].slice(0, 40);
}

// A KB section that says how its facts may be used (e.g. "Evidence boundary") is kept with every excerpt.
const EVIDENCE_HEADING = /evidence|dẫn chứng|bằng chứng/i;

/** The KB sections relevant to `query` (at most 2, about 8,000 characters), plus the evidence-rule sections. */
export function selectRelevantContent(document: Pick<StoredDocument, 'structuredSections'> & { content: string }, query: string): string {
  const terms = relevantTerms(query);
  if (!terms.length || document.content.length <= 6_000) return document.content;
  const sourceSections = document.structuredSections?.length
    ? document.structuredSections
    : extractStructuredSections(document.content);
  const sections = sourceSections.flatMap(section => {
    if (section.content.length <= 4_000) return [section];
    const chunks = Array.from(
      { length: Math.ceil(section.content.length / 4_000) },
      (_, index) => section.content.slice(index * 4_000, (index + 1) * 4_000),
    );
    return chunks.map((content, index) => ({
      ...section,
      id: `${section.id}-chunk-${index + 1}`,
      heading: `${section.heading} (part ${index + 1})`,
      content,
    }));
  });
  const ranked = sections.map((section, index) => {
    const heading = section.heading.toLocaleLowerCase();
    const content = section.content.toLocaleLowerCase();
    const score = terms.reduce((sum, term) => sum
      + (heading.includes(term) ? 5 : 0)
      + Math.min(content.split(term).length - 1, 3), 0);
    return { section, index, score };
  }).sort((a, b) => b.score - a.score || a.index - b.index);
  const pinned = ranked.filter(candidate => EVIDENCE_HEADING.test(candidate.section.heading));
  const selected: typeof ranked = [...pinned];
  let picked = 0;
  let chars = 0;
  for (const candidate of ranked) {
    if (picked >= 2 || chars >= 8_000) break;
    if (pinned.includes(candidate)) continue;
    if (candidate.score <= 0 && picked >= 1) continue;
    selected.push(candidate);
    picked += 1;
    chars += candidate.section.content.length;
  }
  return selected.sort((a, b) => a.index - b.index)
    .map(item => item.section.content)
    .join('\n\n');
}

/**
 * Documents sent whole instead of excerpted: every instruction role and Brand context, plus approved claims
 * (the fact sheet), which an article needs complete: clients, case studies and process facts rarely share
 * words with the topic, so an excerpt drops them.
 */
export function sentWhole(item: { role: string; document: { knowledgeMetadata?: { type?: string } } }) {
  return WHOLE_ROLES.has(item.role) || item.document.knowledgeMetadata?.type === 'approved_claim';
}

export async function resolveStepContext(stepNumber: number, query = '', articleId?: string): Promise<StepContextResult> {
  const resolved = await resolveDocuments(stepNumber, articleId);
  if (!query.trim()) return buildResult(stepNumber, resolved);
  // Playbooks, Standards and Brand context go whole; only Evidence and the plan are excerpted.
  return buildResult(stepNumber, resolved.map(item => sentWhole(item) ? item : ({
    ...item,
    document: { ...item.document, content: selectRelevantContent(item.document, query) },
  })));
}

export async function resolveStep1WaveContexts(articleId?: string): Promise<StepWaveContext[]> {
  const resolved = await resolveDocuments(1, articleId);
  const shared = resolved.filter(item => item.role !== 'CONTENT_PLAN');
  const action = resolved.filter(item => item.role === 'CONTENT_PLAN');
  const supportingAction: Array<{ role: Role; document: StoredDocument & { content: string } }> = [];
  if (!action.length) throw new Error('Activity chưa có Content Plan đã được trích xuất.');
  const groups = new Map<string, {
    wave: string;
    timeframe?: string;
    expectedTypeGroups: Set<'A' | 'B' | 'C'>;
    expectedRows: string[];
    documents: Array<{ role: Role; document: StoredDocument & { content: string } }>;
  }>();

  for (const item of action) {
    const publishingScopes = extractStep1PublishingScopes(item.document.content);
    if (!publishingScopes.length) {
      // Templates/outlines without an explicit publishing heading enrich real
      // scopes but never create a fake scope of their own.
      supportingAction.push(item);
      continue;
    }
    for (const scope of publishingScopes) {
      const waveNumber = scope.wave.match(/\d+/)?.[0] ?? scope.wave;
      const key = `${waveNumber}:${canonicalScopePart(scope.timeframe)}`;
      const group = groups.get(key) ?? {
        wave: scope.wave,
        timeframe: scope.timeframe,
        expectedTypeGroups: new Set<'A' | 'B' | 'C'>(),
        expectedRows: [],
        documents: [],
      };
      const scopeRows = extractExpectedRows(scope.content);
      const typeGroups = (['A', 'B', 'C'] as const).filter(typeGroup =>
        new RegExp(`\\[\\s*(?:content\\s*)?type\\s*${typeGroup}\\b`, 'i').test(scopeRows.join('\n')),
      );
      typeGroups.forEach(typeGroup => group.expectedTypeGroups.add(typeGroup));
      group.expectedRows.push(...scopeRows);
      group.expectedRows = [...new Set(group.expectedRows)];
      group.documents.push({
        role: 'CONTENT_PLAN',
        document: { ...item.document, content: scope.content },
      });
      groups.set(key, group);
    }
  }

  if (!groups.size) throw new Error('Không thể tạo phạm vi phân loại từ Content Plan hiện tại.');

  return [...groups.values()].map(group => ({
    ...buildResult(1, [...shared, ...supportingAction, ...group.documents]),
    wave: group.wave,
    timeframe: group.timeframe,
    scopeKey: `${group.wave}|${group.timeframe ?? 'no-timeframe'}`,
    expectedTypeGroups: [...group.expectedTypeGroups],
    expectedRows: group.expectedRows,
    expectedItemCount: Math.max(group.expectedTypeGroups.size, group.expectedRows.length, 1),
  }));
}
