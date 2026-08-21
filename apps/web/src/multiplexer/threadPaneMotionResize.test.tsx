import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";
import { ThreadPaneGutterView } from "./ThreadPaneGutterView";
import { createPaneTransitionPresenter } from "./paneTransitionPresenter";
import {
  installThreadMultiplexerDiagnostics,
  recordThreadPaneMotion,
} from "./threadMultiplexerDiagnostics";
import type { ThreadPaneGutter, ThreadPaneScene } from "./threadPaneGeometry";
import type { ThreadPaneId, ThreadSplitId } from "./threadPaneDocument";
import type { ThreadPaneTransition } from "./threadPaneLayoutTransform";
import { createThreadPaneResizeController } from "./threadPaneResizeController";

const pane = (value: string) => value as ThreadPaneId;
const split = (value: string) => value as ThreadSplitId;
const emptyScene = { items: [] } as unknown as ThreadPaneScene;
const transition = (paneId: ThreadPaneId): ThreadPaneTransition => ({
  before: emptyScene,
  after: emptyScene,
  retainedPaneIds: [paneId],
  enteredPaneIds: [],
  exitedPaneIds: [],
});

function fakeNode(initial: { x: number; y: number; width: number; height: number }) {
  let rect = initial;
  const animations: Array<{
    keyframes: Keyframe[];
    cancel: ReturnType<typeof vi.fn>;
  }> = [];
  const node = {
    getBoundingClientRect: () => rect,
    animate: (keyframes: Keyframe[]) => {
      const cancel = vi.fn();
      animations.push({ keyframes, cancel });
      return { cancel, finished: new Promise<never>(() => undefined) } as unknown as Animation;
    },
  } as unknown as HTMLElement;
  return { node, animations, setRect: (next: typeof rect) => (rect = next) };
}

describe("pane transition presenter", () => {
  it("interrupts from the current visual rectangle and keeps feedback independent", () => {
    const frames: FrameRequestCallback[] = [];
    const geometry = fakeNode({ x: 0, y: 0, width: 600, height: 800 });
    const feedback = fakeNode({ x: 0, y: 0, width: 600, height: 800 });
    const presenter = createPaneTransitionPresenter({
      reducedMotion: () => false,
      requestFrame: (callback) => (frames.push(callback), frames.length),
      cancelFrame: vi.fn(),
    });
    presenter.register(pane("agent"), { geometry: geometry.node, feedback: feedback.node });
    presenter.present(transition(pane("agent")));
    geometry.setRect({ x: 400, y: 0, width: 400, height: 800 });
    frames.shift()?.(0);
    expect(geometry.animations[0]?.keyframes[0]).toMatchObject({
      transform: "translate(-400px, 0px) scale(1.5, 1)",
    });

    const diagnostics = installThreadMultiplexerDiagnostics();
    diagnostics.resetMeasurements();
    recordThreadPaneMotion({
      requestId: "first-motion",
      paneId: pane("agent"),
      kind: "flip",
      interrupted: false,
      reducedMotion: false,
    });

    geometry.setRect({ x: 250, y: 0, width: 500, height: 800 });
    presenter.present(transition(pane("agent")));
    expect(geometry.animations[0]?.cancel).toHaveBeenCalledOnce();
    expect(diagnostics.snapshot().motion[0]?.interrupted).toBe(true);
    geometry.setRect({ x: 0, y: 0, width: 800, height: 800 });
    frames.shift()?.(1);
    expect(geometry.animations[1]?.keyframes[0]).toMatchObject({
      transform: "translate(250px, 0px) scale(0.625, 1)",
    });

    presenter.focus(pane("agent"), "keyboard");
    presenter.blocked(pane("agent"), "left");
    expect(feedback.animations).toHaveLength(2);
    expect(geometry.animations).toHaveLength(2);
    presenter.dispose();
  });

  it("skips spatial frames for reduced motion", () => {
    const requestFrame = vi.fn();
    const geometry = fakeNode({ x: 0, y: 0, width: 600, height: 800 });
    const feedback = fakeNode({ x: 0, y: 0, width: 600, height: 800 });
    const presenter = createPaneTransitionPresenter({
      reducedMotion: () => true,
      requestFrame,
      cancelFrame: vi.fn(),
    });
    presenter.register(pane("agent"), { geometry: geometry.node, feedback: feedback.node });
    presenter.present(transition(pane("agent")));
    presenter.focus(pane("agent"), "keyboard");
    expect(requestFrame).not.toHaveBeenCalled();
    expect(geometry.animations).toHaveLength(0);
    expect(feedback.animations[0]?.keyframes).toMatchObject([
      { outlineColor: "transparent" },
      { outlineColor: "currentColor" },
    ]);
  });
});

const gutter: ThreadPaneGutter = {
  splitId: split("root"),
  axis: "x",
  rect: { x: 496, y: 8, width: 8, height: 784 },
  ratio: 0.5,
  minimumRatio: 0.15,
  maximumRatio: 0.85,
  spanPx: 984,
};

describe("thread pane resize controller", () => {
  it("coalesces preview writes, commits once, and restores on cancel", () => {
    const frames: FrameRequestCallback[] = [];
    const properties = new Map<string, string>();
    const node = {
      style: {
        setProperty: (key: string, value: string) => properties.set(key, value),
        removeProperty: (key: string) => properties.delete(key),
      },
    } as unknown as HTMLElement;
    const commits = vi.fn();
    const previews = vi.fn();
    const restorePreview = vi.fn();
    const controller = createThreadPaneResizeController({
      requestFrame: (callback) => (frames.push(callback), frames.length),
      cancelFrame: vi.fn(),
    });
    controller.register(gutter.splitId, node);
    controller.begin({
      pointerId: 7,
      split: gutter,
      coordinatePx: 500,
      commit: commits,
      preview: previews,
      restorePreview,
    });
    controller.move(7, 550);
    controller.move(7, 600);
    expect(frames).toHaveLength(1);
    frames.shift()?.(0);
    expect(properties.get("--thread-pane-resize-offset")).toBe("100px");
    expect(previews).toHaveBeenLastCalledWith(gutter.splitId, expect.closeTo(0.6016, 3));
    controller.end(7);
    expect(commits).toHaveBeenCalledOnce();
    expect(restorePreview).toHaveBeenCalledOnce();
    expect(properties.has("--thread-pane-resize-offset")).toBe(false);

    controller.begin({ pointerId: 8, split: gutter, coordinatePx: 500, commit: commits });
    controller.move(8, 700);
    controller.cancel(8);
    expect(commits).toHaveBeenCalledOnce();
    expect(properties.has("--thread-pane-resize-offset")).toBe(false);
  });

  it("renders an accessible directional separator", () => {
    const controller = createThreadPaneResizeController({
      requestFrame: vi.fn(() => 1),
      cancelFrame: vi.fn(),
    });
    const html = renderToStaticMarkup(
      <ThreadPaneGutterView
        gutter={gutter}
        controller={controller}
        onCommit={vi.fn()}
        onResizeDirection={vi.fn()}
      />,
    );
    expect(html).toContain('role="separator"');
    expect(html).toContain('aria-orientation="vertical"');
    expect(html).toContain('aria-valuenow="50"');
    expect(html).toContain('tabindex="0"');
  });
});
