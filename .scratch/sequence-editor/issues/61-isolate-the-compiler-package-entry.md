# 61 — Isolate the compiler package entry from UI dependencies

Resolution: Closed without implementation; there is no current need for a compiler-only package entry.

## Proposal

Provide a compiler-only package entry for consumers that do not mount an editor.
The [bundle audit](60-profile-dependency-bundle-costs.md) found HLS.js, the
Keplar widget, and Temporal in the consumer bundle when only `compileCutList`
was imported at the package root. Retain the root compiler export and keep
both CSS exports stable.

## Acceptance criteria

- Compare a dedicated compiler entry with more tree-shakeable package output.
  Keep `compileCutList` input and output behavior identical, with no React,
  timeline, playback, or stylesheet dependency in the compiler-only fixture.
- Verify the compiler-only and root imports and their TypeScript declarations
  from a packed release. Check a mixed UI and compiler consumer for code
  duplication and preserve compatibility for existing imports.
- Use the [shared bundle measurement rules](../TRIAGE.md#production-bundle-cleanup).
  Report full release and compiler-, source-review-, sequence-editor-, and
  mixed-consumer bytes. Don't count moving code to peer dependencies as savings.

## Comments

### Bundle audit results

Baseline commit: `cba0f84f4330b6f9294441ebb798aeeed4e9b131`. All variants used
Node `v24.22.3`, Vite `8.3.8`, and the same baseline lockfile and installed
dependencies. Small production fixtures imported the packed npm exports. Counts
are raw / `gzip -n -9` bytes. All fixture JS was initial (zero deferred bytes).
The UI fixtures included React and React DOM.

| Production JS | Release baseline | HLS light benchmark | Compiler subpath benchmark |
| --- | ---: | ---: | ---: |
| All release chunks | 1,323,682 / 341,325 | 1,052,015 / 270,869 | 1,332,775 / 344,376 |
| Source review, package root | 1,134,572 / 338,823 | 918,219 / 274,872 | Not measured |
| Sequence editor, package root | 1,195,521 / 356,965 | 979,156 / 293,080 | Not measured |
| Compiler only, no UI or CSS | 903,851 / 268,618 | 687,539 / 204,654 | 7,476 / 2,900 |

Both CSS alternatives were unchanged across variants: `styles.css` was
5,421,977 raw / 4,071,065 gzip bytes and `custom-only.css` was 19,066 raw /
3,932 gzip bytes. The full stylesheet embedded a 4,025,760-byte WOFF2
(4,023,785 gzip bytes on its own). All tested package imports resolved, but
the relative Material Symbols URL in the packed `custom-only.css` did not.
That was fixed separately in [#63](63-fix-packed-custom-only-icon-font.md).

Generated spans in the release source map attributed approximately 657,881 raw
bytes to HLS.js and 313,912 to Keplar (including vendored dependencies in both),
125,993 to editor code, 67,811 to Temporal, and 158,085 to unmapped/generated
code. The compiler-only root fixture still contained about 577,857 HLS.js,
249,289 Keplar, and 56,063 Temporal raw bytes that compilation did not use.
Isolated gzip attribution buckets are not additive.

- **Compiler subpath:** The separate artifact saved 265,718 gzip bytes (98.9%)
  in the compiler-only fixture while adding 3,051 gzip bytes to the release.
  It preserved the original release files byte-for-byte without externalizing
  or deferring dependencies. The temporary `./compile-cut-list` export existed
  only in the benchmark tarball and never shipped. Before choosing a release
  layout, measure duplication in a consumer that imports both entries.
- **HLS light:** The Vite-only alias saved 70,456 gzip bytes from the release,
  but dropped alternate audio, subtitles, DRM, and other playback features.
  It did not establish runtime parity; keep full HLS.js. Keplar exposed no
  narrower ESM entry, and Temporal's duration-only entry was not tested for
  compatible parsing and rounding.

If this work needs a repeatable benchmark, restore or adapt the harness from
`80a2699` in the compiler-entry PR. The historical runner expects dependencies
installed from the baseline lockfile.
