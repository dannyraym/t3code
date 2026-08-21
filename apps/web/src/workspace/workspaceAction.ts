import type { WorkspaceAxis, WorkspaceDirection } from "./workspaceTopology";

export type WorkspaceActionOrigin = "keyboard" | "command-palette" | "desktop-browser-guest" | "ui";

export type WorkspaceActionRequest =
  | { readonly id: "workspace.mode.toggle"; readonly input: Record<string, never> }
  | {
      readonly id: "workspace.pane.focus-direction";
      readonly input: { readonly direction: WorkspaceDirection };
    }
  | { readonly id: "workspace.pane.split"; readonly input: { readonly axis: WorkspaceAxis } }
  | { readonly id: "workspace.pane.close"; readonly input: Record<string, never> };

export interface WorkspaceActionEnvelope {
  readonly origin: WorkspaceActionOrigin;
  readonly request: WorkspaceActionRequest;
}

export function workspaceRequestForCommand(command: string): WorkspaceActionRequest | null {
  switch (command) {
    case "workspace.toggle":
      return { id: "workspace.mode.toggle", input: {} };
    case "workspace.splitRight":
      return { id: "workspace.pane.split", input: { axis: "x" } };
    case "workspace.splitDown":
      return { id: "workspace.pane.split", input: { axis: "y" } };
    case "workspace.closePane":
      return { id: "workspace.pane.close", input: {} };
    default:
      return null;
  }
}
