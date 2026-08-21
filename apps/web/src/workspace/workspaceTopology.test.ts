import { describe, expect, it } from "vite-plus/test";

import {
  applyWorkspaceTopology,
  createInitialWorkspaceTopology,
  workspaceLeaves,
  type WorkspacePaneId,
  type WorkspaceSplitId,
  type WorkspaceSurfaceId,
  type WorkspaceSurfaceRef,
} from "./workspaceTopology";

const surface = (kind: WorkspaceSurfaceRef["kind"]): WorkspaceSurfaceRef => {
  const id = kind as WorkspaceSurfaceId;
  if (kind === "agent") return { kind, id };
  if (kind === "terminal") return { kind, id, terminalId: "terminal-1" };
  if (kind === "browser") return { kind, id, tabId: "tab-1" };
  if (kind === "file") return { kind, id, relativePath: "src/main.ts" };
  return { kind, id };
};

const initial = () =>
  createInitialWorkspaceTopology([
    surface("agent"),
    surface("terminal"),
    surface("browser"),
    surface("file"),
  ]);

describe("workspace topology", () => {
  it("starts as the deterministic 2x2 agent, terminal, browser, file layout", () => {
    const state = initial();
    expect(
      workspaceLeaves(state.root).map((pane) => state.surfaces.get(pane.surfaceId)?.kind),
    ).toEqual(["agent", "terminal", "browser", "file"]);
  });

  it("splits into an empty pane without cloning a resource", () => {
    const state = initial();
    const result = applyWorkspaceTopology(state, {
      _tag: "split",
      target: "workspace-agent" as WorkspacePaneId,
      axis: "x",
      paneId: "new-pane" as WorkspacePaneId,
      splitId: "new-split" as WorkspaceSplitId,
      emptySurfaceId: "new-empty" as WorkspaceSurfaceId,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(workspaceLeaves(result.state.root)).toHaveLength(5);
    expect(result.state.surfaces.get("new-empty" as WorkspaceSurfaceId)?.kind).toBe("empty");
    expect(result.focusPaneId).toBe("new-pane");
  });

  it("collapses a surviving branch and exits only after the final pane closes", () => {
    let state = initial();
    for (const pane of workspaceLeaves(state.root).slice(0, -1)) {
      const result = applyWorkspaceTopology(state, { _tag: "close", target: pane.id });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.exitWorkspace).toBe(false);
      state = result.state;
    }
    const last = workspaceLeaves(state.root)[0];
    expect(last).toBeDefined();
    const result = applyWorkspaceTopology(state, { _tag: "close", target: last!.id });
    expect(result.ok && result.exitWorkspace).toBe(true);
  });
});
