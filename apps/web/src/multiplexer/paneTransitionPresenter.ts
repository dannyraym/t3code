import type { ThreadMultiplexerActionOrigin } from "./threadMultiplexerAction";
import type { ThreadPaneDirection, ThreadPaneId } from "./threadPaneDocument";
import type { ThreadPaneTransition } from "./threadPaneLayoutTransform";
import { markThreadPaneMotionInterrupted } from "./threadMultiplexerDiagnostics";

export interface PaneTransitionNodes {
  readonly geometry: HTMLElement;
  readonly feedback: HTMLElement;
}

export interface PaneTransitionPresenter {
  readonly register: (paneId: ThreadPaneId, nodes: PaneTransitionNodes | null) => void;
  readonly present: (transition: ThreadPaneTransition) => void;
  readonly focus: (paneId: ThreadPaneId, origin: ThreadMultiplexerActionOrigin) => void;
  readonly blocked: (paneId: ThreadPaneId, direction: ThreadPaneDirection) => void;
  readonly dispose: () => void;
}

const defaultReducedMotion = () =>
  typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function createPaneTransitionPresenter(input?: {
  readonly reducedMotion?: () => boolean;
  readonly requestFrame?: typeof requestAnimationFrame;
  readonly cancelFrame?: typeof cancelAnimationFrame;
}): PaneTransitionPresenter {
  const nodes = new Map<ThreadPaneId, PaneTransitionNodes>();
  const geometryAnimations = new Map<ThreadPaneId, Animation>();
  const feedbackAnimations = new Map<ThreadPaneId, Animation>();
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
  const reducedMotion = input?.reducedMotion ?? defaultReducedMotion;
  let pendingFrame: number | null = null;
  let pendingPaneIds: ReadonlyArray<ThreadPaneId> = [];

  const cancelGeometry = () => {
    for (const animation of geometryAnimations.values()) animation.cancel();
    geometryAnimations.clear();
  };
  const animateFeedback = (paneId: ThreadPaneId, keyframes: Keyframe[]) => {
    const node = nodes.get(paneId)?.feedback;
    if (!node) return;
    feedbackAnimations.get(paneId)?.cancel();
    const animation = node.animate(keyframes, {
      duration: reducedMotion() ? 110 : 150,
      easing: "cubic-bezier(.2,.8,.2,1)",
    });
    feedbackAnimations.set(paneId, animation);
    animation.finished
      .catch(() => undefined)
      .then(() => {
        if (feedbackAnimations.get(paneId) === animation) feedbackAnimations.delete(paneId);
      });
  };

  return {
    register: (paneId, registered) => {
      if (registered) nodes.set(paneId, registered);
      else {
        nodes.delete(paneId);
        geometryAnimations.get(paneId)?.cancel();
        geometryAnimations.delete(paneId);
        feedbackAnimations.get(paneId)?.cancel();
        feedbackAnimations.delete(paneId);
      }
    },
    present: (transition) => {
      if (pendingFrame !== null) {
        cancelFrame(pendingFrame);
        for (const paneId of pendingPaneIds) markThreadPaneMotionInterrupted(paneId);
      }
      pendingPaneIds = transition.retainedPaneIds;
      const starts = new Map<ThreadPaneId, DOMRect>();
      for (const paneId of transition.retainedPaneIds) {
        const node = nodes.get(paneId)?.geometry;
        if (!node) continue;
        starts.set(paneId, node.getBoundingClientRect());
        const animation = geometryAnimations.get(paneId);
        if (animation) {
          markThreadPaneMotionInterrupted(paneId);
          animation.cancel();
        }
        geometryAnimations.delete(paneId);
      }
      if (reducedMotion()) {
        cancelGeometry();
        pendingFrame = null;
        pendingPaneIds = [];
        return;
      }
      pendingFrame = requestFrame(() => {
        pendingFrame = null;
        pendingPaneIds = [];
        for (const paneId of transition.retainedPaneIds) {
          const node = nodes.get(paneId)?.geometry;
          const start = starts.get(paneId);
          if (!node || !start) continue;
          const target = node.getBoundingClientRect();
          if (target.width <= 0 || target.height <= 0) continue;
          const deltaX = start.x - target.x;
          const deltaY = start.y - target.y;
          const scaleX = start.width / target.width;
          const scaleY = start.height / target.height;
          if (
            Math.abs(deltaX) < 0.5 &&
            Math.abs(deltaY) < 0.5 &&
            Math.abs(scaleX - 1) < 0.002 &&
            Math.abs(scaleY - 1) < 0.002
          )
            continue;
          const animation = node.animate(
            [
              {
                transform: `translate(${deltaX}px, ${deltaY}px) scale(${scaleX}, ${scaleY})`,
                transformOrigin: "top left",
              },
              { transform: "none", transformOrigin: "top left" },
            ],
            { duration: 180, easing: "cubic-bezier(.2,.8,.2,1)" },
          );
          geometryAnimations.set(paneId, animation);
          animation.finished
            .catch(() => undefined)
            .then(() => {
              if (geometryAnimations.get(paneId) === animation) {
                geometryAnimations.delete(paneId);
              }
            });
        }
      });
    },
    focus: (paneId) =>
      animateFeedback(
        paneId,
        reducedMotion()
          ? [{ outlineColor: "transparent" }, { outlineColor: "currentColor" }]
          : [{ transform: "scale(.992)" }, { transform: "scale(1)" }],
      ),
    blocked: (paneId, direction) => {
      const offset = {
        left: "translateX(-6px)",
        right: "translateX(6px)",
        up: "translateY(-6px)",
        down: "translateY(6px)",
      }[direction];
      animateFeedback(
        paneId,
        reducedMotion()
          ? [{ outlineColor: "transparent" }, { outlineColor: "var(--destructive)" }]
          : [{ transform: offset }, { transform: "none" }],
      );
    },
    dispose: () => {
      if (pendingFrame !== null) cancelFrame(pendingFrame);
      pendingFrame = null;
      pendingPaneIds = [];
      cancelGeometry();
      for (const animation of feedbackAnimations.values()) animation.cancel();
      feedbackAnimations.clear();
      nodes.clear();
    },
  };
}
