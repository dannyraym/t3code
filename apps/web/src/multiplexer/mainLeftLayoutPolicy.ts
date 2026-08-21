import {
  threadPaneLeaves,
  type ThreadPaneDirection,
  type ThreadPaneId,
  type ThreadPaneLeaf,
  type ThreadPaneNode,
  type ThreadSplitId,
} from "./threadPaneDocument";

export interface ThreadLayoutPolicy {
  readonly id: "main-left";
  readonly place: (
    root: ThreadPaneNode,
    target: ThreadPaneId,
    pane: ThreadPaneLeaf,
    ids: { readonly splitId: ThreadSplitId },
  ) => ThreadPaneNode;
  readonly move: (
    root: ThreadPaneNode,
    paneId: ThreadPaneId,
    direction: ThreadPaneDirection,
  ) => ThreadPaneNode | null;
  readonly reflowAfterClose: (root: ThreadPaneNode) => ThreadPaneNode;
  readonly resize: (
    root: ThreadPaneNode,
    paneId: ThreadPaneId,
    delta: -0.05 | 0.05,
  ) => ThreadPaneNode | null;
}

const asSplitId = (value: string) => value as ThreadSplitId;

function stack(leaves: ReadonlyArray<ThreadPaneLeaf>, prefix: string): ThreadPaneNode {
  const first = leaves[0];
  if (!first) throw new Error("Cannot build an empty pane stack");
  if (leaves.length === 1) return first;
  const remaining = leaves.slice(1);
  return {
    _tag: "split",
    id: asSplitId(`${prefix}:stack:${leaves.map((leaf) => leaf.id).join(":")}`),
    axis: "y",
    ratio: 0.5,
    first,
    second: stack(remaining, prefix),
  };
}

export function buildMainLeftTree(
  leaves: ReadonlyArray<ThreadPaneLeaf>,
  rootId: ThreadSplitId = asSplitId("thread-panes:root"),
): ThreadPaneNode {
  const first = leaves[0];
  if (!first) throw new Error("Cannot build an empty pane layout");
  if (leaves.length === 1) return first;
  return {
    _tag: "split",
    id: rootId,
    axis: "x",
    ratio: 0.5,
    first,
    second: stack(leaves.slice(1), rootId),
  };
}

function resizeNearest(
  node: ThreadPaneNode,
  paneId: ThreadPaneId,
  delta: -0.05 | 0.05,
): { readonly found: boolean; readonly node: ThreadPaneNode } {
  if (node._tag === "leaf") return { found: node.id === paneId, node };
  const first = resizeNearest(node.first, paneId, delta);
  if (first.found && first.node !== node.first) {
    return { found: true, node: { ...node, first: first.node } };
  }
  const second = resizeNearest(node.second, paneId, delta);
  if (second.found && second.node !== node.second) {
    return { found: true, node: { ...node, second: second.node } };
  }
  const inFirst = first.found;
  const inSecond = second.found;
  if (!inFirst && !inSecond) return { found: false, node };
  const signed = inFirst ? delta : (-delta as -0.05 | 0.05);
  const ratio = Math.max(0.15, Math.min(0.85, Math.round((node.ratio + signed) * 100) / 100));
  return { found: true, node: ratio === node.ratio ? node : { ...node, ratio } };
}

export const MAIN_LEFT_LAYOUT_POLICY: ThreadLayoutPolicy = {
  id: "main-left",
  place: (root, _target, pane, ids) =>
    buildMainLeftTree([...threadPaneLeaves(root), pane], ids.splitId),
  move: (root, paneId, direction) => {
    const leaves = [...threadPaneLeaves(root)];
    const index = leaves.findIndex((leaf) => leaf.id === paneId);
    if (index < 0) return null;
    const destination =
      direction === "left"
        ? 0
        : direction === "right"
          ? leaves.length - 1
          : direction === "up"
            ? index - 1
            : index + 1;
    if (destination < 0 || destination >= leaves.length) return null;
    if (destination === index) return null;
    const [moving] = leaves.splice(index, 1);
    leaves.splice(destination, 0, moving!);
    const rootId = root._tag === "split" ? root.id : asSplitId("thread-panes:root");
    return buildMainLeftTree(leaves, rootId);
  },
  reflowAfterClose: (root) => {
    const leaves = threadPaneLeaves(root);
    const rootId = root._tag === "split" ? root.id : asSplitId("thread-panes:root");
    return buildMainLeftTree(leaves, rootId);
  },
  resize: (root, paneId, delta) => {
    const result = resizeNearest(root, paneId, delta);
    return result.found && result.node !== root ? result.node : null;
  },
};
