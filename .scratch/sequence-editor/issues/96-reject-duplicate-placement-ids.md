# 96 — Reject duplicate clip placement IDs before editing

Status: needs-triage
Review priority: P2
Related: [Current input diagnostics](../../../docs/sequence-editor-design.md#committing-and-observing-edits)

## Problem

Sequence input validation accepts two clip placements with the same ID on
different tracks. The [move planner](../../../src/utils/placementDrag.ts#L177)
stores move data by placement ID. In a reproduced case, moving one of two
placements with the same ID replaced both with the second placement's clip.

## Acceptance criteria

- Diagnose duplicate placement IDs across the whole sequence before
  enabling editing. Do not pick one of the placements or mutate the inputs.
- A move against the ambiguous sequence emits no edit. Correcting the IDs
  restores editing. Multiple placements of the same clip remain valid
  when their placement IDs are distinct.
- Follow the existing invalid-input behavior and get approval before adding
  to the public diagnostic types.

## Comments

- With the [session-owned editor](../../../docs/adr/0002-own-the-working-sequence-in-the-editor.md),
  open the corrected `initialSequence` snapshot with a new key; a same-key
  rerender does not replace the working sequence.
