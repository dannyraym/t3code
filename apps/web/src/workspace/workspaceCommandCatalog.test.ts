import { describe, expect, it } from "vite-plus/test";

import { workspaceFixedDirectionFromKeyboardEvent } from "./workspaceCommandCatalog";

const event = (overrides: Partial<KeyboardEvent> = {}) =>
  ({
    type: "keydown",
    key: "h",
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...overrides,
  }) as KeyboardEvent;

describe("workspace fixed directions", () => {
  it.each([
    ["h", "left"],
    ["j", "down"],
    ["k", "up"],
    ["l", "right"],
    ["H", "left"],
  ] as const)("maps exact Ctrl+%s to %s", (key, direction) => {
    expect(workspaceFixedDirectionFromKeyboardEvent(event({ key }))).toBe(direction);
  });

  it.each([
    { altKey: true },
    { metaKey: true },
    { shiftKey: true },
    { ctrlKey: false },
    { type: "keyup" },
    { key: "x" },
  ])("rejects non-exact input %#", (overrides) => {
    expect(workspaceFixedDirectionFromKeyboardEvent(event(overrides))).toBeNull();
  });
});
