import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { THREAD_PANE_COMMANDS } from "./threadPaneCommandCatalog";
import type {
  ThreadMultiplexerActionOrigin,
  ThreadMultiplexerActionRequest,
} from "./threadMultiplexerAction";
import {
  createThreadMultiplexerStore,
  type ThreadMultiplexerStore,
} from "./threadMultiplexerStore";

export interface ThreadPaneCommandSourceValue {
  readonly threadRef: ScopedThreadRef;
  readonly commands: typeof THREAD_PANE_COMMANDS;
  readonly dispatchRequest: (
    request: ThreadMultiplexerActionRequest,
    origin: ThreadMultiplexerActionOrigin,
  ) => Promise<void>;
}
interface RegistryValue {
  readonly source: ThreadPaneCommandSourceValue | null;
  readonly register: (source: ThreadPaneCommandSourceValue | null) => void;
  readonly store: ThreadMultiplexerStore;
}
const ThreadPaneCommandSourceContext = createContext<RegistryValue | null>(null);

export function ThreadPaneCommandSourceProvider(props: { readonly children: ReactNode }) {
  const [source, register] = useState<ThreadPaneCommandSourceValue | null>(null);
  const storeRef = useRef<ThreadMultiplexerStore | null>(null);
  storeRef.current ??= createThreadMultiplexerStore();
  const store = storeRef.current;
  useEffect(() => () => store.dispose(), [store]);
  const value = useMemo(() => ({ source, register, store }), [source, store]);
  return (
    <ThreadPaneCommandSourceContext.Provider value={value}>
      {props.children}
    </ThreadPaneCommandSourceContext.Provider>
  );
}

export function useThreadPaneCommandSource(): ThreadPaneCommandSourceValue | null {
  return useContext(ThreadPaneCommandSourceContext)?.source ?? null;
}

export function useThreadMultiplexerStore(): ThreadMultiplexerStore {
  const registry = useContext(ThreadPaneCommandSourceContext);
  if (!registry) throw new Error("Thread multiplexer store requires its app-root provider");
  return registry.store;
}

export function useRegisterThreadPaneCommandSource(source: ThreadPaneCommandSourceValue | null) {
  const registry = useContext(ThreadPaneCommandSourceContext);
  useEffect(() => {
    registry?.register(source);
    return () => registry?.register(null);
  }, [registry, source]);
}
