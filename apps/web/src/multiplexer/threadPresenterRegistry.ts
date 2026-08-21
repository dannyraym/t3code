import type { ScopedThreadRef } from "@t3tools/contracts";
import {
  threadPaneResourceKey,
  type ThreadPaneId,
  type ThreadSurfaceDescriptor,
  type ThreadSurfaceId,
} from "./threadPaneDocument";

export interface ThreadPaneFocusHandle {
  readonly focus: () => boolean | Promise<boolean>;
}
export interface ThreadPresenterLease {
  readonly threadRef: ScopedThreadRef;
  readonly paneId: ThreadPaneId;
  readonly surfaceId: ThreadSurfaceId;
  readonly resourceKey: string;
  readonly setFocusHandle: (handle: ThreadPaneFocusHandle | null) => void;
  readonly rememberFocusTarget: (target: HTMLElement) => void;
  readonly focus: () => boolean | Promise<boolean>;
  readonly release: () => void;
}
export interface ThreadPresenterRegistry {
  readonly claim: (input: {
    readonly threadRef: ScopedThreadRef;
    readonly paneId: ThreadPaneId;
    readonly surface: ThreadSurfaceDescriptor;
  }) =>
    | { readonly ok: true; readonly lease: ThreadPresenterLease }
    | { readonly ok: false; readonly failure: "resource-already-presented" };
  readonly focus: (paneId: ThreadPaneId) => boolean | Promise<boolean>;
  readonly releaseThread: (threadRef: ScopedThreadRef) => void;
  readonly dispose: () => void;
}

export function createThreadPresenterRegistry(): ThreadPresenterRegistry {
  const byResource = new Map<string, ThreadPresenterLease>();
  const byPane = new Map<ThreadPaneId, ThreadPresenterLease>();
  return {
    claim: ({ threadRef, paneId, surface }) => {
      const resourceKey = threadPaneResourceKey(surface.resource);
      if (byResource.has(resourceKey)) return { ok: false, failure: "resource-already-presented" };
      let handle: ThreadPaneFocusHandle | null = null;
      let lastTarget: HTMLElement | null = null;
      let released = false;
      const lease: ThreadPresenterLease = {
        threadRef,
        paneId,
        surfaceId: surface.id,
        resourceKey,
        setFocusHandle: (next) => {
          handle = next;
        },
        rememberFocusTarget: (target) => {
          lastTarget = target;
        },
        focus: () => {
          if (released) return false;
          if (lastTarget?.isConnected) {
            lastTarget.focus({ preventScroll: true });
            return true;
          }
          return handle?.focus() ?? false;
        },
        release: () => {
          if (released) return;
          released = true;
          byResource.delete(resourceKey);
          if (byPane.get(paneId) === lease) byPane.delete(paneId);
        },
      };
      byResource.set(resourceKey, lease);
      byPane.set(paneId, lease);
      return { ok: true, lease };
    },
    focus: (paneId) => byPane.get(paneId)?.focus() ?? false,
    releaseThread: (threadRef) => {
      const key = JSON.stringify(threadRef);
      for (const lease of byResource.values()) {
        if (JSON.stringify(lease.threadRef) === key) lease.release();
      }
    },
    dispose: () => {
      for (const lease of byResource.values()) lease.release();
    },
  };
}
