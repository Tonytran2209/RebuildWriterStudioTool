import crypto from 'node:crypto';

/**
 * Comments pinned to a passage of an article's final text (Final Article tab).
 * Stored on the article record, so they travel with it; every change goes through the article's mutation queue.
 * The anchor is the selected text plus a little context before and after; the UI finds it again in the rendered text.
 */
export interface ArticleComment {
  id: string
  quote: string
  prefix: string
  suffix: string
  body: string
  author: string
  authorRole: string
  createdAt: string
  readBy: string[]
  resolvedBy?: string | null
  resolvedAt?: string | null
}
export interface CommentActor { email: string; role: string }

const clip = (value: unknown, max: number) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export function addComment(comments: ArticleComment[] | undefined, input: any, actor: CommentActor, now = new Date().toISOString()): ArticleComment[] {
  const quote = clip(input?.quote, 1000), body = String(input?.body ?? '').trim().slice(0, 4000);
  if (!quote) throw new Error('COMMENT_INVALID:Hãy bôi đen một đoạn trong bài trước khi comment.');
  if (!body) throw new Error('COMMENT_INVALID:Nội dung comment đang trống.');
  return [...(comments ?? []), {
    id: crypto.randomUUID(), quote, prefix: clip(input?.prefix, 80), suffix: clip(input?.suffix, 80), body,
    author: actor.email, authorRole: actor.role, createdAt: now, readBy: [actor.email], resolvedBy: null, resolvedAt: null,
  }];
}

/** `read: true` marks it read by this person; `resolved` true/false resolves or reopens it for everyone. */
export function updateComment(comments: ArticleComment[] | undefined, id: string, change: any, actor: CommentActor, now = new Date().toISOString()): ArticleComment[] {
  const list = comments ?? [];
  if (!list.some(c => c.id === id)) throw new Error('COMMENT_NOT_FOUND:Comment không còn tồn tại.');
  return list.map(c => {
    if (c.id !== id) return c;
    const next = { ...c, readBy: [...new Set([...(c.readBy ?? []), ...(change?.read || change?.resolved !== undefined ? [actor.email] : [])])] };
    if (change?.resolved === true) Object.assign(next, { resolvedBy: actor.email, resolvedAt: now });
    if (change?.resolved === false) Object.assign(next, { resolvedBy: null, resolvedAt: null });
    return next;
  });
}

/** Only the author or an admin deletes a comment. */
export function removeComment(comments: ArticleComment[] | undefined, id: string, actor: CommentActor): ArticleComment[] {
  const target = (comments ?? []).find(c => c.id === id);
  if (!target) throw new Error('COMMENT_NOT_FOUND:Comment không còn tồn tại.');
  if (target.author !== actor.email && actor.role !== 'admin') throw new Error('COMMENT_FORBIDDEN:Chỉ người viết comment hoặc admin được xoá.');
  return (comments ?? []).filter(c => c.id !== id);
}
