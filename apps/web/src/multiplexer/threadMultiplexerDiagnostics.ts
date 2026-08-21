import type { ScopedThreadRef } from "@t3tools/contracts";
import type {
  ThreadMultiplexerActionEnvelope,
  ThreadMultiplexerActionOrigin,
  ThreadMultiplexerActionOutcome,
  ThreadMultiplexerActionRequest,
} from "./threadMultiplexerAction";
import type { ThreadPaneId, ThreadSurfaceDescriptor, ThreadSurfaceId } from "./threadPaneDocument";

export interface ThreadFocusLatencySample {
  readonly requestId: string;
  readonly origin: ThreadMultiplexerActionEnvelope["origin"];
  readonly direction: string;
  readonly inputAt: number;
  readonly focusAt: number;
  readonly latencyMs: number;
  readonly paneId: ThreadPaneId;
}
export interface ThreadCommandLatencySample {
  readonly requestId: string;
  readonly actionId: ThreadMultiplexerActionRequest["id"];
  readonly origin: ThreadMultiplexerActionOrigin;
  readonly inputAt: number;
  readonly appliedAt: number;
  readonly latencyMs: number;
  readonly changed: boolean;
}
export interface ThreadMotionSample {
  readonly requestId: string;
  readonly paneId: ThreadPaneId;
  readonly kind: "flip" | "focus" | "blocked";
  readonly interrupted: boolean;
  readonly reducedMotion: boolean;
}

export interface ThreadPresenterLifetimeSample {
  readonly presenterId: string;
  readonly threadRef: ScopedThreadRef;
  readonly paneId: ThreadPaneId;
  readonly surfaceId: ThreadSurfaceId;
  readonly resourceKey: string;
  readonly mountedAt: number;
  readonly unmountedAt: number | null;
}

export interface ThreadMultiplexerDiagnosticsSnapshot {
  readonly commands: readonly ThreadCommandLatencySample[];
  readonly focus: readonly ThreadFocusLatencySample[];
  readonly motion: readonly ThreadMotionSample[];
  readonly presenters: readonly ThreadPresenterLifetimeSample[];
  readonly longTasks: readonly { readonly startTime: number; readonly duration: number }[];
}

export interface ThreadMultiplexerDiagnostics {
  readonly resetMeasurements: () => void;
  readonly snapshot: () => ThreadMultiplexerDiagnosticsSnapshot;
}

const now = () => (typeof performance === "undefined" ? 0 : performance.now());
const MAX_FOCUS_SAMPLES = 200;
const MAX_PRESENTER_SAMPLES = 500;
const MAX_LONG_TASK_SAMPLES = 200;
const inputStarts = new Map<string, number>();
const focusSamples: ThreadFocusLatencySample[] = [];
const commandSamples: ThreadCommandLatencySample[] = [];
const motionSamples: ThreadMotionSample[] = [];
const presenterSamples: ThreadPresenterLifetimeSample[] = [];
const longTasks: { startTime: number; duration: number }[] = [];
let nextPresenterId = 0;
let longTaskObserver: PerformanceObserver | null = null;

function appendBounded<T>(target: T[], value: T, limit: number): void {
  target.push(value);
  if (target.length > limit) target.splice(0, target.length - limit);
}

function ensureLongTaskObserver(): void {
  if (
    longTaskObserver ||
    typeof PerformanceObserver === "undefined" ||
    !PerformanceObserver.supportedEntryTypes.includes("longtask")
  ) {
    return;
  }
  longTaskObserver = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      appendBounded(
        longTasks,
        { startTime: entry.startTime, duration: entry.duration },
        MAX_LONG_TASK_SAMPLES,
      );
    }
  });
  longTaskObserver.observe({ entryTypes: ["longtask"] });
}

export function recordThreadPaneInput(envelope: ThreadMultiplexerActionEnvelope): void {
  ensureLongTaskObserver();
  inputStarts.set(envelope.requestId, now());
  if (inputStarts.size > MAX_FOCUS_SAMPLES) {
    const oldest = inputStarts.keys().next().value;
    if (oldest !== undefined) inputStarts.delete(oldest);
  }
}

export function recordThreadPaneOutcome(
  envelope: ThreadMultiplexerActionEnvelope,
  outcome: ThreadMultiplexerActionOutcome,
): void {
  const inputAt = inputStarts.get(envelope.requestId);
  if (inputAt === undefined) return;
  inputStarts.delete(envelope.requestId);
  const appliedAt = now();
  appendBounded(
    commandSamples,
    {
      requestId: envelope.requestId,
      actionId: envelope.request.id,
      origin: envelope.origin,
      inputAt,
      appliedAt,
      latencyMs: appliedAt - inputAt,
      changed: outcome.ok && outcome.changed,
    },
    MAX_FOCUS_SAMPLES,
  );
}

export function recordThreadPaneMotion(sample: ThreadMotionSample): void {
  appendBounded(motionSamples, sample, MAX_FOCUS_SAMPLES);
}

export function markThreadPaneMotionInterrupted(paneId: ThreadPaneId): void {
  for (let index = motionSamples.length - 1; index >= 0; index -= 1) {
    const sample = motionSamples[index];
    if (!sample || sample.paneId !== paneId || sample.kind !== "flip" || sample.interrupted) {
      continue;
    }
    Object.assign(sample, { interrupted: true });
    return;
  }
}

export function recordThreadPaneFocusApplied(
  envelope: ThreadMultiplexerActionEnvelope,
  paneId: ThreadPaneId,
): void {
  if (envelope.request.id !== "pane.focus-direction") return;
  const inputAt = inputStarts.get(envelope.requestId);
  if (inputAt === undefined) return;
  const focusAt = now();
  appendBounded(
    focusSamples,
    {
      requestId: envelope.requestId,
      origin: envelope.origin,
      direction: envelope.request.input.direction,
      inputAt,
      focusAt,
      latencyMs: focusAt - inputAt,
      paneId,
    },
    MAX_FOCUS_SAMPLES,
  );
}

export function recordThreadPresenterMount(input: {
  readonly threadRef: ScopedThreadRef;
  readonly paneId: ThreadPaneId;
  readonly surface: ThreadSurfaceDescriptor;
  readonly resourceKey: string;
}): { readonly presenterId: string; readonly unmount: () => void } {
  const sample: ThreadPresenterLifetimeSample = {
    presenterId: `thread-presenter-${++nextPresenterId}`,
    threadRef: input.threadRef,
    paneId: input.paneId,
    surfaceId: input.surface.id,
    resourceKey: input.resourceKey,
    mountedAt: now(),
    unmountedAt: null,
  };
  appendBounded(presenterSamples, sample, MAX_PRESENTER_SAMPLES);
  return {
    presenterId: sample.presenterId,
    unmount: () => {
      if (sample.unmountedAt !== null) return;
      Object.assign(sample, { unmountedAt: now() });
    },
  };
}

const diagnostics: ThreadMultiplexerDiagnostics = {
  resetMeasurements: () => {
    inputStarts.clear();
    focusSamples.length = 0;
    commandSamples.length = 0;
    motionSamples.length = 0;
    longTasks.length = 0;
  },
  snapshot: () => ({
    commands: commandSamples.map((sample) => ({ ...sample })),
    focus: focusSamples.map((sample) => ({ ...sample })),
    motion: motionSamples.map((sample) => ({ ...sample })),
    presenters: presenterSamples.map((sample) => ({ ...sample })),
    longTasks: longTasks.map((task) => ({ ...task })),
  }),
};

export function installThreadMultiplexerDiagnostics(): ThreadMultiplexerDiagnostics {
  ensureLongTaskObserver();
  if (typeof window !== "undefined") window.__t3ThreadMultiplexerDiagnostics = diagnostics;
  return diagnostics;
}
