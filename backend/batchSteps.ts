// Sub-jobs of one batch article, from taking it from the Content Plan to a checked draft.
// Shared by the batch runner (step timings) and the AI Agent Lab report (declared pipeline).
export type BatchStepKey = "plan" | "seo" | "competitors" | "spec" | "specReview" | "outline" | "outlineReview" | "draft" | "quality" | "media"
// items: units a step handled (competitor pages analysed), only on steps that handle many.
export type BatchStepRun = { key: BatchStepKey; label: string; startedAt: string; endedAt: string | null; status: "running" | "completed" | "failed"; items?: { total: number; succeeded: number } }
export const batchStepLabels: Record<BatchStepKey, string> = {
  plan: "Nhận bài từ Content Plan",
  seo: "Nghiên cứu từ khóa SEO",
  // Runs only when Settings turns on competitor analysis and keyword research found other sites' pages.
  competitors: "Phân tích đối thủ",
  spec: "Article Spec & Core Idea",
  // Run only when Settings turns on G1/G2 self-review and the Gate has Standards ticked; skipped runs are not recorded.
  specReview: "Kiểm tra Core Idea",
  outline: "Lập outline",
  outlineReview: "Kiểm tra outline",
  draft: "Viết draft",
  quality: "Kiểm tra chất lượng",
  // Runs only when Settings › G3 "Pick images and videos" is on and the Media Library has candidates; items = sections offered / media placed.
  media: "Chọn media",
}
// Main Job for every article, batch or step-by-step (single). Named at report time, so history of
// earlier batch articles is reported under the same name.
export const ARTICLE_JOB = "Writer article"
export const BATCH_ARTICLE_JOB = ARTICLE_JOB
// Runs once per Content Plan before its articles exist, so its runs name the Main Job but no parent run.
export const CLASSIFY_PLAN_JOB = "Phân loại Content Plan"
// Website Inventory sitemap / llms.txt import: a job of its own (not an article step), counted in jobHistory.
export const SITEMAP_IMPORT_JOB = "Nhập sitemap Website Inventory"
// Media Library imports (admin): WordPress export file and pasted YouTube / Wistia links. Jobs of their own, counted in jobHistory.
export const MEDIA_WP_IMPORT_JOB = "Nhập ảnh WordPress vào Media Library"
export const MEDIA_VIDEO_IMPORT_JOB = "Nhập video vào Media Library"
// Final Article › Media › "Tự chọn media" for one article (outside a batch run).
export const MEDIA_PLACE_JOB = "Chọn media cho bài"
// Final Article › Media: AI suggestions under each heading (only runs that called the AI; cached answers are not logged).
export const MEDIA_SUGGEST_JOB = "Gợi ý media cho bài"
// Website Inventory › "Quét lại & làm mới summary" (chosen rows or one page): crawls again and asks the AI for a new summary.
export const INVENTORY_RESCAN_JOB = "Quét lại Website Inventory"

/** Lab run of a rescan from its job record; succeeded counts pages crawled without error. */
export function inventoryRescanRun(job: { id: string; status: string; total: number; done: number; failed: number; startedAt?: string; updatedAt: string }) {
  const finished = ["complete", "failed", "cancelled"].includes(job.status)
  return {
    runId: job.id, job: INVENTORY_RESCAN_JOB, workload: "Website Inventory · Quét lại",
    status: !finished ? "running" : job.status === "complete" ? "success" : "failed",
    startedAt: job.startedAt ?? null, endedAt: finished ? job.updatedAt : null,
    items: { total: job.total, succeeded: Math.max(0, job.done - job.failed) },
    ...(job.status === "failed" ? { error: "INVENTORY_RESCAN_FAILED" } : job.status === "cancelled" ? { error: "CANCELLED" } : {}),
  }
}

// app-monitoring profile-v1: the Main Job and its sub-jobs in pipeline order. No title, so AI Agent
// Lab keeps showing the content-workload card in its technical report.
export const labProfile = {
  version: "profile-v1",
  mainJob: { job: ARTICLE_JOB, steps: [CLASSIFY_PLAN_JOB, ...Object.values(batchStepLabels)] },
  // Kept from AI Agent Lab's earlier built-in target for batch articles.
  jobTargets: { [ARTICLE_JOB]: 10 },
  // What the browser KPIs measure (ui-kpi-v2: src/crm/ui.tsx trackHandoff).
  kpiDescriptions: {
    responseTime: "Bấm Generate (Add Plan), Retry, Tạo lại G1/G2/Draft, Chấm lại AI, Nhập từ sitemap, Quét lại trang hoặc Nhập media (ảnh WordPress, video) trong CRM (tính từ sự kiện bấm) → khung hình thứ hai sau khi giao diện xác nhận máy chủ đã nhận việc (batch đã tạo và chạy, bài đã vào hàng đợi)",
    clickLatency: "Bấm Generate (Add Plan), Retry, Tạo lại G1/G2/Draft, Chấm lại AI, Nhập từ sitemap, Quét lại trang hoặc Nhập media (ảnh WordPress, video) trong CRM (tính từ sự kiện bấm) → khung hình thứ hai sau khi trạng thái đang xử lý được hiển thị",
  },
}
