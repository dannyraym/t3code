import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import {
  DESKTOP_THREAD_PANE_COMMANDS,
  DesktopEnvironmentBootstrapSchema,
  DesktopThreadPaneCommand,
} from "./ipc.ts";

describe("DesktopThreadPaneCommand", () => {
  it("round-trips every renderer and browser-guest command", () => {
    const decode = Schema.decodeUnknownSync(DesktopThreadPaneCommand);
    for (const command of DESKTOP_THREAD_PANE_COMMANDS) expect(decode(command)).toBe(command);
  });
});

describe("DesktopEnvironmentBootstrapSchema", () => {
  const decode = Schema.decodeUnknownSync(DesktopEnvironmentBootstrapSchema);

  it("preserves the concrete running distro separately from the backend id", () => {
    expect(
      decode({
        id: "wsl:default",
        label: "WSL (Ubuntu)",
        runningDistro: "Ubuntu",
        httpBaseUrl: "http://127.0.0.1:3774/",
        wsBaseUrl: "ws://127.0.0.1:3774/",
      }),
    ).toEqual({
      id: "wsl:default",
      label: "WSL (Ubuntu)",
      runningDistro: "Ubuntu",
      httpBaseUrl: "http://127.0.0.1:3774/",
      wsBaseUrl: "ws://127.0.0.1:3774/",
    });
  });

  it("allows non-running and non-WSL bootstraps to report no running distro", () => {
    expect(
      decode({
        id: "primary",
        label: "Windows",
        runningDistro: null,
        httpBaseUrl: null,
        wsBaseUrl: null,
      }).runningDistro,
    ).toBeNull();
  });
});
