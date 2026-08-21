import {
  threadPaneLeaves,
  validateThreadPaneDocument,
  type ThreadPaneDirection,
  type ThreadPaneDocument,
  type ThreadPaneId,
  type ThreadPaneLayoutPolicy,
  type ThreadPaneNode,
  type ThreadPaneSettings,
  type ThreadPaneSplitIntent,
  type ThreadSplitId,
  type ThreadSurfaceDescriptor,
} from "./threadPaneDocument";
import {
  findThreadPaneNeighbor,
  projectThreadPaneScene,
  resolveThreadPaneSplitIntent,
  type ThreadPaneScene,
} from "./threadPaneGeometry";

export type ThreadPaneOperation =
  | {
      readonly _tag: "place-surface";
      readonly target: ThreadPaneId;
      readonly paneId: ThreadPaneId;
      readonly splitId: ThreadSplitId;
      readonly intent: ThreadPaneSplitIntent;
      readonly surface: ThreadSurfaceDescriptor;
    }
  | { readonly _tag: "focus"; readonly paneId: ThreadPaneId }
  | { readonly _tag: "focus-direction"; readonly direction: ThreadPaneDirection }
  | { readonly _tag: "zoom-toggle"; readonly paneId: ThreadPaneId }
  | { readonly _tag: "set-policy"; readonly policy: ThreadPaneLayoutPolicy }
  | { readonly _tag: "flip-active-split"; readonly paneId: ThreadPaneId }
  | {
      readonly _tag: "swap-direction";
      readonly paneId: ThreadPaneId;
      readonly direction: ThreadPaneDirection;
    }
  | {
      readonly _tag: "reparent-direction";
      readonly paneId: ThreadPaneId;
      readonly direction: ThreadPaneDirection;
      readonly splitId: ThreadSplitId;
    }
  | {
      readonly _tag: "resize-direction";
      readonly paneId: ThreadPaneId;
      readonly direction: ThreadPaneDirection;
      readonly delta: number;
    }
  | { readonly _tag: "set-ratio"; readonly splitId: ThreadSplitId; readonly ratio: number }
  | { readonly _tag: "set-gaps"; readonly settings: ThreadPaneSettings }
  | { readonly _tag: "scroll-tape"; readonly deltaPx: number }
  | { readonly _tag: "close"; readonly paneId: ThreadPaneId };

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
      readonly failure:
        | "blocked"
        | "pane-not-found"
        | "split-not-found"
        | "last-agent-pane"
        | "invalid-document";
    };

const contains = (node: ThreadPaneNode, paneId: ThreadPaneId): boolean =>
  node._tag === "leaf"
    ? node.id === paneId
    : contains(node.first, paneId) || contains(node.second, paneId);

const replaceNode = (
  node: ThreadPaneNode,
  id: ThreadPaneId | ThreadSplitId,
  replacement: ThreadPaneNode,
): ThreadPaneNode => {
  if (node.id === id) return replacement;
  if (node._tag === "leaf") return node;
  const first = replaceNode(node.first, id, replacement);
  const second = replaceNode(node.second, id, replacement);
  return first === node.first && second === node.second ? node : { ...node, first, second };
};

const mapNode = (
  node: ThreadPaneNode,
  update: (node: ThreadPaneNode) => ThreadPaneNode,
): ThreadPaneNode => {
  if (node._tag === "leaf") return update(node);
  const first = mapNode(node.first, update);
  const second = mapNode(node.second, update);
  return update(first === node.first && second === node.second ? node : { ...node, first, second });
};

const removeLeaf = (node: ThreadPaneNode, paneId: ThreadPaneId): ThreadPaneNode | null => {
  if (node._tag === "leaf") return node.id === paneId ? null : node;
  const first = removeLeaf(node.first, paneId);
  const second = removeLeaf(node.second, paneId);
  if (!first) return second;
  if (!second) return first;
  return first === node.first && second === node.second ? node : { ...node, first, second };
};

const pathToPane = (
  node: ThreadPaneNode,
  paneId: ThreadPaneId,
  path: ReadonlyArray<Extract<ThreadPaneNode, { readonly _tag: "split" }>> = [],
): ReadonlyArray<Extract<ThreadPaneNode, { readonly _tag: "split" }>> | null => {
  if (node._tag === "leaf") return node.id === paneId ? path : null;
  return (
    pathToPane(node.first, paneId, [...path, node]) ??
    pathToPane(node.second, paneId, [...path, node])
  );
};

const oppositeIntent = (intent: ThreadPaneSplitIntent): ThreadPaneSplitIntent => {
  if (intent === "left") return "right";
  if (intent === "right") return "left";
  if (intent === "up") return "down";
  if (intent === "down") return "up";
  return "auto";
};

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

const isManualPolicy = (document: ThreadPaneDocument): boolean =>
  document.layoutPolicy === "manual" || document.layoutPolicy === "dwindle";

export function applyThreadPaneOperation(
  document: ThreadPaneDocument,
  operation: ThreadPaneOperation,
  scene: ThreadPaneScene,
): ThreadPaneOperationResult {
  if (!validateThreadPaneDocument(document).ok) return { ok: false, failure: "invalid-document" };
  const leaves = threadPaneLeaves(document.root);
  let next = document;
  let detachedSurface: ThreadSurfaceDescriptor | null = null;

  switch (operation._tag) {
    case "place-surface": {
      const target = leaves.find((leaf) => leaf.id === operation.target);
      if (!target) return { ok: false, failure: "pane-not-found" };
      const resolvedIntent = resolveThreadPaneSplitIntent(scene, target.id, operation.intent);
      const before = resolvedIntent === "left" || resolvedIntent === "up";
      const pane = { _tag: "leaf" as const, id: operation.paneId, surfaceId: operation.surface.id };
      const split: ThreadPaneNode = {
        _tag: "split",
        id: operation.splitId,
        axis: resolvedIntent === "left" || resolvedIntent === "right" ? "x" : "y",
        intent: operation.intent === "auto" ? "auto" : resolvedIntent,
        ratio: 0.5,
        first: before ? pane : target,
        second: before ? target : pane,
      };
      next = {
        ...document,
        root: replaceNode(document.root, target.id, split),
        surfaces: [...document.surfaces, operation.surface],
        activePaneId: operation.paneId,
        zoomedPaneId: null,
      };
      break;
    }
    case "focus":
      if (!leaves.some((leaf) => leaf.id === operation.paneId)) {
        return { ok: false, failure: "pane-not-found" };
      }
      next =
        document.activePaneId === operation.paneId
          ? document
          : { ...document, activePaneId: operation.paneId };
      break;
    case "focus-direction": {
      const neighbor = findThreadPaneNeighbor(scene, document.activePaneId, operation.direction);
      if (neighbor._tag === "blocked") return { ok: false, failure: "blocked" };
      next = { ...document, activePaneId: neighbor.paneId };
      break;
    }
    case "zoom-toggle":
      if (!leaves.some((leaf) => leaf.id === operation.paneId)) {
        return { ok: false, failure: "pane-not-found" };
      }
      next = {
        ...document,
        activePaneId: operation.paneId,
        zoomedPaneId: document.zoomedPaneId === operation.paneId ? null : operation.paneId,
      };
      break;
    case "set-policy":
      next =
        document.layoutPolicy === operation.policy
          ? document
          : { ...document, layoutPolicy: operation.policy };
      break;
    case "flip-active-split": {
      const path = pathToPane(document.root, operation.paneId);
      const split = path?.at(-1);
      if (!path) return { ok: false, failure: "pane-not-found" };
      if (!split) return { ok: false, failure: "blocked" };
      next = {
        ...document,
        root: replaceNode(document.root, split.id, {
          ...split,
          ratio: 1 - split.ratio,
          intent: oppositeIntent(split.intent),
          first: split.second,
          second: split.first,
        }),
      };
      break;
    }
    case "swap-direction": {
      if (!leaves.some((leaf) => leaf.id === operation.paneId)) {
        return { ok: false, failure: "pane-not-found" };
      }
      const neighbor = findThreadPaneNeighbor(scene, operation.paneId, operation.direction);
      if (neighbor._tag === "blocked") return { ok: false, failure: "blocked" };
      const source = leaves.find((leaf) => leaf.id === operation.paneId)!;
      const destination = leaves.find((leaf) => leaf.id === neighbor.paneId)!;
      next = {
        ...document,
        root: mapNode(document.root, (node) => {
          if (node.id === source.id) return destination;
          if (node.id === destination.id) return source;
          return node;
        }),
        activePaneId: operation.paneId,
      };
      break;
    }
    case "reparent-direction": {
      const source = leaves.find((leaf) => leaf.id === operation.paneId);
      if (!source) return { ok: false, failure: "pane-not-found" };
      const neighbor = findThreadPaneNeighbor(scene, operation.paneId, operation.direction);
      if (neighbor._tag === "blocked") return { ok: false, failure: "blocked" };
      const detached = removeLeaf(document.root, source.id);
      if (!detached) return { ok: false, failure: "blocked" };
      const destination = threadPaneLeaves(detached).find((leaf) => leaf.id === neighbor.paneId);
      if (!destination) return { ok: false, failure: "pane-not-found" };
      const before = operation.direction === "left" || operation.direction === "up";
      const split: ThreadPaneNode = {
        _tag: "split",
        id: operation.splitId,
        axis: operation.direction === "left" || operation.direction === "right" ? "x" : "y",
        intent: operation.direction,
        ratio: 0.5,
        first: before ? source : destination,
        second: before ? destination : source,
      };
      next = {
        ...document,
        root: replaceNode(detached, destination.id, split),
        activePaneId: source.id,
      };
      break;
    }
    case "resize-direction": {
      if (!isManualPolicy(document)) return { ok: false, failure: "blocked" };
      const path = pathToPane(document.root, operation.paneId);
      if (!path) return { ok: false, failure: "pane-not-found" };
      const axis = operation.direction === "left" || operation.direction === "right" ? "x" : "y";
      const split = [...path].reverse().find((entry) => entry.axis === axis);
      if (!split) return { ok: false, failure: "blocked" };
      const sign = operation.direction === "right" || operation.direction === "down" ? 1 : -1;
      const ratio = Math.max(0.15, Math.min(0.85, split.ratio + Math.abs(operation.delta) * sign));
      if (ratio === split.ratio) return { ok: false, failure: "blocked" };
      next = {
        ...document,
        root: replaceNode(document.root, split.id, { ...split, ratio }),
      };
      break;
    }
    case "set-ratio": {
      if (!isManualPolicy(document)) return { ok: false, failure: "blocked" };
      let found = false;
      const ratio = Math.max(0.15, Math.min(0.85, operation.ratio));
      const root = mapNode(document.root, (node) => {
        if (node._tag !== "split" || node.id !== operation.splitId) return node;
        found = true;
        return node.ratio === ratio ? node : { ...node, ratio };
      });
      if (!found) return { ok: false, failure: "split-not-found" };
      next = root === document.root ? document : { ...document, root };
      break;
    }
    case "set-gaps":
      next =
        document.settings.innerGapPx === operation.settings.innerGapPx &&
        document.settings.outerGapPx === operation.settings.outerGapPx
          ? document
          : { ...document, settings: operation.settings };
      break;
    case "scroll-tape": {
      if (document.layoutPolicy !== "scrolling-tape") return { ok: false, failure: "blocked" };
      const maximum = Math.max(0, scene.extent.width - scene.viewport.widthPx);
      const scrollingOffsetPx = Math.max(
        0,
        Math.min(maximum, document.scrollingOffsetPx + operation.deltaPx),
      );
      next =
        scrollingOffsetPx === document.scrollingOffsetPx
          ? document
          : { ...document, scrollingOffsetPx };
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
      const remaining = threadPaneLeaves(root);
      const neighbor = findThreadPaneNeighbor(scene, operation.paneId, "left");
      next = {
        ...document,
        root,
        surfaces: document.surfaces.filter((entry) => entry.id !== surface.id),
        activePaneId:
          neighbor._tag === "found" && remaining.some((entry) => entry.id === neighbor.paneId)
            ? neighbor.paneId
            : remaining[0]!.id,
        zoomedPaneId: document.zoomedPaneId === operation.paneId ? null : document.zoomedPaneId,
      };
      detachedSurface = surface;
      break;
    }
  }

  const changed = next !== document;
  if (changed) next = { ...next, revision: document.revision + 1 };
  if (!validateThreadPaneDocument(next).ok) return { ok: false, failure: "invalid-document" };
  const after = projectThreadPaneScene(next, scene.viewport);
  return {
    ok: true,
    value: {
      document: next,
      changed,
      focusPaneId: next.activePaneId,
      detachedSurface,
      transition: transitionFor(scene, after),
    },
  };
}
