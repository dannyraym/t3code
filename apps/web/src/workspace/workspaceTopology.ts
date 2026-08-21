export type WorkspacePaneId = string & { readonly WorkspacePaneId: unique symbol };
export type WorkspaceSplitId = string & { readonly WorkspaceSplitId: unique symbol };
export type WorkspaceSurfaceId = string & { readonly WorkspaceSurfaceId: unique symbol };

export type WorkspaceAxis = "x" | "y";
export type WorkspaceDirection = "left" | "down" | "up" | "right";

export type WorkspaceSurfaceRef =
  | { readonly kind: "agent"; readonly id: WorkspaceSurfaceId }
  | {
      readonly kind: "terminal";
      readonly id: WorkspaceSurfaceId;
      readonly terminalId: string | null;
    }
  | {
      readonly kind: "browser";
      readonly id: WorkspaceSurfaceId;
      readonly tabId: string | null;
    }
  | {
      readonly kind: "file";
      readonly id: WorkspaceSurfaceId;
      readonly relativePath: string | null;
    }
  | { readonly kind: "empty"; readonly id: WorkspaceSurfaceId };

export interface WorkspaceLeaf {
  readonly _tag: "leaf";
  readonly id: WorkspacePaneId;
  readonly surfaceId: WorkspaceSurfaceId;
}

export interface WorkspaceSplit {
  readonly _tag: "split";
  readonly id: WorkspaceSplitId;
  readonly axis: WorkspaceAxis;
  readonly ratio: 0.5;
  readonly first: WorkspaceNode;
  readonly second: WorkspaceNode;
}

export type WorkspaceNode = WorkspaceLeaf | WorkspaceSplit;

export interface WorkspaceTopologyState {
  readonly root: WorkspaceNode;
  readonly surfaces: ReadonlyMap<WorkspaceSurfaceId, WorkspaceSurfaceRef>;
}

export type WorkspaceTopologyOperation =
  | {
      readonly _tag: "split";
      readonly target: WorkspacePaneId;
      readonly axis: WorkspaceAxis;
      readonly paneId: WorkspacePaneId;
      readonly splitId: WorkspaceSplitId;
      readonly emptySurfaceId: WorkspaceSurfaceId;
    }
  | { readonly _tag: "close"; readonly target: WorkspacePaneId };

export type WorkspaceTopologyResult =
  | {
      readonly ok: true;
      readonly state: WorkspaceTopologyState;
      readonly focusPaneId: WorkspacePaneId;
      readonly exitWorkspace: boolean;
    }
  | { readonly ok: false; readonly reason: "pane-not-found" };

const leaf = (id: string, surfaceId: WorkspaceSurfaceId): WorkspaceLeaf => ({
  _tag: "leaf",
  id: id as WorkspacePaneId,
  surfaceId,
});

export function createInitialWorkspaceTopology(
  surfaces: readonly [
    WorkspaceSurfaceRef,
    WorkspaceSurfaceRef,
    WorkspaceSurfaceRef,
    WorkspaceSurfaceRef,
  ],
): WorkspaceTopologyState {
  const [agent, terminal, browser, file] = surfaces;
  return {
    root: {
      _tag: "split",
      id: "workspace-root" as WorkspaceSplitId,
      axis: "y",
      ratio: 0.5,
      first: {
        _tag: "split",
        id: "workspace-top" as WorkspaceSplitId,
        axis: "x",
        ratio: 0.5,
        first: leaf("workspace-agent", agent.id),
        second: leaf("workspace-terminal", terminal.id),
      },
      second: {
        _tag: "split",
        id: "workspace-bottom" as WorkspaceSplitId,
        axis: "x",
        ratio: 0.5,
        first: leaf("workspace-browser", browser.id),
        second: leaf("workspace-file", file.id),
      },
    },
    surfaces: new Map(surfaces.map((surface) => [surface.id, surface])),
  };
}

export function workspaceLeaves(root: WorkspaceNode): ReadonlyArray<WorkspaceLeaf> {
  if (root._tag === "leaf") return [root];
  return [...workspaceLeaves(root.first), ...workspaceLeaves(root.second)];
}

function replaceLeaf(
  node: WorkspaceNode,
  target: WorkspacePaneId,
  replacement: (leaf: WorkspaceLeaf) => WorkspaceNode,
): { readonly found: boolean; readonly node: WorkspaceNode } {
  if (node._tag === "leaf") {
    return node.id === target ? { found: true, node: replacement(node) } : { found: false, node };
  }
  const first = replaceLeaf(node.first, target, replacement);
  if (first.found) return { found: true, node: { ...node, first: first.node } };
  const second = replaceLeaf(node.second, target, replacement);
  return second.found
    ? { found: true, node: { ...node, second: second.node } }
    : { found: false, node };
}

function removeLeaf(
  node: WorkspaceNode,
  target: WorkspacePaneId,
): { readonly found: boolean; readonly node: WorkspaceNode | null } {
  if (node._tag === "leaf") {
    return node.id === target ? { found: true, node: null } : { found: false, node };
  }
  const first = removeLeaf(node.first, target);
  if (first.found)
    return { found: true, node: first.node ? { ...node, first: first.node } : node.second };
  const second = removeLeaf(node.second, target);
  return second.found
    ? { found: true, node: second.node ? { ...node, second: second.node } : node.first }
    : { found: false, node };
}

export function applyWorkspaceTopology(
  state: WorkspaceTopologyState,
  operation: WorkspaceTopologyOperation,
): WorkspaceTopologyResult {
  if (operation._tag === "split") {
    const nextSurface: WorkspaceSurfaceRef = { kind: "empty", id: operation.emptySurfaceId };
    const replaced = replaceLeaf(state.root, operation.target, (target) => ({
      _tag: "split",
      id: operation.splitId,
      axis: operation.axis,
      ratio: 0.5,
      first: target,
      second: leaf(operation.paneId, operation.emptySurfaceId),
    }));
    if (!replaced.found) return { ok: false, reason: "pane-not-found" };
    return {
      ok: true,
      state: {
        root: replaced.node,
        surfaces: new Map(state.surfaces).set(nextSurface.id, nextSurface),
      },
      focusPaneId: operation.paneId,
      exitWorkspace: false,
    };
  }

  const target = workspaceLeaves(state.root).find((entry) => entry.id === operation.target);
  if (!target) return { ok: false, reason: "pane-not-found" };
  const removed = removeLeaf(state.root, operation.target);
  if (!removed.found) return { ok: false, reason: "pane-not-found" };
  if (!removed.node) {
    return {
      ok: true,
      state,
      focusPaneId: operation.target,
      exitWorkspace: true,
    };
  }
  const surfaces = new Map(state.surfaces);
  surfaces.delete(target.surfaceId);
  const nextState = { root: removed.node, surfaces };
  const nextFocus = workspaceLeaves(nextState.root)[0]?.id ?? operation.target;
  return { ok: true, state: nextState, focusPaneId: nextFocus, exitWorkspace: false };
}
