import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  fixedThreadPaneDirection,
  threadPaneRequestForCommand,
  THREAD_PANE_COMMANDS,
} from "./threadPaneCommandCatalog";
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
const viewport = { widthPx: 1000, heightPx: 800 };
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
      intent: "auto",
      surface: descriptor,
    },
    projectThreadPaneScene(document, viewport),
  );
  if (!result.ok) throw new Error(result.failure);
  return result.value.document;
}

describe("thread pane foundation", () => {
  it("maps every acceptance command into the serializable action path", () => {
    for (const descriptor of THREAD_PANE_COMMANDS) {
      expect(threadPaneRequestForCommand(descriptor.command)).toEqual(descriptor.request);
      expect(JSON.parse(JSON.stringify(descriptor.request))).toEqual(descriptor.request);
      expect(descriptor.title.length).toBeGreaterThan(0);
    }
    expect(threadPaneRequestForCommand("pane.splitTerminal")).toEqual({
      id: "pane.open-surface",
      input: { kind: "terminal", intent: "auto" },
    });
    expect(threadPaneRequestForCommand("pane.splitBrowser")).toEqual({
      id: "pane.open-surface",
      input: { kind: "browser", intent: "auto" },
    });
    expect(threadPaneRequestForCommand("pane.zoomToggle")?.id).toBe("pane.zoom-toggle");
    expect(threadPaneRequestForCommand("pane.moveLeft")).toEqual({
      id: "pane.reparent-direction",
      input: { direction: "left" },
    });
    expect(threadPaneRequestForCommand("pane.close")?.id).toBe("pane.close");
    expect(threadPaneRequestForCommand("pane.resizeGrow")).toEqual({
      id: "pane.resize-direction",
      input: { direction: "right" },
    });
    expect(threadPaneRequestForCommand("pane.resizeShrink")).toEqual({
      id: "pane.resize-direction",
      input: { direction: "left" },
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
    expect(projectThreadPaneScene(document, viewport).items[0]).toMatchObject({
      paneId: "agent",
      rect: { x: 8, y: 8, width: 984, height: 784 },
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
    expect(projectThreadPaneScene(document, viewport).items).toHaveLength(3);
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
      projectThreadPaneScene(document, viewport),
    );
    expect(zoom.ok).toBe(true);
    if (!zoom.ok) return;
    expect(JSON.stringify(zoom.value.document.root)).toBe(root);
    expect(
      projectThreadPaneScene(zoom.value.document, viewport).items.filter((item) => item.visible),
    ).toHaveLength(1);
    const unzoom = applyThreadPaneOperation(
      zoom.value.document,
      { _tag: "zoom-toggle", paneId: pane("browser") },
      projectThreadPaneScene(zoom.value.document, viewport),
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
      {
        _tag: "reparent-direction",
        paneId: pane("browser"),
        direction: "left",
        splitId: split("move"),
      },
      projectThreadPaneScene(document, viewport),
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
      projectThreadPaneScene(document, viewport),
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
      { _tag: "resize-direction", paneId: pane("agent"), direction: "right", delta: 0.05 },
      projectThreadPaneScene(document, viewport),
    );
    if (!grown.ok) throw new Error(grown.failure);
    expect(grown.value.document.root).toMatchObject({ ratio: 0.55 });
    const shrunk = applyThreadPaneOperation(
      grown.value.document,
      { _tag: "resize-direction", paneId: pane("agent"), direction: "left", delta: 0.05 },
      projectThreadPaneScene(grown.value.document, viewport),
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
      { _tag: "resize-direction", paneId: pane("browser"), direction: "down", delta: 0.05 },
      projectThreadPaneScene(document, viewport),
    );
    if (!resized.ok) throw new Error(resized.failure);
    expect(resized.value.document.root).toMatchObject({
      _tag: "split",
      ratio: 0.5,
      second: { _tag: "split", ratio: 0.55 },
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

  it("round-trips the exact V2 workspace state across thread activation", () => {
    const store = createThreadMultiplexerStore();
    let document = place(initial(), surface("terminal", "term-restore"), "terminal-restore");
    document = {
      ...document,
      layoutPolicy: "scrolling-tape",
      settings: { innerGapPx: 13, outerGapPx: 5 },
      scrollingOffsetPx: 44,
      activePaneId: pane("terminal-restore"),
    };
    expect(store.put(document)).toEqual({ ok: true, document });
    const second = scopeThreadRef(environmentId, ThreadId.make("thread-restore-other"));
    store.ensureThread({ projectRef, threadRef: second, seedSurface: null });
    store.activateThread(second);
    store.activateThread(threadRef);
    expect(store.selectThreadDocument(threadRef)).toEqual(document);
    expect(threadPaneLeaves(store.selectThreadDocument(threadRef)!.root)).toEqual(
      threadPaneLeaves(document.root),
    );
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
      { id: "pane.open-surface", input: { kind: "terminal", intent: "auto" } },
      { id: "pane.zoom-toggle", input: {} },
      { id: "pane.reparent-direction", input: { direction: "right" } },
      { id: "pane.close", input: {} },
      { id: "pane.resize-direction", input: { direction: "right" } },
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
      root: {
        _tag: "split" as const,
        id: split("duplicate-split"),
        axis: "x" as const,
        intent: "right" as const,
        ratio: 0.5,
        first: document.root,
        second: { _tag: "leaf" as const, id: pane("duplicate"), surfaceId: duplicateSurface.id },
      },
      surfaces: [...document.surfaces, duplicateSurface],
    };
    expect(validateThreadPaneDocument(duplicate)).toEqual({
      ok: false,
      failure: "duplicate-resource-presenter",
    });
  });
});
