import type { WorkspaceActionOrigin, WorkspaceActionRequest } from "./workspaceAction";

export interface WorkspaceCommandSnapshot {
  readonly available: boolean;
  readonly active: boolean;
}

type WorkspaceCommandHandler = (
  request: WorkspaceActionRequest,
  origin: WorkspaceActionOrigin,
) => void | Promise<void>;

const EMPTY_SNAPSHOT: WorkspaceCommandSnapshot = { available: false, active: false };
let snapshot = EMPTY_SNAPSHOT;
let handler: WorkspaceCommandHandler | null = null;
const listeners = new Set<() => void>();

function publish(next: WorkspaceCommandSnapshot): void {
  if (snapshot.available === next.available && snapshot.active === next.active) return;
  snapshot = next;
  for (const listener of listeners) listener();
}

export function registerWorkspaceCommandSource(input: {
  readonly snapshot: WorkspaceCommandSnapshot;
  readonly dispatch: WorkspaceCommandHandler;
}): () => void {
  handler = input.dispatch;
  publish(input.snapshot);
  return () => {
    if (handler === input.dispatch) {
      handler = null;
      publish(EMPTY_SNAPSHOT);
    }
  };
}

export function updateWorkspaceCommandSnapshot(next: WorkspaceCommandSnapshot): void {
  if (handler) publish(next);
}

export function requestWorkspaceCommand(
  request: WorkspaceActionRequest,
  origin: WorkspaceActionOrigin,
): Promise<void> {
  return Promise.resolve(handler?.(request, origin));
}

export function subscribeWorkspaceCommandSnapshot(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getWorkspaceCommandSnapshot(): WorkspaceCommandSnapshot {
  return snapshot;
}
