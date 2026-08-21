import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { ResolvedKeybindingsConfig, ScopedThreadRef } from "@t3tools/contracts";
import { projectScriptCwd, projectScriptRuntimeEnv } from "@t3tools/shared/projectScripts";
import { resolveTerminalSessionLabel } from "@t3tools/shared/terminalLabels";
import * as Schema from "effect/Schema";
import { useMemo, useRef } from "react";
import { TYPOGRAPHY_ADVANCED_STORAGE_KEY } from "~/appearanceFonts";
import { useComposerDraftStore } from "~/composerDraftStore";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import type { TerminalContextSelection } from "~/lib/terminalContext";
import { useProject, useThread } from "~/state/entities";
import { useKnownTerminalSessions } from "~/state/terminalSessions";
import { TerminalViewport } from "~/components/ThreadTerminalDrawer";

export interface ThreadTerminalPaneProps {
  readonly threadRef: ScopedThreadRef;
  readonly terminalId: string;
  readonly launchContext: { readonly cwd: string; readonly worktreePath: string | null } | null;
  readonly focusRequestId: number;
  readonly layoutKey: string;
  readonly keybindings: ResolvedKeybindingsConfig;
  readonly focusHandle: { current: (() => void) | null };
  readonly onAddTerminalContext: (selection: TerminalContextSelection) => void;
}

/**
 * One compositor pane owns exactly one Ghostty viewport. Terminal grouping and
 * terminal-local split topology remain exclusive to the legacy web/mobile UI.
 */
export function ThreadTerminalPane(props: ThreadTerminalPaneProps) {
  const draftThread = useComposerDraftStore((store) => store.getDraftThreadByRef(props.threadRef));
  const serverThread = useThread(props.threadRef, { waitForShell: draftThread !== null });
  const projectRef = serverThread
    ? scopeProjectRef(serverThread.environmentId, serverThread.projectId)
    : draftThread
      ? scopeProjectRef(draftThread.environmentId, draftThread.projectId)
      : null;
  const project = useProject(projectRef);
  const knownSessions = useKnownTerminalSessions({
    environmentId: props.threadRef.environmentId,
    threadId: props.threadRef.threadId,
  });
  const summary =
    knownSessions.find((session) => session.target.terminalId === props.terminalId)?.state
      .summary ?? null;
  const threadWorktreePath = serverThread?.worktreePath ?? draftThread?.worktreePath ?? null;
  const worktreePath =
    props.launchContext?.worktreePath ?? summary?.worktreePath ?? threadWorktreePath;
  const cwd = useMemo(
    () =>
      props.launchContext?.cwd ??
      summary?.cwd ??
      (project
        ? projectScriptCwd({ project: { cwd: project.workspaceRoot }, worktreePath })
        : null),
    [project, props.launchContext?.cwd, summary?.cwd, worktreePath],
  );
  const runtimeEnv = useMemo(
    () =>
      project
        ? projectScriptRuntimeEnv({ project: { cwd: project.workspaceRoot }, worktreePath })
        : {},
    [project, worktreePath],
  );
  const [advancedTypography] = useLocalStorage(
    TYPOGRAPHY_ADVANCED_STORAGE_KEY,
    false,
    Schema.Boolean,
  );
  const layoutRef = useRef({ key: props.layoutKey, epoch: 0 });
  if (layoutRef.current.key !== props.layoutKey) {
    layoutRef.current = { key: props.layoutKey, epoch: layoutRef.current.epoch + 1 };
  }

  if (!project || !cwd) return null;
  return (
    <TerminalViewport
      advancedTypography={advancedTypography}
      threadRef={props.threadRef}
      threadId={props.threadRef.threadId}
      terminalId={props.terminalId}
      terminalLabel={resolveTerminalSessionLabel(props.terminalId, summary)}
      cwd={cwd}
      worktreePath={worktreePath}
      runtimeEnv={runtimeEnv}
      onSessionExited={() => undefined}
      onAddTerminalContext={props.onAddTerminalContext}
      focusRequestId={props.focusRequestId}
      autoFocus
      resizeEpoch={layoutRef.current.epoch}
      drawerHeight={0}
      keybindings={props.keybindings}
      focusHandle={props.focusHandle}
    />
  );
}
