import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { MAIN_LEFT_LAYOUT_POLICY } from "./mainLeftLayoutPolicy";
import { fixedThreadPaneDirection, threadPaneRequestForCommand } from "./threadPaneCommandCatalog";
import { projectThreadPaneScene } from "./threadPaneGeometry";
import { applyThreadPaneOperation } from "./threadPaneLayoutTransform";
import {
  createInitialThreadPaneDocument,
  threadPaneLeaves,
  validateThreadPaneDocument,
  type ThreadPaneDocument,
  type ThreadPaneId,
  type ThreadSplitId,
  type ThreadSurfaceDescriptor,
  type ThreadSurfaceId,
} from "./threadPaneDocument";
import { createThreadMultiplexerStore } from "./threadMultiplexerStore";
import { makeThreadMultiplexerActionEnvelope } from "./threadMultiplexerAction";

const environmentId = EnvironmentId.make("local");
const projectRef = scopeProjectRef(environmentId, ProjectId.make("project-1"));
const threadRef = scopeThreadRef(environmentId, ThreadId.make("thread-1"));
const pane = (value: string) => value as ThreadPaneId;
const surfaceId = (value: string) => value as ThreadSurfaceId;
const split = (value: string) => value as ThreadSplitId;
const surface = (kind: "terminal" | "browser", id: string): ThreadSurfaceDescriptor => ({
  id: surfaceId(`surface-${id}`),
  closePolicy: "close-resource",
  resource:
    kind === "terminal" ? { kind, threadRef, terminalId: id } : { kind, threadRef, tabId: id },
});

const initial = () =>
  createInitialThreadPaneDocument({
    projectRef,
    threadRef,
    agentPaneId: pane("agent"),
    agentSurfaceId: surfaceId("agent-surface"),
  });

function place(
  document: ThreadPaneDocument,
  descriptor: ThreadSurfaceDescriptor,
  paneId: string,
): ThreadPaneDocument {
  const result = applyThreadPaneOperation(
    document,
    {
      _tag: "place-surface",
      target: document.activePaneId,
      paneId: pane(paneId),
      splitId: split(`split-${paneId}`),
      surface: descriptor,
    },
    MAIN_LEFT_LAYOUT_POLICY,
  );
  if (!result.ok) throw new Error(result.failure);
  return result.value.document;
}

describe("thread pane foundation", () => {
  it("maps every acceptance command into the serializable action path", () => {
    expect(threadPaneRequestForCommand("pane.splitTerminal")).toEqual({
      id: "pane.open-surface",
      input: { kind: "terminal" },
    });
    expect(threadPaneRequestForCommand("pane.splitBrowser")).toEqual({
      id: "pane.open-surface",
      input: { kind: "browser" },
    });
    expect(threadPaneRequestForCommand("pane.zoomToggle")?.id).toBe("pane.zoom-toggle");
    expect(threadPaneRequestForCommand("pane.moveLeft")).toEqual({
      id: "pane.move-direction",
      input: { direction: "left" },
    });
    expect(threadPaneRequestForCommand("pane.close")?.id).toBe("pane.close");
    expect(threadPaneRequestForCommand("pane.resizeGrow")).toEqual({
      id: "pane.resize",
      input: { delta: 0.05 },
    });
    expect(threadPaneRequestForCommand("pane.resizeShrink")).toEqual({
      id: "pane.resize",
      input: { delta: -0.05 },
    });
  });

  it("reserves only exact Ctrl+H/J/K/L for directional focus", () => {
    const event = (key: string, overrides: Partial<KeyboardEvent> = {}) =>
      ({
        type: "keydown",
        key,
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: false,
        ...overrides,
      }) as KeyboardEvent;
    expect(fixedThreadPaneDirection(event("h"))).toBe("left");
    expect(fixedThreadPaneDirection(event("j"))).toBe("down");
    expect(fixedThreadPaneDirection(event("k"))).toBe("up");
    expect(fixedThreadPaneDirection(event("l"))).toBe("right");
    expect(fixedThreadPaneDirection(event("h", { altKey: true }))).toBeNull();
    expect(fixedThreadPaneDirection(event("h", { type: "keyup" }))).toBeNull();
  });

  it("starts as one full agent pane and validates", () => {
    const document = initial();
    expect(validateThreadPaneDocument(document)).toEqual({ ok: true });
    expect(projectThreadPaneScene(document).items[0]).toMatchObject({
      paneId: "agent",
      rect: { x: 0, y: 0, width: 1, height: 1 },
      visible: true,
    });
  });

  it("places terminal then browser as main-left plus a right stack", () => {
    const document = place(
      place(initial(), surface("terminal", "term-1"), "terminal"),
      surface("browser", "tab-1"),
      "browser",
    );
    expect(threadPaneLeaves(document.root).map((leaf) => leaf.id)).toEqual([
      "agent",
      "terminal",
      "browser",
    ]);
    expect(projectThreadPaneScene(document).items.map((item) => item.rect)).toEqual([
      { x: 0, y: 0, width: 0.5, height: 1 },
      { x: 0.5, y: 0, width: 0.5, height: 0.5 },
      { x: 0.5, y: 0.5, width: 0.5, height: 0.5 },
    ]);
  });

  it("zooms without changing topology and exactly recovers", () => {
    const document = place(
      place(initial(), surface("terminal", "term-1"), "terminal"),
      surface("browser", "tab-1"),
      "browser",
    );
    const root = JSON.stringify(document.root);
    const zoom = applyThreadPaneOperation(
      document,
      { _tag: "zoom-toggle", paneId: pane("browser") },
      MAIN_LEFT_LAYOUT_POLICY,
    );
    expect(zoom.ok).toBe(true);
    if (!zoom.ok) return;
    expect(JSON.stringify(zoom.value.document.root)).toBe(root);
    expect(
      projectThreadPaneScene(zoom.value.document).items.filter((item) => item.visible),
    ).toHaveLength(1);
    const unzoom = applyThreadPaneOperation(
      zoom.value.document,
      { _tag: "zoom-toggle", paneId: pane("browser") },
      MAIN_LEFT_LAYOUT_POLICY,
    );
    expect(unzoom.ok && unzoom.value.document.zoomedPaneId).toBeNull();
    expect(unzoom.ok && JSON.stringify(unzoom.value.document.root)).toBe(root);
  });

  it("moves browser to main-left then closes and reflows survivors", () => {
    let document = place(
      place(initial(), surface("terminal", "term-1"), "terminal"),
      surface("browser", "tab-1"),
      "browser",
    );
    const moved = applyThreadPaneOperation(
      document,
      { _tag: "move-direction", paneId: pane("browser"), direction: "left" },
      MAIN_LEFT_LAYOUT_POLICY,
    );
    if (!moved.ok) throw new Error(moved.failure);
    document = moved.value.document;
    expect(threadPaneLeaves(document.root).map((leaf) => leaf.id)).toEqual([
      "browser",
      "agent",
      "terminal",
    ]);
    const closed = applyThreadPaneOperation(
      document,
      { _tag: "close", paneId: pane("browser") },
      MAIN_LEFT_LAYOUT_POLICY,
    );
    expect(closed.ok).toBe(true);
    if (!closed.ok) return;
    expect(threadPaneLeaves(closed.value.document.root).map((leaf) => leaf.id)).toEqual([
      "agent",
      "terminal",
    ]);
    expect(closed.value.document.root).toMatchObject({ _tag: "split", axis: "x", ratio: 0.5 });
  });

  it("grows and shrinks a split without changing pane identities", () => {
    const document = place(initial(), surface("terminal", "term-1"), "terminal");
    const ids = JSON.stringify(threadPaneLeaves(document.root));
    const grown = applyThreadPaneOperation(
      document,
      { _tag: "resize", paneId: pane("agent"), delta: 0.05 },
      MAIN_LEFT_LAYOUT_POLICY,
    );
    if (!grown.ok) throw new Error(grown.failure);
    expect(grown.value.document.root).toMatchObject({ ratio: 0.55 });
    const shrunk = applyThreadPaneOperation(
      grown.value.document,
      { _tag: "resize", paneId: pane("agent"), delta: -0.05 },
      MAIN_LEFT_LAYOUT_POLICY,
    );
    if (!shrunk.ok) throw new Error(shrunk.failure);
    expect(shrunk.value.document.root).toMatchObject({ ratio: 0.5 });
    expect(JSON.stringify(threadPaneLeaves(shrunk.value.document.root))).toBe(ids);
  });

  it("resizes the nearest governing split in a stacked layout", () => {
    const document = place(
      place(initial(), surface("terminal", "term-1"), "terminal"),
      surface("browser", "tab-1"),
      "browser",
    );
    const resized = applyThreadPaneOperation(
      document,
      { _tag: "resize", paneId: pane("browser"), delta: 0.05 },
      MAIN_LEFT_LAYOUT_POLICY,
    );
    if (!resized.ok) throw new Error(resized.failure);
    expect(resized.value.document.root).toMatchObject({
      _tag: "split",
      ratio: 0.5,
      second: { _tag: "split", ratio: 0.45 },
    });
  });

  it("retains independent documents across thread activation", () => {
    const store = createThreadMultiplexerStore();
    store.ensureThread({ projectRef, threadRef, seedSurface: null });
    const second = scopeThreadRef(environmentId, ThreadId.make("thread-2"));
    store.ensureThread({ projectRef, threadRef: second, seedSurface: null });
    const before = JSON.stringify(store.selectThreadDocument(threadRef));
    store.activateThread(second);
    store.activateThread(threadRef);
    expect(JSON.stringify(store.selectThreadDocument(threadRef))).toBe(before);
    expect(threadPaneLeaves(store.selectThreadDocument(second)!.root)).toHaveLength(1);
  });

  it("borrows one existing resource only when a thread document is first seeded", () => {
    const store = createThreadMultiplexerStore();
    const borrowed = { ...surface("terminal", "term-existing"), closePolicy: "detach" as const };
    const document = store.ensureThread({ projectRef, threadRef, seedSurface: borrowed });
    expect(threadPaneLeaves(document.root)).toHaveLength(2);
    expect(document.surfaces[1]).toEqual(borrowed);
    expect(
      store.ensureThread({
        projectRef,
        threadRef,
        seedSurface: surface("browser", "ignored-later"),
      }),
    ).toBe(document);
  });

  it("round-trips serializable actions through JSON", () => {
    const requests = [
      { id: "pane.focus-direction", input: { direction: "left" } },
      { id: "pane.open-surface", input: { kind: "terminal" } },
      { id: "pane.zoom-toggle", input: {} },
      { id: "pane.move-direction", input: { direction: "right" } },
      { id: "pane.close", input: {} },
      { id: "pane.resize", input: { delta: 0.05 } },
      { id: "thread.activate-relative", input: { direction: "next" } },
    ] as const;
    for (const request of requests) {
      const envelope = makeThreadMultiplexerActionEnvelope({
        threadRef,
        origin: "keyboard",
        request,
      });
      expect(JSON.parse(JSON.stringify(envelope))).toEqual(envelope);
    }
  });

  it("rejects duplicate resource presenters", () => {
    const document = place(initial(), surface("terminal", "term-1"), "terminal");
    const duplicateSurface = {
      ...surface("terminal", "term-1"),
      id: surfaceId("duplicate"),
    };
    const duplicate = {
      ...document,
      root: MAIN_LEFT_LAYOUT_POLICY.place(
        document.root,
        document.activePaneId,
        { _tag: "leaf", id: pane("duplicate"), surfaceId: duplicateSurface.id },
        { splitId: split("duplicate-split") },
      ),
      surfaces: [...document.surfaces, duplicateSurface],
    };
    expect(validateThreadPaneDocument(duplicate)).toEqual({
      ok: false,
      failure: "duplicate-resource-presenter",
    });
  });
});
