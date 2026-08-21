import type { WorkspaceActionEnvelope } from "./workspaceAction";
import type { WorkspaceFocusRegistry } from "./workspaceFocusRegistry";
import { findWorkspaceNeighbor, projectWorkspaceRects } from "./workspaceGeometry";
import type { WorkspaceStore } from "./workspaceStore";
import { applyWorkspaceTopology } from "./workspaceTopology";
import type { WorkspacePaneId, WorkspaceSplitId, WorkspaceSurfaceId } from "./workspaceTopology";

export interface WorkspaceDispatcher {
  readonly dispatch: (action: WorkspaceActionEnvelope) => boolean;
  readonly destroy: () => void;
}

export const WORKSPACE_BLOCKED_FEEDBACK_MS = 160;

export function createWorkspaceDispatcher(
  store: WorkspaceStore,
  focusRegistry: WorkspaceFocusRegistry,
): WorkspaceDispatcher {
  let identity = 0;
  let blockedFeedbackTimer: ReturnType<typeof setTimeout> | null = null;
  const nextIdentity = (prefix: string) => `${prefix}-${++identity}`;

  const clearBlockedFeedbackTimer = () => {
    if (blockedFeedbackTimer === null) return;
    clearTimeout(blockedFeedbackTimer);
    blockedFeedbackTimer = null;
  };

  return {
    destroy: clearBlockedFeedbackTimer,
    dispatch: ({ request }) => {
      const state = store.getSnapshot();
      if (state.mode !== "workspace" || !state.topology || !state.activePaneId) return false;

      if (request.id === "workspace.pane.focus-direction") {
        const neighbor = findWorkspaceNeighbor(
          projectWorkspaceRects(state.topology.root),
          state.activePaneId,
          request.input.direction,
        );
        if (neighbor._tag === "blocked") {
          store.setBlockedDirection(request.input.direction);
          clearBlockedFeedbackTimer();
          blockedFeedbackTimer = setTimeout(() => {
            blockedFeedbackTimer = null;
            store.setBlockedDirection(null);
          }, WORKSPACE_BLOCKED_FEEDBACK_MS);
          return true;
        }
        clearBlockedFeedbackTimer();
        store.setActivePane(neighbor.paneId);
        focusRegistry.focus(neighbor.paneId);
        return true;
      }

      if (request.id === "workspace.pane.split") {
        clearBlockedFeedbackTimer();
        const result = applyWorkspaceTopology(state.topology, {
          _tag: "split",
          target: state.activePaneId,
          axis: request.input.axis,
          paneId: nextIdentity("workspace-pane") as WorkspacePaneId,
          splitId: nextIdentity("workspace-split") as WorkspaceSplitId,
          emptySurfaceId: nextIdentity("workspace-empty") as WorkspaceSurfaceId,
        });
        if (!result.ok) return false;
        store.replaceTopology(result.state, result.focusPaneId);
        focusRegistry.focus(result.focusPaneId);
        return true;
      }

      if (request.id === "workspace.pane.close") {
        clearBlockedFeedbackTimer();
        const result = applyWorkspaceTopology(state.topology, {
          _tag: "close",
          target: state.activePaneId,
        });
        if (!result.ok) return false;
        if (result.exitWorkspace) {
          store.exit();
          return true;
        }
        store.replaceTopology(result.state, result.focusPaneId);
        focusRegistry.focus(result.focusPaneId);
        return true;
      }

      return false;
    },
  };
}
