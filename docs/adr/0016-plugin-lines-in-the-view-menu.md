# ADR-0016: Plugin lines in the 3D view's right-click menu

- Status: accepted (2026-12-06)
- Source: the owner's wish to right-click a face and have a cabinet snap to it; #107 (the right-click menu); ADR-0009 (the plugin API)

## Context

The 3D view's right-click menu (#107) holds only commands the menu bar already has. A plugin can put a command in the Plugins menu, but not in the menu the person is looking at when they point at a face, and a command is told nothing about what was clicked: it cannot know which face the person meant.

## Decision

- **Static lines from the manifest.** A `contributes.menus` entry takes `where` (`"plugins"`, the default, or `"view"`) and, for `"view"`, `on` (`"face"` or `"any"`, the default). A view line needs `model.read` as well as `ui`, because the command is told what was under the pointer. At most 8 view lines a plugin, no `group`.
- **Worked out when the menu opens**, from the manifests the manager already holds, for each running plugin that has registered the command. No plugin is called, and nothing runs per frame or pointer move. With no matching line the menu is what it was, with no separator.
- **The line is marked with the plugin's name**, the way a plugin's tool hint is ("Snap to face (Room layout)"), so a plugin cannot pass a line off as the app's own; no plugin may be named like the app.
- **The command is told what was clicked and what was selected before.** Chosen from this menu, its `run` handler is called with `at`: `ray`, `snap` and `picked` made by the function that makes a plugin tool's click event (`pointOfEvent`, not a second serializer), and `selection`, the selection before the right-click (which selects what it landed on, as Select does) in the shape `model.selection()` returns. From the Plugins menu or a shortcut it is called with no argument, byte for byte as before. `on: "face"` uses the test the tool event uses for `snap.surface.at.kind === "face"`.

## Not done, and why

- **Dynamic labels or lines.** The app would have to ask every plugin on every right-click, and wait for the answers before the menu could open. A static line from the manifest costs nothing and shows what a plugin adds before it is enabled.
- **A menu the plugin draws.** No markup from a plugin reaches the page (ADR-0009); the app's own menu draws every line.
- **Right-button events to tools.** A tool's events are the left button's; a right press is a pan or this menu. Changing it would change every plugin tool's inputs.

## Consequences

- Nothing changes for a plugin that does not use it: its manifest reads as before (a test says so for every bundled plugin), its commands get no argument, the menu has no separator.
- A plugin with `model.read` learns, at the person's own choice of its line, what was under the pointer and what was selected: what its tools already learn, and what `model.selection()` gives.
- The plugin API version is unchanged: the fields and the argument only add.
