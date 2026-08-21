import { memo, useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from "react";
import { cn } from "~/lib/utils";
import type { ThreadPaneScene } from "./threadPaneGeometry";
import type {
  ThreadPaneDirection,
  ThreadPaneDocument,
  ThreadPaneId,
  ThreadSplitId,
  ThreadSurfaceDescriptor,
} from "./threadPaneDocument";
import type { PaneTransitionPresenter } from "./paneTransitionPresenter";
import { applyThreadPaneOperation } from "./threadPaneLayoutTransform";
import type { ThreadPresenterRegistry } from "./threadPresenterRegistry";
import type { ThreadPresenterLease } from "./threadPresenterRegistry";
import { recordThreadPresenterMount } from "./threadMultiplexerDiagnostics";
import { ThreadPaneGutterView } from "./ThreadPaneGutterView";
import type { ThreadPaneResizeController } from "./threadPaneResizeController";

export interface ThreadSurfaceDeckProps {
  readonly document: ThreadPaneDocument;
  readonly scene: ThreadPaneScene;
  readonly presenterRegistry: ThreadPresenterRegistry;
  readonly transitions: PaneTransitionPresenter;
  readonly resizeController: ThreadPaneResizeController;
  readonly agentSurface: ReactNode;
  readonly renderSurface: (
    surface: ThreadSurfaceDescriptor,
    context: { readonly layoutKey: string },
  ) => ReactNode;
  readonly focusSurface: (
    surface: ThreadSurfaceDescriptor,
    root: HTMLElement,
  ) => boolean | Promise<boolean>;
  readonly onActivate: (paneId: ThreadPaneId) => void;
  readonly onRatioCommit: (splitId: ThreadSplitId, ratio: number) => void;
  readonly onResizeDirection: (direction: ThreadPaneDirection) => void;
  readonly onScroll: (deltaPx: number) => void;
}

interface HostProps extends Omit<ThreadSurfaceDeckProps, "document" | "scene"> {
  readonly paneId: ThreadPaneId;
  readonly threadRef: ThreadPaneDocument["threadRef"];
  readonly surface: ThreadSurfaceDescriptor;
  readonly active: boolean;
  readonly visible: boolean;
  readonly style: CSSProperties;
  readonly layoutKey: string;
}

const ThreadSurfaceHost = memo(function ThreadSurfaceHost({
  paneId,
  threadRef,
  surface,
  active,
  visible,
  style,
  layoutKey,
  presenterRegistry,
  transitions,
  agentSurface,
  renderSurface,
  focusSurface,
  onActivate,
}: HostProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const leaseRef = useRef<ThreadPresenterLease | null>(null);
  useEffect(() => {
    const claimed = presenterRegistry.claim({ threadRef, paneId, surface });
    if (!claimed.ok) throw new Error(`Duplicate presenter for ${surface.id}`);
    leaseRef.current = claimed.lease;
    const lifetime = recordThreadPresenterMount({
      threadRef,
      paneId,
      surface,
      resourceKey: claimed.lease.resourceKey,
    });
    if (rootRef.current) rootRef.current.dataset.threadPresenterId = lifetime.presenterId;
    claimed.lease.setFocusHandle({
      focus: () => (rootRef.current ? focusSurface(surface, rootRef.current) : false),
    });
    return () => {
      lifetime.unmount();
      leaseRef.current = null;
      claimed.lease.release();
    };
  }, [focusSurface, paneId, presenterRegistry, surface, threadRef]);
  const body = useMemo(
    () =>
      surface.resource.kind === "agent" ? agentSurface : renderSurface(surface, { layoutKey }),
    [agentSurface, layoutKey, renderSurface, surface],
  );

  return (
    <div
      ref={(node) => {
        rootRef.current = node;
        transitions.register(
          paneId,
          node && feedbackRef.current ? { geometry: node, feedback: feedbackRef.current } : null,
        );
      }}
      tabIndex={-1}
      aria-label={`${surface.resource.kind} pane`}
      data-thread-pane={paneId}
      data-thread-surface={surface.resource.kind}
      data-thread-surface-id={surface.id}
      data-active={active ? "true" : "false"}
      data-visible={visible ? "true" : "false"}
      className={cn(
        "absolute min-h-0 min-w-0 overflow-hidden bg-background outline-none",
        active ? "z-20" : "z-10",
        !visible && "pointer-events-none opacity-0",
      )}
      style={style}
      onPointerDownCapture={() => onActivate(paneId)}
      onFocusCapture={(event) => {
        if (event.target instanceof HTMLElement && event.target !== rootRef.current) {
          leaseRef.current?.rememberFocusTarget(event.target);
        }
      }}
    >
      <div
        ref={(node) => {
          feedbackRef.current = node;
          transitions.register(
            paneId,
            rootRef.current && node ? { geometry: rootRef.current, feedback: node } : null,
          );
        }}
        className={cn(
          "size-full overflow-hidden outline outline-1 -outline-offset-1",
          active ? "outline-accent-foreground/60" : "outline-border/70",
        )}
      >
        {body}
      </div>
    </div>
  );
});

export function ThreadSurfaceDeck(props: ThreadSurfaceDeckProps) {
  const deckRef = useRef<HTMLDivElement>(null);
  const wheelRef = useRef({ delta: 0, frame: 0 });
  const writeSceneGeometry = (scene: ThreadPaneScene) => {
    const deck = deckRef.current;
    if (!deck) return;
    for (const item of scene.items) {
      const node = deck.querySelector<HTMLElement>(`[data-thread-pane="${item.paneId}"]`);
      if (!node) continue;
      node.style.left = `${item.rect.x}px`;
      node.style.top = `${item.rect.y}px`;
      node.style.width = `${item.rect.width}px`;
      node.style.height = `${item.rect.height}px`;
    }
  };
  useEffect(
    () => () => {
      if (wheelRef.current.frame) cancelAnimationFrame(wheelRef.current.frame);
    },
    [],
  );
  return (
    <div
      ref={deckRef}
      className="absolute inset-0 overflow-hidden"
      data-thread-multiplexer-deck
      onWheel={(event) => {
        if (props.document.layoutPolicy !== "scrolling-tape") return;
        wheelRef.current.delta +=
          Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
        if (wheelRef.current.frame) return;
        wheelRef.current.frame = requestAnimationFrame(() => {
          const delta = wheelRef.current.delta;
          wheelRef.current = { delta: 0, frame: 0 };
          props.onScroll(delta);
        });
      }}
    >
      {props.scene.items.map((item) => {
        const surface = props.document.surfaces.find((entry) => entry.id === item.surfaceId);
        if (!surface) return null;
        return (
          <ThreadSurfaceHost
            key={surface.id}
            {...props}
            paneId={item.paneId}
            threadRef={props.document.threadRef}
            surface={surface}
            active={props.document.activePaneId === item.paneId}
            visible={item.visible}
            layoutKey={`${item.rect.x}:${item.rect.y}:${item.rect.width}:${item.rect.height}:${item.visible}`}
            style={{
              left: item.rect.x,
              top: item.rect.y,
              width: item.rect.width,
              height: item.rect.height,
            }}
          />
        );
      })}
      {props.scene.gutters.map((gutter) => (
        <ThreadPaneGutterView
          key={gutter.splitId}
          gutter={gutter}
          controller={props.resizeController}
          onCommit={props.onRatioCommit}
          onResizeDirection={props.onResizeDirection}
          onPreview={(splitId, ratio) => {
            const result = applyThreadPaneOperation(
              props.document,
              { _tag: "set-ratio", splitId, ratio },
              props.scene,
            );
            if (result.ok) writeSceneGeometry(result.value.transition.after);
          }}
          onPreviewEnd={() => writeSceneGeometry(props.scene)}
        />
      ))}
    </div>
  );
}
