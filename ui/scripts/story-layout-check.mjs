#!/usr/bin/env node
// Opens every Storybook story in headless Chromium at two widths and fails on
// layout faults jsdom cannot see. Rules live in RULES below (one named
// function each); pure helpers are in story-layout/rules.mjs.
//
//   npm run build-storybook && npm run check:layout
//
// Known failures are listed in story-layout/baseline.json; only a failure that
// is not listed fails the run. A listed failure that no longer happens is
// reported, and --update-baseline removes it (the list can only shrink;
// --update-baseline --add-new also records new failures, for the first record).
//
// Options: --baseline <file> --update-baseline --add-new
//          --dir <storybook-static> --out <screenshot dir> --filter <id substring>
//          --inject-overlap  self-test: draw an absolutely positioned badge over
//                            the first text in each story; the run must fail.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { chromium } from 'playwright'
import { compareBaseline, formatBaseline, keyOf, parseBaseline, toEntries, updateBaseline } from './story-layout/baseline.mjs'
import { findOverlaps, isClippedText, label, overflowsHorizontally, parseSkips, seriousContrast } from './story-layout/rules.mjs'

const require = createRequire(import.meta.url)
const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')

const args = process.argv.slice(2)
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : def
}
const STATIC_DIR = path.resolve(opt('dir', 'storybook-static'))
const OUT_DIR = path.resolve(opt('out', 'layout-check-output'))
const FILTER = opt('filter', '')
const BASELINE_FILE = path.resolve(opt('baseline', path.join(path.dirname(new URL(import.meta.url).pathname), 'story-layout', 'baseline.json')))
const UPDATE_BASELINE = args.includes('--update-baseline')
const ADD_NEW = args.includes('--add-new')
const INJECT_OVERLAP = args.includes('--inject-overlap')
const WIDTHS = [1280, 360]
const HEIGHT = 800
const CONCURRENCY = Number(process.env.LAYOUT_CHECK_CONCURRENCY || 4)

// ---------- static server ----------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon' }
function serve(dir) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    let file = path.join(dir, decodeURIComponent(url.pathname))
    if (file !== dir && !file.startsWith(dir + path.sep)) return res.writeHead(403).end()
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html')
    if (!fs.existsSync(file)) return res.writeHead(404).end()
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' })
    fs.createReadStream(file).pipe(res)
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

// ---------- in-page collectors (run in the browser) ----------
function collectTextBoxes() {
  const isOverlay = (el) => {
    if (el.getAttribute('aria-modal') === 'true' || el.getAttribute('role') === 'dialog') return true
    const cs = getComputedStyle(el)
    if (cs.position !== 'fixed') return false
    const r = el.getBoundingClientRect()
    return r.width * r.height >= window.innerWidth * window.innerHeight * 0.5
  }
  const ids = new Map()
  const idOf = (el) => {
    if (!ids.has(el)) ids.set(el, ids.size)
    return ids.get(el)
  }
  const visible = (el) => {
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e)
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false
    }
    return true
  }
  const root = document.getElementById('storybook-root') || document.body
  const items = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const seen = new Set()
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement
    if (!el || seen.has(el) || !n.textContent.trim()) continue
    if (el.closest('svg, script, style, [aria-hidden="true"], .react-flow')) continue
    seen.add(el)
    if (!visible(el)) continue
    // One box per line of this element's own text (a wrapped paragraph must not
    // become one big box that covers its neighbours). Same id: never compared to itself.
    const lines = []
    for (const c of el.childNodes) {
      if (c.nodeType !== 3 || !c.textContent.trim()) continue
      const range = document.createRange()
      range.selectNodeContents(c)
      for (const r of range.getClientRects()) {
        if (r.width <= 1 || r.height <= 1) continue
        lines.push({ x1: r.left, y1: r.top, x2: r.right, y2: r.bottom })
      }
    }
    if (!lines.length) continue
    // Clip to ancestors that hide overflow, so hidden (ellipsised or scrolled-away) text is not counted.
    const clips = []
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e)
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') clips.push(e.getBoundingClientRect())
    }
    const ancestors = []
    let layer = -1
    for (let e = el.parentElement; e; e = e.parentElement) {
      ancestors.push(idOf(e))
      if (layer === -1 && isOverlay(e)) layer = idOf(e)
    }
    const cls = (typeof el.className === 'string' ? el.className : '').split(/\s+/).filter(Boolean).slice(0, 4).join('.')
    const desc = `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''} <${el.parentElement.tagName.toLowerCase()}>`
    for (const l of lines) {
      for (const r of clips) {
        l.x1 = Math.max(l.x1, r.left); l.y1 = Math.max(l.y1, r.top); l.x2 = Math.min(l.x2, r.right); l.y2 = Math.min(l.y2, r.bottom)
      }
      if (!(l.x2 - l.x1 > 1 && l.y2 - l.y1 > 1)) continue
      items.push({ id: idOf(el), desc, text: el.textContent, rect: { x: l.x1, y: l.y1, width: l.x2 - l.x1, height: l.y2 - l.y1 }, ancestors, layer })
    }
  }
  return items
}

function collectClipCandidates() {
  const root = document.getElementById('storybook-root') || document.body
  const out = []
  for (const el of root.querySelectorAll('*')) {
    if (el.closest('svg, [aria-hidden="true"], .react-flow')) continue
    if (!el.textContent.trim() || el.clientWidth === 0) continue
    // Only elements with their own text: a clipped container is reported via its text.
    if (![...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) continue
    const cs = getComputedStyle(el)
    out.push({
      text: el.textContent,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      overflowX: cs.overflowX,
      textOverflow: cs.textOverflow,
      title: el.getAttribute('title') || el.closest('[title]')?.getAttribute('title') || '',
    })
  }
  return out
}

// Self-test: the knight card fault, a badge drawn on top of a line of text.
function injectOverlap() {
  const root = document.getElementById('storybook-root') || document.body
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement
    if (!n.textContent.trim() || !el || el.closest('svg')) continue
    const r = el.getBoundingClientRect()
    if (r.width < 10) continue
    const badge = document.createElement('span')
    badge.textContent = 'INJECTED BADGE'
    Object.assign(badge.style, { position: 'absolute', left: `${r.left + window.scrollX}px`, top: `${r.top + window.scrollY}px`, background: '#000', color: '#fff', zIndex: 9999 })
    root.appendChild(badge)
    return
  }
}

// ---------- rules ----------
// Each rule: async ({ page, story, width, events }) => string[] (one message per fault).
const RULES = {
  async renders({ page, events }) {
    const out = []
    if (await page.evaluate(() => document.body.classList.contains('sb-show-errordisplay'))) {
      const msg = await page.evaluate(() => document.querySelector('#error-message')?.textContent || 'Storybook error page')
      out.push(`error page: ${label(msg, 160)}`)
    }
    for (const e of events.pageErrors) out.push(`page threw: ${label(e, 160)}`)
    return out
  },
  // Console noise is its own rule: a story that logs an error did not necessarily fail to render
  // (e.g. a fetch to /api/... that the static build cannot answer).
  async 'console-error'({ events }) {
    return events.consoleErrors.map((e) => label(e, 160))
  },
  async 'no-overlap'({ page }) {
    const items = await page.evaluate(collectTextBoxes)
    const box = (i) => `${i.desc} [${Math.round(i.rect.x)},${Math.round(i.rect.y)} ${Math.round(i.rect.width)}x${Math.round(i.rect.height)}]`
    return findOverlaps(items).map(([a, b]) => `"${label(a.text)}" overlaps "${label(b.text)}"` + (process.env.LAYOUT_CHECK_DEBUG ? ` :: ${box(a)} vs ${box(b)}` : ''))
  },
  async 'no-horizontal-overflow'({ page, width }) {
    const docWidth = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth))
    return overflowsHorizontally(docWidth, width) ? [`document is ${docWidth}px wide in a ${width}px viewport`] : []
  },
  async 'no-clipped-text'({ page }) {
    const els = await page.evaluate(collectClipCandidates)
    return els.filter(isClippedText).map((e) => `"${label(e.text)}" is clipped (${e.scrollWidth}px in ${e.clientWidth}px)`)
  },
  async contrast({ page }) {
    await page.addScriptTag({ content: AXE_SOURCE })
    const res = await page.evaluate(() =>
      window.axe.run(document.getElementById('storybook-root') || document, { runOnly: { type: 'rule', values: ['color-contrast'] }, resultTypes: ['violations'] }),
    )
    return seriousContrast(res.violations).flatMap((v) =>
      v.nodes.map((n) => `"${label(n.target.join(' '))}" ${label(n.any?.[0]?.message || v.help, 140)}`),
    )
  },
}

// ---------- runner ----------
async function checkStory(context, base, story, width) {
  const page = await context.newPage()
  await page.setViewportSize({ width, height: HEIGHT })
  const events = { pageErrors: [], consoleErrors: [] }
  page.on('pageerror', (e) => events.pageErrors.push(String(e.message || e)))
  page.on('console', (m) => {
    if (m.type() === 'error') events.consoleErrors.push(m.text())
  })
  const failures = []
  let skips = new Map()
  try {
    await page.goto(`${base}/iframe.html?id=${encodeURIComponent(story.id)}&viewMode=story`, { waitUntil: 'load' })
    await page.waitForFunction(
      () => document.body.classList.contains('sb-show-main') || document.body.classList.contains('sb-show-errordisplay'),
      null,
      { timeout: 15000 },
    )
    await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}' })
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(150)
    if (INJECT_OVERLAP) await page.evaluate(injectOverlap)
    const params = await page.evaluate(() => {
      const p = window.__STORYBOOK_PREVIEW__?.currentRender?.story?.parameters?.rules
      return p ? JSON.parse(JSON.stringify({ rules: p })) : undefined
    })
    const parsed = parseSkips(params)
    skips = parsed.skips
    for (const e of parsed.errors) failures.push({ rule: 'renders', msg: e })
    for (const [name, rule] of Object.entries(RULES)) {
      if (skips.has(name)) continue
      for (const msg of await rule({ page, story, width, events })) failures.push({ rule: name, msg })
    }
    if (failures.length) {
      fs.mkdirSync(OUT_DIR, { recursive: true })
      await page.screenshot({ path: path.join(OUT_DIR, `${story.id}--${width}.png`), fullPage: true })
    }
  } catch (e) {
    failures.push({ rule: 'renders', msg: `could not render: ${label(e.message, 160)}` })
  } finally {
    await page.close()
  }
  return { failures, skips }
}

// Workflow-command escaping: data escapes % and newlines; properties also escape : and ,
const escData = (t) => t.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
const escProp = (t) => escData(t).replace(/:/g, '%3A').replace(/,/g, '%2C')

// Failures go to the step summary in full and to annotations in chunks
// (GitHub caps an annotation message at 64KB and shows 10 per step).
function reportToGitHub(failures) {
  const counts = {}
  for (const f of failures) counts[f.rule] = (counts[f.rule] || 0) + 1
  const head = Object.entries(counts).map(([r, n]) => `${r}: ${n}`).join(', ')
  const lines = failures.map((f) => `${f.story} @${f.width} [${f.rule}] ${f.msg}`)
  if (process.env.GITHUB_STEP_SUMMARY) {
    const md = [`### Layout check: ${failures.length} failure(s) (${head})`, '', ...lines.map((l) => `- \`${l.replace(/`/g, "'")}\``), '']
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md.join('\n'))
  }
  // Annotations: one line per story and rule (GitHub shows only a handful of annotations).
  const groups = new Map()
  for (const f of failures) {
    const k = `${f.story} [${f.rule}]`
    const g = groups.get(k) || { n: 0, widths: new Set(), first: f.msg }
    g.n++
    g.widths.add(f.width)
    groups.set(k, g)
  }
  const compact = process.env.LAYOUT_CHECK_DEBUG ? lines : [...groups].map(([k, g]) => `${k} x${g.n} @${[...g.widths].join('/')} e.g. ${label(g.first, 90)}`)
  const chunks = []
  let cur = []
  let size = 0
  for (const l of compact) {
    if (size + l.length > 50000 && cur.length) {
      chunks.push(cur)
      cur = []
      size = 0
    }
    cur.push(l)
    size += l.length + 1
  }
  if (cur.length) chunks.push(cur)
  chunks.slice(0, 9).forEach((c, i) => {
    const title = `Layout check ${i + 1}/${chunks.length}: ${failures.length} failure(s) (${head})`
    console.log(`::error title=${escProp(title)}::${escData(c.join('\n'))}`)
  })
  if (chunks.length > 9) console.log(`::error title=${escProp('Layout check')}::${escData(`${chunks.length - 9} more chunk(s) not annotated; see the job summary`)}`)
}

// Temporary: prints the entries as annotations so a baseline can be read back from CI.
function emitBaseline(entries) {
  const lines = entries.map((e) => `${e.story}|${e.width}|${e.rule}`)
  for (let i = 0; i < lines.length; i += 400) console.log(`::notice title=baseline ${i / 400 + 1}::${escData(lines.slice(i, i + 400).join('\n'))}`)
}

async function main() {
  if (!fs.existsSync(path.join(STATIC_DIR, 'index.json'))) {
    console.error(`No Storybook build at ${STATIC_DIR}; run npm run build-storybook first.`)
    process.exit(2)
  }
  const index = JSON.parse(fs.readFileSync(path.join(STATIC_DIR, 'index.json'), 'utf8'))
  const stories = Object.values(index.entries).filter((e) => e.type === 'story' && e.id.includes(FILTER))
  const server = await serve(STATIC_DIR)
  const base = `http://127.0.0.1:${server.address().port}`
  const browser = await chromium.launch()
  const context = await browser.newContext({ deviceScaleFactor: 1 })
  const jobs = stories.flatMap((story) => WIDTHS.map((width) => ({ story, width })))
  let failures = []
  const optOuts = new Map()
  let next = 0
  const started = Date.now()
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < jobs.length) {
        const { story, width } = jobs[next++]
        const res = await checkStory(context, base, story, width)
        for (const [rule, reason] of res.skips) optOuts.set(`${story.id} ${rule}`, reason)
        for (const f of res.failures) failures.push({ ...f, story: story.id, width })
      }
    }),
  )
  await browser.close()
  server.close()

  if (optOuts.size) {
    console.log(`Opt-outs (${optOuts.size}):`)
    for (const [k, reason] of [...optOuts].sort()) console.log(`  skip ${k}: ${reason}`)
  }
  failures.sort((a, b) => a.story.localeCompare(b.story) || b.width - a.width)
  // Self-test runs and partial runs are not compared against the baseline file in full.
  const baseline = INJECT_OVERLAP || !fs.existsSync(BASELINE_FILE) ? [] : parseBaseline(fs.readFileSync(BASELINE_FILE, 'utf8'))
  const complete = !FILTER
  const { fresh, known, fixed, remaining } = compareBaseline(failures, baseline, { complete })
  for (const f of fresh) console.log(`FAIL ${f.story} @${f.width} [${f.rule}] ${f.msg}`)
  const secs = ((Date.now() - started) / 1000).toFixed(1)
  console.log(`${stories.length} stories x ${WIDTHS.length} widths checked in ${secs}s: ${failures.length} failure(s), ${fresh.length} not in the baseline`)
  console.log(`Baseline: ${remaining} of ${baseline.length} entries still fail (${known.length} failure(s) covered)`)
  if (fixed.length) {
    console.log(`${fixed.length} baseline entr${fixed.length === 1 ? 'y' : 'ies'} no longer fail; run \`npm run check:layout -- --update-baseline\` to remove them:`)
    for (const e of fixed) console.log(`  fixed ${keyOf(e)}`)
  }
  if (UPDATE_BASELINE) {
    if (!complete) {
      console.error('--update-baseline needs a full run (no --filter)')
      process.exit(2)
    }
    const next = updateBaseline(failures, baseline, { addNew: ADD_NEW, complete })
    fs.writeFileSync(BASELINE_FILE, formatBaseline(next))
    console.log(`Wrote ${path.relative(process.cwd(), BASELINE_FILE)}: ${next.length} entries (was ${baseline.length})`)
    if (!ADD_NEW && fresh.length) console.log(`${fresh.length} new failure(s) were not added; fix them`)
    process.exit(!ADD_NEW && fresh.length ? 1 : 0)
  }
  if (process.env.LAYOUT_CHECK_EMIT_BASELINE) emitBaseline(toEntries(failures))
  if (fresh.length && process.env.GITHUB_ACTIONS) reportToGitHub(fresh)
  if (fresh.length) {
    console.log(`Screenshots of failing stories: ${path.relative(process.cwd(), OUT_DIR)}/`)
    process.exit(1)
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(2)
})
