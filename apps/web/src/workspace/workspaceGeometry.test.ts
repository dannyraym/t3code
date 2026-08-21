import { describe, expect, it } from "vite-plus/test";

import { findWorkspaceNeighbor, projectWorkspaceRects } from "./workspaceGeometry";
import {
  createInitialWorkspaceTopology,
  type WorkspacePaneId,
  type WorkspaceSurfaceId,
} from "./workspaceTopology";

const topology = createInitialWorkspaceTopology([
  { kind: "agent", id: "agent" as WorkspaceSurfaceId },
  { kind: "terminal", id: "terminal" as WorkspaceSurfaceId, terminalId: "terminal-1" },
  { kind: "browser", id: "browser" as WorkspaceSurfaceId, tabId: "tab-1" },
  { kind: "file", id: "file" as WorkspaceSurfaceId, relativePath: "src/main.ts" },
]);

describe("workspace geometry", () => {
  it("projects the initial tree without reading layout", () => {
    expect([...projectWorkspaceRects(topology.root).values()]).toEqual([
      { x: 0, y: 0, width: 0.5, height: 0.5 },
      { x: 0.5, y: 0, width: 0.5, height: 0.5 },
      { x: 0, y: 0.5, width: 0.5, height: 0.5 },
      { x: 0.5, y: 0.5, width: 0.5, height: 0.5 },
    ]);
  });

  it("uses deterministic half-plane adjacency and blocks at an edge", () => {
    const rects = projectWorkspaceRects(topology.root);
    expect(findWorkspaceNeighbor(rects, "workspace-agent" as WorkspacePaneId, "right")).toEqual({
      _tag: "found",
      paneId: "workspace-terminal",
    });
    expect(findWorkspaceNeighbor(rects, "workspace-agent" as WorkspacePaneId, "down")).toEqual({
      _tag: "found",
      paneId: "workspace-browser",
    });
    expect(findWorkspaceNeighbor(rects, "workspace-agent" as WorkspacePaneId, "left")).toEqual({
      _tag: "blocked",
    });
  });
});
