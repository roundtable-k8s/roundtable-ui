# Contributing to Round Table UI

Thanks for your interest in contributing! 🏰

This repository is the Round Table dashboard: a Go API server and a React
frontend. (The operator lives in [roundtable-k8s/roundtable](https://github.com/roundtable-k8s/roundtable).)

## Layout

| Path | What it is |
|------|------------|
| `api/` | Go API server: REST and WebSocket endpoints, serves the built frontend from `api/static` |
| `ui/` | React + TypeScript + Vite + Tailwind frontend (tests with Vitest, components in Storybook) |
| `Dockerfile` | Builds the UI, then the API image that embeds it |
| `flake.nix` | Optional Nix dev shell with Go, Node and the other tools |

## Prerequisites

- Go (version in `api/go.mod`)
- Node.js 26+ and npm
- Optional: a Kubernetes cluster for real fleet data, or `nix develop` for a ready-made shell

## Getting Started

1. **Fork** the repository and clone your fork
2. **Create a branch**: `git checkout -b feat/your-feature`
3. **Make changes** and write tests
4. **Run the checks** below, then submit a PR against `main`

## Running Locally

Run the API and the frontend dev server in two terminals:

```bash
# Terminal 1: API on :8080 (PORT overrides it)
cd api && go run .

# Terminal 2: frontend on http://localhost:5173
cd ui && npm install && npm run dev
```

The Vite dev server proxies `/api` to `http://localhost:8080`. Without cluster
access the API starts but fleet data is empty. `npm run storybook` starts
Storybook on port 6006 for component work.

## Checks

Run both before pushing:

```bash
# API
cd api && gofmt -l . && go vet ./... && go test ./...

# UI
cd ui && npm test && npm run build && npm run build-storybook
```

`gofmt -l .` must print nothing. `npm run build` also type-checks (`tsc -b`)
and writes the bundle to `api/static`.

The API smoke test serves that bundle through the real router, with fake
Kubernetes clients and no NATS. It is skipped unless the bundle is built, so
build the UI first to run it:

```bash
cd ui && npm ci && npm run build
cd api && go test -run Smoke ./...
```

### API contract golden files

`api/fixture_contract_test.go` runs the real handlers of the Go-built
endpoints (chains, fleet, roundtables, triggers, running, queues, health,
cards, missions) against the inputs in `api/testdata/contract` and
`api/testdata/chains`, and compares each response with its golden file in
`ui/src/test/fixtures/api/contract/`. `ui/src/test/contract.test.ts` then
checks the page fixtures (`ui/src/test/fixtures/pageApi.ts`) against those
golden files: every fixture key must exist in the golden file with the same
JSON type, and every key the golden file always has must be in the fixture.

When you change a response on purpose (a new field, a renamed JSON tag),
rewrite the golden files and make the fixtures follow:

```bash
cd api && go test -run TestFixtureContract -update .
cd ui && npx vitest run src/test/contract.test.ts
```

Commit the updated golden files with the change. To show an optional
(`omitempty`) field, add an input in `api/testdata/contract` that leaves it
out, so the golden files do not require it.

## Code Style

- Add a dependency to `ui/package.json` only when code imports it, and commit the updated `ui/package-lock.json` with it
- Go: standard conventions (`gofmt`, `go vet`); structured logging with `log/slog`; in the API use the `*Context` variants (`slog.WarnContext(r.Context(), ...)`, or the `ctx` in scope, `context.Background()` only when there is none) so log lines carry `trace_id` and `span_id`
- TypeScript: follow the existing patterns in `ui/src` (pages, components, hooks, `lib`)
- Write tests for new functionality: `*_test.go` next to the Go code, `*.test.ts(x)` next to the frontend code
- Lists the API cuts short (pages, caps) must say so in the UI rather than silently dropping items

## Shared components

Storybook (`npm run storybook`) is the catalogue of shared components; stories
are grouped under `Primitives/` (`ui/src/components/ui`) and `Components/` (the
rest).

- Look in Storybook before writing UI; reuse what is there.
- A pattern used on two or more pages becomes a shared component.
- Every component and page ships with a story (`*.stories.tsx` next to it) that shows its states, including loading, empty and error where it has them. `ui/src/test/storyCoverage.test.ts` (part of `npm test`) fails for a `.tsx` file under `ui/src/components` or `ui/src/pages` that has no sibling story. A file that a parent story really renders (shown on first load or by its `play`, not behind a click no story makes) (a primitive in `components/ui/index.tsx`, a part of a page split into `pages/chains/` or `pages/sessions/`) may instead be listed in the test's `ALLOWLIST` with a one-line reason; a file with no story at all may be listed only with a link to the follow-up issue that adds it. The test also fails for an entry whose file is gone or now has a story. Do not add a new component to the allowlist to skip its story.
- Stories are rendered by the test suite (the `stories.smoke*.test.tsx` files, one per story directory, part of `npm test`); a story that throws or breaks a story rule fails CI. Storybook wraps every story in a `MemoryRouter` (`.storybook/preview.tsx`), so do not add your own.
- Stories do not use the network. `.storybook/preview.tsx` installs a `fetch` that rejects every request (`noNetwork` in `src/test/storyFetch.tsx`), and the `no-network` story rule fails `npm test` for a story that made one. A component that loads its own data (a `useConfig`, `usePolledFetch` or `apiGet` call) gets a `stubFetch({ '/api/path': { json: fixture } })` decorator on the story or the meta, which maps request paths to fixtures; see `KnightDetailDrawer.stories.tsx`. A request the stub does not list fails loudly instead of falling through.
- A primitive with behaviour (it opens, closes, toggles, moves focus, copies, or calls a handler) has a story with a `play` function (from `@storybook/test`) that checks it, e.g. Escape closes a dialog and focus returns to the trigger, or a disabled button does not call `onClick`. Pass handlers as `fn()` in the story's `args` and assert on them. Every `play` ends in `expect` calls on what it reached: a `play` that only clicks or types proves nothing beyond "it did not throw". A dialog's stories cover every way it closes (close button, Escape, backdrop) and Tab trapping in both directions, including Tab pressed while focus is outside the open dialog. Put `fn()` in each story's own `args`, not in the meta, so a call made by one story's `play` is not seen by another. The smoke test renders each story, checks the story rules on the first render and on the loaded state, runs its `play` and checks the rules again after it, so a broken interaction fails `npm test` with the story's name.
- Pages do not restyle a primitive with ad hoc classes; extend the primitive instead.
- `npm run build-storybook` runs in CI, so a broken story fails the pull request.
- The Interactions panel (`@storybook/addon-interactions`) shows the steps and result of a story's `play` function in the browser.

The catalogue is also published as a static image, `ghcr.io/roundtable-k8s/roundtable-ui-storybook`
(`Dockerfile.storybook`, pushed from `main` with the commit SHA and `latest` tags). It serves
Storybook at `/`, the Vitest HTML report at `/tests/` and the coverage report at `/coverage/` on port 8080, runs as a non-root user and
writes nothing, so it works with a read-only root filesystem. `GET /health` answers 200 for probes.
A local build runs the tests itself, and a failing test fails it. CI builds the `prebuilt` stage
instead, from what its `ui` and `storybook` jobs produced, so the tests run once per pipeline.
To try it locally:

```bash
docker build -f Dockerfile.storybook -t roundtable-ui-storybook .
docker run --rm --read-only -p 8080:8080 roundtable-ui-storybook
```

`npm run lint` checks `src/pages`, `src/components`, `src/hooks` and `src/lib`. It applies the
`eslint-plugin-jsx-a11y` recommended rules to components and pages and the
`eslint-plugin-storybook` recommended rules to `*.stories.tsx`; errors fail the lint. Rules set to
`warn` in `ui/eslint.config.js` are tracked debt from existing code: do not add new warnings, and
when you fix the last one for a rule, move it back to `error`.

Lint and the coverage floor are part of `npm test`: `ui/src/lint.errors.test.ts` runs ESLint over
those directories and fails on any error (file, line and rule are listed), and `vitest.config.ts`
enables v8 coverage with thresholds, so a run fails if coverage falls below the floor. Raise the
thresholds when coverage rises; do not lower them. Reports are written to `ui/coverage/`. When running
a subset of tests (e.g. `npx vitest run src/pages/Chains.test.tsx`) pass `--coverage.enabled=false`,
otherwise the thresholds fail on the partial run.

### Story rules

Every story must pass these rules (`ui/src/test/storyRules.ts`), checked in jsdom three times: on the first render, on the loaded state (after the requests answered by `stubFetch` or `pageStory` have settled and the story re-rendered) and, for a story with a `play` function, after `play`. A failure in the later passes names the pass: `"./Foo.stories.tsx > Default (loaded)" breaks ...`.

| Rule | Fails when |
|------|-----------|
| `no-console` | React logs an error or warning during render (unknown prop, missing `key`, update outside `act`). |
| `axe` | `axe-core` reports a violation. Rules that need a real layout (colour contrast, target size) or a whole page (`<title>`, `lang`, landmarks) are disabled, each with a comment. |
| `accessible-name` | A `button`, `a[href]`, `input`, `select`, `textarea` or element with an interactive `role` has no accessible name (an icon-only button needs `aria-label`). |
| `no-nested-interactive` | An interactive element sits inside a button or link. |
| `no-placeholder-text` | Rendered text contains `undefined`, `null`, `NaN`, `[object Object]` or `Invalid Date`. |
| `img-alt` | An `img` has no `alt` (use `alt=""` for decorative images). |
| `visible-content` | The loaded story shows no visible text and no image (`img`, `svg`, `canvas`, a form control): a component that returns `null` fails. A story that renders nothing by design (a closed drawer, an empty list that renders nothing) opts out with a reason. |
| `expect` | The loaded story does not show a text the story declares in `parameters.expect` (strings match as substrings of the visible text, RegExps are tested against it). |

A failure names the story and the rule: `"./Foo.stories.tsx > Default" breaks accessible-name: ...`.

The `no-network` rule fails a story for every request its `stubFetch` (or `pageStory` `routes`) did not answer. A stub (`ui/src/test/storyFetch.tsx`) maps a request path to a reply:

```tsx
stubFetch({
  // Path only: answers any method and query string.
  '/api/config': { json: { fleetPrefix: 'fleet-a' } },
  // Method: a GET to this path is unstubbed and fails the story.
  '/api/chains/pr-pipeline/run': { method: 'POST', reply: { json: run } },
  // Query: each listed parameter must be present (a string must equal the value, `true` only
  // requires the parameter; extra parameters are allowed). A list is tried in order.
  '/api/schedules/ns/name/manifest': [
    { method: 'GET', query: { format: 'json' }, reply: { json: manifest } },
    { method: 'GET', reply: { text: yaml } },
  ],
})
```

A reply is `{ json }`, `{ text }`, `{ status, body? }`, `'pending'` (never answers) or a function of the full URL returning one. Give a stub its `method` when the page sends a non-GET request or the path takes more than one method, and its `query` when the reply depends on the query string. `takeRequests()` returns and clears every request the stub received as `{ method, path, query }`, so a test or `play` function can assert what the page sent.

**Adding a rule:** write one exported function in `storyRules.ts` that returns a list of violations, add it to `storyRules`, and add a unit test to `storyRules.test.tsx`. Every story then runs it; fix or opt out the stories that break it in the same pull request.

**Declaring content:** a story lists the text it must show once loaded in `parameters.expect`, so a story that renders the wrong data fails. Every page story's Loaded and Error states and the primitives' stories declare it; `pageStory({ ..., expect: [...] })` sets it for a page.

```tsx
export const Loaded: Story = pageStory({ state: 'loaded', url: '/roundtables', expect: ['2 round tables', '$12.34 / $50.00'] })
export const Single: Story = { parameters: { expect: ['Running'] } }
```

**Opting out:** a story can skip a rule with a reason; the reason is required and the opt-outs are printed by the test run. `axe:<axe-rule-id>` skips one axe-core rule instead of the whole `axe` rule (e.g. `axe:nested-interactive`).

```tsx
export const Legacy: Story = {
  parameters: { rules: { skip: ['no-nested-interactive'], reason: 'Row is a button that holds Retry; needs a row redesign (#123).' } },
}
```

Opt out only when the story is right and the rule cannot tell (for example a story that shows a real error message containing "undefined"), or when the fix is a larger redesign tracked in an issue. Do not opt out to hide a missing label or a React warning; fix it.

### Layout check

jsdom does not lay anything out, so the `ui-layout` CI job opens every story in
headless Chromium at 1280px and 360px wide (`ui/scripts/story-layout-check.mjs`)
and checks these rules:

| Rule | Fails when |
|---|---|
| `renders` | Storybook shows its error page, or the page throws |
| `console-error` | the story logs a console error (a failed `/api/...` fetch the story should stub, a React warning) |
| `no-overlap` | two visible lines of text overlap by more than 3px, unless one contains the other or they are in different layers (an open modal or drawer covers the page on purpose) |
| `no-horizontal-overflow` | the document is wider than the viewport |
| `no-clipped-text` | text is wider than its box and `overflow` hides it, with no `title` and no `text-overflow: ellipsis` (deliberate truncation) |
| `contrast` | axe-core's `color-contrast` rule reports a serious or critical violation |

Run it locally (needs Chromium once: `npx playwright install chromium`):

```bash
cd ui
npm run build-storybook
npm run check:layout                                   # every story
npm run check:layout -- --filter components-knightcard # stories whose id contains this
LAYOUT_CHECK_DEBUG=1 npm run check:layout              # overlap lines name both elements and their boxes
```

Each failure is one line naming the story, the width, the rule and the text
involved; screenshots of failing stories go to `ui/layout-check-output/` (in CI,
the `layout-check-screenshots` artifact).

#### The baseline

Existing stories already have failures. They are listed in
`ui/scripts/story-layout/baseline.json` as `{ story, width, rule }` entries.
The job fails only on a failure that is **not** in the baseline, and prints how
many baseline entries still fail. The list can only shrink:

- Fixing a story makes its entry stale. The check reports it as `fixed`;
  `npm run check:layout -- --update-baseline` (a full run, no `--filter`)
  removes the stale entries. Commit the smaller file.
- A new failure is never added by `--update-baseline`. Fix it. (The first
  record was made with `--update-baseline --add-new`; do not use that flag to
  silence a new fault.)
- A baseline entry covers every message of that story, width and rule, so a
  second fault of the same rule in a baselined story is not caught until the
  entry is gone.

A story may opt out of a rule only when the rule is wrong for it by design. It
uses the same parameter as the jsdom story rules above (one required `reason`,
printed by the check on every run):

```tsx
export const Graph: Story = {
  parameters: { rules: { skip: ['no-overlap'], reason: 'graph edges and labels cross by design' } },
}
```

The job runs on `${{ vars.UI_BROWSER_RUNNER || 'ubuntu-latest' }}`; set that
repository variable to move it to another runner. A self-hosted runner also needs
passwordless sudo and apt, because the job runs `playwright install --with-deps`
(or Chromium and its system libraries preinstalled and that step removed), so
moving it may take more than the variable. The browser itself comes from a cache that
the `storybook` job fills on `main`; a pull request only installs the system libraries.

### Mutation testing

Coverage says a line ran, not that a test would notice if it were wrong.
[StrykerJS](https://stryker-mutator.io) changes the source (flips a condition, empties a
list, edits a string) and reruns the tests that reach the change; a mutant no test fails on
*survives*, which points at an unchecked behaviour. Config: `ui/stryker.config.json` (mutates
`src/pages`, `src/components`, `src/hooks`, `src/lib`; per-test coverage) and
`ui/vitest.stryker.config.ts` (the normal Vitest config without coverage and without the
story smoke tests, which would slow every mutant).

```bash
cd ui
npm run test:mutation           # every source file; slow, meant for a scheduled run
npm run test:mutation:changed   # only files changed since the merge base with main
```

`test:mutation:changed` exits 0 with a message when no source file changed. Otherwise it
prints the surviving mutants as a table (file, line, the change, why it matters) and writes
`ui/reports/mutation/index.html` and `mutation.json` (git-ignored). Results are reused
between runs (`reports/mutation/stryker-incremental.json` for the full run, `stryker-incremental-changed.json` for the changed-files run, so one does not overwrite the other). `BASE_REF=<ref>` changes the
branch to diff against. `MUTATION_BREAK=<n>` makes the script exit 1 below that score; no
threshold is set yet, so it only reports. A mutated page takes about one to five minutes.

**Where it runs.** Not in CI: mutating every file takes hours of CPU, and a check that slow
would hold up every pull request. Run `test:mutation:changed` yourself for the files you
touched. The full run is for regression and ad hoc checks and runs outside this repository
(for the maintainers: nightly, as a job on their cluster, which checks out `main`). After it:

```bash
npm run test:mutation:report -- --out <dir> --history <dir>/history.jsonl
```

writes `summary.md` (the score, the change since the last run, the history and the files
with the most survivors: the body of the tracking issue "Mutation testing: score"),
`summary.json`, and one ready-to-file issue per file with survivors under `issues/`. Each
issue starts with `<!-- mutation-survivors: <file> -->`, which is how a later run sees that
the file already has one. A lower score than the run before is called a regression.

**Reading a survivor.** The report shows the original line (`-`) and the mutated line (`+`).
Ask what behaviour the mutation breaks, then write a test that asserts it through what a
user sees or the code's output. Typical causes: the test mocks the hook that holds the
logic, asserts only a class name, or only checks that something rendered. A `NoCoverage`
row means no test reaches the line at all.

**Acceptable survivors.** A change with no behaviour to check: a log or debug message, a
class name or style string, an `aria` text no one reads, a performance-only shortcut that
returns the same result. Anything a user could see or that changes data sent or shown is not.
Say so in the source, or the next full run reports it again: put
`// Stryker disable next-line <Mutator>: <reason>` above the line (the mutator name is in the
report). A disabled mutant is not counted.

**Target.** A file is done at a mutation score of 90%. A nightly run on the cluster measures
every file and files an issue for each one below that, listing what is left. Work on such an
issue does not run Stryker: write the tests from the list, check a row by making its change by
hand and running the file's tests, and let the next nightly run measure the result.

## What to Work On

- Check [open issues](https://github.com/roundtable-k8s/roundtable-ui/issues), especially `good first issue`
- Bug fixes are always welcome
- Feature ideas? Open an issue first to discuss

## Commit Messages

We use [Conventional Commits](https://www.conventionalcommits.org/):

```
feat(ui): schedule detail view with run history
fix(api): running registry follows RoundTables created or removed
docs(readme): install the dashboard from the OCI chart
```

## Pull Requests

- Keep PRs focused — one feature or fix per PR
- Include tests
- Update documentation if behavior changes
- Link related issues

## License

By contributing, you agree that your contributions will be licensed under the Apache License 2.0.
