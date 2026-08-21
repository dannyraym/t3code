import { describe, expect, it, vi } from "vite-plus/test";
import { registerThreadTraversalHandler, requestThreadTraversal } from "./threadTraversalBus";

describe("threadTraversalBus", () => {
  it("uses the latest mounted handler and unregisters it cleanly", () => {
    const inactive = vi.fn(() => false);
    const active = vi.fn(() => true);
    const unregisterInactive = registerThreadTraversalHandler(inactive);
    const unregisterActive = registerThreadTraversalHandler(active);

    expect(requestThreadTraversal("next")).toBe(true);
    expect(active).toHaveBeenCalledWith("next");
    expect(inactive).not.toHaveBeenCalled();

    unregisterActive();
    expect(requestThreadTraversal("previous")).toBe(false);
    expect(inactive).toHaveBeenCalledWith("previous");
    unregisterInactive();
  });
});
