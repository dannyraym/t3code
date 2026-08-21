import type { WorkspacePaneId } from "./workspaceTopology";

export interface WorkspaceFocusHandle {
  readonly focus: () => void | Promise<void>;
}

export interface WorkspaceFocusRegistry {
  readonly register: (paneId: WorkspacePaneId, handle: WorkspaceFocusHandle) => () => void;
  readonly focus: (paneId: WorkspacePaneId) => boolean;
}

export function createWorkspaceFocusRegistry(): WorkspaceFocusRegistry {
  const handles = new Map<WorkspacePaneId, WorkspaceFocusHandle>();
  return {
    register: (paneId, handle) => {
      handles.set(paneId, handle);
      return () => {
        if (handles.get(paneId) === handle) handles.delete(paneId);
      };
    },
    focus: (paneId) => {
      const handle = handles.get(paneId);
      if (!handle) return false;
      void handle.focus();
      return true;
    },
  };
}
