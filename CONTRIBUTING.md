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
- Node.js 22+ and npm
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
- A shared component ships with a story (`*.stories.tsx` next to it) that shows its states.
- Stories are rendered by the test suite (`src/stories.smoke.test.tsx`, part of `npm test`); a story that throws or logs a React error fails CI. Storybook wraps every story in a `MemoryRouter` (`.storybook/preview.tsx`), so do not add your own.
- A primitive with behaviour (it opens, closes, toggles, moves focus, copies, or calls a handler) has a story with a `play` function (from `@storybook/test`) that checks it, e.g. Escape closes a dialog and focus returns to the trigger, or a disabled button does not call `onClick`. Pass handlers as `fn()` in the story's `args` and assert on them. The smoke test runs every story's `play` after rendering it, so a broken interaction fails `npm test` with the story's name.
- Pages do not restyle a primitive with ad hoc classes; extend the primitive instead.
- `npm run build-storybook` runs in CI, so a broken story fails the pull request.

`npm run lint` checks `src/pages`, `src/components`, `src/hooks` and `src/lib`. It applies the
`eslint-plugin-jsx-a11y` recommended rules to components and pages and the
`eslint-plugin-storybook` recommended rules to `*.stories.tsx`; errors fail the lint. Rules set to
`warn` in `ui/eslint.config.js` are tracked debt from existing code: do not add new warnings, and
when you fix the last one for a rule, move it back to `error`.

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

A story may opt out of a rule only when the rule is wrong for it by design, with
a reason that the check prints on every run:

```tsx
export const Graph: Story = {
  parameters: { rules: { skip: { 'no-overlap': 'graph edges and labels cross by design' } } },
}
```

The job runs on `${{ vars.UI_BROWSER_RUNNER || 'ubuntu-latest' }}`; set that
repository variable to move it to another runner.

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
