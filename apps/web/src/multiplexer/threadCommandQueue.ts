import type {
  ThreadMultiplexerActionEnvelope,
  ThreadMultiplexerActionOutcome,
} from "./threadMultiplexerAction";

export interface ThreadCommandQueue {
  readonly enqueue: (
    envelope: ThreadMultiplexerActionEnvelope,
    execute: () => Promise<ThreadMultiplexerActionOutcome> | ThreadMultiplexerActionOutcome,
  ) => Promise<ThreadMultiplexerActionOutcome>;
  readonly dispose: () => void;
}

export function createThreadCommandQueue(): ThreadCommandQueue {
  const tails = new Map<string, Promise<ThreadMultiplexerActionOutcome>>();
  let disposed = false;
  return {
    enqueue: (envelope, execute) => {
      if (disposed) {
        return Promise.resolve({
          ok: false,
          requestId: envelope.requestId,
          failure: "stale-command",
        });
      }
      const key =
        envelope.request.id === "thread.activate-relative"
          ? "navigation"
          : JSON.stringify(envelope.threadRef);
      const previous = tails.get(key);
      const run = previous ? previous.then(execute, execute) : Promise.resolve(execute());
      tails.set(key, run);
      const clean = () => {
        if (tails.get(key) === run) tails.delete(key);
      };
      void run.then(clean, clean);
      return run;
    },
    dispose: () => {
      disposed = true;
      tails.clear();
    },
  };
}
