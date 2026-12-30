# `CutList` specification change requests

The [sequence editor compiler](sequence-editor-design.md#cutlist-boundary)
uses the existing `1.0.0` schema to encode two-source fades and dissolves
with extended source sections and one incoming overlap. The following
cases still need investigation.

| Request | Behavior the format should describe |
| --- | --- |
| Clipped transition | Preserve the original blend phase when only part of the transition window falls inside the sequence. |
| Gaps and absent contributions | Preserve the frame count of intentional leading and internal gaps with black and silence. Within a transition, describe absent picture or audio on one side separately from the other side and from a source load failure. |
| A visible cut inside a dissolve window | Future requirement to investigate: represent multiple source spans on a transition side without hiding an intervening visible cut or shifting later source ranges. The first editor version reports these arrangements as unsupported; whether or how to blend across that change is not settled. |

The preview's **No media** placeholder is not a request for a synthetic
render source. Final output should report expected media that fails to load.
