export interface DeferredFinalizer {
  readonly setup: () => () => void;
}

/**
 * Defers teardown by one microtask so React development StrictMode's
 * setup-cleanup-setup replay can retain ref-owned controllers. A real unmount
 * has no later setup, so its generation remains current and disposes once.
 */
export function createDeferredFinalizer(dispose: () => void): DeferredFinalizer {
  let generation = 0;
  return {
    setup: () => {
      const current = ++generation;
      return () => {
        queueMicrotask(() => {
          if (generation === current) dispose();
        });
      };
    },
  };
}
