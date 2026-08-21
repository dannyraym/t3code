# Desktop thread multiplexer

The Electron desktop treats the current project as the existing space and each scoped thread as a
tab. Every live thread owns one in-memory, versioned pane document. Switching threads changes the
active document; it does not create another workspace/session identity or reset the previous
thread's layout. Web and mobile keep their existing chat, right-panel, and terminal-drawer layout.

The desktop chat inset is always managed by the multiplexer. A new thread starts with its normal
agent chat as the only full-size pane. Terminal, browser, and file commands create real resources
through their existing owners, then add one pane presenter for the returned stable resource id.
There is no plain/workspace toggle and no second desktop right-panel presenter.

## Ownership and lifetime

`ThreadPaneDocumentV1` separates pane, surface, and resource identities. Pure layout transforms may
move, zoom, resize, or reflow panes without replacing a surface or resource id. The flat
`ThreadSurfaceDeck` keys hosts by surface id, so surviving hosts remain mounted when the split tree
changes. `ThreadPresenterRegistry` rejects a second live presenter for the same agent thread, PTY,
browser tab, auxiliary surface, or editor buffer.

Presenter leases are released when a thread is left. Resource owners keep the PTY session and
scrollback, Electron browser guest and page history, editor buffer/save coordinator, and agent
history alive. Returning to the thread reconnects presenters by the exact ids stored in its pane
document. Restart persistence is intentionally not implemented.

One multiplexer pane renders exactly one `TerminalViewport`; legacy terminal groups and their local
split topology remain available only in the unchanged web/mobile layout.

## Input and transforms

All pointer, command-palette, renderer, Ghostty, and Electron browser-guest commands become a
JSON-safe action envelope and enter the same FIFO dispatcher. Directional focus projects normalized
geometry from the document and never reads DOM layout in the key handler. The presenter registry
restores the last meaningful input target or focuses the exact browser guest.

Default desktop mappings are:

- `Ctrl+H/J/K/L`: focus left/down/up/right
- `mod+alt+t`: add a terminal pane
- `mod+alt+p`: add a browser pane
- `mod+alt+e`: add the selected file as a pane
- `mod+alt+z`: zoom or unzoom the active pane
- `mod+alt+shift+H/J/K/L`: move the active pane
- `mod+shift+[` / `mod+shift+]`: activate the previous/next thread
- `mod+alt+x`: close the active pane
- `mod+alt+=` / `mod+alt+-`: grow/shrink the nearest governing split

The initial layout policy is main-left: the first pane occupies the left half and later panes form a
vertical stack on the right. Move-left promotes a pane to main-left. Closing a non-agent pane
rebuilds the same policy from surviving stable leaves; two survivors become a horizontal 50/50
split. Layout policy, document transforms, projection, transitions, action dispatch, resource
creation, and presenter focus are separate contracts so future i3-style, horizontal, vertical,
stack, popup-switcher, and additional keymap behavior do not require control logic in `ChatView`.
