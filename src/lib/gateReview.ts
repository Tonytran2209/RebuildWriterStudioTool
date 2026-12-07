/**
 * G1/G2 AI self-review against the Gate's Standards (design: .agent-hub/backend/gate-documents-v2.md §5.2).
 * The reviewed output and its hash are shared by the server (review) and the CRM (stale check).
 */
import type { Article, GateReview } from '../types/index.ts';
import { structureHash } from '../../shared/outlineStructures.ts';
import { isClaimEvidence } from './evidencePolicy.ts';

/** The part of a Gate's output a reviewer sees and a fix may change. Evidence is left out: it is verified by code. */
export function gateReviewOutput(article: Partial<Article>, step: 2 | 3) {
  if (step === 2) {
    const idea = article.coreIdeaSuggestions?.find(item => item.id === article.selectedCoreIdeaId) ?? article.coreIdeaSuggestions?.[0];
    const { evidence: _evidence, createdAt: _createdAt, ...spec } = (article.articleSpec ?? {}) as Record<string, unknown>;
    return {
      articleSpec: spec,
      idea: idea ? { title: idea.title, angleLabel: idea.angleLabel, angleDescription: idea.angleDescription, mainArgument: idea.mainArgument, primaryKeyword: idea.primaryKeyword, secondaryKeywords: idea.secondaryKeywords, targetAudience: idea.targetAudience, recommendedTone: idea.recommendedTone } : null,
    };
  }
  return { outline: (article.outline ?? []).map(({ id, level, heading, notes, keywords, searchIntent, rationale }) => ({ id, level, heading, notes, keywords, searchIntent, rationale })) };
}

/**
 * What the G2 reviewer reads: the outline plus each section's code-verified Knowledge Base quotes, so evidence
 * rules (R-E2, R-GEO1) are judged against the support the outline actually carries. The model's own ev-IDs are
 * renumbered at draft time, so notes are not asked to cite them. The stale-check hash keeps the outline-only shape.
 */
export function gateReviewInput(article: Partial<Article>, step: 2 | 3) {
  if (step === 2) return gateReviewOutput(article, step);
  const evidence = new Map((article.outline ?? []).map(section => [section.id, (section.evidence ?? []).filter(isClaimEvidence).map(item => ({ source: item.source, quote: (item.quote ?? "").replace(/^[\s-]+/, '').slice(0, 400) })).filter((item, index, all) => all.findIndex(other => other.quote === item.quote) === index)]));
  return { outline: (gateReviewOutput(article, step).outline ?? []).map(section => ({ ...section, verifiedEvidence: evidence.get(section.id) ?? [] })) };
}
export const gateReviewHash = (article: Partial<Article>, step: 2 | 3) => structureHash(JSON.stringify(gateReviewOutput(article, step)));

export function gateReviewStatus(checks: GateReview['checks']): GateReview['status'] {
  return checks.some(check => check.status === 'fail') ? 'fail' : checks.some(check => check.status === 'warning') ? 'warning' : 'pass';
}

/** Review saved on the article for a Gate, with whether the output changed since it was reviewed. */
export function gateReviewState(article: Partial<Article>, step: 2 | 3) {
  const review = article.gateReviews?.[step];
  return review ? { review, stale: review.outputHash !== gateReviewHash(article, step) } : null;
}
