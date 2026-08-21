import type { ThreadPaneGutter } from "./threadPaneGeometry";
import type { ThreadSplitId } from "./threadPaneDocument";

export interface ThreadPaneResizeController {
  readonly register: (splitId: ThreadSplitId, node: HTMLElement | null) => void;
  readonly begin: (input: {
    readonly pointerId: number;
    readonly split: ThreadPaneGutter;
    readonly coordinatePx: number;
    readonly commit: (splitId: ThreadSplitId, ratio: number) => void;
    readonly preview?: (splitId: ThreadSplitId, ratio: number) => void;
    readonly restorePreview?: () => void;
  }) => void;
  readonly move: (pointerId: number, coordinatePx: number) => void;
  readonly end: (pointerId: number) => void;
  readonly cancel: (pointerId: number) => void;
  readonly dispose: () => void;
}

interface ResizeSession {
  readonly pointerId: number;
  readonly split: ThreadPaneGutter;
  readonly startCoordinatePx: number;
  readonly commit: (splitId: ThreadSplitId, ratio: number) => void;
  readonly preview: ((splitId: ThreadSplitId, ratio: number) => void) | null;
  readonly restorePreview: (() => void) | null;
  pendingCoordinatePx: number;
  ratio: number;
  frame: number | null;
}

export function createThreadPaneResizeController(input?: {
  readonly requestFrame?: typeof requestAnimationFrame;
  readonly cancelFrame?: typeof cancelAnimationFrame;
}): ThreadPaneResizeController {
  const nodes = new Map<ThreadSplitId, HTMLElement>();
  const requestFrame =
    input?.requestFrame ??
    (typeof requestAnimationFrame === "undefined"
      ? (callback: FrameRequestCallback) =>
          setTimeout(() => callback(performance.now()), 16) as unknown as number
      : requestAnimationFrame);
  const cancelFrame =
    input?.cancelFrame ??
    (typeof cancelAnimationFrame === "undefined"
      ? (handle: number) => clearTimeout(handle)
      : cancelAnimationFrame);
  let session: ResizeSession | null = null;
  const clearPreview = (active: ResizeSession) => {
    nodes.get(active.split.splitId)?.style.removeProperty("--thread-pane-resize-offset");
    active.restorePreview?.();
  };
  const flush = (active: ResizeSession) => {
    const size = active.split.spanPx;
    const delta = size <= 0 ? 0 : (active.pendingCoordinatePx - active.startCoordinatePx) / size;
    active.ratio = Math.max(
      active.split.minimumRatio,
      Math.min(active.split.maximumRatio, active.split.ratio + delta),
    );
    const offsetPx =
      Math.round((active.ratio - active.split.ratio) * active.split.spanPx * 1000) / 1000;
    nodes
      .get(active.split.splitId)
      ?.style.setProperty("--thread-pane-resize-offset", `${offsetPx}px`);
    active.preview?.(active.split.splitId, active.ratio);
    active.frame = null;
  };
  const stopFrame = (active: ResizeSession) => {
    if (active.frame !== null) cancelFrame(active.frame);
    active.frame = null;
  };

  return {
    register: (splitId, node) => (
      node ? nodes.set(splitId, node) : nodes.delete(splitId),
      undefined
    ),
    begin: (beginInput) => {
      if (session) {
        stopFrame(session);
        clearPreview(session);
      }
      session = {
        pointerId: beginInput.pointerId,
        split: beginInput.split,
        startCoordinatePx: beginInput.coordinatePx,
        pendingCoordinatePx: beginInput.coordinatePx,
        ratio: beginInput.split.ratio,
        commit: beginInput.commit,
        preview: beginInput.preview ?? null,
        restorePreview: beginInput.restorePreview ?? null,
        frame: null,
      };
    },
    move: (pointerId, coordinatePx) => {
      if (!session || session.pointerId !== pointerId) return;
      session.pendingCoordinatePx = coordinatePx;
      if (session.frame === null) session.frame = requestFrame(() => session && flush(session));
    },
    end: (pointerId) => {
      if (!session || session.pointerId !== pointerId) return;
      const active = session;
      stopFrame(active);
      flush(active);
      clearPreview(active);
      session = null;
      active.commit(active.split.splitId, active.ratio);
    },
    cancel: (pointerId) => {
      if (!session || session.pointerId !== pointerId) return;
      stopFrame(session);
      clearPreview(session);
      session = null;
    },
    dispose: () => {
      if (session) {
        stopFrame(session);
        clearPreview(session);
      }
      session = null;
      nodes.clear();
    },
  };
}
