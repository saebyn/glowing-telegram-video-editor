# Sequence editor triage

This is the open queue. Each ticket is the source of truth for its status;
a `Resolution:` line closes it even if an old `Status:` line remains.
See the [sequence editor design](../../docs/sequence-editor-design.md) for the
current contract, including the
[session ownership decision](../../docs/adr/0002-own-the-working-sequence-in-the-editor.md).

## Needs triage

### Branch review follow-ups

See the [sequence editor data flow](../../docs/sequence-editor-data-flow.md)
for the relationships between the host, editor session, compiler, and Preview.

| Ticket | Priority |
| --- | --- |
| [96 — Reject duplicate clip placement IDs before editing](issues/96-reject-duplicate-placement-ids.md) | P2 |
| [97 — Skip media-kind probes for covered fades](issues/97-skip-probes-for-covered-fades.md) | P2 |
| [98 — Diagnose visible cuts inside fade extensions](issues/98-diagnose-cuts-in-fade-extensions.md) | P2 |
| [99 — Resolve dissolve picture and sound independently of the owning edge](issues/99-resolve-dissolve-contributions-independent-of-owner.md) | P2 |
| [100 — Align ruler hit-testing after a fractional pan](issues/100-align-ruler-hit-testing-after-fractional-pan.md) | P2 |
| [101 — Keep the playhead focused after a keyboard seek](issues/101-keep-playhead-focused-after-keyboard-seek.md) | P2 |
| [102 — Confirm an armed Paste with a touch tap](issues/102-confirm-paste-with-touch.md) | P2 |
| [103 — Make the packaged compiler types usable with NodeNext](issues/103-ship-nodenext-compatible-compiler-types.md) | P2 |
| [104 — Verify the standalone Playwright suite in CI](issues/104-run-playwright-suite-in-ci.md) | P3 |
| [105 — Recover decodable picture after an earlier HLS segment failure](issues/105-recover-picture-after-an-earlier-hls-failure.md) | P2 |
| [106 — Prioritize a seek that needs a media-kind probe](issues/106-prioritize-seeks-that-need-a-media-kind-probe.md) | P2 |
| [107 — Preserve Preview when its registration callback changes](issues/107-preserve-preview-on-registration-callback-changes.md) | P2 |
| [108 — Resume Preview sound after audio context suspension](issues/108-resume-preview-sound-after-suspension.md) | P2 |
| [109 — Validate Preview audio coverage on clean EOF](issues/109-validate-audio-coverage-on-clean-eof.md) | P3 |
| [110 — Cancel queued forward audio when reverse starts](issues/110-cancel-forward-audio-when-reverse-starts.md) | P3 |

## Needs more information

| Ticket | Decision still needed | Fit to revisit |
| --- | --- | --- |
| [26 — Sequence markers](issues/26-add-sequence-markers-and-playback-ranges.md) | Marker persistence and behavior when the sequence endpoint changes. | Separate any persistent marker data from editor UI state and Timeline presentation. |
| [39 — Loop points with Keplar](issues/39-add-loop-points-with-keplar.md) | Persistence, endpoint changes, seeking, and reverse playback. | Use the shared transport clock even with Preview omitted; keep Keplar's loop overlay in the default Timeline adapter. |
| [50 — Audio-only playback](issues/50-design-audio-only-sequence-preview.md) | Streaming format and source timing metadata. | Use the [Preview presentation rules](../../docs/sequence-editor-design.md#sequence-preview-target); keep audio-only edit inputs valid without a preview URL. |

## Archive

The original PRD and resolved tickets are in the
[pre-archive Git snapshot](https://github.com/saebyn/glowing-telegram-video-editor/tree/73061f9df5e2e2b3cdc1716efa74c726b8724218/.scratch/sequence-editor).
To read them locally, use
`git show 73061f9df5e2e2b3cdc1716efa74c726b8724218:.scratch/sequence-editor/PRD.md`
or substitute the original path of a ticket.
