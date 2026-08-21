import type { CSSProperties } from "react";
import type { ThreadPaneGutter } from "./threadPaneGeometry";
import type { ThreadPaneDirection, ThreadSplitId } from "./threadPaneDocument";
import type { ThreadPaneResizeController } from "./threadPaneResizeController";

export interface ThreadPaneGutterProps {
  readonly gutter: ThreadPaneGutter;
  readonly controller: ThreadPaneResizeController;
  readonly onCommit: (splitId: ThreadSplitId, ratio: number) => void;
  readonly onResizeDirection: (direction: ThreadPaneDirection) => void;
  readonly onPreview?: (splitId: ThreadSplitId, ratio: number) => void;
  readonly onPreviewEnd?: () => void;
}

const coordinate = (axis: ThreadPaneGutter["axis"], event: { clientX: number; clientY: number }) =>
  axis === "x" ? event.clientX : event.clientY;

export function ThreadPaneGutterView(props: ThreadPaneGutterProps) {
  const { gutter, controller } = props;
  return (
    <div
      ref={(node) => controller.register(gutter.splitId, node)}
      role="separator"
      tabIndex={0}
      aria-label={`Resize ${gutter.axis === "x" ? "columns" : "rows"}`}
      aria-orientation={gutter.axis === "x" ? "vertical" : "horizontal"}
      aria-valuemin={Math.round(gutter.minimumRatio * 100)}
      aria-valuemax={Math.round(gutter.maximumRatio * 100)}
      aria-valuenow={Math.round(gutter.ratio * 100)}
      data-thread-pane-gutter={gutter.splitId}
      className="group absolute z-30 touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={
        {
          left: gutter.rect.x,
          top: gutter.rect.y,
          width: gutter.rect.width,
          height: gutter.rect.height,
          cursor: gutter.axis === "x" ? "col-resize" : "row-resize",
          transform:
            gutter.axis === "x"
              ? "translateX(var(--thread-pane-resize-offset, 0px))"
              : "translateY(var(--thread-pane-resize-offset, 0px))",
        } satisfies CSSProperties
      }
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        controller.begin({
          pointerId: event.pointerId,
          split: gutter,
          coordinatePx: coordinate(gutter.axis, event),
          commit: props.onCommit,
          ...(props.onPreview ? { preview: props.onPreview } : {}),
          ...(props.onPreviewEnd ? { restorePreview: props.onPreviewEnd } : {}),
        });
      }}
      onPointerMove={(event) => controller.move(event.pointerId, coordinate(gutter.axis, event))}
      onPointerUp={(event) => {
        controller.end(event.pointerId);
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      }}
      onPointerCancel={(event) => controller.cancel(event.pointerId)}
      onLostPointerCapture={(event) => controller.cancel(event.pointerId)}
      onKeyDown={(event) => {
        const direction = {
          ArrowLeft: "left",
          ArrowDown: "down",
          ArrowUp: "up",
          ArrowRight: "right",
        }[event.key] as ThreadPaneDirection | undefined;
        if (!direction) return;
        const matchingAxis =
          gutter.axis === "x"
            ? direction === "left" || direction === "right"
            : direction === "up" || direction === "down";
        if (!matchingAxis) return;
        event.preventDefault();
        props.onResizeDirection(direction);
      }}
    >
      <div
        aria-hidden="true"
        className={
          gutter.axis === "x"
            ? "absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border/50 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
            : "absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-border/50 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
        }
      />
    </div>
  );
}
