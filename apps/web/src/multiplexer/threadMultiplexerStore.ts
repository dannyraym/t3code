import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts";
import {
  createInitialThreadPaneDocument,
  migrateThreadPaneDocument,
  type ThreadPaneDocument,
  type ThreadPaneDocumentFailure,
  type ThreadPaneDocumentV1,
  type ThreadPaneId,
  type ThreadSplitId,
  type ThreadSurfaceDescriptor,
  type ThreadSurfaceId,
} from "./threadPaneDocument";

export interface ThreadMultiplexerSnapshot {
  readonly activeThreadRef: ScopedThreadRef | null;
  readonly documents: Readonly<Record<string, ThreadPaneDocument>>;
}
export interface ThreadMultiplexerStore {
  readonly getSnapshot: () => ThreadMultiplexerSnapshot;
  readonly subscribe: (listener: () => void) => () => void;
  readonly ensureThread: (input: {
    readonly projectRef: ScopedProjectRef;
    readonly threadRef: ScopedThreadRef;
    readonly seedSurface: ThreadSurfaceDescriptor | null;
  }) => ThreadPaneDocument;
  readonly put: (
    document: ThreadPaneDocument | ThreadPaneDocumentV1,
  ) =>
    | { readonly ok: true; readonly document: ThreadPaneDocument }
    | { readonly ok: false; readonly failure: ThreadPaneDocumentFailure };
  readonly activateThread: (threadRef: ScopedThreadRef | null) => void;
  readonly selectThreadDocument: (threadRef: ScopedThreadRef) => ThreadPaneDocument | null;
  readonly listProjectDocuments: (
    projectRef: ScopedProjectRef,
  ) => ReadonlyArray<ThreadPaneDocument>;
  readonly removeThread: (threadRef: ScopedThreadRef) => void;
  readonly dispose: () => void;
}

const refKey = (ref: ScopedProjectRef) => JSON.stringify(ref);
const threadKey = (ref: ScopedThreadRef) => JSON.stringify(ref);
const safeId = (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, "-");

export function createThreadMultiplexerStore(): ThreadMultiplexerStore {
  let snapshot: ThreadMultiplexerSnapshot = { activeThreadRef: null, documents: {} };
  const listeners = new Set<() => void>();
  const publish = (next: ThreadMultiplexerSnapshot) => {
    if (next === snapshot) return;
    snapshot = next;
    for (const listener of listeners) listener();
  };
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)),
    ensureThread: ({ projectRef, threadRef, seedSurface }) => {
      const key = threadKey(threadRef);
      const existing = snapshot.documents[key];
      if (existing) return existing;
      const suffix = safeId(key);
      let document = createInitialThreadPaneDocument({
        projectRef,
        threadRef,
        agentPaneId: `pane-agent-${suffix}` as ThreadPaneId,
        agentSurfaceId: `surface-agent-${suffix}` as ThreadSurfaceId,
      });
      if (seedSurface) {
        const seedPaneId = `pane-seed-${suffix}-${safeId(seedSurface.id)}` as ThreadPaneId;
        document = {
          ...document,
          root: {
            _tag: "split",
            id: `split-seed-${suffix}` as ThreadSplitId,
            axis: "x",
            intent: "right",
            ratio: 0.5,
            first: document.root,
            second: { _tag: "leaf", id: seedPaneId, surfaceId: seedSurface.id },
          },
          surfaces: [...document.surfaces, seedSurface],
          activePaneId: seedPaneId,
        };
      }
      publish({ ...snapshot, documents: { ...snapshot.documents, [key]: document } });
      return document;
    },
    put: (input) => {
      const migrated = migrateThreadPaneDocument(input);
      if (!migrated.ok) return migrated;
      const document = migrated.document;
      const key = threadKey(document.threadRef);
      if (snapshot.documents[key] !== document) {
        publish({ ...snapshot, documents: { ...snapshot.documents, [key]: document } });
      }
      return { ok: true, document };
    },
    activateThread: (activeThreadRef) =>
      publish(
        snapshot.activeThreadRef === activeThreadRef ? snapshot : { ...snapshot, activeThreadRef },
      ),
    selectThreadDocument: (threadRef) => snapshot.documents[threadKey(threadRef)] ?? null,
    listProjectDocuments: (projectRef) =>
      Object.values(snapshot.documents).filter(
        (document) => refKey(document.projectRef) === refKey(projectRef),
      ),
    removeThread: (threadRef) => {
      const key = threadKey(threadRef);
      if (!snapshot.documents[key]) return;
      const { [key]: _removed, ...documents } = snapshot.documents;
      publish({ ...snapshot, documents });
    },
    dispose: () => {
      listeners.clear();
      snapshot = { activeThreadRef: null, documents: {} };
    },
  };
}
