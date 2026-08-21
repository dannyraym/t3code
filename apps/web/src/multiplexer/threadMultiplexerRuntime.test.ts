import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { projectThreadPaneScene } from "./threadPaneGeometry";
import { createPaneTransitionPresenter } from "./paneTransitionPresenter";
import { createThreadCommandQueue } from "./threadCommandQueue";
import { makeThreadMultiplexerActionEnvelope } from "./threadMultiplexerAction";
import { createThreadMultiplexerDispatcher } from "./threadMultiplexerDispatcher";
import { createThreadMultiplexerStore } from "./threadMultiplexerStore";
import {
  type ThreadPaneId,
  type ThreadSurfaceDescriptor,
  type ThreadSurfaceId,
} from "./threadPaneDocument";
import { createThreadPresenterRegistry } from "./threadPresenterRegistry";

const environmentId = EnvironmentId.make("local");
const projectRef = scopeProjectRef(environmentId, ProjectId.make("project-runtime"));
const threadRef = scopeThreadRef(environmentId, ThreadId.make("thread-runtime"));
const secondThreadRef = scopeThreadRef(environmentId, ThreadId.make("thread-runtime-2"));
const paneId = (value: string) => value as ThreadPaneId;
const surfaceId = (value: string) => value as ThreadSurfaceId;
const terminalSurface = (id: string): ThreadSurfaceDescriptor => ({
  id: surfaceId(`surface-${id}`),
  closePolicy: "close-resource",
  resource: { kind: "terminal", threadRef, terminalId: id },
});
const sceneFor = (document: Parameters<typeof projectThreadPaneScene>[0]) =>
  projectThreadPaneScene(document, { widthPx: 1000, heightPx: 800 });

describe("thread presenter registry", () => {
  it("enforces one presenter per resource and releases only the selected thread", () => {
    const registry = createThreadPresenterRegistry();
    const surface = terminalSurface("term-1");
    const first = registry.claim({ threadRef, paneId: paneId("pane-1"), surface });
    expect(first.ok).toBe(true);
    expect(
      registry.claim({
        threadRef,
        paneId: paneId("pane-2"),
        surface: { ...surface, id: surfaceId("surface-duplicate") },
      }),
    ).toEqual({ ok: false, failure: "resource-already-presented" });
    registry.releaseThread(secondThreadRef);
    expect(registry.claim({ threadRef, paneId: paneId("pane-2"), surface })).toEqual({
      ok: false,
      failure: "resource-already-presented",
    });
    registry.releaseThread(threadRef);
    expect(registry.claim({ threadRef, paneId: paneId("pane-2"), surface }).ok).toBe(true);
    registry.dispose();
  });

  it("focuses the registered resource handle without a layout read", () => {
    const registry = createThreadPresenterRegistry();
    const claimed = registry.claim({
      threadRef,
      paneId: paneId("pane-1"),
      surface: terminalSurface("term-1"),
    });
    if (!claimed.ok) throw new Error(claimed.failure);
    let focusCount = 0;
    claimed.lease.setFocusHandle({
      focus: () => {
        focusCount += 1;
        return true;
      },
    });
    expect(registry.focus(paneId("pane-1"))).toBe(true);
    expect(focusCount).toBe(1);
  });
});

describe("thread multiplexer dispatcher", () => {
  it("routes every serialized traversal origin through the semantic navigator", async () => {
    const store = createThreadMultiplexerStore();
    store.ensureThread({ projectRef, threadRef, seedSurface: null });
    store.activateThread(threadRef);
    const activations: string[] = [];
    const dispatcher = createThreadMultiplexerDispatcher({
      store,
      queue: createThreadCommandQueue(),
      presenters: createThreadPresenterRegistry(),
      transitions: createPaneTransitionPresenter(),
      sceneFor,
      activateRelativeThread: (direction) => {
        activations.push(direction);
      },
      resources: {
        createSurface: async () => terminalSurface("unused"),
        closeOwnedResource: async () => undefined,
      },
    });
    const request = { id: "thread.activate-relative", input: { direction: "next" } } as const;

    await dispatcher.dispatch(
      makeThreadMultiplexerActionEnvelope({ threadRef, origin: "keyboard", request }),
    );
    expect(activations).toEqual(["next"]);

    await dispatcher.dispatch(
      makeThreadMultiplexerActionEnvelope({
        threadRef,
        origin: "desktop-browser-guest",
        request,
      }),
    );
    expect(activations).toEqual(["next", "next"]);
  });

  it("serializes creation, topology, focus, close, and owned-resource disposal", async () => {
    const store = createThreadMultiplexerStore();
    const initial = store.ensureThread({ projectRef, threadRef, seedSurface: null });
    store.activateThread(threadRef);
    const presenters = createThreadPresenterRegistry();
    const closed: string[] = [];
    let created = 0;
    let focused = 0;
    const dispatcher = createThreadMultiplexerDispatcher({
      store,
      queue: createThreadCommandQueue(),
      presenters: {
        ...presenters,
        focus: () => {
          focused += 1;
          return true;
        },
      },
      transitions: createPaneTransitionPresenter(),
      sceneFor,
      activateRelativeThread: () => undefined,
      resources: {
        createSurface: async () => terminalSurface(`term-${++created}`),
        closeOwnedResource: async (surface) => {
          closed.push(surface.id);
        },
      },
    });
    const dispatch = (
      request: Parameters<typeof makeThreadMultiplexerActionEnvelope>[0]["request"],
    ) =>
      dispatcher.dispatch(
        makeThreadMultiplexerActionEnvelope({ threadRef, origin: "keyboard", request }),
      );

    const first = dispatch({
      id: "pane.open-surface",
      input: { kind: "terminal", intent: "auto" },
    });
    const second = dispatch({
      id: "pane.open-surface",
      input: { kind: "terminal", intent: "auto" },
    });
    expect((await first).ok).toBe(true);
    expect((await second).ok).toBe(true);
    expect(store.selectThreadDocument(threadRef)?.surfaces).toHaveLength(3);

    const focusPromise = dispatch({ id: "pane.focus-direction", input: { direction: "up" } });
    expect(focused).toBe(1);
    await focusPromise;

    expect((await dispatch({ id: "pane.close", input: {} })).ok).toBe(true);
    expect(closed).toEqual(["surface-term-1"]);
    expect(store.selectThreadDocument(threadRef)?.surfaces).toHaveLength(2);
    expect(store.selectThreadDocument(threadRef)?.surfaces[0]?.id).toBe(initial.surfaces[0]?.id);
    dispatcher.dispose();
  });

  it("rejects commands whose thread is not active", async () => {
    const store = createThreadMultiplexerStore();
    store.ensureThread({ projectRef, threadRef, seedSurface: null });
    store.activateThread(secondThreadRef);
    const dispatcher = createThreadMultiplexerDispatcher({
      store,
      queue: createThreadCommandQueue(),
      presenters: createThreadPresenterRegistry(),
      transitions: createPaneTransitionPresenter(),
      sceneFor,
      activateRelativeThread: () => undefined,
      resources: {
        createSurface: async () => terminalSurface("unused"),
        closeOwnedResource: async () => undefined,
      },
    });
    const outcome = await dispatcher.dispatch(
      makeThreadMultiplexerActionEnvelope({
        threadRef,
        origin: "keyboard",
        request: { id: "pane.zoom-toggle", input: {} },
      }),
    );
    expect(outcome).toMatchObject({ ok: false, failure: "inactive-thread" });
  });
});
