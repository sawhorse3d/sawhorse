# ADR-0015: Plugins asking plugins

- Status: accepted (plugin.ask and plugin.answer, 2026-12-06)
- Source: the Room layout plugin draws a run of cabinets on a wall but cannot make a cabinet: only the Cabinet generator can; ADR-0009 (the plugin API), ADR-0014 (the last addition to it)

## Context

Plugins could listen to events and read the model, and nothing more: no call from one plugin to another. The room plugin needs the cabinet plugin to "make these cabinets on this run", and the cabinet plugin's code must stay in the cabinet plugin, under its own permissions and its own undo step. The only route was the model itself (the room writing the parts), which would copy the cabinet generator into the room.

## Decision

A new permission, **`plugins`** ("Work with other plugins"), and two lists in the manifest, both shown before enabling:

- the plugin that answers declares `contributes.requests: [{ id, title }]` (at most 16; no `ui` needed);
- the plugin that asks declares `asks: [{ plugin, request }]` (at most 16; no pair twice; never itself).

The permission with neither list is refused, as `net` without hosts is, and a list without the permission is too.

On the plugin object: `plugin.ask(pluginId, requestId, data?)` and `plugin.answer(requestId, handler)`. The app carries the ask: it checks the shape, that the asker's manifest lists the pair, that the other plugin is running, declares the request and has registered an answer, and then calls it as it calls any callback (`request`, with the data and `{ id, name }` of the asker taken from the asker's manifest). The answer comes back the same way. The data and the answer are plain data, one message each way, read with the wire's limits each time. Refusals are typed (`permission`, `not_found`, `refused`, `stopped`, `too_large`, `invalid`, `busy`, `timeout`), so a plugin can tell them apart. No message shape changed: the call is the existing `call`/`done`, and the API version stays 1.

A grant records the asks the person saw, as it records `net` hosts: files that later list another ask are off until enabled again, with the message naming it; files that list fewer have the grant trimmed. The answers a plugin gives need no record beyond the permission.

## Security

- **Declared on both sides.** An ask needs the pair in the asker's own manifest and the request in the answerer's. A plugin cannot ask what the other did not offer, nor offer what it did not declare.
- **Shown before enabling.** The enable dialog lists each ask and each request, as plain text; a grant is bound to the asks it showed.
- **No borrowed power.** The asker gets none of the answerer's permissions and the app adds nothing to the data or the answer (nothing about the model). The answerer acts under its own permissions, as its own batch, with its own name in the undo step and the status line; what it tells back is its choice.
- **Who asked is the app's word.** `from` is the asker's id and name from its manifest, not from its data.
- **Limits.** The ask is a request like the others: the rate bucket, the message budget, and 4 asks waiting at once per plugin, which also bounds two plugins asking each other in a circle (the fifth ask of either is refused `busy`). An ask is given up after 5 minutes (`timeout`); the answering plugin is not told, and its late answer is dropped. The time the answering plugin takes is its own: the app charges the asker only for its work on the messages, because that work is done around the ask, not while the ask waits.
- **A refusal is typed**, so a plugin can tell its own mistake (`permission`, `invalid`), an answerer that is not there (`not_found`, `stopped`), an answerer that said no (`refused`, with its own message and its name first) and a limit (`busy`, `too_large`, `timeout`) apart.

## What was not done, and why

- **No events between plugins.** An event nobody asked for is a message a plugin did not agree to hear; an ask is one the person saw listed.
- **No shared storage.** It would be a second way to pass data with no list the person reads and no limit on what it holds.
- **No wildcard asks** ("any plugin", "any request"): the dialog could not say what it lets through.
- **No starting a stopped plugin.** An ask is not an event and not a command: a plugin the person has not enabled, or that stopped, is not run for it (`not_found`, with the message to enable it).
- **No cancelling an ask the asker gave up.** The answering plugin is mid-work in its own thread; telling it to stop would need a protocol each handler had to honour. The asker hears `timeout` and the docs say the work may finish.

## Consequences

- A new public API (`plugin.ask`, `plugin.answer`, the `plugins` permission, `asks`, `contributes.requests`, the `not_found` refusal code) is part of plugin API version 1. It only adds: a manifest without the new fields reads exactly as before (the two lists empty), and the first bundled use is the Room layout asking the Cabinet generator what fills a run and to make those cabinets (`run-offers`, `make-on-run`).
- A plugin that answers is a small API of its own: its request ids and data shapes are for its authors to keep stable. The app does not check them.
- The grant format gains an optional `asks` list; a grant from before reads as having none.
