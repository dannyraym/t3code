import type { WorkspaceDirection } from "./workspaceTopology";

export function workspaceFixedDirectionFromKeyboardEvent(
  event: Pick<KeyboardEvent, "type" | "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">,
): WorkspaceDirection | null {
  if (
    event.type !== "keydown" ||
    !event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey
  ) {
    return null;
  }
  const directions = { h: "left", j: "down", k: "up", l: "right" } as const;
  return directions[event.key.toLowerCase() as keyof typeof directions] ?? null;
}
