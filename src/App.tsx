import { pageTypeTagOf, readOutlineStructures, withoutPageTypeTag, type OutlineStructureSnapshot } from '../shared/outlineStructures';
import { useState, useEffect, useCallback, useRef } from "react"
import type {
  Article,
  AppConfig,
  ContentPlan,
  ContentPlanItem,
  DocumentFile,
} from "./types"
import { DEFAULT_CONFIG, mergeWithLatestModelCatalog } from "./lib/defaultData"
import * as db from "./lib/db"
import { fetchContentPlans } from "./lib/contentPlans"
import { notifyWorkspace } from "./components/workspace/WorkspaceNotification"
import { useI18n } from "./lib/i18n"
import LoginScreen from "./components/LoginScreen"
import CrmScreen, { CrmBrand } from "./crm/Screen"
import { isArticleCompleted } from "./lib/workflowGuards"
import { isLegacyArticle } from "./lib/legacyCompatibility"
import { useThemePreference } from "./lib/theme"
import type { RerunGate } from "./lib/pipeline"
import CrmApp, { CrmToastHost } from "./crm/CrmApp"
import { trackHandoff } from "./crm/ui"

function generateId() {
  return `art-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

function createNewArticle(): Article {
  return {
    id: generateId(),
    title: "Bài viết mới",
    currentStep: 1,
    status: "planning",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

function hasPasswordRecoveryLink() {
  if (typeof window === "undefined") return false
  return ["recovery", "verification"].includes(new URLSearchParams(window.location.hash.slice(1)).get("type") ?? "")
}

type SyncStatus = "idle" | "loading" | "saving" | "error"
type ArticleUpdateOptions = { silent?: boolean }


export default function App() {
  const { tr } = useI18n()
  const { preference: themePreference, setPreference: setThemePreference, theme } = useThemePreference()
  const [authSession, setAuthSession] = useState<db.AuthSession | null>(() => {
    if (hasPasswordRecoveryLink()) {
      db.clearAuthSession()
      return null
    }
    return db.getAuthSession()
  })
  const [restoringSession, setRestoringSession] = useState(() =>
    !authSession && !hasPasswordRecoveryLink() && db.hasRefreshableAuthSession(),
  )
  const [articles, setArticles] = useState<Article[]>([])
  useEffect(() => {
    if (!restoringSession) return
    let active = true
    void db.refreshStoredAuthSession().then(session => {
      if (!active) return
      if (session) {
        setSyncStatus("loading")
        setAuthSession(session)
      }
      setRestoringSession(false)
    })
    return () => { active = false }
  }, [restoringSession])

  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG)
  const [contentPlans, setContentPlans] = useState<ContentPlan[]>([])
  const campaignRevision = useRef(0)
  const campaignScope = `${authSession?.user.id ?? ""}:${config.railwayUrl}`
  const campaignScopeRef = useRef(campaignScope)
  campaignScopeRef.current = campaignScope
  const receiveContentPlans = useCallback((plans: ContentPlan[], removedId?: string) => {
    campaignRevision.current++
    setContentPlans(current => [...plans, ...current.filter(plan => plan.id !== removedId && !plans.some(next => next.id === plan.id))])
  }, [])
  useEffect(() => {
    let active = true
    const revision = ++campaignRevision.current
    setContentPlans([])
    if (authSession) void fetchContentPlans(config.railwayUrl).then(plans => {
      if (active && revision === campaignRevision.current) setContentPlans(plans)
    }).catch(() => { /* Article navigation remains available without metadata. */ })
    return () => { active = false }
  }, [campaignScope])
  const [files, setFiles] = useState<DocumentFile[]>([])

  const [syncStatus, setSyncStatus] = useState<SyncStatus>("loading")
  const [initialLoadError, setInitialLoadError] = useState<string | null>(null)
  const [articleActionError, setArticleActionError] = useState<string | null>(
    null,
  )
  useEffect(() => {
    if (articleActionError) notifyWorkspace(articleActionError, "error")
  }, [articleActionError])
  const [completionSavingId, setCompletionSavingId] = useState<string | null>(
    null,
  )

  const [deletingArticleId, setDeletingArticleId] = useState<string | null>(
    null,
  )
  const [migratingLegacyId, setMigratingLegacyId] = useState<string | null>(null)
  const articleMutationQueues = useRef(new Map<string, Promise<void>>())
  const failedArticleMutations = useRef(new Set<string>())
  const deletingOrDeletedIds = useRef(new Set<string>())
  const articlesRef = useRef<Article[]>([])
  articlesRef.current = articles

  const enqueueArticleMutation = useCallback(
    (articleId: string, operation: () => Promise<Article>): Promise<Article> => {
      const currentQueue = articleMutationQueues.current.get(articleId) ?? Promise.resolve()
      const result = currentQueue.then(operation, operation)
      const settled = result.then(
        () => undefined,
        () => undefined,
      )
      articleMutationQueues.current.set(articleId, settled)
      void settled.then(() => {
        if (articleMutationQueues.current.get(articleId) === settled)
          articleMutationQueues.current.delete(articleId)
      })
      return result
    },
    [],
  )

  const waitForArticleMutations = useCallback((articleId: string) =>
    articleMutationQueues.current.get(articleId) ?? Promise.resolve(), [])


  // Load all data from Supabase / Railway on mount
  useEffect(() => {
    const expired = () => { setAuthSession(null); setArticles([]); setFiles([]) }
    window.addEventListener("writer:auth-expired", expired)
    return () => window.removeEventListener("writer:auth-expired", expired)
  }, [])
  useEffect(() => {
    if (!authSession) {
      setSyncStatus("idle")
      return
    }
    const load = async () => {
      setSyncStatus("loading")
      setInitialLoadError(null)
      let loaded = false
      try {
        const [remoteArticles, remoteConfig, remoteFiles] = await Promise.all([
          db.fetchArticles(),
          db.fetchConfig(),
          db.fetchFiles(),
        ])

        if (remoteArticles?.length) {
          setArticles(remoteArticles.map((item) => isLegacyArticle(item)
            ? { ...item, legacyReadOnly: true }
            : item))
        }
        if (remoteConfig) {
          setConfig(mergeWithLatestModelCatalog(remoteConfig))
          // db.ts reads the backend URL from localStorage
          if (remoteConfig.railwayUrl) {
            localStorage.setItem("writer:railwayUrl", remoteConfig.railwayUrl)
          }
        }
        if (remoteFiles?.length) setFiles(remoteFiles)
        loaded = true
      } catch (error: unknown) {
        setInitialLoadError(
          error instanceof Error ? error.message : String(error),
        )
        setSyncStatus("error")
      } finally {
        if (loaded) setSyncStatus("idle")
      }
    }
    load()
  }, [authSession])


  const handleUpdateArticle = useCallback(
    (id: string, updates: Partial<Article>, options: ArticleUpdateOptions = {}) => {
      const previous = articlesRef.current.find((article) => article.id === id)
      if (deletingOrDeletedIds.current.has(id)) return Promise.resolve(false)
      if (previous && isArticleCompleted(previous) && Object.keys(updates).some(key => key !== "currentStep" && key !== "humanReview" && key !== "approvedArticle" && key !== "draft" && key !== "manualDraftEdit")) return Promise.resolve(false)
      setArticles((prev) =>
        prev.map((a) =>
          a.id === id
            ? { ...a, ...updates, updatedAt: new Date().toISOString() }
            : a,
        ),
      )
      if (!options.silent) setSyncStatus("saving")
      return enqueueArticleMutation(id, () => db.updateArticle(id, updates))
        .then(() => {
          failedArticleMutations.current.delete(id)
          if (!options.silent) setSyncStatus("idle")
          return true
        })
        .catch((error: unknown) => {
          failedArticleMutations.current.add(id)
          if (previous) {
            setArticles((current) => current.map((article) => {
              if (article.id !== id) return article
              const rollback = Object.fromEntries(
                Object.entries(updates)
                  .filter(([key, value]) => Object.is((article as unknown as Record<string, unknown>)[key], value))
                  .map(([key]) => [key, (previous as unknown as Record<string, unknown>)[key]]),
              ) as Partial<Article>
              return { ...article, ...rollback }
            }))
          }
          setArticleActionError(
            `Không đồng bộ được bài viết với Supabase: ${
              error instanceof Error ? error.message : String(error)
            }`,
          )
          setSyncStatus("error")
          return false
        })
    },
    [enqueueArticleMutation],
  )

  const handleCreateActivity = async (
    type: "comparison-seo" | "editorial-originality",
    plan: ContentPlan,
    items: ContentPlanItem[],
    batchSize?: 5 | 10 | 15 | 20,
    /** A structure for every topic, or "auto": G1 picks one per topic. A page-type tag on a plan row ([T3]) wins over both. */
    outlineStructure?: OutlineStructureSnapshot | "auto",
    options: { forceBatch?: boolean; select?: boolean } = {},
  ) => {
    const activityId = `activity-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    // The CRM pipeline runs every topic as a batch, including a one-topic plan.
    const isBatch = items.length > 1 || Boolean(options.forceBatch)
    setArticleActionError(null)
    setSyncStatus("saving")
    const saved: Article[] = []
    try {
      const allowedStructures = readOutlineStructures(files, config.stepConfigs?.[3]?.fileAccess?.rules ?? []).structures
      const records = items.map((item, index): Article => {
        const tagged = pageTypeTagOf(`${item.title} ${item.sourceLine ?? ""}`, allowedStructures)
        const title = tagged ? withoutPageTypeTag(item.title, tagged.tag) : item.title
        const structure = tagged?.structure ?? outlineStructure
        const snapshot = {
          id: item.id,
          label: title,
          description: item.sourceLine,
          keywords: item.keywords,
          wave: "Current activity",
          timeframe: new Date().toISOString().slice(0, 10),
          contentPlanEvidence: item.sourceLine,
          scheduleEvidence: item.sourceLine,
        }
        return {
          ...createNewArticle(),
          id: `art-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
          title,
          topic: title,
          keywords: item.keywords.join(", "),
          activityType: type,
          activityKind: isBatch ? "batch" : "single",
          activityId,
          contentPlanId: plan.id,
          contentPlanVersion: plan.version,
          contentPlanInput: (plan.sources ?? [])
            .map((source) => source.extractedContent)
            .join("\n\n---\n\n"),
          contentPlanSourceItemId: item.id,
          contentPlanItemId: item.id,
          batchSize,
          outlineStructure: isBatch && structure !== "auto" ? structure : undefined,
          outlineStructureMode: isBatch && structure === "auto" ? "auto" : undefined,
          batchStatus: isBatch ? "queued" : undefined,
          contentType:
            type === "comparison-seo"
              ? "Comparison / SEO"
              : "Editorial / Originality",
          selectedContentTypeSuggestionId: item.id,
          selectedContentTypeSnapshot: snapshot,
          contentTypeSuggestions: [snapshot],
          currentStep: 2,
        }
      })
      for (const record of records)
        saved.push(await enqueueArticleMutation(record.id, () => db.saveArticle(record)))
      setArticles((current) => [...saved, ...current])
      if (isBatch) await db.startBatch(activityId)
      setSyncStatus("idle")
    } catch (error: unknown) {
      if (saved.length) {
        // The server copies are removed below; drop the local ones too so no ghost articles stay on screen.
        const savedIds = new Set(saved.map((item) => item.id))
        setArticles((current) => current.filter((item) => !savedIds.has(item.id)))
        const createdActivityId = saved[0]?.activityId
        if (createdActivityId && saved[0]?.activityKind === "batch")
          await db.deleteBatch(createdActivityId).catch(() => undefined)
        else
          await Promise.allSettled(saved.map((item) => db.deleteArticle(item.id)))
      }
      setArticleActionError(
        `Không tạo được activity trong Supabase: ${
          error instanceof Error ? error.message : String(error)
        }`,
      )
      setSyncStatus("error")      // The CRM Add Plan flow must stop and report instead of announcing success.
      throw error
    }
  }


  const handleToggleComplete = useCallback(
    async (target: Article) => {
      if (completionSavingId) return
      const isDone = isArticleCompleted(target)
      const updates: Partial<Article> = isDone
        ? { status: "review", completedAt: null }
        : {
            status: "done",
            currentStep: 4,
            completedAt: new Date().toISOString(),
          }

      setArticleActionError(null)
      setCompletionSavingId(target.id)
      setSyncStatus("saving")
      try {
        const savedArticle = await enqueueArticleMutation(target.id, () =>
          db.updateArticle(target.id, updates),
        )
        setArticles((prev) =>
          prev.map((item) => (item.id === target.id ? savedArticle : item)),
        )
        setSyncStatus("idle")
        notifyWorkspace(isDone ? "Đã mở lại bài viết." : "Đã đánh dấu bài viết hoàn thành.", "success")
      } catch (error: unknown) {
        setArticleActionError(
          `Không lưu được trạng thái bài viết vào Supabase: ${
            error instanceof Error ? error.message : String(error)
          }`,
        )
        setSyncStatus("error")
      } finally {
        setCompletionSavingId(null)
      }
    },
    [completionSavingId, enqueueArticleMutation],
  )


  const handleMigrateLegacy = useCallback(async (target: Article) => {
    if (migratingLegacyId) return
    setMigratingLegacyId(target.id)
    setArticleActionError(null)
    try {
      const copy = await db.migrateLegacyArticle(target.id)
      setArticles((current) => [copy, ...current])
      window.location.hash = `/object/articles/${encodeURIComponent(copy.id)}`
    } catch (error) {
      setArticleActionError(
        `${tr("Không tạo được bản workflow mới", "Could not create current-workflow copy")}: ${error instanceof Error ? error.message : String(error)}`,
      )
    } finally {
      setMigratingLegacyId(null)
    }
  }, [migratingLegacyId, tr])


  /** Deletes whole batches (by activityId) and single articles; one confirm, then one server call per unit. */
  const handleDeleteRecords = useCallback(
    async (items: Article[], batchIds: string[] = []) => {
      const batchSet = new Set(batchIds)
      const singles = items.filter(item => !(item.activityId && batchSet.has(item.activityId)))
      const targets = [...articles.filter(item => item.activityId && batchSet.has(item.activityId)), ...singles]
      if (deletingArticleId || !targets.length || targets.some(item => deletingOrDeletedIds.current.has(item.id))) return
      const only = singles[0]
      const confirmed = window.confirm(
        batchIds.length === 1 && !singles.length
          ? tr(`Xoá vĩnh viễn batch gồm ${targets.length} bài? Thao tác này không thể hoàn tác.`, `Permanently delete this batch of ${targets.length} articles? This cannot be undone.`)
          : !batchIds.length && singles.length === 1
            ? isLegacyArticle(only)
              ? tr(`Xoá vĩnh viễn bài legacy “${only.title || only.topic}” khỏi cả kho lưu trữ cũ? Thao tác này không thể hoàn tác.`, `Permanently delete the legacy article “${only.title || only.topic}”, including the old store? This cannot be undone.`)
              : tr(`Xoá vĩnh viễn bài viết “${only.title}”? Thao tác này không thể hoàn tác.`, `Permanently delete “${only.title}”? This cannot be undone.`)
            : tr(`Xoá vĩnh viễn ${targets.length} bài${batchIds.length ? ` (gồm ${batchIds.length} batch)` : ""}? Thao tác này không thể hoàn tác.`, `Permanently delete ${targets.length} articles${batchIds.length ? ` (${batchIds.length} batches)` : ""}? This cannot be undone.`),
      )
      if (!confirmed) return

      setArticleActionError(null)
      setDeletingArticleId(targets[0].id)
      setSyncStatus("saving")
      targets.forEach(item => deletingOrDeletedIds.current.add(item.id))
      const deleted = new Set<string>()
      const units: Array<{ ids: string[]; run: () => Promise<unknown> }> = [
        ...batchIds.map(id => ({ ids: targets.filter(item => item.activityId === id).map(item => item.id), run: () => db.deleteBatch(id) })),
        ...singles.map(item => ({ ids: [item.id], run: () => db.deleteArticle(item.id) })),
      ]
      let failure: unknown = null
      // Measured from after the confirm dialog: the user's think time is not click latency.
      await trackHandoff(performance.now(), async () => {
        // Sequential: one failure stops the rest, and what was already deleted is still removed from the list.
        for (const unit of units) {
          try {
            // Finish any content save already queued before deleting the database record.
            await Promise.all(unit.ids.map(id => waitForArticleMutations(id)))
            await unit.run()
            unit.ids.forEach(id => deleted.add(id))
          } catch (error) { failure = error; break }
        }
      })
      targets.forEach(item => { if (!deleted.has(item.id)) deletingOrDeletedIds.current.delete(item.id) })
      setArticles(current => current.filter(item => !deleted.has(item.id)))
      if (failure) {
        setArticleActionError(`${tr(`Đã xoá ${deleted.size}/${targets.length} bài; phần còn lại lỗi`, `Deleted ${deleted.size}/${targets.length} articles; the rest failed`)}: ${failure instanceof Error ? failure.message : String(failure)}`)
        setSyncStatus("error")
      } else {
        setSyncStatus("idle")
        notifyWorkspace(batchIds.length === 1 && !singles.length ? tr(`Đã xoá batch gồm ${targets.length} bài.`, `Deleted a batch of ${targets.length} articles.`) : targets.length === 1 ? tr("Đã xoá bài viết.", "Article deleted.") : tr(`Đã xoá ${targets.length} bài.`, `Deleted ${targets.length} articles.`), "success")
      }
      // Leave the record page of what was just deleted instead of showing "not found".
      const hash = window.location.hash
      if ([...deleted].some(id => hash.includes(encodeURIComponent(id))))
        window.location.hash = "#/objects/articles"
      else if (batchIds.some(id => hash.includes(encodeURIComponent(id))))
        window.location.hash = "#/objects/batches"
      setDeletingArticleId(null)
    },
    [articles, deletingArticleId, waitForArticleMutations, tr],
  )

  const handleSaveConfig = async (
    newConfig: AppConfig,
    newFiles: DocumentFile[],
    filesChanged: boolean,
  ) => {
    const previousConfig = config
    const previousFiles = files
    setConfig(newConfig)
    setFiles(newFiles)
    if (newConfig.railwayUrl)
      localStorage.setItem("writer:railwayUrl", newConfig.railwayUrl)
    setSyncStatus("saving")
    try {
      if (filesChanged) await db.saveFiles(newFiles, newConfig.railwayUrl)
      const revision = await db.saveConfig(newConfig)
      setConfig((current) => current === newConfig ? { ...newConfig, revision } : current)
      setSyncStatus("idle")
    } catch (error) {
      // Nothing was saved: show the last saved state again instead of a change that only exists here.
      setConfig(previousConfig)
      setFiles(previousFiles)
      setSyncStatus("error")
      if ((error as { code?: string })?.code === "CONFIG_CONFLICT") {
        const latest = await db.fetchConfig().catch(() => null)
        if (latest) setConfig(mergeWithLatestModelCatalog(latest))
      }
      throw error
    }
  }

  /** Apply documents (and config) the server already saved, e.g. after upload, metadata edit or delete. */
  const handleFilesSynced = (nextFiles: DocumentFile[], nextConfig?: AppConfig) => {
    setFiles(nextFiles)
    if (nextConfig) setConfig(mergeWithLatestModelCatalog(nextConfig))
  }

  /** Remote copies replace local ones only when no local edit of that article is still being saved. */
  const mergeRemoteArticles = useCallback((remoteArticles: Article[], addNew: boolean) => {
    setArticles((current) => {
      const remoteById = new Map(remoteArticles.map((item) => [item.id, item]))
      const currentIds = new Set(current.map((item) => item.id))
      let changed = false
      const merged = current.map((item) => {
        const remote = remoteById.get(item.id)
        if (!remote || remote.updatedAt === item.updatedAt || articleMutationQueues.current.has(item.id)) return item
        changed = true
        return isLegacyArticle(remote) ? { ...remote, legacyReadOnly: true } : remote
      })
      const added = addNew ? remoteArticles.filter((item) => !currentIds.has(item.id) && !deletingOrDeletedIds.current.has(item.id)) : []
      if (added.length) changed = true
      return changed ? [...added, ...merged] : current
    })
  }, [])

  // Returning to the tab picks up work done elsewhere (other users, other tabs, finished batches).
  useEffect(() => {
    if (!authSession) return
    const onVisible = () => {
      if (document.visibilityState !== "visible") return
      void Promise.all([db.fetchArticles(), db.fetchFiles(), db.fetchConfig(), fetchContentPlans(config.railwayUrl)]).then(([remoteArticles, remoteFiles, remoteConfig, plans]) => {
        mergeRemoteArticles(remoteArticles ?? [], true)
        setFiles(remoteFiles ?? [])
        if (remoteConfig) setConfig((current) => Number(remoteConfig.revision ?? 0) > Number(current.revision ?? 0) ? mergeWithLatestModelCatalog(remoteConfig) : current)
        receiveContentPlans(plans)
      }).catch(() => { /* keep the current snapshot while offline */ })
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [authSession, config.railwayUrl, mergeRemoteArticles, receiveContentPlans])


  const activeBatchIds = Array.from(new Set(
    articles
      .filter((item) => item.activityKind === "batch" && item.activityId && !["completed", "failed", "awaiting_approval"].includes(item.batchStatus ?? "queued"))
      .map((item) => item.activityId as string),
  )).sort().join(",")

  useEffect(() => {
    const activityIds = activeBatchIds.split(",").filter(Boolean)
    if (!activityIds.length) return
    let stopped = false
    let inFlight = false
    const refresh = async () => {
      // One request per tick for every watched batch; skip a tick while the previous one is still loading.
      if (inFlight) return
      inFlight = true
      try {
        const remoteArticles = await db.fetchBatchStatus(activityIds)
        if (!stopped) mergeRemoteArticles(remoteArticles, true)
      } catch {
        /* retain the last durable snapshot while Railway reconnects */
      } finally { inFlight = false }
    }
    refresh()
    const timer = window.setInterval(refresh, 2500)
    return () => {
      stopped = true
      window.clearInterval(timer)
    }
  }, [activeBatchIds])

  const retryBatchArticle = async (activityId: string, id: string) => {
    const previous = articlesRef.current.find((item) => item.id === id)
    setArticles((current) =>
      current.map((item) => item.id === id
        ? {
            ...item,
            batchStatus: "queued",
            batchError: null,
            updatedAt: new Date().toISOString(),
          }
        : item),
    )
    try {
      const queued = await db.retryBatchArticle(activityId, id)
      setArticles((current) =>
        current.map((item) => item.id === queued.id ? queued : item),
      )
    } catch (error) {
      if (previous)
        setArticles((current) =>
          current.map((item) => item.id === id ? previous : item),
        )
      throw error
    }
  }


  const handleRerun = async (target: Article, gate: RerunGate) => {
    await waitForArticleMutations(target.id)
    const queued = await db.rerunArticle(target.id, gate)
    setArticles((current) => current.map((item) => item.id === queued.id ? queued : item))
  }
  const signOut = () => { void db.logout().then(() => { setAuthSession(null); setArticles([]); setFiles([]) }).catch(error => notifyWorkspace(error.message, "error")) }


  // ── Loading screen ──
  if (!authSession && !restoringSession) {
    return <LoginScreen
      onLogin={async (email, password) => setAuthSession(await db.login(email, password))}
      onSignUp={db.signUp}
      onForgotPassword={db.requestPasswordReset}
      onResetPassword={db.resetPassword}
      theme={theme}
    />
  }

  if (restoringSession || syncStatus === "loading") {
    return <CrmScreen theme={theme}>
      <CrmBrand title="Writer Studio" sub={tr("Đang tải Writer Studio...", "Loading Writer Studio...")} />
      <div role="progressbar" aria-label={tr("Đang tải", "Loading")} style={{ height: 4, borderRadius: 2, background: "var(--b2)", overflow: "hidden" }}><div className="crm-loading-bar" /></div>
    </CrmScreen>
  }

  if (!authSession) return null

  if (initialLoadError) {
    return <CrmScreen theme={theme}>
      <CrmBrand title={tr("Không tải được dữ liệu từ Railway / Supabase", "Could not load data from Railway / Supabase")} />
      <p style={{ margin: 0, color: "var(--f3)", lineHeight: 1.5 }}>{tr("Ứng dụng đã khóa thao tác lưu để tránh ghi đè database bằng dữ liệu rỗng.", "Saving is locked to prevent overwriting the database with empty data.")}</p>
      <p role="alert" className="note err" style={{ margin: 0, fontFamily: "monospace", wordBreak: "break-word" }}>{initialLoadError}</p>
      <button className="btn primary lg" onClick={() => window.location.reload()}>{tr("Thử tải lại", "Try again")}</button>
    </CrmScreen>
  }


  return (
    <div className={`${theme === "dark" ? "codex-dark" : "writer-light"} writer-app h-dvh overflow-hidden bg-[var(--ui-bg)]`}>
      <CrmToastHost />
      <CrmApp
        user={authSession.user}
        articles={articles}
        contentPlans={contentPlans}
        files={files}
        config={config}
        onUpdateArticle={(id, updates) => handleUpdateArticle(id, updates)}
        onDeleteArticle={(target, batch) => void handleDeleteRecords(batch && target.activityId ? [] : [target], batch && target.activityId ? [target.activityId] : [])}
        onDeleteMany={(items, batchIds) => handleDeleteRecords(items, batchIds)}
        onRetry={(target) => retryBatchArticle(target.activityId ?? "", target.id)}
        onRerun={handleRerun}
        onToggleComplete={(target) => void handleToggleComplete(target)}
        onMigrateLegacy={(target) => void handleMigrateLegacy(target)}
        onCreate={handleCreateActivity}
        onContentPlansChange={(plans, removedId) => receiveContentPlans(plans, removedId)}
        onSaveConfig={handleSaveConfig}
        onFilesSynced={handleFilesSynced}
        onSignOut={signOut}
        themePreference={themePreference}
        onThemeChange={setThemePreference}
      />
    </div>
  )
}
