import { describe, expect, it, vi } from "vite-plus/test";

import { createWorkspaceFocusRegistry } from "./workspaceFocusRegistry";
import type { WorkspacePaneId } from "./workspaceTopology";

describe("workspace focus registry", () => {
  it("uses the latest live handle and removes only its owning registration", () => {
    const registry = createWorkspaceFocusRegistry();
    const paneId = "pane" as WorkspacePaneId;
    const first = vi.fn();
    const second = vi.fn();
    const unregisterFirst = registry.register(paneId, { focus: first });
    const unregisterSecond = registry.register(paneId, { focus: second });

    unregisterFirst();
    expect(registry.focus(paneId)).toBe(true);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();

    unregisterSecond();
    expect(registry.focus(paneId)).toBe(false);
  });
});
