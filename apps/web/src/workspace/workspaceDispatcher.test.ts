import { describe, expect, it, vi } from "vite-plus/test";

import { createWorkspaceDispatcher, WORKSPACE_BLOCKED_FEEDBACK_MS } from "./workspaceDispatcher";
import { createWorkspaceFocusRegistry } from "./workspaceFocusRegistry";
import { createWorkspaceStore } from "./workspaceStore";
import type { WorkspacePaneId, WorkspaceSurfaceId } from "./workspaceTopology";

const createHarness = () => {
  const store = createWorkspaceStore();
  store.enter([
    { kind: "agent", id: "agent" as WorkspaceSurfaceId },
    { kind: "terminal", id: "terminal" as WorkspaceSurfaceId, terminalId: "terminal-1" },
    { kind: "browser", id: "browser" as WorkspaceSurfaceId, tabId: "tab-1" },
    { kind: "file", id: "file" as WorkspaceSurfaceId, relativePath: "src/main.ts" },
  ]);
  const focusRegistry = createWorkspaceFocusRegistry();
  const focused = vi.fn();
  for (const paneId of [
    "workspace-agent",
    "workspace-terminal",
    "workspace-browser",
    "workspace-file",
  ]) {
    focusRegistry.register(paneId as WorkspacePaneId, { focus: () => focused(paneId) });
  }
  return { store, focused, dispatcher: createWorkspaceDispatcher(store, focusRegistry) };
};

describe("workspace dispatcher", () => {
  it("applies twenty rapid directional transitions without remaking topology", () => {
    const { store, focused, dispatcher } = createHarness();
    const topology = store.getSnapshot().topology;
    const startedAt = performance.now();
    for (let index = 0; index < 20; index += 1) {
      const direction = index % 2 === 0 ? "right" : "left";
      expect(
        dispatcher.dispatch({
          origin: "keyboard",
          request: { id: "workspace.pane.focus-direction", input: { direction } },
        }),
      ).toBe(true);
    }
    expect(performance.now() - startedAt).toBeLessThan(8.33);
    expect(store.getSnapshot().topology).toBe(topology);
    expect(focused).toHaveBeenCalledTimes(20);
  });

  it("reports a blocked direction with one bounded state update", () => {
    vi.useFakeTimers();
    const { store, dispatcher } = createHarness();
    let updates = 0;
    store.subscribe(() => updates++);
    dispatcher.dispatch({
      origin: "keyboard",
      request: { id: "workspace.pane.focus-direction", input: { direction: "left" } },
    });
    dispatcher.dispatch({
      origin: "keyboard",
      request: { id: "workspace.pane.focus-direction", input: { direction: "left" } },
    });
    expect(store.getSnapshot().blockedDirection).toBe("left");
    expect(updates).toBe(1);
    vi.advanceTimersByTime(WORKSPACE_BLOCKED_FEEDBACK_MS);
    expect(store.getSnapshot().blockedDirection).toBeNull();
    expect(updates).toBe(2);
    dispatcher.destroy();
    vi.useRealTimers();
  });
});
