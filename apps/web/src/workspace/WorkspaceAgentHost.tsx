import { useMemo, useSyncExternalStore, type CSSProperties } from "react";

import { projectWorkspaceRects } from "./workspaceGeometry";
import type { WorkspaceStore } from "./workspaceStore";
import { workspaceLeaves, type WorkspacePaneId } from "./workspaceTopology";

export type WorkspaceAgentPlacement =
  | { readonly mode: "plain" }
  | { readonly mode: "hidden" }
  | {
      readonly mode: "placed";
      readonly paneId: WorkspacePaneId;
      readonly style: CSSProperties;
    };

export function useWorkspaceAgentPlacement(store: WorkspaceStore): WorkspaceAgentPlacement {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return useMemo(() => {
    if (state.mode !== "workspace") return { mode: "plain" };
    if (!state.topology) return { mode: "hidden" };
    const pane = workspaceLeaves(state.topology.root).find(
      (entry) => state.topology?.surfaces.get(entry.surfaceId)?.kind === "agent",
    );
    if (!pane) return { mode: "hidden" };
    const rect = projectWorkspaceRects(state.topology.root).get(pane.id);
    if (!rect) return { mode: "hidden" };
    return {
      mode: "placed",
      paneId: pane.id,
      style: {
        left: `${rect.x * 100}%`,
        top: `${rect.y * 100}%`,
        width: `${rect.width * 100}%`,
        height: `${rect.height * 100}%`,
      },
    };
  }, [state.mode, state.topology]);
}
