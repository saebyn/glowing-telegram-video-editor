# 104 — Verify the standalone Playwright suite in CI

Status: needs-triage
Review priority: P3

## Current state

The [test workflow](../../../.github/workflows/test.yml) runs Vitest unit tests,
installs Chromium, and runs `npm run test:browser` with a 15-minute timeout on
non-draft pull requests targeting `main` (`6901855`). The
[right-edge pool-drop case](../../../tests/browser/editing/pool-drop.browser.ts)
now waits for the drag preview to clear before measuring the panned viewport
(`056663e`); the final preview and committed drop still assert frame 270.

## Acceptance criteria

- Confirm the unit and standalone Playwright steps run on a non-draft pull
  request targeting `main` and the right-edge case passes on CI Chromium.
- Confirm a failing standalone browser test fails the CI job and that the
  workflow log identifies the failing spec and assertion.
