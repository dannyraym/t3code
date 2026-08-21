# Desktop workspace compositor

The desktop client can present a thread as a keyboard-first workspace. The existing sidebar remains outside the workspace. The thread surface becomes the agent pane, and the compositor hosts one real terminal, browser preview, and file surface beside it.

This is intentionally a go/no-go slice rather than a general window manager:

- The initial layout is a 2x2 grid: agent, terminal, browser, and file.
- `Ctrl+H/J/K/L` moves focus left, down, up, and right while workspace mode is active. These fixed bindings win over terminal control codes and browser-page shortcuts.
- Configurable commands toggle workspace mode, split the focused pane right or down, and close the focused pane.
- A split creates an empty pane. It does not duplicate a PTY, browser guest, editor, or agent thread.
- Closing a pane removes its presentation but does not close its resource. Closing the final pane exits workspace mode.
- The topology is ephemeral and desktop-only. Persisted spaces, tabs, dragging, resizing, and multi-agent layouts are later decisions.

## Performance model

Topology and focus are separate from resource bodies. `workspaceTopology.ts` owns an immutable split tree, while `workspaceGeometry.ts` projects normalized rectangles and resolves directional adjacency without DOM reads. `WorkspaceCanvas` renders every leaf as a flat, absolutely positioned sibling, so split and close do not reparent surviving hosts. Focus changes update pane chrome, while memoized resource bodies retain their identity.

Browser guests are an Electron boundary. The preview manager intercepts workspace shortcuts synchronously in the guest's `before-input-event` handler before refresh or legacy app forwarding. Renderer timing ends when it invokes `focusTab`; guest focus correctness is verified separately because IPC and Chromium scheduling are asynchronous.

## Chat view boundary

`ChatView` remains the integration adapter for existing thread state and resource creation. Compositor mechanics, command transport, focus registration, topology, and geometry live in `apps/web/src/workspace/`. This keeps new window-manager behavior out of the already-large thread component and establishes the seam for extracting more surface ownership later.
