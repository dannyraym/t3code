export type ThreadTraversalDirection = "previous" | "next";
export type ThreadTraversalHandler = (direction: ThreadTraversalDirection) => boolean;

const handlers = new Set<ThreadTraversalHandler>();

export function registerThreadTraversalHandler(handler: ThreadTraversalHandler): () => void {
  handlers.add(handler);
  return () => handlers.delete(handler);
}

export function requestThreadTraversal(direction: ThreadTraversalDirection): boolean {
  for (const handler of Array.from(handlers).toReversed()) {
    if (handler(direction)) return true;
  }
  return false;
}
