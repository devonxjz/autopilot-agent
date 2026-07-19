import { spawn } from "node:child_process";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { basename, extname, join, relative } from "node:path";

import type {
  Evidence,
  EvidenceProvenance,
  RunId,
  Task,
  ToolFailureClass,
  ToolInvocation,
} from "./contracts.js";
import { buildRunEvidenceKey, checksumSha256 } from "./evidence-keys.js";
import { createEvidenceId, createInvocationId, stableDigest } from "./ids.js";

export type PlaywrightEvidenceStatus = "passed" | ToolFailureClass;

export interface EvidenceUploader {
  putObject(object: { key: string; body: string | Buffer; contentType: string }): Promise<{
    key: string;
    checksumSha256: string;
    contentType: string;
    etag: string | null;
  }>;
}

export interface PlaywrightEvidenceInput {
  runId: RunId;
  task: Task;
  workspaceDir: string;
  uploader: EvidenceUploader;
  outputDir?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  serverPort?: number;
  now?: () => string;
  env?: NodeJS.ProcessEnv;
}

export interface PlaywrightEvidenceResult {
  status: PlaywrightEvidenceStatus;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  startedAt: string;
  completedAt: string;
  invocation: ToolInvocation;
  task: Task;
  evidence: Evidence[];
  provenance: EvidenceProvenance[];
  outputDir: string;
}

const allowlistedPlaywrightCheck = {
  script: "test:e2e:checkout",
  spec: "tests/e2e/checkout-coupon.spec.ts",
};

export async function executePlaywrightEvidence(
  input: PlaywrightEvidenceInput,
): Promise<PlaywrightEvidenceResult> {
  assertTaskAllowsPlaywright(input.task);

  const now = input.now ?? (() => new Date().toISOString());
  const startedAt = now();
  const timeoutMs = input.timeoutMs ?? input.task.timeoutMs;
  const maxOutputBytes = input.maxOutputBytes ?? 128_000;
  const outputDir = input.outputDir ?? join(input.workspaceDir, "test-results", input.runId, input.task.id);
  await rm(outputDir, { recursive: true, force: true });
  await mkdir(outputDir, { recursive: true });

  const toolVersion = await captureFixedCommand(input.workspaceDir, ["pnpm", ["exec", "playwright", "--version"]], 10_000);
  const commitSha = await captureFixedCommand(input.workspaceDir, ["git", ["rev-parse", "HEAD"]], 10_000);

  const command = [
    "pnpm",
    [
      allowlistedPlaywrightCheck.script,
      "--output",
      outputDir,
      "--reporter",
      "json",
      "--trace",
      "on",
    ],
  ] as const;
  const invocation: ToolInvocation = {
    id: createInvocationId(input.runId, "playwright.test", {
      script: allowlistedPlaywrightCheck.script,
      spec: allowlistedPlaywrightCheck.spec,
      timeoutMs,
    }),
    taskId: input.task.id,
    tool: "playwright.test",
    inputDigest: stableDigest({ command, cwd: input.workspaceDir, timeoutMs }),
    status: "RUNNING",
    startedAt,
  };

  const processResult = await runBounded(command[0], command[1], {
    cwd: input.workspaceDir,
    env: {
      ...process.env,
      ...input.env,
      CI: "1",
      PLAYWRIGHT_PORT: String(input.serverPort ?? input.env?.PLAYWRIGHT_PORT ?? process.env.PLAYWRIGHT_PORT ?? 3000),
      PLAYWRIGHT_HTML_OPEN: "never",
    },
    timeoutMs,
    maxOutputBytes,
  });
  const completedAt = now();
  await mkdir(outputDir, { recursive: true });

  await writeJson(join(outputDir, "autopilot-tool-version.json"), {
    command: "pnpm exec playwright --version",
    stdout: toolVersion.stdout.trim(),
    stderr: toolVersion.stderr.trim(),
    exitCode: toolVersion.exitCode,
  });
  await writeJson(join(outputDir, "autopilot-provenance.json"), {
    runId: input.runId,
    taskId: input.task.id,
    command: command[0],
    args: command[1],
    allowlistedScript: allowlistedPlaywrightCheck.script,
    spec: allowlistedPlaywrightCheck.spec,
    commitSha: commitSha.stdout.trim() || "unknown",
    startedAt,
    completedAt,
    timeoutMs,
    maxOutputBytes,
  });
  await writeFile(join(outputDir, "stdout.log"), processResult.stdout, "utf8");
  await writeFile(join(outputDir, "stderr.log"), processResult.stderr, "utf8");

  const status = classifyPlaywrightResult(processResult);
  await writeJson(join(outputDir, "autopilot-summary.json"), {
    status,
    exitCode: processResult.exitCode,
    signal: processResult.signal,
    timedOut: processResult.timedOut,
    outputTruncated: processResult.outputTruncated,
    startedAt,
    completedAt,
  });

  const uploads = await uploadEvidenceDirectory({
    runId: input.runId,
    taskId: input.task.id,
    sourceDir: outputDir,
    uploader: input.uploader,
    capturedAt: completedAt,
    commitSha: commitSha.stdout.trim() || "unknown",
  });
  const evidenceIds = uploads.evidence.map((evidence) => evidence.id);
  const task: Task = {
    ...input.task,
    status: status === "passed" ? "PASSED" : "FAILED",
    evidenceIds: [...(input.task.evidenceIds ?? []), ...evidenceIds],
    evidenceProvenance: [...(input.task.evidenceProvenance ?? []), ...uploads.provenance],
    ...(status === "passed" ? {} : { failureClass: status }),
  };

  return {
    status,
    exitCode: processResult.exitCode,
    signal: processResult.signal,
    timedOut: processResult.timedOut,
    startedAt,
    completedAt,
    invocation: {
      ...invocation,
      status: status === "passed" ? "SUCCEEDED" : "FAILED",
      completedAt,
    },
    task,
    evidence: uploads.evidence,
    provenance: uploads.provenance,
    outputDir,
  };
}

export function verifyEvidenceEnvelopeChecksum(envelope: EvidenceEnvelope, expectedChecksum: string) {
  const actual = checksumSha256(Buffer.from(envelope.bodyBase64, "base64"));
  return actual === expectedChecksum;
}

export function classifyPlaywrightResult(input: {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
}): PlaywrightEvidenceStatus {
  if (input.timedOut) {
    return "timeout";
  }
  if (input.exitCode === 0) {
    return "passed";
  }

  const output = `${input.stdout}\n${input.stderr}`;
  if (/(expect\(|Error:\s*expect|AssertionError|toHaveText|locator\.)/i.test(output)) {
    return "assertion_failure";
  }
  if (
    /(Executable doesn't exist|browserType\.launch|ECONNREFUSED|ERR_PNPM|Cannot find module|No tests found|unknown option)/i.test(
      output,
    )
  ) {
    return "environment_failure";
  }
  if (/(net::ERR_|socket hang up|ETIMEDOUT|ECONNRESET|temporar|flaky)/i.test(output)) {
    return "transient_error";
  }
  return "assertion_failure";
}

interface EvidenceEnvelope {
  schemaVersion: 1;
  artifactName: string;
  relativePath: string;
  contentType: string;
  encoding: "utf8" | "base64";
  bodyBase64: string;
  originalChecksumSha256: string;
  byteLength: number;
  capturedAt: string;
}

async function uploadEvidenceDirectory(input: {
  runId: RunId;
  taskId: Task["id"];
  sourceDir: string;
  uploader: EvidenceUploader;
  capturedAt: string;
  commitSha: string;
}) {
  const files = await listFiles(input.sourceDir);
  const evidence: Evidence[] = [];
  const provenance: EvidenceProvenance[] = [];

  for (const file of files) {
    const body = await readFile(file);
    const originalChecksum = checksumSha256(body);
    const relativePath = relative(input.sourceDir, file);
    const contentType = contentTypeFor(file);
    const envelope: EvidenceEnvelope = {
      schemaVersion: 1,
      artifactName: basename(file),
      relativePath,
      contentType,
      encoding: contentType.startsWith("text/") || contentType === "application/json" ? "utf8" : "base64",
      bodyBase64: body.toString("base64"),
      originalChecksumSha256: originalChecksum,
      byteLength: body.byteLength,
      capturedAt: input.capturedAt,
    };
    const envelopeBody = JSON.stringify(envelope, null, 2);
    const objectId = `${input.taskId}-${relativePath}-${originalChecksum.slice(0, 16)}`;
    const key = buildRunEvidenceKey({ runId: input.runId, objectId });
    const uploaded = await input.uploader.putObject({
      key,
      body: envelopeBody,
      contentType: "application/json",
    });
    const uri = `oss://${uploaded.key}`;
    const evidenceId = createEvidenceId(input.runId, uri, uploaded.checksumSha256);
    const kind = evidenceKindFor(file);

    evidence.push({
      id: evidenceId,
      taskId: input.taskId,
      kind,
      uri,
      checksum: uploaded.checksumSha256,
      createdAt: input.capturedAt,
    });
    provenance.push({
      evidenceId,
      uri,
      checksum: uploaded.checksumSha256,
      capturedAt: input.capturedAt,
      source: "playwright.test",
      localPath: file,
      ossKey: uploaded.key,
      byteLength: body.byteLength,
      contentType,
      originalChecksum,
      metadata: {
        relativePath,
        envelopeContentType: uploaded.contentType,
        etag: uploaded.etag,
        commitSha: input.commitSha,
      },
    });
  }

  return { evidence, provenance };
}

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        return listFiles(path);
      }
      if (entry.isFile()) {
        return [path];
      }
      return [];
    }),
  );
  return files.flat().sort();
}

function contentTypeFor(file: string) {
  switch (extname(file).toLowerCase()) {
    case ".json":
      return "application/json";
    case ".log":
    case ".txt":
      return "text/plain";
    case ".png":
      return "image/png";
    case ".zip":
      return "application/zip";
    case ".webm":
      return "video/webm";
    default:
      return "application/octet-stream";
  }
}

function evidenceKindFor(file: string): Evidence["kind"] {
  const extension = extname(file).toLowerCase();
  if (extension === ".png") {
    return "screenshot";
  }
  if (extension === ".log" || basename(file).includes("summary")) {
    return "test_log";
  }
  return "artifact";
}

async function captureFixedCommand(
  cwd: string,
  command: [string, readonly string[]],
  timeoutMs: number,
) {
  return runBounded(command[0], command[1], {
    cwd,
    env: process.env,
    timeoutMs,
    maxOutputBytes: 16_000,
  });
}

async function writeJson(path: string, value: unknown) {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function assertTaskAllowsPlaywright(task: Task) {
  if (!task.allowedTools.includes("playwright.test")) {
    throw new Error(`Task ${task.id} does not allow playwright.test.`);
  }
}

function runBounded(
  command: string,
  args: readonly string[],
  options: {
    cwd: string;
    env: NodeJS.ProcessEnv;
    timeoutMs: number;
    maxOutputBytes: number;
  },
) {
  return new Promise<{
    exitCode: number | null;
    signal: NodeJS.Signals | null;
    timedOut: boolean;
    stdout: string;
    stderr: string;
    outputTruncated: boolean;
  }>((resolve, reject) => {
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env,
      detached: process.platform !== "win32",
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let outputTruncated = false;
    let timedOut = false;
    let exited = false;

    const timer = setTimeout(() => {
      timedOut = true;
      killChild(child.pid, "SIGTERM");
      setTimeout(() => {
        if (!exited) {
          killChild(child.pid, "SIGKILL");
        }
      }, 2_000).unref();
    }, options.timeoutMs);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      const next = appendBounded(stdout, chunk, options.maxOutputBytes);
      stdout = next.value;
      outputTruncated ||= next.truncated;
    });
    child.stderr.on("data", (chunk: string) => {
      const next = appendBounded(stderr, chunk, options.maxOutputBytes);
      stderr = next.value;
      outputTruncated ||= next.truncated;
    });
    child.on("error", reject);
    child.on("close", (exitCode, signal) => {
      exited = true;
      clearTimeout(timer);
      resolve({ exitCode, signal, timedOut, stdout, stderr, outputTruncated });
    });
  });
}

function killChild(pid: number | undefined, signal: NodeJS.Signals) {
  if (!pid) {
    return;
  }
  try {
    process.kill(process.platform === "win32" ? pid : -pid, signal);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ESRCH") {
      throw error;
    }
  }
}

function appendBounded(current: string, chunk: string, maxBytes: number) {
  const value = `${current}${chunk}`;
  if (Buffer.byteLength(value) <= maxBytes) {
    return { value, truncated: false };
  }
  const suffix = Buffer.from(value).subarray(-maxBytes).toString("utf8");
  return { value: `[output truncated to last ${maxBytes} bytes]\n${suffix}`, truncated: true };
}

export async function assertArtifactChecksum(path: string, expectedChecksum: string) {
  const fileStat = await stat(path);
  if (!fileStat.isFile()) {
    throw new Error(`${path} is not a file.`);
  }
  const actual = checksumSha256(await readFile(path));
  if (actual !== expectedChecksum) {
    throw new Error(`Evidence checksum mismatch for ${path}: expected ${expectedChecksum}, got ${actual}`);
  }
}
