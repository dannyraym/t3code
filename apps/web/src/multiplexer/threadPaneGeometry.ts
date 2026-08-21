import type {
  ThreadPaneDirection,
  ThreadPaneDocument,
  ThreadPaneId,
  ThreadPaneNode,
  ThreadSurfaceId,
} from "./threadPaneDocument";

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
export interface ThreadPaneScene {
  readonly revision: number;
  readonly items: ReadonlyArray<ThreadPaneSceneItem>;
}
export type ThreadPaneNeighbor =
  | { readonly _tag: "found"; readonly paneId: ThreadPaneId }
  | { readonly _tag: "blocked"; readonly direction: ThreadPaneDirection };

function project(node: ThreadPaneNode, rect: ThreadPaneRect, target: ThreadPaneSceneItem[]): void {
  if (node._tag === "leaf") {
    target.push({ paneId: node.id, surfaceId: node.surfaceId, rect, visible: true });
    return;
  }
  if (node.axis === "x") {
    const width = rect.width * node.ratio;
    project(node.first, { ...rect, width }, target);
    project(node.second, { ...rect, x: rect.x + width, width: rect.width - width }, target);
  } else {
    const height = rect.height * node.ratio;
    project(node.first, { ...rect, height }, target);
    project(node.second, { ...rect, y: rect.y + height, height: rect.height - height }, target);
  }
}

export function projectThreadPaneScene(document: ThreadPaneDocument): ThreadPaneScene {
  const items: ThreadPaneSceneItem[] = [];
  project(document.root, { x: 0, y: 0, width: 1, height: 1 }, items);
  if (!document.zoomedPaneId) return { revision: document.revision, items };
  return {
    revision: document.revision,
    items: items.map((item) =>
      item.paneId === document.zoomedPaneId
        ? { ...item, rect: { x: 0, y: 0, width: 1, height: 1 }, visible: true }
        : { ...item, visible: false },
    ),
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
      rect.x >= endX(source) &&
      overlaps(rect.y, endY(rect), source.y, endY(source))
    )
      candidates.push({
        paneId: item.paneId,
        primary: rect.x - endX(source),
        cross: Math.abs(centerY(rect) - centerY(source)),
      });
    if (
      direction === "left" &&
      endX(rect) <= source.x &&
      overlaps(rect.y, endY(rect), source.y, endY(source))
    )
      candidates.push({
        paneId: item.paneId,
        primary: source.x - endX(rect),
        cross: Math.abs(centerY(rect) - centerY(source)),
      });
    if (
      direction === "down" &&
      rect.y >= endY(source) &&
      overlaps(rect.x, endX(rect), source.x, endX(source))
    )
      candidates.push({
        paneId: item.paneId,
        primary: rect.y - endY(source),
        cross: Math.abs(centerX(rect) - centerX(source)),
      });
    if (
      direction === "up" &&
      endY(rect) <= source.y &&
      overlaps(rect.x, endX(rect), source.x, endX(source))
    )
      candidates.push({
        paneId: item.paneId,
        primary: source.y - endY(rect),
        cross: Math.abs(centerX(rect) - centerX(source)),
      });
  }
  candidates.sort(
    (a, b) => a.primary - b.primary || a.cross - b.cross || a.paneId.localeCompare(b.paneId),
  );
  return candidates[0]
    ? { _tag: "found", paneId: candidates[0].paneId }
    : { _tag: "blocked", direction };
}
