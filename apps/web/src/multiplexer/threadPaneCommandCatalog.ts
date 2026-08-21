import type { ThreadPaneKeybindingCommand } from "@t3tools/contracts";
import type { ThreadPaneDirection } from "./threadPaneDocument";
import type { ThreadMultiplexerActionRequest } from "./threadMultiplexerAction";

export interface ThreadPaneCommandDescriptor {
  readonly command: ThreadPaneKeybindingCommand;
  readonly title: string;
  readonly request: ThreadMultiplexerActionRequest;
}

const descriptor = (
  command: ThreadPaneKeybindingCommand,
  title: string,
  request: ThreadMultiplexerActionRequest,
): ThreadPaneCommandDescriptor => ({ command, title, request });
const capitalize = (value: string) => `${value[0]!.toUpperCase()}${value.slice(1)}`;
const directions = ["left", "down", "up", "right"] as const;

export const THREAD_PANE_COMMANDS: ReadonlyArray<ThreadPaneCommandDescriptor> = [
  descriptor("pane.splitTerminal", "Split terminal pane", {
    id: "pane.open-surface",
    input: { kind: "terminal", intent: "auto" },
  }),
  descriptor("pane.splitBrowser", "Split browser pane", {
    id: "pane.open-surface",
    input: { kind: "browser", intent: "auto" },
  }),
  descriptor("pane.splitFile", "Split file pane", {
    id: "pane.open-surface",
    input: { kind: "file", intent: "auto" },
  }),
  ...(["terminal", "browser", "file"] as const).flatMap((kind) =>
    directions.map((intent) =>
      descriptor(`pane.split.${kind}.${intent}`, `Split ${kind} ${intent}`, {
        id: "pane.open-surface",
        input: { kind, intent },
      }),
    ),
  ),
  descriptor("pane.zoomToggle", "Zoom or unzoom pane", {
    id: "pane.zoom-toggle",
    input: {},
  }),
  descriptor("pane.flipSplit", "Flip active split", { id: "pane.flip-split", input: {} }),
  ...directions.map((direction) =>
    descriptor(
      `pane.move${capitalize(direction)}` as ThreadPaneKeybindingCommand,
      `Move pane ${direction}`,
      {
        id: "pane.reparent-direction",
        input: { direction },
      },
    ),
  ),
  descriptor("pane.close", "Close pane", { id: "pane.close", input: {} }),
  descriptor("pane.resizeGrow", "Grow pane", {
    id: "pane.resize-direction",
    input: { direction: "right" },
  }),
  descriptor("pane.resizeShrink", "Shrink pane", {
    id: "pane.resize-direction",
    input: { direction: "left" },
  }),
  ...directions.flatMap((direction) => [
    descriptor(
      `pane.swap${capitalize(direction)}` as ThreadPaneKeybindingCommand,
      `Swap pane ${direction}`,
      { id: "pane.swap-direction", input: { direction } },
    ),
    descriptor(
      `pane.reparent${capitalize(direction)}` as ThreadPaneKeybindingCommand,
      `Reparent pane ${direction}`,
      { id: "pane.reparent-direction", input: { direction } },
    ),
    descriptor(
      `pane.resize${capitalize(direction)}` as ThreadPaneKeybindingCommand,
      `Resize pane ${direction}`,
      { id: "pane.resize-direction", input: { direction } },
    ),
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
  ).map((policy) =>
    descriptor(`layout.policy.${policy}`, `Use ${policy.replaceAll("-", " ")} layout`, {
      id: "layout.policy-set",
      input: { policy },
    }),
  ),
  ...(["inner", "outer"] as const).flatMap((target) => [
    descriptor(`layout.gap.${target}.increase`, `Increase ${target} pane gap`, {
      id: "layout.gaps-adjust",
      input: { target, deltaPx: 2 },
    }),
    descriptor(`layout.gap.${target}.decrease`, `Decrease ${target} pane gap`, {
      id: "layout.gaps-adjust",
      input: { target, deltaPx: -2 },
    }),
  ]),
  descriptor("layout.scroll.left", "Scroll pane tape left", {
    id: "layout.scroll",
    input: { deltaPx: -120 },
  }),
  descriptor("layout.scroll.right", "Scroll pane tape right", {
    id: "layout.scroll",
    input: { deltaPx: 120 },
  }),
];

export function threadPaneRequestForCommand(
  command: string,
): ThreadMultiplexerActionRequest | null {
  return THREAD_PANE_COMMANDS.find((descriptor) => descriptor.command === command)?.request ?? null;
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
