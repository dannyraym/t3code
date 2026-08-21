import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts";
import type { PaneTransitionPresenter } from "./paneTransitionPresenter";
import type { ThreadCommandQueue } from "./threadCommandQueue";
import type { ThreadPresenterRegistry } from "./threadPresenterRegistry";
import { applyThreadPaneOperation, type ThreadPaneOperation } from "./threadPaneLayoutTransform";
import type {
  ThreadPaneDocument,
  ThreadPaneId,
  ThreadSplitId,
  ThreadSurfaceDescriptor,
} from "./threadPaneDocument";
import type { ThreadPaneScene } from "./threadPaneGeometry";
import type {
  ThreadMultiplexerActionEnvelope,
  ThreadMultiplexerActionOutcome,
} from "./threadMultiplexerAction";
import type { ThreadMultiplexerStore } from "./threadMultiplexerStore";
import {
  recordThreadPaneFocusApplied,
  recordThreadPaneMotion,
  recordThreadPaneOutcome,
} from "./threadMultiplexerDiagnostics";

export interface ThreadSurfaceResourceAdapter {
  readonly createSurface: (input: {
    readonly projectRef: ScopedProjectRef;
    readonly threadRef: ScopedThreadRef;
    readonly kind: "terminal" | "browser" | "file";
  }) => Promise<ThreadSurfaceDescriptor | null>;
  readonly closeOwnedResource: (surface: ThreadSurfaceDescriptor) => Promise<void>;
}
export interface ThreadMultiplexerDispatcher {
  readonly dispatch: (
    envelope: ThreadMultiplexerActionEnvelope,
  ) => Promise<ThreadMultiplexerActionOutcome>;
  readonly dispose: () => void;
}
export interface ThreadMultiplexerDispatcherDependencies {
  readonly store: ThreadMultiplexerStore;
  readonly queue: ThreadCommandQueue;
  readonly resources: ThreadSurfaceResourceAdapter;
  readonly presenters: ThreadPresenterRegistry;
  readonly transitions: PaneTransitionPresenter;
  readonly sceneFor: (document: ThreadPaneDocument) => ThreadPaneScene;
  readonly activateRelativeThread: (direction: "previous" | "next") => Promise<void> | void;
}

let identity = 0;
const nextId = (kind: "pane" | "split") => `thread-${kind}-${++identity}`;

export function createThreadMultiplexerDispatcher(
  dependencies: ThreadMultiplexerDispatcherDependencies,
): ThreadMultiplexerDispatcher {
  const execute = async (
    envelope: ThreadMultiplexerActionEnvelope,
  ): Promise<ThreadMultiplexerActionOutcome> => {
    const document = dependencies.store.selectThreadDocument(envelope.threadRef);
    if (
      !document ||
      JSON.stringify(dependencies.store.getSnapshot().activeThreadRef) !==
        JSON.stringify(envelope.threadRef)
    ) {
      return { ok: false, requestId: envelope.requestId, failure: "inactive-thread" };
    }
    if (envelope.request.id === "thread.activate-relative") {
      dependencies.presenters.releaseThread(envelope.threadRef);
      await dependencies.activateRelativeThread(envelope.request.input.direction);
      return { ok: true, requestId: envelope.requestId, changed: false, activePaneId: null };
    }

    let operation: ThreadPaneOperation;
    let createdSurface: ThreadSurfaceDescriptor | null = null;
    if (envelope.request.id === "pane.open-surface") {
      const surface = await dependencies.resources.createSurface({
        projectRef: document.projectRef,
        threadRef: document.threadRef,
        kind: envelope.request.input.kind,
      });
      if (!surface) return { ok: false, requestId: envelope.requestId, failure: "resource-failed" };
      createdSurface = surface;
      operation = {
        _tag: "place-surface",
        target: document.activePaneId,
        paneId: nextId("pane") as ThreadPaneId,
        splitId: nextId("split") as ThreadSplitId,
        intent: envelope.request.input.intent,
        surface,
      };
    } else if (envelope.request.id === "pane.focus") {
      operation = { _tag: "focus", paneId: envelope.request.input.paneId };
    } else if (envelope.request.id === "pane.focus-direction") {
      operation = { _tag: "focus-direction", direction: envelope.request.input.direction };
    } else if (envelope.request.id === "pane.zoom-toggle") {
      operation = { _tag: "zoom-toggle", paneId: document.activePaneId };
    } else if (envelope.request.id === "pane.swap-direction") {
      operation = {
        _tag: "swap-direction",
        paneId: document.activePaneId,
        direction: envelope.request.input.direction,
      };
    } else if (envelope.request.id === "pane.reparent-direction") {
      operation = {
        _tag: "reparent-direction",
        paneId: document.activePaneId,
        direction: envelope.request.input.direction,
        splitId: nextId("split") as ThreadSplitId,
      };
    } else if (envelope.request.id === "pane.flip-split") {
      operation = { _tag: "flip-active-split", paneId: document.activePaneId };
    } else if (envelope.request.id === "pane.close") {
      operation = { _tag: "close", paneId: document.activePaneId };
    } else if (envelope.request.id === "pane.resize-direction") {
      operation = {
        _tag: "resize-direction",
        paneId: document.activePaneId,
        direction: envelope.request.input.direction,
        delta: 0.05,
      };
    } else if (envelope.request.id === "pane.ratio-set") {
      operation = {
        _tag: "set-ratio",
        splitId: envelope.request.input.splitId as ThreadSplitId,
        ratio: envelope.request.input.ratio,
      };
    } else if (envelope.request.id === "layout.policy-set") {
      operation = { _tag: "set-policy", policy: envelope.request.input.policy };
    } else if (envelope.request.id === "layout.gaps-set") {
      operation = { _tag: "set-gaps", settings: envelope.request.input };
    } else if (envelope.request.id === "layout.gaps-adjust") {
      const { target, deltaPx } = envelope.request.input;
      operation = {
        _tag: "set-gaps",
        settings: {
          innerGapPx:
            target === "inner"
              ? Math.max(0, document.settings.innerGapPx + deltaPx)
              : document.settings.innerGapPx,
          outerGapPx:
            target === "outer"
              ? Math.max(0, document.settings.outerGapPx + deltaPx)
              : document.settings.outerGapPx,
        },
      };
    } else if (envelope.request.id === "layout.scroll") {
      operation = { _tag: "scroll-tape", deltaPx: envelope.request.input.deltaPx };
    } else {
      return { ok: false, requestId: envelope.requestId, failure: "stale-command" };
    }

    const result = applyThreadPaneOperation(document, operation, dependencies.sceneFor(document));
    if (!result.ok) {
      if (createdSurface?.closePolicy === "close-resource") {
        await dependencies.resources.closeOwnedResource(createdSurface);
      }
      if (result.failure === "blocked")
        dependencies.transitions.blocked(
          document.activePaneId,
          "direction" in operation ? operation.direction : "left",
        );
      if (result.failure === "blocked") {
        recordThreadPaneMotion({
          requestId: envelope.requestId,
          paneId: document.activePaneId,
          kind: "blocked",
          interrupted: false,
          reducedMotion:
            typeof matchMedia !== "undefined" &&
            matchMedia("(prefers-reduced-motion: reduce)").matches,
        });
      }
      return {
        ok: false,
        requestId: envelope.requestId,
        failure: result.failure === "invalid-document" ? "invalid-document" : "blocked",
      };
    }
    if (result.value.changed) dependencies.store.put(result.value.document);
    dependencies.transitions.present(result.value.transition);
    if (result.value.changed && operation._tag !== "focus") {
      recordThreadPaneMotion({
        requestId: envelope.requestId,
        paneId: result.value.focusPaneId,
        kind: "flip",
        interrupted: false,
        reducedMotion:
          typeof matchMedia !== "undefined" &&
          matchMedia("(prefers-reduced-motion: reduce)").matches,
      });
    }
    if (result.value.detachedSurface?.closePolicy === "close-resource") {
      await dependencies.resources.closeOwnedResource(result.value.detachedSurface);
    }
    if (operation._tag === "focus" || operation._tag === "focus-direction") {
      void dependencies.presenters.focus(result.value.focusPaneId);
      dependencies.transitions.focus(result.value.focusPaneId, envelope.origin);
      recordThreadPaneMotion({
        requestId: envelope.requestId,
        paneId: result.value.focusPaneId,
        kind: "focus",
        interrupted: false,
        reducedMotion:
          typeof matchMedia !== "undefined" &&
          matchMedia("(prefers-reduced-motion: reduce)").matches,
      });
      recordThreadPaneFocusApplied(envelope, result.value.focusPaneId);
    }
    return {
      ok: true,
      requestId: envelope.requestId,
      changed: result.value.changed,
      activePaneId: result.value.focusPaneId,
    };
  };

  return {
    dispatch: (envelope) =>
      dependencies.queue
        .enqueue(envelope, () => execute(envelope))
        .then((outcome) => {
          recordThreadPaneOutcome(envelope, outcome);
          return outcome;
        }),
    dispose: () => dependencies.queue.dispose(),
  };
}
