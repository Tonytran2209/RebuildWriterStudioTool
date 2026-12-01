---
schema: agent-hub/design-flows/v1
projectId: writer-studio
---

# UX flow contract

## Single article

1. Select a classified Content Plan item.
2. Generate/select a Core Idea and persist Article Spec.
3. Generate/edit a verified Outline.
4. Generate/edit Draft, then run deterministic and optional semantic QC.
5. Mark complete only after the required persistence and workflow gate pass.

## Batch article

1. Batch UI shows per-item status and a batch-level aggregate.
2. Active (`queued`, `running`, `paused`) items are controlled by batch orchestration; manual AI mutations explain why they are unavailable.
3. Terminal (`failed`, `completed`) items may be repaired manually without racing a worker.
4. A retry changes only the targeted item back to queued state.

## UI feedback rules

- Show a spinner/skeleton inside the output region while an AI action runs.
- On completion, replace loading UI with the persisted result in the same view.
- On warning, preserve the saved output and state exactly what remains unresolved.
- On error, preserve usable progress and offer the safe retry path.

## Draft introduction display

Show the complete introduction in draft preview and full editing. The 5–6 line goal is a writing guideline, enforced through a shared single-paragraph contract (default 60–85 words, set in the G3 Playbook), not CSS clipping. Responsive line wrapping must not hide saved content.

## Draft copy and export

Preview, plain copy, rich copy and TXT downloads normalize em dashes to hyphens on output only; saved source remains unchanged. Copy/export includes pending editor changes. Rich copy includes HTML and Markdown clipboard variants, including table cells and inline formatting. Plain-text fallback retains Markdown syntax when rich clipboard support is unavailable.

## Universal QC review

Show Universal QC as compact icon, name and status rows. Checklist titles use a heavier weight than expanded details. Limit the expanded detail box to 132ch and the available container width, with spacing and a neutral left border separating it from the title. Wrap the full reason and recommended action, including unbroken strings, without clipping or line limits. Keep text white and reserve status colors for icons. Warning/failure rows with a reason or recommended action offer an inline disclosure, collapsed by default; rows without details and passing rows have no disclosure. Mouse, touch and keyboard users can open each disclosure independently to read the full details. Preserve saved findings across reloads and keep their details available by reopening the disclosure; open/closed state is local presentation only and resets on reload. Viewing details must not call AI, save the article, change QC/completion gates or alter copy/TXT output. Refresh deterministic checks locally and retain saved semantic findings. Permit completion only with a current complete review and no blocking checks; advisory semantic warnings stay visible without forcing another paid repair. Incomplete-review and stale-review warnings remain blocking; an evidence-support warning is advisory (only an evidence fail blocks). Re-check can retrieve relevant KB excerpts for each section; missing-source findings must explain the required source/manual correction instead of recommending repeated AI calls.

The SEO brief displays the required internal-link range alongside available approved candidates. Both single and batch prompts/QC require 5–7 links for a 1300–1700-word article (the length planned in the G2 outline); the target is not silently lowered when the inventory is insufficient. Approve additional relevant pages or adjust the outline when there are too few body sections to distribute the required links.
# Document library uploads

Storage (CRM) owns the library: "Add document" opens a side panel that picks the library (KB or Skills & Rules) and the import method (file, paste, URL/API, Google Sheets, manual table, Supabase, Airtable); the document panel shows governance, the text AI reads, download and delete (delete also removes the file from every gate's Shipper access). Admins can also tick one or more documents in the Storage table (Content Plans are not selectable; Storage lists only real documents and Content Plans, with no fixed "missing" reminders or Approved Articles row) and delete them from the bulk bar after a confirm that lists the names; deletion is permanent, including the uploaded originals. Legacy Action Plans is a Storage sub-page (`#/storage/legacy`). Website Inventory is its own sidebar object (`#/objects/website`, admin only; the old `#/storage/website` address opens it) with the Storage table pattern: rows grouped by status (active, redirected, unchecked, queued, checking, broken), columns Page, Status, Type, Topic, Internal link, Summary (llms.txt or AI), Last checked, a filter over URL/title/topic/service, ticks and a bulk "Remove N pages" bar. A row opens a "Page" side panel (URL, redirect/canonical, status, page type, Internal link switch, topic, topics, services, intent, last check and error, what AI knows: summary source, summary, anchors; Recheck and Delete). "Add pages" opens a side panel with "Import from sitemap / llms.txt" (site address, "New pages only", result row with counts, sitemap errors and a collapsed list of pages missing from the sitemap), pasted URLs (compact field rows: Site, New pages only, AI summary; a 3-line paste box), and "Recheck all" / "Summarise missing". The table list is not part of the app config: for admins it loads in the background right after sign-in and again when the Website Inventory page opens (one request at a time): the browser cache (IndexedDB `writer-studio-cache`, by backend URL and revision) shows first, then the server is asked with the cached revision and sends the list only if it changed; returning to the tab repeats that check. Long tables draw the first 150 rows, with a "Show N more" row below (filter, sort and select-all still cover every row). The page panel fetches the full record (summary, anchors) when it opens. The running batch is followed app-wide (`useInventoryScan`, job id kept in localStorage): a progress strip with Stop shows above the table and in the panel, finished pages merge into the table every 1.5 s, and the list reloads when the batch ends, whether or not the panel is open; the workflow rule editor lives under Settings › Workflow AI. Show sequential multi-file progress, per-file failures and successful records. Support DOCX/Markdown as well as existing formats. Uploads persist immediately; closing Settings refreshes server state. Unchanged library data must not be rewritten when saving unrelated settings. See docs/document-reupload.md.

## Hướng dẫn thao tác
[Hướng dẫn sử dụng Writer Studio](user-guide.md) mô tả Content Plan → Core Idea → Outline → Draft/QC, batch, copy/export và quản lý nguồn. Dùng source hiện tại để xác nhận khi triển khai thay đổi.

## MD-driven outline selection (2026-11-03)

Batch chooses its outline structure before running, or "Choose by keyword (AI picks at G1)": G1 then picks one of the structures allowed at G2 for each topic, and the server freezes it before G2. A Content Plan row tagged with a page type ("[T3]", the first word of a structure name, or a structure id) uses that structure in either mode; the tag is removed from the title. Single chooses at Draft Outline. The article Type tag shows the pipeline (SEO or Editorial) and the page type (structure name, or "Picked at G1" until G1 has chosen); the old A/B/C labels and Storage's "Applies to types" field are gone. Kanban cards follow the demo's one-line rows: the page-type tag drops its parenthesis ("T3 Comparison"), long tags and the plan chip end with an ellipsis with the full text in a tooltip, and a failure reason shows at most two lines (full text in the tooltip and the article). Both selectors read only authorized Skills & Rules Markdown declarations, show source file and revision, and explain empty/invalid catalogs. Workflow AI does not display the outline catalog. Manage the source MD in Storage (Add document → Skills & Rules); selection and catalog errors appear only in the batch/single structure selectors. Store a frozen definition per article through outline and draft. Re-selection preserves previous output, marks it stale and requires outline regeneration; active batch selections are locked. See `../backend/outline-structures.md` for schema and lifecycle.

## Required outline picker (2026-11-03)

Use a shared, visibly required structure picker for single and batch workflows: explanatory heading, Required/Selected state, a full-width trigger and inline scrollable list of MD-driven names/descriptions. Support arrow/Home/End navigation, Enter/Space selection, Escape with focus restoration, Tab exit and pointer dismissal. Keep source name visible in a compact disclosure; technical IDs/hashes are secondary. Disable new outline generation until a structure is selected and show the reason beside the action. Retain legacy saved-outline continuation. Use neutral Light/Dark tokens and responsive 44px minimum interaction targets.

## QC process clarity (2026-11-03)

Distinguish content findings from incomplete/outdated review process. Explain whether the report is missing, uses old QC rules, or no longer matches reviewed inputs; show pending-review wording and a visible explicit Re-check action. Preserve draft content and completion blocking for stale/incomplete reviews. Semantic evaluation uses the article’s frozen MD structure, not a generic comparison template; the introduction contract stays independent of body structure and responsive pixel line count.

## Campaign navigation (REQ-460AEC3E)

Campaigns correspond to Content Plan ids, without merging series versions. Initially collapsed groups reveal saved articles on click, Enter or Space; search exposes matching campaign/article results. Expansion is local UI state only. Metadata loads independently; errors retain article access through fallback groups. Ignore stale history responses after import/delete and stale App loads after metadata updates or scope changes. Publish imported plans before classification so classification errors do not hide durable imports. Selecting an article retains existing batch navigation and persistence behavior. Disclosure never writes or deletes data.

## View generated versions (REQ-44E4C670)

Open Outline/Draft history and choose a saved revision; choose Current version to close the historical preview. History selection is presentation-only and persists per article/step in sessionStorage. It never writes an article, calls AI, restores workflow inputs or changes QC/checkpoints. The current editor, copy and export retain current content, including pending edits. History errors preserve current output and offer reload. Pending draft autosave cleanup uses the owning article callback when navigating away. Legacy records show saved revision history without implying a complete generation timeline.

## Writer reading view and role-based detail (2026-11-13)

Draft preview renders the saved Markdown (headings, paragraphs, lists, tables, links) with the shared escaped `markdownToHtml` used by rich copy; the editor keeps raw Markdown. Preview links open in a new tab so an unsaved workspace is never navigated away. Universal QC groups checks by Quality Scorecard axis (SEO, Brand, Evidence, Differentiation, AI readiness); all-pass groups collapse, groups with findings open with passing checks folded into one line, and "Pass" is screen-reader only. A finding with a quoted passage or section offers "Show in draft", which scrolls to and briefly highlights the matching block (reduced motion respected). A read-only "Checklist applied to this article" disclosure under the SEO brief lists the Standards documents granted to Step 4. Under G1 the manual tab also shows a research box: overlap warning (links to the matching page or article), competitor analysis (pages analysed, common sections, gaps, per-page type and word count, unreadable pages with their reason) and the Spec's information-gain lists (with page-type reason, entity map, brand assets and citation sources). Under the draft an "SEO Metadata" section shows title (with length / 60), meta description (/ 160), slug and schema, each with Copy, and a "Download Writer Brief" button (.md). The Review tab and review panel show each Quality Scorecard axis (SEO, Brand, Evidence, Differentiation, AI readiness) as a percentage with passed/total. Under G1 and G2 the manual tab shows the saved AI self-review (status, fix rounds, FAIL/WARN items, "Stale" when the output changed); it never blocks the Gate. Settings › Workflow rules is one box per Gate (primary Playbook, ticked Standards and Brand context, guessed-group warning, basic settings, collapsed Advanced, prompt preview with the cache point) plus an "Every Gate" box. Accounts with role `user` (writers) do not see AI logs, token usage or the idle generation log; admins see everything. Viewing never calls AI or changes saved data. Field rows keep labels on one line (no wrap); a long value in the record sidebar ends in an ellipsis with the full text in a tooltip. SEO Metadata rows use a 150px label column, the value wraps in its own column, and the length counter and copy button stay pinned right on the first line.

## CRM pipeline workspace (2026-11-17)

Default flow: Add Plan (side panel; Content Plan source: pasted topics, file DOCX/PDF/XLSX/CSV/MD/TXT, Google Doc or Google Sheet — imported through `/api/content-plans/import`, then classified and split into batches; imported plans also appear in Storage › Source data and open the plan record) → batch record. The plan record's Articles tab lists every plan topic in plan order (its article when one exists, otherwise a "Not started" row with its type); "Run unprocessed topics" starts the remaining ones in batches by type with a chosen outline structure (needs-review runs as Editorial) → article record. Articles list shows gate, AI Approval (Universal QC score vs. the Settings threshold, evidence failures hard-block) and human review. Article record tabs: Final Article (rendered with a clear H1–H4 size scale above the 14px body so a select-and-copy into Google Docs keeps the hierarchy; Copy to Docs; Edit opens a Google-Docs-style editor on the rendered article (full-width toolbar pinned right under the tab bar: paragraph / H1–H4, bold, italic, link, unlink, bullet and numbered list, clear formatting, undo, redo; Ctrl+S saves; rich paste keeps bold / italic / links) and Save turns it back into Markdown (`src/lib/htmlToMarkdown.ts`; image placeholders show as locked chips and are written back unchanged). Operators and admins edit; allowed on completed articles, refused while a batch still writes the article; records `manualDraftEdit`. Selecting any passage shows a Comment button: every role can comment, reply (threads show each account's name, role and time; a reply makes the thread unread for the others), mark read, resolve or reopen; the author or an admin deletes. Comments update optimistically, are polled every 15 s while the page is visible, sit in a side column (below the text under 1100px), are highlighted in the text, and a comment whose passage was edited away says so), AI Review (score and criteria, failures first), Generation History (timeline, AI calls and cost), Manual mode (the existing Core Idea, Outline and Draft steps). Review Workspace filters by review status and the random sample; Request Revision requires a comment. Completion stays a human action. See `docs/AI-PIPELINE-UPGRADE.md` §10.

## CRM only (2026-11-18)

The classic sidebar/launcher/step UI is removed. Manual mode follows the demo: ideas as radio rows with scores, outline rows (H2/H3, expandable notes), draft textarea with explicit save. Regenerate G1/G2/Draft and Re-check AI call `POST /api/articles/:id/rerun`, which clears that gate's output and lets the batch runner resume. Retry on an AI Review failure re-runs the review gate.

## Manual mode outline and process checklist (2026-11-30)

Outline rows indent by level (H2, H3, H4) and show the words the AI planned for the section (`~N words`). When G2 refuses an outline, a collapsed "Outline the AI wrote but was refused" box lists what the AI returned. The process checklist of each step shows the step that is actually running (saved when it starts) and adds the optional sub-steps (competitor analysis, Core Idea review, outline review) only after they have run. Workflow AI › G2 shows a note that section count and article length come from the AI and the Playbook; there is no target-words field.
