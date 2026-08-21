import type { ScopedThreadRef } from "@t3tools/contracts";
import type { ThreadPaneDirection, ThreadPaneId } from "./threadPaneDocument";

export type ThreadMultiplexerActionOrigin =
  | "keyboard"
  | "command-palette"
  | "desktop-browser-guest"
  | "pointer";
export type ThreadMultiplexerActionRequest =
  | { readonly id: "pane.focus"; readonly input: { readonly paneId: ThreadPaneId } }
  | {
      readonly id: "pane.focus-direction";
      readonly input: { readonly direction: ThreadPaneDirection };
    }
  | {
      readonly id: "pane.open-surface";
      readonly input: { readonly kind: "terminal" | "browser" | "file" };
    }
  | { readonly id: "pane.zoom-toggle"; readonly input: Record<string, never> }
  | {
      readonly id: "pane.move-direction";
      readonly input: { readonly direction: ThreadPaneDirection };
    }
  | { readonly id: "pane.close"; readonly input: Record<string, never> }
  | { readonly id: "pane.resize"; readonly input: { readonly delta: -0.05 | 0.05 } }
  | {
      readonly id: "thread.activate-relative";
      readonly input: { readonly direction: "previous" | "next" };
    };
export interface ThreadMultiplexerActionEnvelope {
  readonly requestId: string;
  readonly threadRef: ScopedThreadRef;
  readonly origin: ThreadMultiplexerActionOrigin;
  readonly request: ThreadMultiplexerActionRequest;
}
export type ThreadMultiplexerActionOutcome =
  | {
      readonly ok: true;
      readonly requestId: string;
      readonly changed: boolean;
      readonly activePaneId: ThreadPaneId | null;
    }
  | {
      readonly ok: false;
      readonly requestId: string;
      readonly failure:
        | "inactive-thread"
        | "blocked"
        | "resource-failed"
        | "invalid-document"
        | "stale-command";
    };
let nextRequestId = 0;
export function makeThreadMultiplexerActionEnvelope(
  input: Omit<ThreadMultiplexerActionEnvelope, "requestId">,
): ThreadMultiplexerActionEnvelope {
  return { ...input, requestId: `thread-pane-${++nextRequestId}` };
}
