import { describe, expect, it, vi } from "vite-plus/test";
import { createDeferredFinalizer } from "./deferredFinalizer";

describe("createDeferredFinalizer", () => {
  it("does not dispose controllers during StrictMode effect replay", async () => {
    const dispose = vi.fn();
    const finalizer = createDeferredFinalizer(dispose);

    const replayCleanup = finalizer.setup();
    replayCleanup();
    const mountedCleanup = finalizer.setup();
    await Promise.resolve();

    expect(dispose).not.toHaveBeenCalled();

    mountedCleanup();
    await Promise.resolve();
    expect(dispose).toHaveBeenCalledOnce();
  });
});
