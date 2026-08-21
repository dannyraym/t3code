import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";

import { cn } from "~/lib/utils";

import type { WorkspaceFocusRegistry } from "./workspaceFocusRegistry";
import { projectWorkspaceRects } from "./workspaceGeometry";
import type { WorkspaceStore } from "./workspaceStore";
import { workspaceLeaves } from "./workspaceTopology";
import type { WorkspacePaneId, WorkspaceSurfaceId, WorkspaceSurfaceRef } from "./workspaceTopology";

export interface WorkspaceCanvasProps {
  readonly store: WorkspaceStore;
  readonly focusRegistry: WorkspaceFocusRegistry;
  readonly renderSurface: (surface: WorkspaceSurfaceRef) => ReactNode;
  readonly focusSurface: (
    surface: WorkspaceSurfaceRef,
    fallback: HTMLElement,
  ) => void | Promise<void>;
}

interface WorkspacePaneProps {
  readonly paneId: WorkspacePaneId;
  readonly surface: WorkspaceSurfaceRef;
  readonly active: boolean;
  readonly blocked: boolean;
  readonly style: CSSProperties;
  readonly store: WorkspaceStore;
  readonly focusRegistry: WorkspaceFocusRegistry;
  readonly renderSurface: WorkspaceCanvasProps["renderSurface"];
  readonly focusSurface: WorkspaceCanvasProps["focusSurface"];
}

const WorkspacePaneBody = memo(function WorkspacePaneBody({
  surface,
  renderSurface,
}: Pick<WorkspacePaneProps, "surface" | "renderSurface">) {
  return <>{renderSurface(surface)}</>;
});

const WorkspacePane = memo(function WorkspacePane({
  paneId,
  surface,
  active,
  blocked,
  style,
  store,
  focusRegistry,
  renderSurface,
  focusSurface,
}: WorkspacePaneProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  useEffect(
    () =>
      focusRegistry.register(paneId, {
        focus: () => {
          const root = rootRef.current;
          if (!root) return;
          const lastFocused = lastFocusedRef.current;
          return focusSurface(
            surface,
            lastFocused?.isConnected && root.contains(lastFocused) ? lastFocused : root,
          );
        },
      }),
    [focusRegistry, focusSurface, paneId, surface],
  );

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      aria-label={`${surface.kind} workspace pane`}
      data-workspace-pane={paneId}
      data-workspace-surface={surface.kind}
      data-active={active ? "true" : "false"}
      data-blocked={blocked ? "true" : "false"}
      className={cn(
        "absolute z-20 min-h-0 min-w-0 overflow-hidden border border-border bg-background outline-none",
        surface.kind === "agent" && "pointer-events-none bg-transparent",
        active && "border-accent-foreground/50 ring-1 ring-inset ring-accent-foreground/30",
        blocked && "ring-2 ring-inset ring-destructive/50",
      )}
      style={style}
      onPointerDownCapture={() => store.setActivePane(paneId)}
      onFocusCapture={(event) => {
        if (event.target instanceof HTMLElement && event.target !== rootRef.current) {
          lastFocusedRef.current = event.target;
        }
      }}
    >
      <WorkspacePaneBody surface={surface} renderSurface={renderSurface} />
    </div>
  );
});

export function WorkspaceCanvas({
  store,
  focusRegistry,
  renderSurface,
  focusSurface,
}: WorkspaceCanvasProps) {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const panes = useMemo(() => {
    if (!state.topology) return [];
    const rects = projectWorkspaceRects(state.topology.root);
    return workspaceLeaves(state.topology.root).flatMap((pane) => {
      const surface = state.topology?.surfaces.get(pane.surfaceId);
      const rect = rects.get(pane.id);
      if (!surface || !rect) return [];
      return [{ pane, surface, rect }];
    });
  }, [state.topology]);

  if (state.mode !== "workspace") return null;

  return (
    <div className="absolute inset-0 overflow-hidden" data-workspace-canvas>
      {panes.map(({ pane, surface, rect }) => (
        <WorkspacePane
          key={pane.id}
          paneId={pane.id}
          surface={surface}
          active={state.activePaneId === pane.id}
          blocked={state.activePaneId === pane.id && state.blockedDirection !== null}
          style={{
            left: `${rect.x * 100}%`,
            top: `${rect.y * 100}%`,
            width: `${rect.width * 100}%`,
            height: `${rect.height * 100}%`,
          }}
          store={store}
          focusRegistry={focusRegistry}
          renderSurface={renderSurface}
          focusSurface={focusSurface}
        />
      ))}
    </div>
  );
}

export function workspaceSurfaceId(kind: WorkspaceSurfaceRef["kind"]): WorkspaceSurfaceId {
  return `workspace-surface-${kind}` as WorkspaceSurfaceId;
}
