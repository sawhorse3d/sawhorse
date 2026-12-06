# ADR-0014: Transform followers

- Status: accepted (base-follows, 2026-12-05)
- Source: the cabinet-generator's base frames (plugins/cabinet-generator), which must move with the cabinet they stand under; ADR-0009 (the plugin API)

## Context

A plugin keeps parts that belong to a model object: a base frame that stands under a cabinet. When the person moves the cabinet, the frame stayed behind. A plugin hears `documentChanged` only after the edit has landed, so any follow it then committed would be a second undo step: one Ctrl+Z would leave the cabinet moved and its frame behind.

## Decision

A plugin may register a **follower** with `model.followTransforms(handler)` (permission `model.write`). Before the app commits a transform of nodes (the `transform` op with `nodes`, which Move, Rotate and any tool committing the same way send), it asks each follower with the nodes and the transform. The follower answers with ops, built with the same batch builder as `model.batch` (placeholders included), and optionally a function for the outcome. The app sends the transform and the followers' ops as one `namedBatch` (the kernel's own named batch, already one undo step), with the transform as op 0 and each follower's placeholders moved along. The log format does not change: a batch of plain ops is what the kernel already logs.

- The hook is asynchronous: a plugin runs in its own worker, so the app awaits the answer. The user sees one move; nothing is shown in between. A follower that refuses or stops refuses the transform, with its reason.
- Copies (Copy, Array) and sketch geometry do not call followers.
- With no follower registered the app does exactly what it did: `manager.hasFollowers()` is checked first, so the cost with no plugin listening is one check.
- The follower's outcome function is called only when the step was applied; it gets the outcomes of its own ops, so it can record the ids of what it made.

## Consequences

- A follower is part of the same undo step, so undo and redo keep a moved part with its cabinet, and no plugin needs a second undo entry.
- Core tools need no change: any tool that commits a transform of nodes through the app's apply path is followed.
- A new public API (`followTransforms`, `TransformMove`, `FollowBatch`, `TransformFollower`) is part of plugin API version 1. It only adds: plugins that do not use it are unchanged.
- The follower is synchronous in the worker's terms only up to its answer: a slow follower slows the move (the watchdog stops one that does not answer, and the move is then refused).

## Alternatives considered

- A plugin reacting to `documentChanged`: two undo steps, and one undo leaves a part half-moved. Refused.
- A kernel op that amends the last undo step: a change to the log format and a Rust and wasm rebuild, for the same result. Not needed, since the kernel's named batch already is one step.
- Nesting the frame under the cabinet: changes how saved files and the cut list see the parts, and copies would carry frames. Refused.
