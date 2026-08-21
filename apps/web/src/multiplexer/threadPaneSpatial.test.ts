import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { projectThreadPaneScene } from "./threadPaneGeometry";
import { projectThreadPanePolicy, type ThreadPaneViewport } from "./threadPaneLayoutPolicy";
import { applyThreadPaneOperation } from "./threadPaneLayoutTransform";
import {
  createInitialThreadPaneDocument,
  migrateThreadPaneDocument,
  threadPaneLeaves,
  threadPaneResourceKey,
  validateThreadPaneDocument,
  type ThreadPaneDocument,
  type ThreadPaneDocumentV1,
  type ThreadPaneId,
  type ThreadPaneLayoutPolicy,
  type ThreadPaneNode,
  type ThreadSplitId,
  type ThreadSurfaceDescriptor,
  type ThreadSurfaceId,
} from "./threadPaneDocument";

const environmentId = EnvironmentId.make("local");
const projectRef = scopeProjectRef(environmentId, ProjectId.make("project-spatial"));
const threadRef = scopeThreadRef(environmentId, ThreadId.make("thread-spatial"));
const pane = (value: string) => value as ThreadPaneId;
const split = (value: string) => value as ThreadSplitId;
const surfaceId = (value: string) => value as ThreadSurfaceId;
const viewport: ThreadPaneViewport = { widthPx: 1_200, heightPx: 800 };

const terminal = (id: string): ThreadSurfaceDescriptor => ({
  id: surfaceId(`surface:${id}`),
  closePolicy: "close-resource",
  resource: { kind: "terminal", threadRef, terminalId: id },
});

const initial = () =>
  createInitialThreadPaneDocument({
    projectRef,
    threadRef,
    agentPaneId: pane("agent"),
    agentSurfaceId: surfaceId("surface:agent"),
  });

const place = (
  document: ThreadPaneDocument,
  id: string,
  intent: "auto" | "left" | "down" | "up" | "right" = "auto",
): ThreadPaneDocument => {
  const scene = projectThreadPaneScene(document, viewport);
  const result = applyThreadPaneOperation(
    document,
    {
      _tag: "place-surface",
      target: document.activePaneId,
      paneId: pane(id),
      splitId: split(`split:${id}`),
      intent,
      surface: terminal(id),
    },
    scene,
  );
  if (!result.ok) throw new Error(result.failure);
  return result.value.document;
};

const fourPaneDocument = (): ThreadPaneDocument => {
  const placed = place(place(place(initial(), "one"), "two"), "three");
  const root = placed.root as Extract<ThreadPaneNode, { readonly _tag: "split" }>;
  return {
    ...placed,
    root: {
      ...root,
      axis: "y",
      intent: "auto",
      second:
        root.second._tag === "split" ? { ...root.second, axis: "y", intent: "auto" } : root.second,
    },
  };
};

describe("thread pane document V2", () => {
  it("migrates V1 without changing pane, split, surface, or resource identities", () => {
    const current = place(initial(), "one", "right");
    const root = current.root as Extract<ThreadPaneNode, { readonly _tag: "split" }>;
    const legacy: ThreadPaneDocumentV1 = {
      schemaVersion: 1,
      revision: current.revision,
      projectRef,
      threadRef,
      layoutPolicy: "main-left",
      root: {
        _tag: "split",
        id: root.id,
        axis: root.axis,
        ratio: root.ratio,
        first: root.first,
        second: root.second,
      },
      surfaces: current.surfaces,
      activePaneId: current.activePaneId,
      zoomedPaneId: null,
    };
    const before = {
      nodes: threadPaneLeaves(legacy.root),
      resources: legacy.surfaces.map((surface) => threadPaneResourceKey(surface.resource)),
    };
    const migrated = migrateThreadPaneDocument(legacy);
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.document).toMatchObject({
      schemaVersion: 2,
      layoutPolicy: "manual",
      settings: { innerGapPx: 8, outerGapPx: 8 },
      scrollingOffsetPx: 0,
    });
    expect({
      nodes: threadPaneLeaves(migrated.document.root),
      resources: migrated.document.surfaces.map((surface) =>
        threadPaneResourceKey(surface.resource),
      ),
    }).toEqual(before);
    expect(validateThreadPaneDocument(migrated.document)).toEqual({ ok: true });
  });

  it("rejects invalid policy, gaps, and scroll offset independently", () => {
    expect(
      validateThreadPaneDocument({ ...initial(), layoutPolicy: "unknown" as "manual" }),
    ).toEqual({ ok: false, failure: "invalid-policy" });
    expect(
      validateThreadPaneDocument({ ...initial(), settings: { innerGapPx: 49, outerGapPx: 8 } }),
    ).toEqual({ ok: false, failure: "invalid-settings" });
    expect(validateThreadPaneDocument({ ...initial(), scrollingOffsetPx: -1 })).toEqual({
      ok: false,
      failure: "invalid-scroll-offset",
    });
  });
});

describe("thread pane policies and geometry", () => {
  it("projects seven deterministic distinct scenes without changing topology", () => {
    const document = fourPaneDocument();
    const root = JSON.stringify(document.root);
    const policies: ReadonlyArray<ThreadPaneLayoutPolicy> = [
      "manual",
      "dwindle",
      "master-stack",
      "scrolling-tape",
      "monocle",
      "all-horizontal",
      "all-vertical",
    ];
    const signatures = policies.map((layoutPolicy) => {
      const projection = projectThreadPanePolicy({ ...document, layoutPolicy }, viewport);
      expect(JSON.stringify(document.root)).toBe(root);
      return JSON.stringify({
        visible: projection.orderedPaneIds,
        rects: [...projection.items.entries()],
      });
    });
    expect(new Set(signatures).size).toBe(policies.length);
  });

  it("applies one exact inner seam, independent outer gaps, and nonnegative sizes", () => {
    const document = {
      ...fourPaneDocument(),
      layoutPolicy: "all-horizontal" as const,
      settings: { innerGapPx: 6, outerGapPx: 10 },
    };
    const scene = projectThreadPaneScene(document, { widthPx: 300, heightPx: 100 });
    const visible = scene.items.filter((item) => item.visible);
    expect(visible[0]!.rect.x).toBe(10);
    expect(visible.at(-1)!.rect.x + visible.at(-1)!.rect.width).toBeCloseTo(290);
    for (let index = 1; index < visible.length; index += 1) {
      const previous = visible[index - 1]!.rect;
      expect(visible[index]!.rect.x - (previous.x + previous.width)).toBeCloseTo(6);
    }
    expect(visible.every((item) => item.rect.width >= 0 && item.rect.height >= 0)).toBe(true);
    const tiny = projectThreadPaneScene(document, { widthPx: 12, heightPx: 8 });
    expect(tiny.items.every((item) => item.rect.width >= 0 && item.rect.height >= 0)).toBe(true);
  });

  it("lets zoom fill the complete viewport without gaps", () => {
    const document = { ...fourPaneDocument(), zoomedPaneId: pane("two") };
    const visible = projectThreadPaneScene(document, viewport).items.filter((item) => item.visible);
    expect(visible).toHaveLength(1);
    expect(visible[0]).toMatchObject({
      paneId: "two",
      rect: { x: 0, y: 0, width: viewport.widthPx, height: viewport.heightPx },
    });
  });
});

describe("thread pane spatial transforms", () => {
  it("places in every explicit direction plus smart geometry", () => {
    for (const intent of ["left", "down", "up", "right"] as const) {
      const document = place(initial(), intent, intent);
      const root = document.root as Extract<ThreadPaneNode, { readonly _tag: "split" }>;
      expect(root.axis).toBe(intent === "left" || intent === "right" ? "x" : "y");
      expect(threadPaneLeaves(root).map((leaf) => leaf.id)).toEqual(
        intent === "left" || intent === "up" ? [intent, "agent"] : ["agent", intent],
      );
    }
    const smart = place(initial(), "smart", "auto");
    expect(smart.root).toMatchObject({ _tag: "split", axis: "x", intent: "auto" });
  });

  it("flips, swaps, reparents, and directionally resizes without changing identities", () => {
    let document = place(place(initial(), "one", "right"), "two", "down");
    const identities = new Set(
      document.surfaces.map(
        (surface) => `${surface.id}:${threadPaneResourceKey(surface.resource)}`,
      ),
    );
    const apply = (operation: Parameters<typeof applyThreadPaneOperation>[1]) => {
      const result = applyThreadPaneOperation(
        document,
        operation,
        projectThreadPaneScene(document, viewport),
      );
      if (!result.ok) throw new Error(result.failure);
      document = result.value.document;
    };

    const beforeFlip = document.root;
    apply({ _tag: "flip-active-split", paneId: pane("two") });
    expect(document.root).not.toBe(beforeFlip);
    apply({ _tag: "swap-direction", paneId: pane("two"), direction: "down" });
    apply({
      _tag: "reparent-direction",
      paneId: pane("two"),
      direction: "left",
      splitId: split("reparent"),
    });
    apply({ _tag: "resize-direction", paneId: pane("two"), direction: "right", delta: 0.05 });
    expect(
      new Set(
        document.surfaces.map(
          (surface) => `${surface.id}:${threadPaneResourceKey(surface.resource)}`,
        ),
      ),
    ).toEqual(identities);
    expect(validateThreadPaneDocument(document)).toEqual({ ok: true });
  });

  it("changes policy, gaps, zoom, and tape offset without rebuilding topology", () => {
    let document = fourPaneDocument();
    const root = document.root;
    const apply = (operation: Parameters<typeof applyThreadPaneOperation>[1]) => {
      const result = applyThreadPaneOperation(
        document,
        operation,
        projectThreadPaneScene(document, viewport),
      );
      if (!result.ok) throw new Error(result.failure);
      document = result.value.document;
    };
    apply({ _tag: "set-policy", policy: "scrolling-tape" });
    apply({ _tag: "set-gaps", settings: { innerGapPx: 12, outerGapPx: 16 } });
    apply({ _tag: "scroll-tape", deltaPx: 160 });
    apply({ _tag: "zoom-toggle", paneId: pane("two") });
    expect(document.root).toBe(root);
    expect(document).toMatchObject({
      layoutPolicy: "scrolling-tape",
      settings: { innerGapPx: 12, outerGapPx: 16 },
      scrollingOffsetPx: 160,
      zoomedPaneId: "two",
    });
  });

  it("blocks ignored ratios in automatic policies and preserves the original object", () => {
    const document = { ...fourPaneDocument(), layoutPolicy: "master-stack" as const };
    const result = applyThreadPaneOperation(
      document,
      { _tag: "set-ratio", splitId: split("missing"), ratio: 0.8 },
      projectThreadPaneScene(document, viewport),
    );
    expect(result).toEqual({ ok: false, failure: "blocked" });
    expect(document.revision).toBe(fourPaneDocument().revision);
  });
});
