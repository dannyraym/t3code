import type { ThreadPaneKeybindingCommand } from "@t3tools/contracts";
import type { ThreadPaneDirection } from "./threadPaneDocument";
import type { ThreadMultiplexerActionRequest } from "./threadMultiplexerAction";

export const THREAD_PANE_COMMANDS = [
  ["pane.splitTerminal", { id: "pane.open-surface", input: { kind: "terminal", intent: "auto" } }],
  ["pane.splitBrowser", { id: "pane.open-surface", input: { kind: "browser", intent: "auto" } }],
  ["pane.splitFile", { id: "pane.open-surface", input: { kind: "file", intent: "auto" } }],
  ...(["terminal", "browser", "file"] as const).flatMap((kind) =>
    (["left", "down", "up", "right"] as const).map(
      (intent) =>
        [
          `pane.split.${kind}.${intent}` as ThreadPaneKeybindingCommand,
          { id: "pane.open-surface", input: { kind, intent } },
        ] as const,
    ),
  ),
  ["pane.zoomToggle", { id: "pane.zoom-toggle", input: {} }],
  ["pane.flipSplit", { id: "pane.flip-split", input: {} }],
  ["pane.moveLeft", { id: "pane.reparent-direction", input: { direction: "left" } }],
  ["pane.moveDown", { id: "pane.reparent-direction", input: { direction: "down" } }],
  ["pane.moveUp", { id: "pane.reparent-direction", input: { direction: "up" } }],
  ["pane.moveRight", { id: "pane.reparent-direction", input: { direction: "right" } }],
  ["pane.close", { id: "pane.close", input: {} }],
  ["pane.resizeGrow", { id: "pane.resize-direction", input: { direction: "right", delta: 0.05 } }],
  ["pane.resizeShrink", { id: "pane.resize-direction", input: { direction: "left", delta: 0.05 } }],
  ...(["left", "down", "up", "right"] as const).flatMap((direction) => [
    [
      `pane.swap${direction[0]!.toUpperCase()}${direction.slice(1)}` as ThreadPaneKeybindingCommand,
      { id: "pane.swap-direction", input: { direction } },
    ] as const,
    [
      `pane.reparent${direction[0]!.toUpperCase()}${direction.slice(1)}` as ThreadPaneKeybindingCommand,
      { id: "pane.reparent-direction", input: { direction } },
    ] as const,
    [
      `pane.resize${direction[0]!.toUpperCase()}${direction.slice(1)}` as ThreadPaneKeybindingCommand,
      { id: "pane.resize-direction", input: { direction, delta: 0.05 } },
    ] as const,
  ]),
  ...(
    [
      "manual",
      "dwindle",
      "master-stack",
      "scrolling-tape",
      "monocle",
      "all-horizontal",
      "all-vertical",
    ] as const
  ).map(
    (policy) =>
      [
        `layout.policy.${policy}` as ThreadPaneKeybindingCommand,
        { id: "layout.set-policy", input: { policy } },
      ] as const,
  ),
  ...(["inner", "outer"] as const).flatMap((gap) => [
    [
      `layout.gap.${gap}.increase` as ThreadPaneKeybindingCommand,
      { id: "layout.adjust-gap", input: { gap, deltaPx: 2 } },
    ] as const,
    [
      `layout.gap.${gap}.decrease` as ThreadPaneKeybindingCommand,
      { id: "layout.adjust-gap", input: { gap, deltaPx: -2 } },
    ] as const,
  ]),
  ["layout.scroll.left", { id: "layout.scroll", input: { deltaPx: -120 } }],
  ["layout.scroll.right", { id: "layout.scroll", input: { deltaPx: 120 } }],
] as const satisfies ReadonlyArray<
  readonly [ThreadPaneKeybindingCommand, ThreadMultiplexerActionRequest]
>;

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
