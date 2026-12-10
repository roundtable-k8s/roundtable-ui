// Behaviour rules checked on every story by the stories.smoke*.test.tsx files (src/test/storySmoke.tsx).
// Each rule is one exported function: it receives the rendered DOM and the
// console output captured during render, and returns a list of violations
// (empty when the rule passes). To add a rule, write the function and add it
// to `storyRules` below; every story then runs it.
import axe from 'axe-core'
import { computeAccessibleName } from 'dom-accessibility-api'

export interface RuleContext {
  /** Root to check; document.body so portals (Modal, Drawer) are included. */
  root: HTMLElement
  /** console.error / console.warn calls made while the story rendered. */
  consoleMessages: string[]
  /** Reads (and clears) the requests no stub answered; see storyFetch.tsx. Called after the other rules ran, so requests started on mount are in. */
  unstubbedRequests?: () => string[]
  /** Which pass this is: the first render, the loaded state (stubbed requests settled) or after `play`. Content rules (visible-content, expect) run on the loaded state only; undefined runs them too. */
  phase?: StoryPhase
  /** Text the story must show, from `parameters.expect`: strings (substring) or patterns. */
  expect?: (string | RegExp)[]
  /** axe-core rule ids this story disables, from `parameters.rules.skip` entries `axe:<id>`. */
  axeSkip?: string[]
}

export type StoryPhase = 'render' | 'loaded' | 'play'

const contentPhase = (phase?: StoryPhase) => phase === undefined || phase === 'loaded'

export type Rule = (ctx: RuleContext) => string[] | Promise<string[]>

const INTERACTIVE_ROLES = [
  'button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox',
  'menuitemradio', 'option', 'combobox', 'textbox', 'searchbox', 'slider', 'spinbutton', 'treeitem',
]

const INTERACTIVE_SELECTOR = [
  'button',
  'a[href]',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  ...INTERACTIVE_ROLES.map((r) => `[role="${r}"]`),
].join(',')

function describeEl(el: Element): string {
  const html = el.outerHTML
  return html.length > 160 ? `${html.slice(0, 160)}…` : html
}

function isHidden(el: Element): boolean {
  return el.closest('[hidden],[aria-hidden="true"]') !== null
}

/** no-console: React logs nothing (unknown props, missing keys, updates outside act). */
export const noConsole: Rule = ({ consoleMessages }) =>
  consoleMessages.map((m) => m.slice(0, 300))

/** no-network: the story made no request that its stubs (stubFetch) do not answer. */
export const noNetwork: Rule = async ({ unstubbedRequests }) => {
  // Let requests started in mount effects settle.
  await new Promise((r) => setTimeout(r, 0))
  return (unstubbedRequests?.() ?? []).map((p) => `unstubbed request to ${p}; stub it with stubFetch`)
}

// Rules that need a real layout engine; jsdom does not lay out or paint.
const AXE_DISABLED: Record<string, { enabled: false }> = {
  // Needs computed colours of painted pixels behind the text.
  'color-contrast': { enabled: false },
  'color-contrast-enhanced': { enabled: false },
  // Needs element sizes and positions.
  'target-size': { enabled: false },
  'scrollable-region-focusable': { enabled: false },
  // A story renders a fragment, not a page: no <html lang>, <title>, landmarks or h1.
  'document-title': { enabled: false },
  'html-has-lang': { enabled: false },
  'landmark-one-main': { enabled: false },
  'page-has-heading-one': { enabled: false },
  region: { enabled: false },
}

/** axe: no axe-core violations, layout-dependent rules disabled (see AXE_DISABLED). */
export const axeRule: Rule = async ({ root, axeSkip = [] }) => {
  const rules = { ...AXE_DISABLED, ...Object.fromEntries(axeSkip.map((id) => [id, { enabled: false }])) }
  const result = await axe.run(root, { rules, resultTypes: ['violations'] })
  return result.violations.map(
    (v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')})`,
  )
}

/** accessible-name: every interactive element resolves a non-empty accessible name. */
export const accessibleName: Rule = ({ root }) =>
  Array.from(root.querySelectorAll(INTERACTIVE_SELECTOR))
    .filter((el) => !isHidden(el))
    .filter((el) => computeAccessibleName(el).trim() === '')
    .map((el) => `no accessible name: ${describeEl(el)}`)

/** no-nested-interactive: no interactive element inside a button or link. */
export const noNestedInteractive: Rule = ({ root }) =>
  Array.from(root.querySelectorAll(INTERACTIVE_SELECTOR))
    .filter((el) => el.parentElement?.closest('button,a[href],[role="button"],[role="link"]'))
    .map((el) => `interactive element nested in a button or link: ${describeEl(el)}`)

const PLACEHOLDERS = ['undefined', 'null', 'NaN', '[object Object]', 'Invalid Date']
const PLACEHOLDER_RE = new RegExp(
  `(^|[^\\w])(${PLACEHOLDERS.map((p) => p.replace(/[[\]]/g, '\\$&')).join('|')})(?![\\w])`,
)

/** no-placeholder-text: no `undefined`, `null`, `NaN`, `[object Object]`, `Invalid Date` in text. */
export const noPlaceholderText: Rule = ({ root }) => {
  const out: string[] = []
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const parent = n.parentElement
    if (parent && parent.closest('script,style,code,pre')) continue
    const text = n.textContent ?? ''
    const m = PLACEHOLDER_RE.exec(text)
    if (m) out.push(`placeholder text "${m[2]}" in: ${text.trim().slice(0, 120)}`)
  }
  return out
}

/** img-alt: every img has an alt attribute (alt="" for decorative images). */
export const imgAlt: Rule = ({ root }) =>
  Array.from(root.querySelectorAll('img:not([alt])')).map((el) => `img without alt: ${describeEl(el)}`)

function isVisibleNode(n: Node): boolean {
  const el = n.nodeType === Node.ELEMENT_NODE ? (n as Element) : n.parentElement
  return !!el && el.closest('script,style,template,noscript,[hidden]') === null
}

/** Text a user sees: text nodes outside script/style/[hidden], concatenated like textContent, whitespace collapsed. */
export function visibleText(root: HTMLElement): string {
  const parts: string[] = []
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (isVisibleNode(n)) parts.push(n.textContent ?? '')
  return parts.join('').replace(/\s+/g, ' ').trim()
}

const IMAGE_SELECTOR = 'img,svg,canvas,video,picture,input:not([type="hidden"]),select,textarea,[role="img"]'

/** visible-content: the loaded story shows some text or an image (a story that renders `null` fails). */
export const visibleContent: Rule = ({ root, phase }) => {
  if (!contentPhase(phase)) return []
  if (visibleText(root) !== '') return []
  if (Array.from(root.querySelectorAll(IMAGE_SELECTOR)).some(isVisibleNode)) return []
  return ['the story renders no visible text and no image; render content or opt out with a reason']
}

/** expect: every entry of `parameters.expect` (a string or a pattern) is in the loaded story's visible text. */
export const expectText: Rule = ({ root, phase, expect }) => {
  if (!contentPhase(phase) || !expect?.length) return []
  const text = visibleText(root)
  return expect
    .filter((e) => (typeof e === 'string' ? !text.includes(e) : !e.test(text)))
    .map((e) => `expected text ${typeof e === 'string' ? JSON.stringify(e) : String(e)} not shown; visible text: ${JSON.stringify(text.slice(0, 200))}`)
}

/** Validates `parameters.expect`: a list of strings or RegExps. Returns an error message or the list. */
export function parseExpect(param: unknown): { expect: (string | RegExp)[]; error?: string } {
  if (param === undefined) return { expect: [] }
  if (!Array.isArray(param) || !param.every((e) => (typeof e === 'string' && e.trim() !== '') || e instanceof RegExp))
    return { expect: [], error: 'parameters.expect must be a list of non-empty strings or RegExps' }
  return { expect: param }
}

export const storyRules = {
  'no-console': noConsole,
  'no-network': noNetwork,
  axe: axeRule,
  'accessible-name': accessibleName,
  'no-nested-interactive': noNestedInteractive,
  'no-placeholder-text': noPlaceholderText,
  'img-alt': imgAlt,
  'visible-content': visibleContent,
  expect: expectText,
} satisfies Record<string, Rule>

export type RuleName = keyof typeof storyRules

export const ruleNames = Object.keys(storyRules) as RuleName[]

const layoutRuleNames: string[] = ['renders', 'console-error', 'no-overlap', 'no-horizontal-overflow', 'no-clipped-text', 'contrast']

/**
 * Story parameter: `parameters: { rules: { skip: ['axe'], reason: '...' } }`. An entry
 * `axe:<axe-rule-id>` disables that one axe-core rule instead of the whole `axe` rule.
 */
export interface RulesParameter {
  skip?: (RuleName | string)[]
  reason?: string
}

/** Validates a story's opt-out; returns an error message or the rules to skip. */
export function parseOptOut(param: unknown): { skip: RuleName[]; axeSkip: string[]; reason?: string; error?: string } {
  if (param === undefined) return { skip: [], axeSkip: [] }
  const p = param as RulesParameter
  const skip = p.skip ?? []
  const axeIds = new Set(axe.getRules().map((r) => r.ruleId))
  const isAxe = (s: string) => s.startsWith('axe:') && axeIds.has(s.slice(4))
  // Names of the browser layout rules (scripts/story-layout) are read by that check, not here.
  const unknown = skip.filter((s) => !(s in storyRules) && !layoutRuleNames.includes(s) && !isAxe(s))
  if (unknown.length) return { skip: [], axeSkip: [], error: `unknown rule(s) in parameters.rules.skip: ${unknown.join(', ')}` }
  if (skip.length && !(typeof p.reason === 'string' && p.reason.trim()))
    return { skip: [], axeSkip: [], error: 'parameters.rules.skip needs a non-empty parameters.rules.reason' }
  return {
    skip: skip.filter((s): s is RuleName => s in storyRules),
    axeSkip: skip.filter(isAxe).map((s) => s.slice(4)),
    reason: p.reason,
  }
}

/**
 * Runs every rule not skipped and returns failures as `"<story>" breaks <rule>: <violation>`.
 */
export async function checkStory(
  story: string,
  ctx: RuleContext,
  skip: RuleName[] = [],
): Promise<string[]> {
  // The test config loads the Tailwind stylesheet (css: true), which makes each
  // jsdom getComputedStyle call slow, and axe calls it for every node: with it
  // the story suite takes minutes. jsdom does not lay out, so the styles add
  // little beyond `display: none`; detach them while the rules run.
  const doc = ctx.root.ownerDocument
  const sheets = Array.from(doc.querySelectorAll('style, link[rel="stylesheet"]'))
  const marks = sheets.map((s) => {
    const mark = doc.createComment('story-rules: stylesheet detached')
    s.replaceWith(mark)
    return mark
  })
  const failures: string[] = []
  try {
    for (const name of ruleNames) {
      if (skip.includes(name)) continue
      const violations = await storyRules[name](ctx)
      for (const v of violations) failures.push(`"${story}" breaks ${name}: ${v}`)
    }
  } finally {
    marks.forEach((m, i) => (m.isConnected ? m.replaceWith(sheets[i]) : doc.head.appendChild(sheets[i])))
  }
  return failures
}
