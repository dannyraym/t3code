import type { ThreadPaneDirection, ThreadPaneId } from "./threadPaneDocument";
import type { ThreadPaneTransition } from "./threadPaneLayoutTransform";

export interface PaneTransitionPresenter {
  readonly register: (paneId: ThreadPaneId, node: HTMLElement | null) => void;
  readonly present: (transition: ThreadPaneTransition) => void;
  readonly blocked: (paneId: ThreadPaneId, direction: ThreadPaneDirection) => void;
  readonly dispose: () => void;
}

export function createPaneTransitionPresenter(): PaneTransitionPresenter {
  const nodes = new Map<ThreadPaneId, HTMLElement>();
  const timers = new Map<ThreadPaneId, ReturnType<typeof setTimeout>>();
  return {
    register: (paneId, node) => (node ? nodes.set(paneId, node) : nodes.delete(paneId), undefined),
    present: () => undefined,
    blocked: (paneId) => {
      const node = nodes.get(paneId);
      if (!node) return;
      node.dataset.blocked = "true";
      const current = timers.get(paneId);
      if (current) clearTimeout(current);
      timers.set(
        paneId,
        setTimeout(() => {
          delete node.dataset.blocked;
          timers.delete(paneId);
        }, 160),
      );
    },
    dispose: () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      nodes.clear();
    },
  };
}
