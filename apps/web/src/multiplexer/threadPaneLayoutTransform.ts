import type { ThreadLayoutPolicy } from "./mainLeftLayoutPolicy";
import {
  threadPaneLeaves,
  validateThreadPaneDocument,
  type ThreadPaneDirection,
  type ThreadPaneDocument,
  type ThreadPaneId,
  type ThreadPaneNode,
  type ThreadSplitId,
  type ThreadSurfaceDescriptor,
} from "./threadPaneDocument";
import {
  findThreadPaneNeighbor,
  projectThreadPaneScene,
  type ThreadPaneScene,
} from "./threadPaneGeometry";

export type ThreadPaneOperation =
  | {
      readonly _tag: "place-surface";
      readonly target: ThreadPaneId;
      readonly paneId: ThreadPaneId;
      readonly splitId: ThreadSplitId;
      readonly surface: ThreadSurfaceDescriptor;
    }
  | { readonly _tag: "focus"; readonly paneId: ThreadPaneId }
  | { readonly _tag: "focus-direction"; readonly direction: ThreadPaneDirection }
  | { readonly _tag: "zoom-toggle"; readonly paneId: ThreadPaneId }
  | {
      readonly _tag: "move-direction";
      readonly paneId: ThreadPaneId;
      readonly direction: ThreadPaneDirection;
    }
  | { readonly _tag: "close"; readonly paneId: ThreadPaneId }
  | { readonly _tag: "resize"; readonly paneId: ThreadPaneId; readonly delta: -0.05 | 0.05 };

export interface ThreadPaneTransition {
  readonly before: ThreadPaneScene;
  readonly after: ThreadPaneScene;
  readonly retainedPaneIds: ReadonlyArray<ThreadPaneId>;
  readonly enteredPaneIds: ReadonlyArray<ThreadPaneId>;
  readonly exitedPaneIds: ReadonlyArray<ThreadPaneId>;
}
export interface AppliedThreadPaneOperation {
  readonly document: ThreadPaneDocument;
  readonly changed: boolean;
  readonly focusPaneId: ThreadPaneId;
  readonly detachedSurface: ThreadSurfaceDescriptor | null;
  readonly transition: ThreadPaneTransition;
}
export type ThreadPaneOperationResult =
  | { readonly ok: true; readonly value: AppliedThreadPaneOperation }
  | {
      readonly ok: false;
      readonly failure: "blocked" | "pane-not-found" | "last-agent-pane" | "invalid-document";
    };

function removeLeaf(node: ThreadPaneNode, paneId: ThreadPaneId): ThreadPaneNode | null {
  if (node._tag === "leaf") return node.id === paneId ? null : node;
  const first = removeLeaf(node.first, paneId);
  if (!first) return node.second;
  const second = removeLeaf(node.second, paneId);
  if (!second) return node.first;
  return first === node.first && second === node.second ? node : { ...node, first, second };
}

const transitionFor = (before: ThreadPaneScene, after: ThreadPaneScene): ThreadPaneTransition => {
  const beforeIds = new Set(before.items.map((item) => item.paneId));
  const afterIds = new Set(after.items.map((item) => item.paneId));
  return {
    before,
    after,
    retainedPaneIds: after.items
      .filter((item) => beforeIds.has(item.paneId))
      .map((item) => item.paneId),
    enteredPaneIds: after.items
      .filter((item) => !beforeIds.has(item.paneId))
      .map((item) => item.paneId),
    exitedPaneIds: before.items
      .filter((item) => !afterIds.has(item.paneId))
      .map((item) => item.paneId),
  };
};

export function applyThreadPaneOperation(
  document: ThreadPaneDocument,
  operation: ThreadPaneOperation,
  policy: ThreadLayoutPolicy,
): ThreadPaneOperationResult {
  if (!validateThreadPaneDocument(document).ok) return { ok: false, failure: "invalid-document" };
  const leaves = threadPaneLeaves(document.root);
  const before = projectThreadPaneScene(document);
  let next = document;
  let detachedSurface: ThreadSurfaceDescriptor | null = null;

  switch (operation._tag) {
    case "place-surface": {
      if (!leaves.some((leaf) => leaf.id === operation.target))
        return { ok: false, failure: "pane-not-found" };
      const pane = { _tag: "leaf" as const, id: operation.paneId, surfaceId: operation.surface.id };
      next = {
        ...document,
        root: policy.place(document.root, operation.target, pane, { splitId: operation.splitId }),
        surfaces: [...document.surfaces, operation.surface],
        activePaneId: operation.paneId,
        zoomedPaneId: null,
      };
      break;
    }
    case "focus":
      if (!leaves.some((leaf) => leaf.id === operation.paneId))
        return { ok: false, failure: "pane-not-found" };
      next =
        document.activePaneId === operation.paneId
          ? document
          : { ...document, activePaneId: operation.paneId };
      break;
    case "focus-direction": {
      const neighbor = findThreadPaneNeighbor(before, document.activePaneId, operation.direction);
      if (neighbor._tag === "blocked") return { ok: false, failure: "blocked" };
      next = { ...document, activePaneId: neighbor.paneId };
      break;
    }
    case "zoom-toggle":
      if (!leaves.some((leaf) => leaf.id === operation.paneId))
        return { ok: false, failure: "pane-not-found" };
      next = {
        ...document,
        activePaneId: operation.paneId,
        zoomedPaneId: document.zoomedPaneId === operation.paneId ? null : operation.paneId,
      };
      break;
    case "move-direction": {
      if (!leaves.some((leaf) => leaf.id === operation.paneId))
        return { ok: false, failure: "pane-not-found" };
      const root = policy.move(document.root, operation.paneId, operation.direction);
      if (!root) return { ok: false, failure: "blocked" };
      next = { ...document, root, activePaneId: operation.paneId };
      break;
    }
    case "close": {
      const leaf = leaves.find((entry) => entry.id === operation.paneId);
      if (!leaf) return { ok: false, failure: "pane-not-found" };
      const surface = document.surfaces.find((entry) => entry.id === leaf.surfaceId);
      if (!surface) return { ok: false, failure: "invalid-document" };
      if (surface.resource.kind === "agent") return { ok: false, failure: "last-agent-pane" };
      const root = removeLeaf(document.root, operation.paneId);
      if (!root) return { ok: false, failure: "last-agent-pane" };
      const reflowed = policy.reflowAfterClose(root);
      const remaining = threadPaneLeaves(reflowed);
      next = {
        ...document,
        root: reflowed,
        surfaces: document.surfaces.filter((entry) => entry.id !== surface.id),
        activePaneId: remaining[0]!.id,
        zoomedPaneId: document.zoomedPaneId === operation.paneId ? null : document.zoomedPaneId,
      };
      detachedSurface = surface;
      break;
    }
    case "resize": {
      const root = policy.resize(document.root, operation.paneId, operation.delta);
      if (!root) return { ok: false, failure: "blocked" };
      next = { ...document, root };
      break;
    }
  }

  const changed = next !== document;
  if (changed) next = { ...next, revision: document.revision + 1 };
  if (!validateThreadPaneDocument(next).ok) return { ok: false, failure: "invalid-document" };
  const after = projectThreadPaneScene(next);
  return {
    ok: true,
    value: {
      document: next,
      changed,
      focusPaneId: next.activePaneId,
      detachedSurface,
      transition: transitionFor(before, after),
    },
  };
}
