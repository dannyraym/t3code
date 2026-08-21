import {
  threadPaneLeaves,
  type ThreadPaneAxis,
  type ThreadPaneDocument,
  type ThreadPaneId,
  type ThreadPaneLayoutPolicy,
  type ThreadPaneNode,
  type ThreadSplitId,
} from "./threadPaneDocument";

export interface ThreadPaneViewport {
  readonly widthPx: number;
  readonly heightPx: number;
}

export interface ThreadPanePolicyRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface ThreadPanePolicyProjection {
  readonly policy: ThreadPaneLayoutPolicy;
  readonly items: ReadonlyMap<ThreadPaneId, ThreadPanePolicyRect>;
  readonly orderedPaneIds: ReadonlyArray<ThreadPaneId>;
  readonly extent: ThreadPanePolicyRect;
}

export interface ThreadPaneProjectedSplit {
  readonly splitId: ThreadSplitId;
  readonly axis: ThreadPaneAxis;
  readonly ratio: number;
  readonly rect: ThreadPanePolicyRect;
  readonly boundaryPx: number;
}

const safe = (value: number): number => Math.max(0, Number.isFinite(value) ? value : 0);

const insetRect = (viewport: ThreadPaneViewport, outerGapPx: number): ThreadPanePolicyRect => ({
  x: Math.min(outerGapPx, safe(viewport.widthPx) / 2),
  y: Math.min(outerGapPx, safe(viewport.heightPx) / 2),
  width: Math.max(0, safe(viewport.widthPx) - outerGapPx * 2),
  height: Math.max(0, safe(viewport.heightPx) - outerGapPx * 2),
});

const divide = (
  rect: ThreadPanePolicyRect,
  axis: ThreadPaneAxis,
  ratio: number,
  gapPx: number,
): readonly [ThreadPanePolicyRect, ThreadPanePolicyRect, number] => {
  if (axis === "x") {
    const available = Math.max(0, rect.width - gapPx);
    const firstWidth = available * ratio;
    const boundary = rect.x + firstWidth;
    return [
      { ...rect, width: firstWidth },
      {
        ...rect,
        x: boundary + Math.min(gapPx, rect.width - firstWidth),
        width: Math.max(0, available - firstWidth),
      },
      boundary,
    ];
  }
  const available = Math.max(0, rect.height - gapPx);
  const firstHeight = available * ratio;
  const boundary = rect.y + firstHeight;
  return [
    { ...rect, height: firstHeight },
    {
      ...rect,
      y: boundary + Math.min(gapPx, rect.height - firstHeight),
      height: Math.max(0, available - firstHeight),
    },
    boundary,
  ];
};

const axisFor = (
  policy: ThreadPaneLayoutPolicy,
  node: Extract<ThreadPaneNode, { readonly _tag: "split" }>,
  depth: number,
): ThreadPaneAxis => {
  if (policy !== "dwindle") return node.axis;
  if (node.intent === "left" || node.intent === "right") return "x";
  if (node.intent === "up" || node.intent === "down") return "y";
  return depth % 2 === 0 ? "x" : "y";
};

const projectTree = (
  node: ThreadPaneNode,
  policy: ThreadPaneLayoutPolicy,
  rect: ThreadPanePolicyRect,
  gapPx: number,
  items: Map<ThreadPaneId, ThreadPanePolicyRect>,
  ordered: ThreadPaneId[],
  splits: ThreadPaneProjectedSplit[],
  depth: number,
): void => {
  if (node._tag === "leaf") {
    items.set(node.id, rect);
    ordered.push(node.id);
    return;
  }
  const axis = axisFor(policy, node, depth);
  const [first, second, boundaryPx] = divide(rect, axis, node.ratio, gapPx);
  splits.push({ splitId: node.id, axis, ratio: node.ratio, rect, boundaryPx });
  projectTree(node.first, policy, first, gapPx, items, ordered, splits, depth + 1);
  projectTree(node.second, policy, second, gapPx, items, ordered, splits, depth + 1);
};

const listItemRects = (
  paneIds: ReadonlyArray<ThreadPaneId>,
  rect: ThreadPanePolicyRect,
  axis: ThreadPaneAxis,
  gapPx: number,
): ReadonlyMap<ThreadPaneId, ThreadPanePolicyRect> => {
  const items = new Map<ThreadPaneId, ThreadPanePolicyRect>();
  const count = paneIds.length;
  if (count === 0) return items;
  const total = axis === "x" ? rect.width : rect.height;
  const unit = Math.max(0, total - gapPx * (count - 1)) / count;
  paneIds.forEach((paneId, index) => {
    items.set(
      paneId,
      axis === "x"
        ? { ...rect, x: rect.x + index * (unit + gapPx), width: unit }
        : { ...rect, y: rect.y + index * (unit + gapPx), height: unit },
    );
  });
  return items;
};

export function projectThreadPanePolicy(
  document: ThreadPaneDocument,
  viewport: ThreadPaneViewport,
): ThreadPanePolicyProjection {
  const viewportRect = {
    x: 0,
    y: 0,
    width: safe(viewport.widthPx),
    height: safe(viewport.heightPx),
  };
  if (document.zoomedPaneId) {
    return {
      policy: document.layoutPolicy,
      items: new Map([[document.zoomedPaneId, viewportRect]]),
      orderedPaneIds: [document.zoomedPaneId],
      extent: viewportRect,
    };
  }

  const leaves = threadPaneLeaves(document.root);
  const paneIds = leaves.map((leaf) => leaf.id);
  const content = insetRect(viewport, document.settings.outerGapPx);
  const gap = document.settings.innerGapPx;

  if (document.layoutPolicy === "manual" || document.layoutPolicy === "dwindle") {
    const items = new Map<ThreadPaneId, ThreadPanePolicyRect>();
    const ordered: ThreadPaneId[] = [];
    projectTree(document.root, document.layoutPolicy, content, gap, items, ordered, [], 0);
    return {
      policy: document.layoutPolicy,
      items,
      orderedPaneIds: ordered,
      extent: viewportRect,
    };
  }

  if (document.layoutPolicy === "monocle") {
    return {
      policy: document.layoutPolicy,
      items: new Map(paneIds.map((paneId) => [paneId, content])),
      orderedPaneIds: [document.activePaneId],
      extent: viewportRect,
    };
  }

  if (document.layoutPolicy === "all-horizontal") {
    return {
      policy: document.layoutPolicy,
      items: listItemRects(paneIds, content, "x", gap),
      orderedPaneIds: paneIds,
      extent: viewportRect,
    };
  }

  if (document.layoutPolicy === "all-vertical") {
    return {
      policy: document.layoutPolicy,
      items: listItemRects(paneIds, content, "y", gap),
      orderedPaneIds: paneIds,
      extent: viewportRect,
    };
  }

  if (document.layoutPolicy === "scrolling-tape") {
    const items = new Map<ThreadPaneId, ThreadPanePolicyRect>();
    const columnWidth = Math.min(520, content.width);
    paneIds.forEach((paneId, index) => {
      items.set(paneId, {
        x: content.x + index * (columnWidth + gap) - document.scrollingOffsetPx,
        y: content.y,
        width: columnWidth,
        height: content.height,
      });
    });
    return {
      policy: document.layoutPolicy,
      items,
      orderedPaneIds: paneIds,
      extent: {
        x: 0,
        y: 0,
        width: Math.max(
          viewportRect.width,
          content.x * 2 + paneIds.length * columnWidth + gap * Math.max(0, paneIds.length - 1),
        ),
        height: viewportRect.height,
      },
    };
  }

  const items = new Map<ThreadPaneId, ThreadPanePolicyRect>();
  const first = paneIds[0];
  if (first) {
    if (paneIds.length === 1) {
      items.set(first, content);
    } else {
      const [master, stack] = divide(content, "x", 0.6, gap);
      items.set(first, master);
      for (const [paneId, rect] of listItemRects(paneIds.slice(1), stack, "y", gap)) {
        items.set(paneId, rect);
      }
    }
  }
  return {
    policy: document.layoutPolicy,
    items,
    orderedPaneIds: paneIds,
    extent: viewportRect,
  };
}

export function projectThreadPaneSplits(
  document: ThreadPaneDocument,
  viewport: ThreadPaneViewport,
): ReadonlyArray<ThreadPaneProjectedSplit> {
  if (
    document.zoomedPaneId ||
    (document.layoutPolicy !== "manual" && document.layoutPolicy !== "dwindle")
  ) {
    return [];
  }
  const splits: ThreadPaneProjectedSplit[] = [];
  projectTree(
    document.root,
    document.layoutPolicy,
    insetRect(viewport, document.settings.outerGapPx),
    document.settings.innerGapPx,
    new Map(),
    [],
    splits,
    0,
  );
  return splits;
}
