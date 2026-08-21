import type { ThreadPaneDirection } from "./threadPaneDocument";
import type { ThreadMultiplexerActionRequest } from "./threadMultiplexerAction";

export const THREAD_PANE_COMMANDS = [
  ["pane.splitTerminal", { id: "pane.open-surface", input: { kind: "terminal" } }],
  ["pane.splitBrowser", { id: "pane.open-surface", input: { kind: "browser" } }],
  ["pane.splitFile", { id: "pane.open-surface", input: { kind: "file" } }],
  ["pane.zoomToggle", { id: "pane.zoom-toggle", input: {} }],
  ["pane.moveLeft", { id: "pane.move-direction", input: { direction: "left" } }],
  ["pane.moveDown", { id: "pane.move-direction", input: { direction: "down" } }],
  ["pane.moveUp", { id: "pane.move-direction", input: { direction: "up" } }],
  ["pane.moveRight", { id: "pane.move-direction", input: { direction: "right" } }],
  ["pane.close", { id: "pane.close", input: {} }],
  ["pane.resizeGrow", { id: "pane.resize", input: { delta: 0.05 } }],
  ["pane.resizeShrink", { id: "pane.resize", input: { delta: -0.05 } }],
] as const satisfies ReadonlyArray<readonly [string, ThreadMultiplexerActionRequest]>;

export function threadPaneRequestForCommand(
  command: string,
): ThreadMultiplexerActionRequest | null {
  return THREAD_PANE_COMMANDS.find(([id]) => id === command)?.[1] ?? null;
}
export function fixedThreadPaneDirection(
  event: Pick<KeyboardEvent, "type" | "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">,
): ThreadPaneDirection | null {
  if (event.type !== "keydown" || !event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
    return null;
  return (
    ({ h: "left", j: "down", k: "up", l: "right" } as const)[
      event.key.toLowerCase() as "h" | "j" | "k" | "l"
    ] ?? null
  );
}
