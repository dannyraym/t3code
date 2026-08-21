import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts";

export type ThreadPaneId = string & { readonly ThreadPaneId: unique symbol };
export type ThreadSplitId = string & { readonly ThreadSplitId: unique symbol };
export type ThreadSurfaceId = string & { readonly ThreadSurfaceId: unique symbol };
export type EditorBufferId = string & { readonly EditorBufferId: unique symbol };
export type ThreadPaneAxis = "x" | "y";
export type ThreadPaneDirection = "left" | "down" | "up" | "right";
export type ThreadPaneSplitIntent = "auto" | ThreadPaneDirection;
export type ThreadPaneLayoutPolicy =
  | "manual"
  | "dwindle"
  | "master-stack"
  | "scrolling-tape"
  | "monocle"
  | "all-horizontal"
  | "all-vertical";
export type ThreadPaneClosePolicy = "detach" | "close-resource";

export const THREAD_PANE_LAYOUT_POLICIES = [
  "manual",
  "dwindle",
  "master-stack",
  "scrolling-tape",
  "monocle",
  "all-horizontal",
  "all-vertical",
] as const satisfies ReadonlyArray<ThreadPaneLayoutPolicy>;

export interface ThreadPaneSettings {
  readonly innerGapPx: number;
  readonly outerGapPx: number;
}

export type ThreadPaneResourceRef =
  | { readonly kind: "agent"; readonly threadRef: ScopedThreadRef }
  | { readonly kind: "terminal"; readonly threadRef: ScopedThreadRef; readonly terminalId: string }
  | { readonly kind: "browser"; readonly threadRef: ScopedThreadRef; readonly tabId: string }
  | {
      readonly kind: "auxiliary";
      readonly threadRef: ScopedThreadRef;
      readonly rightPanelSurfaceId: string;
    }
  | {
      readonly kind: "file";
      readonly projectRef: ScopedProjectRef;
      readonly relativePath: string;
      readonly bufferId: EditorBufferId;
    };

export interface ThreadSurfaceDescriptor {
  readonly id: ThreadSurfaceId;
  readonly resource: ThreadPaneResourceRef;
  readonly closePolicy: ThreadPaneClosePolicy;
}

export interface ThreadPaneLeaf {
  readonly _tag: "leaf";
  readonly id: ThreadPaneId;
  readonly surfaceId: ThreadSurfaceId;
}

export interface ThreadPaneSplitV1 {
  readonly _tag: "split";
  readonly id: ThreadSplitId;
  readonly axis: ThreadPaneAxis;
  readonly ratio: number;
  readonly first: ThreadPaneNodeV1;
  readonly second: ThreadPaneNodeV1;
}

export type ThreadPaneNodeV1 = ThreadPaneLeaf | ThreadPaneSplitV1;

export interface ThreadPaneSplit {
  readonly _tag: "split";
  readonly id: ThreadSplitId;
  readonly axis: ThreadPaneAxis;
  readonly intent: ThreadPaneSplitIntent;
  readonly ratio: number;
  readonly first: ThreadPaneNode;
  readonly second: ThreadPaneNode;
}

export type ThreadPaneNode = ThreadPaneLeaf | ThreadPaneSplit;

export interface ThreadPaneDocumentV1 {
  readonly schemaVersion: 1;
  readonly revision: number;
  readonly projectRef: ScopedProjectRef;
  readonly threadRef: ScopedThreadRef;
  readonly layoutPolicy: "main-left";
  readonly root: ThreadPaneNodeV1;
  readonly surfaces: ReadonlyArray<ThreadSurfaceDescriptor>;
  readonly activePaneId: ThreadPaneId;
  readonly zoomedPaneId: ThreadPaneId | null;
}

export interface ThreadPaneDocumentV2 {
  readonly schemaVersion: 2;
  readonly revision: number;
  readonly projectRef: ScopedProjectRef;
  readonly threadRef: ScopedThreadRef;
  readonly layoutPolicy: ThreadPaneLayoutPolicy;
  readonly settings: ThreadPaneSettings;
  readonly scrollingOffsetPx: number;
  readonly root: ThreadPaneNode;
  readonly surfaces: ReadonlyArray<ThreadSurfaceDescriptor>;
  readonly activePaneId: ThreadPaneId;
  readonly zoomedPaneId: ThreadPaneId | null;
}

export type ThreadPaneDocument = ThreadPaneDocumentV2;
export type ThreadPaneDocumentFailure =
  | "invalid-version"
  | "invalid-revision"
  | "invalid-policy"
  | "invalid-settings"
  | "invalid-scroll-offset"
  | "duplicate-identity"
  | "missing-pane"
  | "missing-surface"
  | "duplicate-resource-presenter"
  | "invalid-ratio"
  | "thread-scope-mismatch";

const scopedKey = (ref: ScopedProjectRef | ScopedThreadRef): string => JSON.stringify(ref);

export function threadPaneResourceKey(resource: ThreadPaneResourceRef): string {
  switch (resource.kind) {
    case "agent":
      return `agent:${scopedKey(resource.threadRef)}`;
    case "terminal":
      return `terminal:${scopedKey(resource.threadRef)}:${resource.terminalId}`;
    case "browser":
      return `browser:${scopedKey(resource.threadRef)}:${resource.tabId}`;
    case "auxiliary":
      return `auxiliary:${scopedKey(resource.threadRef)}:${resource.rightPanelSurfaceId}`;
    case "file":
      return `file:${scopedKey(resource.projectRef)}:${resource.bufferId}`;
  }
}

export function createInitialThreadPaneDocument(input: {
  readonly projectRef: ScopedProjectRef;
  readonly threadRef: ScopedThreadRef;
  readonly agentPaneId: ThreadPaneId;
  readonly agentSurfaceId: ThreadSurfaceId;
}): ThreadPaneDocumentV2 {
  return {
    schemaVersion: 2,
    revision: 0,
    projectRef: input.projectRef,
    threadRef: input.threadRef,
    layoutPolicy: "manual",
    settings: { innerGapPx: 8, outerGapPx: 8 },
    scrollingOffsetPx: 0,
    root: { _tag: "leaf", id: input.agentPaneId, surfaceId: input.agentSurfaceId },
    surfaces: [
      {
        id: input.agentSurfaceId,
        resource: { kind: "agent", threadRef: input.threadRef },
        closePolicy: "detach",
      },
    ],
    activePaneId: input.agentPaneId,
    zoomedPaneId: null,
  };
}

export function threadPaneLeaves(
  root: ThreadPaneNode | ThreadPaneNodeV1,
): ReadonlyArray<ThreadPaneLeaf> {
  return root._tag === "leaf"
    ? [root]
    : [...threadPaneLeaves(root.first), ...threadPaneLeaves(root.second)];
}

const migrateNode = (node: ThreadPaneNodeV1): ThreadPaneNode =>
  node._tag === "leaf"
    ? node
    : {
        ...node,
        intent: node.axis === "x" ? "right" : "down",
        first: migrateNode(node.first),
        second: migrateNode(node.second),
      };

export function migrateThreadPaneDocument(
  input: ThreadPaneDocumentV1 | ThreadPaneDocumentV2,
):
  | { readonly ok: true; readonly document: ThreadPaneDocumentV2 }
  | { readonly ok: false; readonly failure: ThreadPaneDocumentFailure } {
  if (input.schemaVersion !== 1 && input.schemaVersion !== 2) {
    return { ok: false, failure: "invalid-version" };
  }
  const document: ThreadPaneDocumentV2 =
    input.schemaVersion === 2
      ? input
      : {
          ...input,
          schemaVersion: 2,
          layoutPolicy: "manual",
          settings: { innerGapPx: 8, outerGapPx: 8 },
          scrollingOffsetPx: 0,
          root: migrateNode(input.root),
        };
  const valid = validateThreadPaneDocument(document);
  return valid.ok ? { ok: true, document } : valid;
}

function collectNodeIds(root: ThreadPaneNode, target: string[]): void {
  target.push(root.id);
  if (root._tag === "split") {
    collectNodeIds(root.first, target);
    collectNodeIds(root.second, target);
  }
}

function hasInvalidRatio(root: ThreadPaneNode): boolean {
  if (root._tag === "leaf") return false;
  return (
    !Number.isFinite(root.ratio) ||
    root.ratio < 0.15 ||
    root.ratio > 0.85 ||
    hasInvalidRatio(root.first) ||
    hasInvalidRatio(root.second)
  );
}

export function validateThreadPaneDocument(
  document: ThreadPaneDocumentV2,
): { readonly ok: true } | { readonly ok: false; readonly failure: ThreadPaneDocumentFailure } {
  if (document.schemaVersion !== 2) return { ok: false, failure: "invalid-version" };
  if (!Number.isInteger(document.revision) || document.revision < 0) {
    return { ok: false, failure: "invalid-revision" };
  }
  if (!THREAD_PANE_LAYOUT_POLICIES.includes(document.layoutPolicy)) {
    return { ok: false, failure: "invalid-policy" };
  }
  if (
    !Number.isInteger(document.settings.innerGapPx) ||
    document.settings.innerGapPx < 0 ||
    document.settings.innerGapPx > 48 ||
    !Number.isInteger(document.settings.outerGapPx) ||
    document.settings.outerGapPx < 0 ||
    document.settings.outerGapPx > 48
  ) {
    return { ok: false, failure: "invalid-settings" };
  }
  if (!Number.isFinite(document.scrollingOffsetPx) || document.scrollingOffsetPx < 0) {
    return { ok: false, failure: "invalid-scroll-offset" };
  }
  if (hasInvalidRatio(document.root)) return { ok: false, failure: "invalid-ratio" };

  const leaves = threadPaneLeaves(document.root);
  const nodeIds: string[] = [];
  collectNodeIds(document.root, nodeIds);
  const surfaceIds = document.surfaces.map((surface) => surface.id);
  if (new Set(nodeIds).size !== nodeIds.length || new Set(surfaceIds).size !== surfaceIds.length) {
    return { ok: false, failure: "duplicate-identity" };
  }
  if (!leaves.some((leaf) => leaf.id === document.activePaneId)) {
    return { ok: false, failure: "missing-pane" };
  }
  if (document.zoomedPaneId && !leaves.some((leaf) => leaf.id === document.zoomedPaneId)) {
    return { ok: false, failure: "missing-pane" };
  }
  const presentedSurfaceIds = leaves.map((leaf) => leaf.surfaceId);
  if (
    new Set(presentedSurfaceIds).size !== presentedSurfaceIds.length ||
    presentedSurfaceIds.length !== surfaceIds.length ||
    presentedSurfaceIds.some((id) => !surfaceIds.includes(id))
  ) {
    return { ok: false, failure: "missing-surface" };
  }
  const resources = document.surfaces.map((surface) => threadPaneResourceKey(surface.resource));
  if (new Set(resources).size !== resources.length) {
    return { ok: false, failure: "duplicate-resource-presenter" };
  }
  const agents = document.surfaces.filter((surface) => surface.resource.kind === "agent");
  if (
    agents.length !== 1 ||
    agents[0]?.resource.kind !== "agent" ||
    scopedKey(agents[0].resource.threadRef) !== scopedKey(document.threadRef)
  ) {
    return { ok: false, failure: "thread-scope-mismatch" };
  }
  for (const surface of document.surfaces) {
    const resource = surface.resource;
    if (
      (resource.kind === "terminal" ||
        resource.kind === "browser" ||
        resource.kind === "auxiliary") &&
      scopedKey(resource.threadRef) !== scopedKey(document.threadRef)
    ) {
      return { ok: false, failure: "thread-scope-mismatch" };
    }
    if (
      resource.kind === "file" &&
      scopedKey(resource.projectRef) !== scopedKey(document.projectRef)
    ) {
      return { ok: false, failure: "thread-scope-mismatch" };
    }
  }
  return { ok: true };
}
