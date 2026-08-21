import { createInitialWorkspaceTopology } from "./workspaceTopology";
import type {
  WorkspaceDirection,
  WorkspacePaneId,
  WorkspaceSurfaceRef,
  WorkspaceTopologyState,
} from "./workspaceTopology";

export interface WorkspaceStoreState {
  readonly mode: "plain" | "workspace";
  readonly topology: WorkspaceTopologyState | null;
  readonly activePaneId: WorkspacePaneId | null;
  readonly blockedDirection: WorkspaceDirection | null;
}

export interface WorkspaceStore {
  readonly getSnapshot: () => WorkspaceStoreState;
  readonly subscribe: (listener: () => void) => () => void;
  readonly enter: (
    surfaces: readonly [
      WorkspaceSurfaceRef,
      WorkspaceSurfaceRef,
      WorkspaceSurfaceRef,
      WorkspaceSurfaceRef,
    ],
  ) => void;
  readonly exit: () => void;
  readonly replaceTopology: (
    topology: WorkspaceTopologyState,
    activePaneId: WorkspacePaneId,
  ) => void;
  readonly setActivePane: (paneId: WorkspacePaneId) => void;
  readonly setBlockedDirection: (direction: WorkspaceDirection | null) => void;
}

const INITIAL_STATE: WorkspaceStoreState = {
  mode: "plain",
  topology: null,
  activePaneId: null,
  blockedDirection: null,
};

export function createWorkspaceStore(): WorkspaceStore {
  let state = INITIAL_STATE;
  const listeners = new Set<() => void>();
  const publish = (next: WorkspaceStoreState) => {
    if (next === state) return;
    state = next;
    for (const listener of listeners) listener();
  };

  return {
    getSnapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    enter: (surfaces) => {
      const topology = createInitialWorkspaceTopology(surfaces);
      publish({
        mode: "workspace",
        topology,
        activePaneId: "workspace-agent" as WorkspacePaneId,
        blockedDirection: null,
      });
    },
    exit: () => publish(INITIAL_STATE),
    replaceTopology: (topology, activePaneId) =>
      publish({ ...state, topology, activePaneId, blockedDirection: null }),
    setActivePane: (activePaneId) =>
      publish(
        state.activePaneId === activePaneId && state.blockedDirection === null
          ? state
          : { ...state, activePaneId, blockedDirection: null },
      ),
    setBlockedDirection: (blockedDirection) =>
      publish(state.blockedDirection === blockedDirection ? state : { ...state, blockedDirection }),
  };
}
