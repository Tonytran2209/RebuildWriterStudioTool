import assert from 'node:assert/strict'
import test from 'node:test'
import { verifiedMediaSuggestions, mediaSuggestionsPrompt, applyMediaPlacements, mediaRoom, mediaSlots, mediaSlotsPrompt, sanitizeWordPressItem, draftSections, draftWithoutMedia, insertMedia, mediaMarkdown, mergeMedia, parseMediaLine, parseWordPressMediaExport, rankMedia, removeMedia, videoFromUrl, type MediaItem } from '../src/lib/mediaLibrary.ts'
import { markdownToHtml } from '../src/lib/draftExport.ts'
import { labJobRecords, storedLabRuns } from './jobHistory.ts'
import { MEDIA_SUGGEST_JOB, MEDIA_PLACE_JOB, MEDIA_VIDEO_IMPORT_JOB, MEDIA_WP_IMPORT_JOB, batchStepLabels, labProfile } from './batchSteps.ts'
import { articleStepRuns } from './jobHistory.ts'

const wxr = `<?xml version="1.0"?><rss version="2.0" xmlns:wp="http://wordpress.org/export/1.2/" xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel>
<item><title><![CDATA[Patient education storyboard]]></title><guid>https://site.test/?attachment_id=12</guid>
  <content:encoded><![CDATA[<p>Frames from a <b>patient</b> explainer</p>]]></content:encoded><excerpt:encoded><![CDATA[Storyboard &amp; animatic]]></excerpt:encoded>
  <wp:post_id>12</wp:post_id><wp:post_type><![CDATA[attachment]]></wp:post_type><wp:attachment_url><![CDATA[https://site.test/wp-content/uploads/2026/01/storyboard.jpg]]></wp:attachment_url>
  <wp:postmeta><wp:meta_key><![CDATA[_wp_attached_file]]></wp:meta_key><wp:meta_value><![CDATA[2026/01/storyboard.jpg]]></wp:meta_value></wp:postmeta>
  <wp:postmeta><wp:meta_key><![CDATA[_wp_attachment_image_alt]]></wp:meta_key><wp:meta_value><![CDATA[Storyboard for a patient video]]></wp:meta_value></wp:postmeta></item>
<item><title>logo</title><wp:post_id>13</wp:post_id><wp:post_type>attachment</wp:post_type><wp:attachment_url>https://site.test/wp-content/uploads/logo.png</wp:attachment_url></item>
<item><title>brochure</title><wp:post_id>14</wp:post_id><wp:post_type>attachment</wp:post_type><wp:attachment_url>https://site.test/wp-content/uploads/brochure.pdf</wp:attachment_url></item>
<item><title>A post</title><wp:post_id>15</wp:post_id><wp:post_type>post</wp:post_type></item>
</channel></rss>`

test('WordPress export: image attachments with title, alt, caption and ID; files and posts skipped; uncurated images wait for review', () => {
  const items = parseWordPressMediaExport(wxr, '2026-12-23T00:00:00Z')
  assert.deepEqual(items.map(i => [i.url, i.title, i.alt, i.caption, i.wpId, i.approved]), [
    ['https://site.test/wp-content/uploads/2026/01/storyboard.jpg', 'Patient education storyboard', 'Storyboard for a patient video', 'Storyboard & animatic', 12, true],
    ['https://site.test/wp-content/uploads/logo.png', 'logo', undefined, undefined, 13, false],
  ])
  assert.equal(items[0].description, 'Frames from a patient explainer')
  assert.throws(() => parseWordPressMediaExport('<html></html>'), /WordPress/)
})

test('video links: YouTube and Wistia forms become one canonical URL; other hosts are refused', () => {
  const id = 'dQw4w9WgXcQ'
  for (const url of [`https://youtu.be/${id}`, `https://www.youtube.com/watch?v=${id}&t=3`, `https://m.youtube.com/shorts/${id}`, `https://www.youtube.com/embed/${id}`])
    assert.deepEqual(videoFromUrl(url), { provider: 'youtube', videoId: id, url: `https://www.youtube.com/watch?v=${id}` }, url)
  assert.equal(videoFromUrl('https://acme.wistia.com/medias/abc123xyz')?.url, 'https://acme.wistia.com/medias/abc123xyz')
  assert.equal(videoFromUrl('https://fast.wistia.net/embed/iframe/abc123xyz?videoFoam=true')?.url, 'https://fast.wistia.net/embed/iframe/abc123xyz')
  assert.equal(videoFromUrl('https://evil.test/watch?v=dQw4w9WgXcQ'), null)
  assert.equal(videoFromUrl('https://www.youtube.com/watch?v=short'), null)
})

const item = (over: Partial<MediaItem>): MediaItem => ({ id: over.url!, kind: 'image', provider: 'wordpress', url: '', title: '', topics: [], approved: true, addedAt: 't', updatedAt: 't', ...over })

test('merge keeps review and edits of known media; ranking uses shared words and approved media only', () => {
  const known = item({ url: 'https://x.test/a.jpg', title: 'A', alt: 'edited alt', approved: false })
  const merged = mergeMedia([known], [item({ url: 'https://x.test/a.jpg', title: 'A2', alt: 'wp alt', caption: 'cap', approved: true }), item({ url: 'https://x.test/b.jpg', title: 'B' })])
  assert.deepEqual([merged.added, merged.updated], [1, 1])
  assert.deepEqual(JSON.parse(JSON.stringify(merged.items.find(i => i.url === known.url))), { ...known, caption: 'cap' })
  const library = [
    item({ url: 'https://x.test/story.jpg', title: 'Storyboard frames', alt: 'patient storyboard' }),
    item({ url: 'https://x.test/hidden.jpg', title: 'Storyboard draft', approved: false }),
    item({ url: 'https://youtu.be/v', kind: 'video', provider: 'youtube', title: 'Patient storyboard animation' }),
    item({ url: 'https://x.test/team.jpg', title: 'Team photo' }),
  ]
  assert.deepEqual(rankMedia(library, 'How a patient storyboard works').map(i => i.url), ['https://youtu.be/v', 'https://x.test/story.jpg'])
  assert.deepEqual(rankMedia(library, 'patient storyboard', 3, new Set(['https://youtu.be/v'])).map(i => i.url), ['https://x.test/story.jpg'])
  // A word most items share (video) counts less than a rare one (onboarding), even when the common item matches more often.
  const studio = [
    ...Array.from({ length: 8 }, (_, i) => item({ url: `https://x.test/v${i}.jpg`, title: `Explainer video ${i}`, alt: 'explainer video' })),
    item({ url: 'https://x.test/onboard.jpg', title: 'Employee onboarding', alt: 'onboarding training' }),
  ]
  assert.equal(rankMedia(studio, 'Explainer video for employee onboarding', 1)[0].url, 'https://x.test/onboard.jpg')
})

test('media paragraphs: inserted after the section intro, rendered for WordPress, kept out of QC text, removable', () => {
  const draft = '# Title\n\nIntro line.\n\n## Storyboard\n\nFirst paragraph.\n\nSecond paragraph.\n\n## Next\n\nText.'
  const image = item({ url: 'https://x.test/s.jpg', title: 'S', alt: 'Storyboard [v2]', caption: 'Frames "final"' })
  const video = item({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', kind: 'video', provider: 'youtube', title: 'V' })
  assert.equal(mediaMarkdown(image), `![Storyboard v2](https://x.test/s.jpg "Frames 'final'")`)
  const sections = draftSections(draft)
  let next = insertMedia(draft, sections[1].line, image)
  next = insertMedia(next, draftSections(next)[0].line, video)
  assert.equal(next, `# Title\n\nIntro line.\n\n${video.url}\n\n## Storyboard\n\nFirst paragraph.\n\n${mediaMarkdown(image)}\n\nSecond paragraph.\n\n## Next\n\nText.`)
  assert.deepEqual(draftSections(next).map(s => s.media), [[video.url], [image.url], []])
  assert.deepEqual(parseMediaLine(mediaMarkdown(image)), { kind: 'image', alt: 'Storyboard v2', url: 'https://x.test/s.jpg', caption: "Frames 'final'" })
  assert.equal(parseMediaLine('See https://www.youtube.com/watch?v=dQw4w9WgXcQ'), null, 'a URL inside prose is not a media paragraph')
  assert.equal(draftWithoutMedia(next), draft)
  assert.equal(draftWithoutMedia('a\n\n\n\nb'), 'a\n\n\n\nb', 'a draft without media is returned unchanged')
  assert.equal(removeMedia(removeMedia(next, image.url), video.url), draft)
  const html = markdownToHtml(next)
  assert.match(html, /<figure class="wp-block-image" data-md="[^"]+"><img src="https:\/\/x\.test\/s\.jpg" alt="Storyboard v2" loading="lazy"><figcaption>Frames &#39;final&#39;<\/figcaption><\/figure>/)
  assert.match(html, /<p class="media-video" data-md="[^"]+">https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ<\/p>/)
})

test('media import runs are reported as their own jobs: success, failure with code, running, missing start', () => {
  const runs = storedLabRuns([
    { runId: 'm1', job: MEDIA_WP_IMPORT_JOB, workload: 'Media Library · export.xml', status: 'success', startedAt: '2026-12-23T00:00:00Z', endedAt: '2026-12-23T00:00:03Z', items: { total: 40, succeeded: 38 } },
    { runId: 'm2', job: MEDIA_VIDEO_IMPORT_JOB, workload: 'Media Library · video links', status: 'failed', startedAt: '2026-12-23T01:00:00Z', endedAt: '2026-12-23T01:00:02Z', error: 'NO_VIDEOS' },
    { runId: 'm3', job: MEDIA_VIDEO_IMPORT_JOB, workload: 'Media Library · video links', status: 'running', startedAt: '2026-12-23T02:00:00Z', endedAt: null },
    { runId: 'm4', job: MEDIA_WP_IMPORT_JOB, workload: 'Media Library · export.xml', status: 'success', startedAt: null, endedAt: '2026-12-23T03:00:00Z' },
  ])
  assert.deepEqual(runs.map(r => [r.runId, r.status, r.startedAt, r.endedAt, r.items ?? null, r.error ?? null, r.parentRunId ?? null]), [
    ['m1', 'success', '2026-12-23T00:00:00.000Z', '2026-12-23T00:00:03.000Z', { total: 40, succeeded: 38 }, null, null],
    ['m2', 'failed', '2026-12-23T01:00:00.000Z', '2026-12-23T01:00:02.000Z', null, 'NO_VIDEOS', null],
    ['m3', 'running', '2026-12-23T02:00:00.000Z', null, null, null, null],
    ['m4', 'success', null, '2026-12-23T03:00:00.000Z', null, null, null],
  ])
  assert.deepEqual(labJobRecords(runs).map(r => [r.job, r.status, r.valid]), [[MEDIA_WP_IMPORT_JOB, 'completed', true], [MEDIA_VIDEO_IMPORT_JOB, 'failed', false], [MEDIA_WP_IMPORT_JOB, 'completed', true]])
})

test('items parsed in the browser are checked again on the server', () => {
  const ok = sanitizeWordPressItem({ url: 'https://site.test/a.webp', title: ' <b>Hero</b> ', alt: '', caption: 'Cap', wpId: 9, approved: false, kind: 'video', id: 'forged' }, 'now')!
  assert.deepEqual([ok.id.startsWith('media-'), ok.kind, ok.provider, ok.title, ok.alt, ok.caption, ok.wpId, ok.approved], [true, 'image', 'wordpress', 'Hero', undefined, 'Cap', 9, true])
  assert.equal(sanitizeWordPressItem({ url: 'javascript:alert(1)//x.png' }), null)
  assert.equal(sanitizeWordPressItem({ url: 'https://site.test/file.pdf' }), null)
  assert.equal(sanitizeWordPressItem({ url: 'https://site.test/b.png', alt: 'x', approved: true, wpId: -1 })!.wpId, undefined)
})

test('automatic placement: candidates per H1/H2 only, images need alt, AI picks are verified before insertion', () => {
  const draft = '# Patient Animation Guide\n\nHow animation helps patients.\n\n## Storyboard Stage\n\nThe storyboard fixes each frame.\n\n### Detail\n\nMore.\n\n## Pricing\n\nCosts vary.\n\n## Team Photo Day\n\nAlready has one.\n\n![Team](https://x.test/team.jpg)'
  const library = [
    item({ id: 'hero', url: 'https://x.test/hero.jpg', title: 'Patient animation hero', alt: 'Animated patient explainer' }),
    item({ id: 'story', url: 'https://x.test/story.jpg', title: 'Storyboard frames', alt: 'Storyboard for a patient video' }),
    item({ id: 'noalt', url: 'https://x.test/noalt.jpg', title: 'Storyboard sketch' }),
    item({ id: 'vid', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', kind: 'video', provider: 'youtube', title: 'Storyboard to animation process' }),
    item({ id: 'team', url: 'https://x.test/team2.jpg', title: 'Team photo', alt: 'Team photo day' }),
  ]
  const slots = mediaSlots(draft, library, 'patient animation')
  assert.deepEqual(slots.map(slot => [slot.heading, slot.candidates.map(c => c.id)]), [
    ['Patient Animation Guide (top of article)', ['hero', 'vid', 'story']],
    ['Storyboard Stage', ['vid', 'story']],
  ], 'H3s, sections with media, sections without candidates and images without alt are left out')
  assert.match(slots[1].excerpt, /storyboard fixes each frame/)
  assert.match(mediaSlotsPrompt(slots, 3), /at most 3 in total[\s\S]*"id":"story"/)
  const result = applyMediaPlacements(draft, slots, [
    { section: slots[1].index, mediaId: 'vid' },
    { section: slots[1].index, mediaId: 'story' },      // second pick for the same section
    { section: slots[0].index, mediaId: 'team' },       // not a candidate of that section
    { section: 99, mediaId: 'hero' },                   // unknown section
    { section: slots[0].index, mediaId: 'vid' },        // already used
    { section: slots[0].index, mediaId: 'hero' },
  ], 4)
  assert.deepEqual(result.placed.map(p => p.mediaId), ['vid', 'hero'])
  assert.deepEqual(draftSections(result.draft).map(s => s.media.length), [1, 1, 0, 0, 1])
  assert.match(result.draft, /How animation helps patients\.\n\n!\[Animated patient explainer\]\(https:\/\/x\.test\/hero\.jpg\)\n\n## Storyboard Stage\n\nThe storyboard fixes each frame\.\n\nhttps:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ\n\n### Detail/)
  // The draft already holds one image (Team Photo Day), so a max of 2 leaves room for one more and a max of 1 for none.
  assert.equal(applyMediaPlacements(draft, slots, [{ section: slots[1].index, mediaId: 'vid' }, { section: slots[0].index, mediaId: 'hero' }], 2).placed.length, 1, 'the max counts media already in the article')
  assert.equal(applyMediaPlacements(draft, slots, [{ section: slots[1].index, mediaId: 'vid' }], 1).placed.length, 0)
  assert.deepEqual([mediaRoom(draft, 4), mediaRoom(draft, 1), mediaRoom(result.draft, 3)], [3, 0, 0])
  assert.equal(applyMediaPlacements(draft, slots, 'not an array', 4).draft, draft)
  assert.equal(draftWithoutMedia(result.draft), draftWithoutMedia(draft), 'QC sees the same text before and after placement')
})

test('the media step is the last article sub-job and reports sections offered / media placed; the manual pick is its own job', () => {
  assert.equal(labProfile.mainJob.steps.at(-1), 'Chọn media')
  const runs = articleStepRuns([{ key: 'media', label: batchStepLabels.media, startedAt: '2026-12-24T00:00:00Z', endedAt: '2026-12-24T00:00:40Z', status: 'completed', items: { total: 5, succeeded: 3 } }], { runId: 'a1', job: 'Writer article', workload: '1 SEO article · T' })
  assert.deepEqual(runs.map(r => [r.job, r.status, r.parentRunId, r.items ?? null]), [['Chọn media', 'success', 'a1', { total: 5, succeeded: 3 }]])
  const manual = storedLabRuns([{ runId: 'p1', job: MEDIA_PLACE_JOB, workload: 'Media Library · 1 article', status: 'failed', startedAt: '2026-12-24T01:00:00Z', endedAt: '2026-12-24T01:00:20Z', error: 'MEDIA_PICK_FAILED' }])
  assert.deepEqual(labJobRecords(manual).map(r => [r.job, r.status]), [[MEDIA_PLACE_JOB, 'failed']])
})

test('panel suggestions: H1–H3 with placed media kept, same prompt after placing media, only verified ids returned', () => {
  const draft = '# Patient Animation Guide\n\nIntro on patient animation.\n\n## Storyboard Stage\n\nThe storyboard fixes frames.\n\n### Storyboard Review\n\nPatients check the storyboard.'
  const library = [
    item({ id: 'hero', url: 'https://x.test/hero.jpg', title: 'Patient animation hero', alt: 'Animated patient explainer' }),
    item({ id: 'story', url: 'https://x.test/story.jpg', title: 'Storyboard frames', alt: 'Storyboard for a patient video' }),
    item({ id: 'vid', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', kind: 'video', provider: 'youtube', title: 'Storyboard to animation process' }),
  ]
  const options = { maxLevel: 3, includePlaced: true }
  const slots = mediaSlots(draft, library, 'patient animation', 8, options)
  assert.deepEqual(slots.map(s => s.heading), ['Patient Animation Guide (top of article)', 'Storyboard Stage', 'Storyboard Review'])
  const withMedia = insertMedia(draft, draftSections(draft)[1].line, library[1])
  assert.equal(mediaSuggestionsPrompt(mediaSlots(withMedia, library, 'patient animation', 8, options)), mediaSuggestionsPrompt(slots), 'placing media does not change the prompt, so the cached answer is reused')
  assert.deepEqual(verifiedMediaSuggestions(slots, [
    { section: slots[1].index, mediaIds: ['vid', 'vid', 'story', 'hero', 'ghost'] },
    { section: slots[1].index, mediaIds: ['story'] },   // second entry for the same section
    { section: 42, mediaIds: ['hero'] },                 // unknown section
    { section: slots[2].index, mediaIds: [] },
  ]), [{ section: slots[1].index, mediaIds: ['vid', 'story'] }, { section: slots[2].index, mediaIds: [] }])
  assert.deepEqual(verifiedMediaSuggestions(slots, null), [])
  const run = storedLabRuns([{ runId: 's1', job: MEDIA_SUGGEST_JOB, workload: 'Media Library · 1 article', status: 'success', startedAt: '2026-12-24T02:00:00Z', endedAt: '2026-12-24T02:00:50Z', items: { total: 3, succeeded: 2 } }])
  assert.deepEqual(labJobRecords(run).map(r => [r.job, r.status, r.valid]), [[MEDIA_SUGGEST_JOB, 'completed', true]])
})
