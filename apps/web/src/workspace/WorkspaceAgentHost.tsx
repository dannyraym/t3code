import { useMemo, useSyncExternalStore, type ReactNode } from "react";

import { projectWorkspaceRects } from "./workspaceGeometry";
import type { WorkspaceStore } from "./workspaceStore";
import { workspaceLeaves } from "./workspaceTopology";

export function WorkspaceAgentHost({
  store,
  children,
}: {
  readonly store: WorkspaceStore;
  readonly children: ReactNode;
}) {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const placement = useMemo(() => {
    if (!state.topology) return null;
    const pane = workspaceLeaves(state.topology.root).find(
      (entry) => state.topology?.surfaces.get(entry.surfaceId)?.kind === "agent",
    );
    if (!pane) return null;
    const rect = projectWorkspaceRects(state.topology.root).get(pane.id);
    return rect ? { paneId: pane.id, rect } : null;
  }, [state.topology]);

  if (state.mode !== "workspace" || !placement) {
    return <div className="contents">{children}</div>;
  }

  return (
    <div
      className="absolute z-10 flex min-h-0 min-w-0 overflow-hidden"
      data-workspace-agent-host
      style={{
        left: `${placement.rect.x * 100}%`,
        top: `${placement.rect.y * 100}%`,
        width: `${placement.rect.width * 100}%`,
        height: `${placement.rect.height * 100}%`,
      }}
      onPointerDownCapture={() => store.setActivePane(placement.paneId)}
    >
      {children}
    </div>
  );
}
