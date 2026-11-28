# 60 — Profile runtime dependency and entry costs

Resolution: Measured the released and consumer bundles; recommend a separate compiler entry and retaining full HLS.js.

## Proposal

Attribute the production JavaScript bundle to library code and major
dependencies, starting with HLS.js, the Keplar timeline widget, and the Temporal
polyfill. Compare the full release bundle and small local production-build
fixtures that import source review, sequence editing, and `compileCutList`
without UI. Measure what the existing entry already lets consumers tree-shake
before proposing a change.

## Acceptance criteria

- Report the largest contributors and rank concrete candidates by measured
  bytes saved and risk. Consider narrower dependency entry points or a smaller
  implementation behind an existing seam only after measuring what survives
  bundling. Don't replace the media or timeline adapter as part of this audit.
- Keep the package-root and CSS imports working. Use the
  [shared bundle measurement rules](../TRIAGE.md#production-bundle-cleanup).
  If a candidate loads code later, report initial and total bytes separately;
  deferring a chunk is not a reduction in total size. Don't count moving a
  dependency to host installation as savings.
- End with a reproducible baseline and a recommendation (or an explanation
  that no candidate justifies the compatibility cost). File implementation
  work separately if warranted. No downstream app builds are required.

## Comments

- The measured results and baseline revision are recorded in
  [compiler-entry follow-up #61](61-isolate-the-compiler-package-entry.md#bundle-audit-results).
