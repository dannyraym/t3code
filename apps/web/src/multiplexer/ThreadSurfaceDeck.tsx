import { memo, useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from "react";
import { cn } from "~/lib/utils";
import type { ThreadPaneScene } from "./threadPaneGeometry";
import type {
  ThreadPaneDocument,
  ThreadPaneId,
  ThreadSurfaceDescriptor,
} from "./threadPaneDocument";
import type { PaneTransitionPresenter } from "./paneTransitionPresenter";
import type { ThreadPresenterRegistry } from "./threadPresenterRegistry";
import type { ThreadPresenterLease } from "./threadPresenterRegistry";
import { recordThreadPresenterMount } from "./threadMultiplexerDiagnostics";

export interface ThreadSurfaceDeckProps {
  readonly document: ThreadPaneDocument;
  readonly scene: ThreadPaneScene;
  readonly presenterRegistry: ThreadPresenterRegistry;
  readonly transitions: PaneTransitionPresenter;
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
        transitions.register(paneId, node);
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
        "transition-[left,top,width,height,opacity] duration-150 ease-out motion-reduce:transition-none",
        active && "z-20 ring-1 ring-inset ring-accent-foreground/60",
        !active && "z-10 border border-border/70",
        !visible && "pointer-events-none opacity-0",
        "data-[blocked=true]:ring-2 data-[blocked=true]:ring-destructive/70",
      )}
      style={style}
      onPointerDownCapture={() => onActivate(paneId)}
      onFocusCapture={(event) => {
        if (event.target instanceof HTMLElement && event.target !== rootRef.current) {
          leaseRef.current?.rememberFocusTarget(event.target);
        }
      }}
    >
      {body}
    </div>
  );
});

export function ThreadSurfaceDeck(props: ThreadSurfaceDeckProps) {
  return (
    <div className="absolute inset-0 overflow-hidden" data-thread-multiplexer-deck>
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
              left: `${item.rect.x * 100}%`,
              top: `${item.rect.y * 100}%`,
              width: `${item.rect.width * 100}%`,
              height: `${item.rect.height * 100}%`,
            }}
          />
        );
      })}
    </div>
  );
}
