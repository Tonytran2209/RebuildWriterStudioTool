/**
 * Approved Articles (Review › "Approved Article" switch) as examples for G2 and G3.
 * A small index key lists them, so a Gate reads the index and one or two articles instead of every article.
 * G2 (step 3) gets the heading outline of up to two examples; G3 (step 4) gets one example's full text.
 * Same outline structure first, then the same article type; never the article being written.
 */
export interface ApprovedRef { id: string; structureId?: string; activityType?: string; at: string }
export const APPROVED_INDEX_KEY = 'writer:approved-articles';
const G3_EXAMPLE_MAX_CHARS = 24_000;
const IMAGE_PLACEHOLDER_LINE = /^[ \t]*!\[[^\r\n]*\]\(image-placeholder:\/\/[^)\s]+\)[ \t]*$/gm;

export function approvedRefOf(article: any): ApprovedRef | null {
  if (!article?.approvedArticle || !String(article.draft ?? '').trim()) return null;
  return { id: String(article.id), structureId: article.outlineStructure?.id, activityType: article.activityType, at: String(article.approvedArticle.at ?? article.updatedAt ?? '') };
}

/** The index after this article changed: dropped, then added back while it is still approved. */
export function updateApprovedIndex(index: ApprovedRef[] | null | undefined, article: any): ApprovedRef[] {
  const ref = approvedRefOf(article);
  return [...(index ?? []).filter(item => item.id !== String(article?.id)), ...(ref ? [ref] : [])];
}

export function pickExamples(index: ApprovedRef[], current: any, limit: number): ApprovedRef[] {
  const others = index.filter(item => item.id !== String(current?.id)).sort((a, b) => b.at.localeCompare(a.at));
  const sameStructure = current?.outlineStructure?.id ? others.filter(item => item.structureId === current.outlineStructure.id) : [];
  const sameType = others.filter(item => (item.activityType ?? 'comparison-seo') === (current?.activityType ?? 'comparison-seo'));
  return (sameStructure.length ? sameStructure : sameType).slice(0, limit);
}

/** What the Gate sees of an example: headings for the outline Gate, the article (no image placeholders) for the draft Gate. */
export function exampleContent(article: any, step: number): string {
  const draft = String(article?.draft ?? '').replace(IMAGE_PLACEHOLDER_LINE, '').replace(/\n{3,}/g, '\n\n').trim();
  if (step === 3) return draft.split('\n').filter(line => /^#{1,4}\s/.test(line.trim())).join('\n');
  return draft.length > G3_EXAMPLE_MAX_CHARS ? `${draft.slice(0, G3_EXAMPLE_MAX_CHARS)}\n[…example shortened]` : draft;
}

export const examplesForStep = (step: number) => step === 3 ? 2 : step === 4 ? 1 : 0;
