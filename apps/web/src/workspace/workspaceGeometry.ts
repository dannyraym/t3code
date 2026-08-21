import type { WorkspaceDirection, WorkspaceNode, WorkspacePaneId } from "./workspaceTopology";

export interface WorkspaceRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type WorkspaceNeighbor =
  | { readonly _tag: "found"; readonly paneId: WorkspacePaneId }
  | { readonly _tag: "blocked" };

function project(
  node: WorkspaceNode,
  rect: WorkspaceRect,
  target: Map<WorkspacePaneId, WorkspaceRect>,
): void {
  if (node._tag === "leaf") {
    target.set(node.id, rect);
    return;
  }
  if (node.axis === "x") {
    const firstWidth = rect.width * node.ratio;
    project(node.first, { ...rect, width: firstWidth }, target);
    project(
      node.second,
      { x: rect.x + firstWidth, y: rect.y, width: rect.width - firstWidth, height: rect.height },
      target,
    );
    return;
  }
  const firstHeight = rect.height * node.ratio;
  project(node.first, { ...rect, height: firstHeight }, target);
  project(
    node.second,
    { x: rect.x, y: rect.y + firstHeight, width: rect.width, height: rect.height - firstHeight },
    target,
  );
}

export function projectWorkspaceRects(
  root: WorkspaceNode,
): ReadonlyMap<WorkspacePaneId, WorkspaceRect> {
  const rects = new Map<WorkspacePaneId, WorkspaceRect>();
  project(root, { x: 0, y: 0, width: 1, height: 1 }, rects);
  return rects;
}

const right = (rect: WorkspaceRect) => rect.x + rect.width;
const bottom = (rect: WorkspaceRect) => rect.y + rect.height;
const centerX = (rect: WorkspaceRect) => rect.x + rect.width / 2;
const centerY = (rect: WorkspaceRect) => rect.y + rect.height / 2;
const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) =>
  Math.max(aStart, bStart) < Math.min(aEnd, bEnd);

export function findWorkspaceNeighbor(
  rects: ReadonlyMap<WorkspacePaneId, WorkspaceRect>,
  activePaneId: WorkspacePaneId,
  direction: WorkspaceDirection,
): WorkspaceNeighbor {
  const source = rects.get(activePaneId);
  if (!source) return { _tag: "blocked" };

  const candidates: Array<{
    readonly id: WorkspacePaneId;
    readonly primary: number;
    readonly cross: number;
  }> = [];

  for (const [id, candidate] of rects) {
    if (id === activePaneId) continue;
    if (
      direction === "right" &&
      candidate.x >= right(source) &&
      overlaps(candidate.y, bottom(candidate), source.y, bottom(source))
    ) {
      candidates.push({
        id,
        primary: candidate.x - right(source),
        cross: Math.abs(centerY(candidate) - centerY(source)),
      });
    } else if (
      direction === "left" &&
      right(candidate) <= source.x &&
      overlaps(candidate.y, bottom(candidate), source.y, bottom(source))
    ) {
      candidates.push({
        id,
        primary: source.x - right(candidate),
        cross: Math.abs(centerY(candidate) - centerY(source)),
      });
    } else if (
      direction === "down" &&
      candidate.y >= bottom(source) &&
      overlaps(candidate.x, right(candidate), source.x, right(source))
    ) {
      candidates.push({
        id,
        primary: candidate.y - bottom(source),
        cross: Math.abs(centerX(candidate) - centerX(source)),
      });
    } else if (
      direction === "up" &&
      bottom(candidate) <= source.y &&
      overlaps(candidate.x, right(candidate), source.x, right(source))
    ) {
      candidates.push({
        id,
        primary: source.y - bottom(candidate),
        cross: Math.abs(centerX(candidate) - centerX(source)),
      });
    }
  }

  candidates.sort((a, b) => a.primary - b.primary || a.cross - b.cross || a.id.localeCompare(b.id));
  const winner = candidates[0];
  return winner ? { _tag: "found", paneId: winner.id } : { _tag: "blocked" };
}
