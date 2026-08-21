// @effect-diagnostics nodeBuiltinImport:off globalTimers:off - Native proof verification runs against host-produced media and diagnostics.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";

export interface ThreadMultiplexerNativeProofInput {
  readonly phase: "recording-preflight" | "acceptance";
  readonly outputDirectory: string;
  readonly minimumChangingFrameMs: 3000;
}

export interface ThreadMultiplexerNativeProofResult {
  readonly recordingPath: string;
  readonly diagnosticsPath: string;
  readonly steps: ReadonlyArray<{ readonly name: string; readonly passed: boolean }>;
}

interface DiagnosticsSnapshot {
  readonly commands?: ReadonlyArray<{ readonly actionId: string; readonly latencyMs: number }>;
  readonly focus?: ReadonlyArray<{ readonly latencyMs: number }>;
  readonly motion?: ReadonlyArray<{
    readonly interrupted: boolean;
    readonly reducedMotion: boolean;
  }>;
  readonly presenters?: ReadonlyArray<{
    readonly resourceKey: string;
    readonly mountedAt: number;
    readonly unmountedAt: number | null;
  }>;
  readonly longTasks?: ReadonlyArray<{ readonly duration: number }>;
}

const execFile = NodeUtil.promisify(NodeChildProcess.execFile);

async function findRecording(outputDirectory: string): Promise<string> {
  const configured = process.env.T3CODE_NATIVE_PROOF_RECORDING;
  if (configured) return NodePath.resolve(configured);
  const entries = await NodeFSP.readdir(outputDirectory, { withFileTypes: true });
  const movies = entries
    .filter((entry) => entry.isFile() && /\.(mov|mp4)$/i.test(entry.name))
    .map((entry) => NodePath.join(outputDirectory, entry.name));
  const ranked = await Promise.all(
    movies.map(async (path) => ({ path, mtime: (await NodeFSP.stat(path)).mtimeMs })),
  );
  ranked.sort((left, right) => right.mtime - left.mtime);
  if (!ranked[0]) throw new Error(`No native recording found in ${outputDirectory}`);
  return ranked[0].path;
}

async function verifyChangingFrames(
  recordingPath: string,
  minimumChangingFrameMs: number,
): Promise<{ readonly durationMs: number; readonly distinctFrames: number }> {
  const { stdout } = await execFile("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    recordingPath,
  ]);
  const durationMs = Number.parseFloat(stdout.trim()) * 1000;
  if (!Number.isFinite(durationMs) || durationMs < minimumChangingFrameMs) {
    throw new Error(`Recording is only ${durationMs}ms; expected ${minimumChangingFrameMs}ms`);
  }
  const framesDirectory = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3code-proof-"));
  await execFile("ffmpeg", [
    "-v",
    "error",
    "-i",
    recordingPath,
    "-vf",
    "fps=1,scale=320:-1",
    NodePath.join(framesDirectory, "frame-%04d.png"),
  ]);
  const frames = (await NodeFSP.readdir(framesDirectory)).filter((name) => name.endsWith(".png"));
  const hashes = new Set(
    await Promise.all(
      frames.map(async (name) =>
        NodeCrypto.createHash("sha256")
          .update(await NodeFSP.readFile(NodePath.join(framesDirectory, name)))
          .digest("hex"),
      ),
    ),
  );
  await NodeFSP.rm(framesDirectory, { recursive: true });
  if (hashes.size < 2) throw new Error("Recording frames do not change");
  return { durationMs, distinctFrames: hashes.size };
}

function hasPresenterOverlap(snapshot: DiagnosticsSnapshot): boolean {
  const byResource = new Map<string, Array<{ mountedAt: number; unmountedAt: number }>>();
  for (const presenter of snapshot.presenters ?? []) {
    const intervals = byResource.get(presenter.resourceKey) ?? [];
    intervals.push({
      mountedAt: presenter.mountedAt,
      unmountedAt: presenter.unmountedAt ?? Infinity,
    });
    byResource.set(presenter.resourceKey, intervals);
  }
  return [...byResource.values()].some((intervals) => {
    intervals.sort((left, right) => left.mountedAt - right.mountedAt);
    return intervals.some((interval, index) => {
      const next = intervals[index + 1];
      return Boolean(next && next.mountedAt < interval.unmountedAt);
    });
  });
}

export async function runThreadMultiplexerNativeProof(
  input: ThreadMultiplexerNativeProofInput,
): Promise<ThreadMultiplexerNativeProofResult> {
  const recordingPath = await findRecording(input.outputDirectory);
  const diagnosticsPath = NodePath.resolve(
    process.env.T3CODE_NATIVE_PROOF_DIAGNOSTICS ??
      NodePath.join(input.outputDirectory, "thread-multiplexer-diagnostics.json"),
  );
  const media = await verifyChangingFrames(recordingPath, input.minimumChangingFrameMs);
  const steps: Array<{ readonly name: string; readonly passed: boolean }> = [
    { name: `continuous changing recording (${Math.round(media.durationMs)}ms)`, passed: true },
    { name: `distinct decoded frames (${media.distinctFrames})`, passed: true },
  ];
  if (input.phase === "recording-preflight") {
    await NodeFSP.writeFile(diagnosticsPath, JSON.stringify({ phase: input.phase }, null, 2));
    return { recordingPath, diagnosticsPath, steps };
  }
  const snapshot = JSON.parse(
    await NodeFSP.readFile(diagnosticsPath, "utf8"),
  ) as DiagnosticsSnapshot;
  const commandLatency = Math.max(
    0,
    ...(snapshot.commands ?? []).map((sample) => sample.latencyMs),
  );
  const focusLatency = Math.max(0, ...(snapshot.focus ?? []).map((sample) => sample.latencyMs));
  steps.push(
    {
      name: `command latency <= 8.33ms (${commandLatency.toFixed(2)}ms)`,
      passed: commandLatency <= 8.33,
    },
    {
      name: `focus latency <= 8.33ms (${focusLatency.toFixed(2)}ms)`,
      passed: focusLatency <= 8.33,
    },
    {
      name: "interrupted motion observed",
      passed: (snapshot.motion ?? []).some((sample) => sample.interrupted),
    },
    {
      name: "reduced motion observed",
      passed: (snapshot.motion ?? []).some((sample) => sample.reducedMotion),
    },
    { name: "one presenter per resource", passed: !hasPresenterOverlap(snapshot) },
    {
      name: "no navigation-attributable long task",
      passed: (snapshot.longTasks ?? []).length === 0,
    },
  );
  const failed = steps.filter((step) => !step.passed);
  if (failed.length > 0)
    throw new Error(`Native proof failed: ${failed.map((step) => step.name).join(", ")}`);
  return { recordingPath, diagnosticsPath, steps };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const phase = process.argv.includes("--acceptance") ? "acceptance" : "recording-preflight";
  const outputDirectory = NodePath.resolve(process.env.T3CODE_NATIVE_PROOF_OUTPUT ?? process.cwd());
  const result = await runThreadMultiplexerNativeProof({
    phase,
    outputDirectory,
    minimumChangingFrameMs: 3000,
  });
  console.log(JSON.stringify(result, null, 2));
}
