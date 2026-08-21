import {
  threadPaneLeaves,
  type ThreadPaneAxis,
  type ThreadPaneDirection,
  type ThreadPaneDocument,
  type ThreadPaneId,
  type ThreadPaneSplitIntent,
  type ThreadSplitId,
  type ThreadSurfaceId,
} from "./threadPaneDocument";
import {
  projectThreadPanePolicy,
  projectThreadPaneSplits,
  type ThreadPaneViewport,
} from "./threadPaneLayoutPolicy";

export interface ThreadPaneRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface ThreadPaneSceneItem {
  readonly paneId: ThreadPaneId;
  readonly surfaceId: ThreadSurfaceId;
  readonly rect: ThreadPaneRect;
  readonly visible: boolean;
}

export interface ThreadPaneGutter {
  readonly splitId: ThreadSplitId;
  readonly axis: ThreadPaneAxis;
  readonly rect: ThreadPaneRect;
  readonly ratio: number;
  readonly minimumRatio: number;
  readonly maximumRatio: number;
  /** Governing split span; kept separate from the minimum 8px hit target. */
  readonly spanPx: number;
}

export interface ThreadPaneScene {
  readonly revision: number;
  readonly policy: ThreadPaneDocument["layoutPolicy"];
  readonly viewport: ThreadPaneViewport;
  readonly extent: ThreadPaneRect;
  readonly orderedPaneIds: ReadonlyArray<ThreadPaneId>;
  readonly items: ReadonlyArray<ThreadPaneSceneItem>;
  readonly gutters: ReadonlyArray<ThreadPaneGutter>;
}

export type ThreadPaneNeighbor =
  | { readonly _tag: "found"; readonly paneId: ThreadPaneId }
  | { readonly _tag: "blocked"; readonly direction: ThreadPaneDirection };

const intersectsViewport = (rect: ThreadPaneRect, viewport: ThreadPaneViewport): boolean =>
  rect.x + rect.width > 0 &&
  rect.x < viewport.widthPx &&
  rect.y + rect.height > 0 &&
  rect.y < viewport.heightPx;

export function projectThreadPaneScene(
  document: ThreadPaneDocument,
  viewport: ThreadPaneViewport,
): ThreadPaneScene {
  const projection = projectThreadPanePolicy(document, viewport);
  const visiblePaneIds = new Set(projection.orderedPaneIds);
  const items = threadPaneLeaves(document.root).map((leaf): ThreadPaneSceneItem => {
    const rect = projection.items.get(leaf.id) ?? { x: 0, y: 0, width: 0, height: 0 };
    return {
      paneId: leaf.id,
      surfaceId: leaf.surfaceId,
      rect,
      visible: visiblePaneIds.has(leaf.id) && intersectsViewport(rect, viewport),
    };
  });
  const gutters = projectThreadPaneSplits(document, viewport).map((split): ThreadPaneGutter => {
    const hitSize = Math.max(8, document.settings.innerGapPx);
    return {
      splitId: split.splitId,
      axis: split.axis,
      rect:
        split.axis === "x"
          ? {
              x: split.boundaryPx - hitSize / 2,
              y: split.rect.y,
              width: hitSize,
              height: split.rect.height,
            }
          : {
              x: split.rect.x,
              y: split.boundaryPx - hitSize / 2,
              width: split.rect.width,
              height: hitSize,
            },
      ratio: split.ratio,
      minimumRatio: 0.15,
      maximumRatio: 0.85,
      spanPx: split.axis === "x" ? split.rect.width : split.rect.height,
    };
  });
  return {
    revision: document.revision,
    policy: document.layoutPolicy,
    viewport,
    extent: projection.extent,
    orderedPaneIds: projection.orderedPaneIds,
    items,
    gutters,
  };
}

const endX = (rect: ThreadPaneRect) => rect.x + rect.width;
const endY = (rect: ThreadPaneRect) => rect.y + rect.height;
const centerX = (rect: ThreadPaneRect) => rect.x + rect.width / 2;
const centerY = (rect: ThreadPaneRect) => rect.y + rect.height / 2;
const overlaps = (a: number, b: number, c: number, d: number) => Math.max(a, c) < Math.min(b, d);

export function findThreadPaneNeighbor(
  scene: ThreadPaneScene,
  activePaneId: ThreadPaneId,
  direction: ThreadPaneDirection,
): ThreadPaneNeighbor {
  const source = scene.items.find((item) => item.paneId === activePaneId && item.visible)?.rect;
  if (!source) return { _tag: "blocked", direction };
  const candidates: Array<{ paneId: ThreadPaneId; primary: number; cross: number }> = [];
  for (const item of scene.items) {
    if (!item.visible || item.paneId === activePaneId) continue;
    const rect = item.rect;
    if (
      direction === "right" &&
      centerX(rect) > centerX(source) &&
      overlaps(rect.y, endY(rect), source.y, endY(source))
    ) {
      candidates.push({
        paneId: item.paneId,
        primary: Math.abs(centerX(rect) - centerX(source)),
        cross: Math.abs(centerY(rect) - centerY(source)),
      });
    }
    if (
      direction === "left" &&
      centerX(rect) < centerX(source) &&
      overlaps(rect.y, endY(rect), source.y, endY(source))
    ) {
      candidates.push({
        paneId: item.paneId,
        primary: Math.abs(centerX(rect) - centerX(source)),
        cross: Math.abs(centerY(rect) - centerY(source)),
      });
    }
    if (
      direction === "down" &&
      centerY(rect) > centerY(source) &&
      overlaps(rect.x, endX(rect), source.x, endX(source))
    ) {
      candidates.push({
        paneId: item.paneId,
        primary: Math.abs(centerY(rect) - centerY(source)),
        cross: Math.abs(centerX(rect) - centerX(source)),
      });
    }
    if (
      direction === "up" &&
      centerY(rect) < centerY(source) &&
      overlaps(rect.x, endX(rect), source.x, endX(source))
    ) {
      candidates.push({
        paneId: item.paneId,
        primary: Math.abs(centerY(rect) - centerY(source)),
        cross: Math.abs(centerX(rect) - centerX(source)),
      });
    }
  }
  candidates.sort(
    (a, b) => a.primary - b.primary || a.cross - b.cross || a.paneId.localeCompare(b.paneId),
  );
  return candidates[0]
    ? { _tag: "found", paneId: candidates[0].paneId }
    : { _tag: "blocked", direction };
}

export function resolveThreadPaneSplitIntent(
  scene: ThreadPaneScene,
  activePaneId: ThreadPaneId,
  intent: ThreadPaneSplitIntent,
): ThreadPaneDirection {
  if (intent !== "auto") return intent;
  const active = scene.items.find((item) => item.paneId === activePaneId)?.rect;
  return !active || active.width >= active.height ? "right" : "down";
}
