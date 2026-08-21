import type {
  DesktopThreadPaneCommand,
  ResolvedKeybindingsConfig,
  ScopedProjectRef,
  ScopedThreadRef,
} from "@t3tools/contracts";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { resolveShortcutCommand } from "~/keybindings";
import { requestThreadTraversal } from "~/threadTraversalBus";
import { createPaneTransitionPresenter } from "./paneTransitionPresenter";
import { createDeferredFinalizer } from "./deferredFinalizer";
import { createThreadCommandQueue } from "./threadCommandQueue";
import {
  fixedThreadPaneDirection,
  threadPaneRequestForCommand,
  THREAD_PANE_COMMANDS,
} from "./threadPaneCommandCatalog";
import { useRegisterThreadPaneCommandSource } from "./threadPaneCommandSource";
import { projectThreadPaneScene } from "./threadPaneGeometry";
import type { ThreadPaneId, ThreadSurfaceDescriptor } from "./threadPaneDocument";
import {
  createThreadMultiplexerDispatcher,
  type ThreadSurfaceResourceAdapter,
} from "./threadMultiplexerDispatcher";
import {
  makeThreadMultiplexerActionEnvelope,
  type ThreadMultiplexerActionOrigin,
  type ThreadMultiplexerActionRequest,
} from "./threadMultiplexerAction";
import type { ThreadMultiplexerStore } from "./threadMultiplexerStore";
import { createThreadPresenterRegistry } from "./threadPresenterRegistry";
import { ThreadSurfaceDeck } from "./ThreadSurfaceDeck";
import { ThreadPaneSettingsPopover } from "./ThreadPaneSettingsPopover";
import { createThreadPaneResizeController } from "./threadPaneResizeController";
import {
  installThreadMultiplexerDiagnostics,
  recordThreadPaneInput,
} from "./threadMultiplexerDiagnostics";

export interface ThreadMultiplexerRootProps {
  readonly enabled: boolean;
  readonly store: ThreadMultiplexerStore;
  readonly projectRef: ScopedProjectRef;
  readonly threadRef: ScopedThreadRef;
  readonly keybindings: ResolvedKeybindingsConfig;
  readonly agentSurface: ReactNode;
  readonly seedSurface: ThreadSurfaceDescriptor | null;
  readonly createSurface: ThreadSurfaceResourceAdapter["createSurface"];
  readonly closeOwnedResource: ThreadSurfaceResourceAdapter["closeOwnedResource"];
  readonly renderSurface: (
    surface: ThreadSurfaceDescriptor,
    context: { readonly layoutKey: string },
  ) => ReactNode;
  readonly focusSurface: (
    surface: ThreadSurfaceDescriptor,
    root: HTMLElement,
  ) => boolean | Promise<boolean>;
}

export function ThreadMultiplexerRoot(props: ThreadMultiplexerRootProps) {
  installThreadMultiplexerDiagnostics();
  const createSurfaceRef = useRef(props.createSurface);
  const closeSurfaceRef = useRef(props.closeOwnedResource);
  createSurfaceRef.current = props.createSurface;
  closeSurfaceRef.current = props.closeOwnedResource;
  const rootRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef({ widthPx: 1, heightPx: 1 });
  const [viewport, setViewport] = useState(viewportRef.current);

  useEffect(() => {
    if (!props.enabled) return;
    props.store.ensureThread({
      projectRef: props.projectRef,
      threadRef: props.threadRef,
      seedSurface: props.seedSurface,
    });
  }, [props.enabled, props.projectRef, props.seedSurface, props.store, props.threadRef]);
  useSyncExternalStore(props.store.subscribe, props.store.getSnapshot, props.store.getSnapshot);
  const document = props.store.selectThreadDocument(props.threadRef);

  const presenterRegistryRef = useRef<ReturnType<typeof createThreadPresenterRegistry> | null>(
    null,
  );
  presenterRegistryRef.current ??= createThreadPresenterRegistry();
  const transitionsRef = useRef<ReturnType<typeof createPaneTransitionPresenter> | null>(null);
  transitionsRef.current ??= createPaneTransitionPresenter();
  const resizeControllerRef = useRef<ReturnType<typeof createThreadPaneResizeController> | null>(
    null,
  );
  resizeControllerRef.current ??= createThreadPaneResizeController();
  const queueRef = useRef<ReturnType<typeof createThreadCommandQueue> | null>(null);
  queueRef.current ??= createThreadCommandQueue();
  const dispatcherRef = useRef<ReturnType<typeof createThreadMultiplexerDispatcher> | null>(null);
  dispatcherRef.current ??= createThreadMultiplexerDispatcher({
    store: props.store,
    queue: queueRef.current,
    presenters: presenterRegistryRef.current,
    transitions: transitionsRef.current,
    sceneFor: (activeDocument) => projectThreadPaneScene(activeDocument, viewportRef.current),
    activateRelativeThread: (direction) => {
      requestThreadTraversal(direction);
    },
    resources: {
      createSurface: (input) => createSurfaceRef.current(input),
      closeOwnedResource: (surface) => closeSurfaceRef.current(surface),
    },
  });
  const dispatcher = dispatcherRef.current;
  const finalizerRef = useRef<ReturnType<typeof createDeferredFinalizer> | null>(null);
  finalizerRef.current ??= createDeferredFinalizer(() => {
    dispatcher.dispose();
    presenterRegistryRef.current?.dispose();
    transitionsRef.current?.dispose();
    resizeControllerRef.current?.dispose();
  });

  useEffect(() => {
    if (!props.enabled) return;
    props.store.activateThread(props.threadRef);
    return () => presenterRegistryRef.current?.releaseThread(props.threadRef);
  }, [props.enabled, props.store, props.threadRef]);
  useEffect(() => finalizerRef.current?.setup(), []);

  useEffect(() => {
    if (!props.enabled || !rootRef.current) return;
    const update = (widthPx: number, heightPx: number) => {
      const next = { widthPx: Math.max(1, widthPx), heightPx: Math.max(1, heightPx) };
      if (
        next.widthPx === viewportRef.current.widthPx &&
        next.heightPx === viewportRef.current.heightPx
      )
        return;
      viewportRef.current = next;
      setViewport(next);
    };
    const observer = new ResizeObserver(([entry]) => {
      if (entry) update(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(rootRef.current);
    const rect = rootRef.current.getBoundingClientRect();
    update(rect.width, rect.height);
    return () => observer.disconnect();
  }, [props.enabled]);

  const dispatchRequest = useCallback(
    async (request: ThreadMultiplexerActionRequest, origin: ThreadMultiplexerActionOrigin) => {
      const envelope = makeThreadMultiplexerActionEnvelope({
        threadRef: props.threadRef,
        origin,
        request,
      });
      recordThreadPaneInput(envelope);
      await dispatcher.dispatch(envelope);
    },
    [dispatcher, props.threadRef],
  );
  const commandSource = useMemo(
    () =>
      props.enabled
        ? { threadRef: props.threadRef, commands: THREAD_PANE_COMMANDS, dispatchRequest }
        : null,
    [dispatchRequest, props.enabled, props.threadRef],
  );
  useRegisterThreadPaneCommandSource(commandSource);

  useEffect(() => {
    if (!props.enabled || !document) return;
    const frame = window.requestAnimationFrame(() => {
      void presenterRegistryRef.current?.focus(document.activePaneId);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [document?.activePaneId, document?.revision, props.enabled]);

  useEffect(() => {
    if (!props.enabled) return;
    const bridge = window.desktopBridge?.threadPanes;
    if (!bridge) return;
    const commands = new Set([
      ...THREAD_PANE_COMMANDS.map(({ command }) => command),
      "thread.previous",
      "thread.next",
    ]);
    const bindings = props.keybindings.flatMap((binding) =>
      commands.has(binding.command)
        ? [{ command: binding.command as DesktopThreadPaneCommand, shortcut: binding.shortcut }]
        : [],
    );
    void bridge.setContext({ threadRef: props.threadRef, bindings });
    return () => void bridge.setContext({ threadRef: null, bindings: [] });
  }, [props.enabled, props.keybindings, props.threadRef]);

  useEffect(() => {
    if (!props.enabled) return;
    const bridge = window.desktopBridge?.threadPanes;
    if (!bridge) return;
    return bridge.onShortcut((event) => {
      if (JSON.stringify(event.threadRef) !== JSON.stringify(props.threadRef)) return;
      const activeDocument = props.store.selectThreadDocument(props.threadRef);
      if (
        !activeDocument?.surfaces.some(
          (surface) =>
            surface.resource.kind === "browser" && surface.resource.tabId === event.browserTabId,
        )
      ) {
        return;
      }
      const direction = {
        "pane.focusLeft": "left",
        "pane.focusDown": "down",
        "pane.focusUp": "up",
        "pane.focusRight": "right",
      } as const;
      const fixed = direction[event.command as keyof typeof direction];
      const request = fixed
        ? ({ id: "pane.focus-direction", input: { direction: fixed } } as const)
        : event.command === "thread.previous" || event.command === "thread.next"
          ? ({
              id: "thread.activate-relative",
              input: { direction: event.command === "thread.previous" ? "previous" : "next" },
            } as const)
          : threadPaneRequestForCommand(event.command);
      if (request) void dispatchRequest(request, "desktop-browser-guest");
    });
  }, [dispatchRequest, props.enabled, props.store, props.threadRef]);

  useEffect(() => {
    if (!props.enabled) return;
    const handler = (event: KeyboardEvent) => {
      const direction = fixedThreadPaneDirection(event);
      const command = direction
        ? null
        : resolveShortcutCommand(event, props.keybindings, {
            context: { terminalFocus: false },
          });
      const request = direction
        ? ({ id: "pane.focus-direction", input: { direction } } as const)
        : command === "thread.previous" || command === "thread.next"
          ? ({
              id: "thread.activate-relative",
              input: { direction: command === "thread.previous" ? "previous" : "next" },
            } as const)
          : command
            ? threadPaneRequestForCommand(command)
            : null;
      if (!request) return;
      event.preventDefault();
      // A thread traversal can synchronously mount the destination root while
      // this same native event is still dispatching on `window`. Prevent that
      // newly-installed capture listener from replaying the command.
      event.stopImmediatePropagation();
      void dispatchRequest(request, "keyboard");
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [dispatchRequest, props.enabled, props.keybindings]);

  if (!props.enabled || !document) return props.agentSurface;
  const scene = projectThreadPaneScene(document, viewport);
  return (
    <div
      ref={rootRef}
      className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-background"
      data-thread-multiplexer
      data-thread-revision={document.revision}
    >
      <ThreadSurfaceDeck
        document={document}
        scene={scene}
        presenterRegistry={presenterRegistryRef.current}
        transitions={transitionsRef.current}
        resizeController={resizeControllerRef.current}
        agentSurface={props.agentSurface}
        renderSurface={props.renderSurface}
        focusSurface={props.focusSurface}
        onActivate={(paneId: ThreadPaneId) =>
          void dispatchRequest({ id: "pane.focus", input: { paneId } }, "pointer")
        }
        onRatioCommit={(splitId, ratio) =>
          void dispatchRequest({ id: "pane.ratio-set", input: { splitId, ratio } }, "pointer")
        }
        onResizeDirection={(direction) =>
          void dispatchRequest({ id: "pane.resize-direction", input: { direction } }, "pointer")
        }
        onScroll={(deltaPx) =>
          void dispatchRequest({ id: "layout.scroll", input: { deltaPx } }, "pointer")
        }
      />
      <ThreadPaneSettingsPopover
        policy={document.layoutPolicy}
        settings={document.settings}
        dispatch={dispatchRequest}
      />
    </div>
  );
}
