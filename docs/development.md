# Development

Use Node.js 24 to match CI:

```sh
git clone https://github.com/saebyn/glowing-telegram-video-editor.git
cd glowing-telegram-video-editor
npm ci
```

| Task | Command |
| --- | --- |
| Type-check | `npm run typecheck` |
| Run unit tests without Chromium | `npm test` (add `-- --run` to run once) |
| Run the Storybook Vitest project | `npm run test:storybook` |
| Run both Vitest projects once | `npx vitest run` |
| Run standalone Playwright tests | `npm run test:browser` |
| Open the Vitest UI (uses the URL printed on startup) | `npm run test:ui` |
| Lint with Oxlint | `npm run lint` |
| Apply Oxlint fixes | `npm run lint:fix` |
| Lint with GitHub Actions annotations | `npm run lint:ci` |
| Format source with Oxfmt | `npm run format` |
| Check source formatting | `npm run format:check` |
| Build the library | `npm run build` |
| Rebuild the library JavaScript and CSS on changes | `npm run dev` |
| Start Storybook at [localhost:6006](http://localhost:6006) | `npm run storybook` |
| Build static Storybook | `npm run build-storybook` |

[Test CI](../.github/workflows/test.yml) runs lint, formatting and type checks,
and the library build on pushes and pull requests to `main`. On non-draft pull
requests, it runs unit tests before installing Chromium and running the standalone
Playwright suite. It runs the Storybook suite on those pull requests and on
pushes to `main`. Marking a draft ready for review triggers the tests.
[Chromatic](../.github/workflows/chromatic.yml) checks Storybook on pushes.
For UI changes, exercise the affected stories in the browser and check light
and dark modes where applicable.

Both the Storybook Vitest project and the separate Playwright suite require
Chromium. Install it with `npx playwright install chromium`, or set
`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to a compatible local Chromium
executable (for example on NixOS). The Playwright suite starts its own
Storybook on port 6007. The `SequenceEditorPage` workflow stories use local
fixtures and make no media service requests.

Prefer Storybook args and Controls for fixture state and Actions for callback payloads.
Use unit tests for editing rules and story `play` functions for interactions they
can exercise faithfully. Use standalone Playwright for native drag and drop,
resize and scroll behavior, focus, and playback with local media.
Browser specs live under [`tests/browser/`](../tests/browser), grouped by behavior.
They share `harness.ts` and open Storybook's preview iframe directly. Test-only
stories used by those specs live in `tests/browser/fixtures/`; stories written
solely for the Storybook test runner live in `tests/storybook/`. For a focused
run, use `npm run test:browser -- tests/browser/media`.

Storybook serves the [generated HLS fixtures](../.storybook/fixtures/preview-fixtures)
at `/preview-fixtures/` in both dev and static builds. Library builds don't copy
them. Storybook's catalog, Controls, Actions, and sample content are manual spot
checks when the examples change.

### Manual sequence Preview checks

Open **Pages / SequenceEditorPreview** in Storybook. **Local Dissolve** uses a
local MPEG-TS fixture with alternating tones and incremental brightness. Play
through the dissolve, seek and single-step around frame 15, then play in
reverse. Reverse should be silent; seeking and stepping to the same frame
should show the same picture. At the exclusive sequence end, Preview should
hold the last picture without sound. To check an internal gap, move the second
placement later and seek into the gap away from the dissolve; it should show
black and play no sound. Try committing a split or placement move while Preview
is active. Check in both light and dark mode.

With the browser's network throttling enabled, play while Preview is loading.
Verify the playhead holds, then resumes. Repeat, but pause, seek, hide Preview,
or change the rendition before the request finishes. Old requests should not
restore old picture, sound, or play intent. **Missing Expected Sound** should
diagnose missing sound when playing forward without confusing it with a gap.
**Molecules / SequencePreview / Public HLS Smoke** exercises the component
directly with three placements from the public Mux sample. Scrub the
read-only timeline to compare the opening fade (0–1s), dissolve (3–5s),
hard cut (8s), and closing fade (11–12s). In **Controls → Media**, you can replace
the sequence, clips, or `sources.<sourceId>.previewHlsUrl` (keep the trim and
duration within the new source). A finite MPEG-TS playlist and its segments
must be accessible from the Storybook origin. The Mux story is a manual,
network-dependent smoke check, not a timing assertion or a commitment to
multivariant playlist support for the target host.

## Source layout

[`src/index.ts`](../src/index.ts) is the public entry point. [`src/components/`](../src/components) is organized into atoms, molecules, organisms, and pages; component stories and unit tests live alongside the code they cover. Shared types are in [`src/types.ts`](../src/types.ts), React providers in [`src/context/`](../src/context), and utility functions in [`src/utils/`](../src/utils). The local harness, [`src/app.tsx`](../src/app.tsx), renders `VideoSelectionPage` with [`src/data.json`](../src/data.json).

Atoms are individual controls or leaf widgets, such as a button or playhead
grip. Molecules group controls for one task, such as editing a frame value or
controlling playback. Organisms compose those pieces into larger editor sections,
such as the toolbar, inspector, or timeline.

## Library build and package

[`package.json`](../package.json) defines the package exports for `@saebyn/glowing-telegram-video-editor`. `npm run build` produces:

- `dist/glowing-telegram-video-editor.js`: the ES module, with React and React DOM as external peer dependencies.
- `dist/index.d.ts` and supporting declaration files.
- `dist/glowing-telegram-video-editor.css` (`styles.css`) and `dist/custom-only.css` (`custom-only.css`), the full and custom-only stylesheets.
- One Material Symbols Outlined font under `dist/assets/`, referenced by both stylesheets.

Keep `dts({ outDir: "dist" })` in [`vite.config.ts`](../vite.config.ts) and `compilerOptions.rootDir: "./src"` in [`tsconfig.json`](../tsconfig.json). The plugin uses `rootDir` to put `index.d.ts` at the root of `dist/`; without it, declarations can land under `dist/src/` and miss the types export. Leave declaration bundling off (`bundleTypes`, called `rollupTypes` in older versions): API Extractor has failed to resolve `@/` aliases here and emitted `export {}`.

To inspect what npm would ship, run `npm run build` followed by `npm pack --dry-run`.
The package includes library source under `src/` as well as `dist/`. Check that
neither tree contains stories, tests, or test fixtures, and that the published
entry points are present.

### Measuring production bundle changes

**Measure bundle size, not lines.** Run `npm run build` before and after with
the same Node version, lockfile, and build settings except for the change being
evaluated. Record the baseline revision, raw bytes (`wc -c`), and gzip bytes
(`gzip -n -9 -c < file | wc -c`) for the shipped JS and both CSS exports.
Use gzip bytes as the primary comparison. Exclude source maps, declarations,
and Storybook output. Report `styles.css` and `custom-only.css` separately
because they are alternatives; include referenced assets when a change
affects them. If there are multiple JS chunks, count them all for the release
total, and report initial and deferred bytes separately for consumer fixtures.
Moving a dependency to the host is not a bundle size saving.

**Extract shared behavior only when the contract is the same.** Share behavior
that has one reason to change behind a small interface. Keep editing rules
independent of UI adapters and don't introduce extension hooks without a real
caller. An extraction that only moves code or saves source lines without
saving bundle bytes isn't a win for bundle cleanup.

`compileCutList` is exported at the package root; there is no compiler-only
entry. Keep the full HLS.js build for source review: the light-build
benchmark saved bytes but did not establish playback parity. The
[archived bundle audit](https://github.com/saebyn/glowing-telegram-video-editor/blob/73061f9df5e2e2b3cdc1716efa74c726b8724218/.scratch/sequence-editor/issues/61-isolate-the-compiler-package-entry.md#bundle-audit-results)
records those earlier benchmarks, not the current release size.

## Releases

Publishing a GitHub release triggers the [npm publish workflow](../.github/workflows/publish.yml). Pushing a tag or saving a draft release does not trigger it. The workflow installs dependencies, builds the library, and runs `npm publish`.

For a release, land the version bump (including the lockfile) on `main`. Substitute the version and that commit's SHA below, then tag the commit, push the tag, and publish the GitHub release:

```sh
git tag vX.Y.Z RELEASE_COMMIT_SHA
git push origin vX.Y.Z
gh release create vX.Y.Z --verify-tag --generate-notes
```
