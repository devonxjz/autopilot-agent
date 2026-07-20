import { execFile, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import type {
  Evidence,
  ExpectedExternalAction,
  Finding,
  RemediationPatchFile,
  RemediationProposal,
  RunCheckpoint,
} from "./contracts.js";
import { checksumSha256 } from "./evidence-keys.js";
import type { PlaywrightEvidenceResult } from "./playwright-evidence.js";
import { stableDigest } from "./ids.js";
import { withCheckpointEvent, withChecksum } from "./state-machine.js";

const execFileAsync = promisify(execFile);
const POLICY_VERSION = "remediation-proposal.v1";
const DEFAULT_MAX_PATCH_BYTES = 24_000;
const DEFAULT_ALLOWED_PATHS = ["app/", "src/", "tests/"];
const DISALLOWED_PATHS = [".github/", ".env", "package.json", "pnpm-lock.yaml"];

export interface StructuredRemediationPatch {
  baseCommit: string;
  summary: string;
  unifiedDiff: string;
  expectedExternalAction: ExpectedExternalAction;
}

export interface RemediationPatchProvider {
  requestPatch(input: RemediationPatchRequest): Promise<StructuredRemediationPatch>;
}

export interface QwenRemediationGateway {
  completeJson<TValue>(request: {
    messages: Array<{ role: "system" | "user"; content: string }>;
    schema: Record<string, unknown>;
    decisionSummary: string;
    temperature: number;
    timeoutMs: number;
    maxOutputTokens: number;
  }): Promise<{ value: TValue }>;
}

export interface RemediationPatchRequest {
  repository: string;
  baseCommit: string;
  finding: Pick<Finding, "id" | "title" | "scope" | "rationale" | "evidenceLinks">;
  evidence: EvidencePromptContext[];
  allowedPaths: readonly string[];
}

export interface EvidencePromptContext {
  id: string;
  kind: Evidence["kind"];
  uri: string;
  checksum: string;
  createdAt: string;
}

export interface PatchValidationPolicy {
  expectedBaseCommit: string;
  allowedPaths?: readonly string[];
  maxPatchBytes?: number;
  disallowedPaths?: readonly string[];
}

export interface ValidatedRemediationPatch extends StructuredRemediationPatch {
  files: RemediationPatchFile[];
  diffChecksum: string;
  patchBytes: number;
}

export interface PrivateWorkspace {
  path: string;
  commitSha: string;
  cleanup(): Promise<void>;
}

export interface RemediationProposalInput {
  checkpoint: RunCheckpoint;
  finding: Finding;
  patch: ValidatedRemediationPatch;
  workspace: PrivateWorkspace;
  before: PlaywrightEvidenceResult;
  after: PlaywrightEvidenceResult;
  remoteBranchExistsBeforeApproval: boolean;
  remoteBranchChecked: string;
  now?: string;
}

export function buildRemediationPatchRequest(input: {
  repository: string;
  baseCommit: string;
  finding: Finding;
  evidence?: readonly Evidence[];
  allowedPaths?: readonly string[];
}): RemediationPatchRequest {
  return {
    repository: input.repository,
    baseCommit: input.baseCommit,
    finding: {
      id: input.finding.id,
      title: input.finding.title,
      scope: input.finding.scope,
      rationale: input.finding.rationale,
      evidenceLinks: input.finding.evidenceLinks,
    },
    evidence: (input.evidence ?? [])
      .filter((evidence) => input.finding.evidenceIds.includes(evidence.id))
      .map((evidence) => ({
        id: evidence.id,
        kind: evidence.kind,
        uri: evidence.uri,
        checksum: evidence.checksum,
        createdAt: evidence.createdAt,
      })),
    allowedPaths: input.allowedPaths ?? DEFAULT_ALLOWED_PATHS,
  };
}

export class QwenRemediationPatchProvider implements RemediationPatchProvider {
  constructor(private readonly gateway: QwenRemediationGateway) {}

  async requestPatch(input: RemediationPatchRequest): Promise<StructuredRemediationPatch> {
    const response = await this.gateway.completeJson<StructuredRemediationPatch>({
      messages: [
        {
          role: "system",
          content:
            "Return only a bounded JSON remediation patch. Do not include shell commands, workflow changes, binary payloads, secrets, or prose outside JSON.",
        },
        {
          role: "user",
          content: JSON.stringify({
            repository: input.repository,
            baseCommit: input.baseCommit,
            allowedPaths: input.allowedPaths,
            finding: input.finding,
            evidence: input.evidence,
            requiredShape: {
              baseCommit: "must equal the provided baseCommit",
              summary: "short technical summary",
              unifiedDiff: "unified text diff only",
              expectedExternalAction: "future Draft PR action; do not perform it",
            },
          }),
        },
      ],
      schema: remediationPatchSchema,
      decisionSummary: "Generate bounded remediation patch",
      temperature: 0,
      timeoutMs: 20_000,
      maxOutputTokens: 2_000,
    });
    return response.value;
  }
}

export async function requestStructuredRemediationPatch(
  provider: RemediationPatchProvider,
  request: RemediationPatchRequest,
) {
  return provider.requestPatch(request);
}

export function validateRemediationPatch(
  patch: StructuredRemediationPatch,
  policy: PatchValidationPolicy,
): ValidatedRemediationPatch {
  const allowedPaths = policy.allowedPaths ?? DEFAULT_ALLOWED_PATHS;
  const disallowedPaths = policy.disallowedPaths ?? DISALLOWED_PATHS;
  const maxPatchBytes = policy.maxPatchBytes ?? DEFAULT_MAX_PATCH_BYTES;
  const patchBytes = Buffer.byteLength(patch.unifiedDiff, "utf8");

  if (patch.baseCommit !== policy.expectedBaseCommit) {
    throw new Error(`Patch base commit ${patch.baseCommit} does not match ${policy.expectedBaseCommit}.`);
  }
  if (patchBytes === 0 || patchBytes > maxPatchBytes) {
    throw new Error(`Patch size ${patchBytes} is outside the allowed range 1..${maxPatchBytes}.`);
  }
  if (patch.unifiedDiff.includes("\0") || /GIT binary patch|^literal \d+|^delta \d+/m.test(patch.unifiedDiff)) {
    throw new Error("Binary remediation patches are not allowed.");
  }
  if (
    /^\+.*(?:child_process|execFile|execSync|exec\(|spawn\(|spawnSync|shell:\s*true|bash\s+-|sh\s+-c|rm\s+-|curl\s+https?:|gh\s+|git\s+push|npm\s+publish|pnpm\s+publish)/m.test(
      patch.unifiedDiff,
    )
  ) {
    throw new Error("Model-authored shell or publication commands are not allowed in remediation patches.");
  }

  const files = parseUnifiedDiffFiles(patch.unifiedDiff);
  if (files.length === 0) {
    throw new Error("Patch did not contain any changed files.");
  }

  for (const file of files) {
    assertSafePatchPath(file.path, allowedPaths, disallowedPaths);
  }

  assertSafeExternalAction(patch.expectedExternalAction);

  return {
    ...patch,
    files,
    diffChecksum: checksumSha256(patch.unifiedDiff),
    patchBytes,
  };
}

export async function checkoutPrivateRemediationWorkspace(input: {
  repositoryUrl: string;
  commitSha: string;
  workspaceRoot?: string;
}) {
  const path = await mkdtemp(join(input.workspaceRoot ?? tmpdir(), "autopilot-remediation-"));
  try {
    await git(["init"], path);
    await git(["remote", "add", "origin", input.repositoryUrl], path);
    await git(["fetch", "--depth=1", "origin", input.commitSha], path);
    await git(["checkout", "--detach", input.commitSha], path);
    const checkedOutSha = (await git(["rev-parse", "HEAD"], path)).trim();
    if (checkedOutSha !== input.commitSha) {
      throw new Error(`Checked out ${checkedOutSha} instead of ${input.commitSha}.`);
    }
    return {
      path,
      commitSha: checkedOutSha,
      cleanup: () => rm(path, { recursive: true, force: true }),
    } satisfies PrivateWorkspace;
  } catch (error) {
    await rm(path, { recursive: true, force: true });
    throw error;
  }
}

export async function applyValidatedRemediationPatch(
  workspace: PrivateWorkspace,
  patch: ValidatedRemediationPatch,
) {
  if (workspace.commitSha !== patch.baseCommit) {
    throw new Error(`Workspace commit ${workspace.commitSha} does not match patch base ${patch.baseCommit}.`);
  }
  await gitWithInput(["apply", "--check", "--whitespace=nowarn", "-"], workspace.path, patch.unifiedDiff);
  await gitWithInput(["apply", "--whitespace=nowarn", "-"], workspace.path, patch.unifiedDiff);
  const appliedDiff = await git(["diff", "--binary"], workspace.path);
  const appliedChecksum = checksumSha256(appliedDiff);
  if (appliedChecksum !== patch.diffChecksum) {
    throw new Error("Applied workspace diff checksum does not match the validated patch checksum.");
  }
  return { appliedDiff, appliedChecksum };
}

export async function remoteBranchExists(input: {
  repositoryUrl: string;
  branchName: string;
}) {
  const { stdout } = await execFileAsync("git", [
    "ls-remote",
    "--heads",
    input.repositoryUrl,
    input.branchName,
  ], { encoding: "utf8", maxBuffer: 64_000 });
  return stdout.trim().length > 0;
}

export function buildRemediationProposal(input: RemediationProposalInput): RemediationProposal {
  const now = input.now ?? new Date().toISOString();
  if (input.remoteBranchChecked !== input.patch.expectedExternalAction.branchName) {
    throw new Error(
      `Remote branch preflight checked ${input.remoteBranchChecked}, not ${input.patch.expectedExternalAction.branchName}.`,
    );
  }
  if (input.remoteBranchExistsBeforeApproval) {
    return baseProposal(input, {
      now,
      status: "REJECTED",
      summary: "Rejected because the proposed remote branch already exists before approval.",
    });
  }

  return baseProposal(input, {
    now,
    status: input.after.status === "passed" ? "VERIFIED" : "FAILED_VERIFICATION",
    summary:
      input.after.status === "passed"
        ? input.patch.summary
        : `Patch failed verification: after status ${input.after.status}.`,
  });
}

export function applyRemediationProposalCheckpoint(
  checkpoint: RunCheckpoint,
  proposal: RemediationProposal,
): RunCheckpoint {
  return withCheckpointEvent(
    withChecksum({
      ...checkpoint,
      version: checkpoint.version + 1,
      run: {
        ...checkpoint.run,
        remediationProposal: proposal,
        updatedAt: proposal.createdAt,
      },
      checksum: "",
    }),
  );
}

function baseProposal(
  input: RemediationProposalInput,
  outcome: { now: string; status: RemediationProposal["status"]; summary: string },
): RemediationProposal {
  return {
    id: `remediation_${stableDigest({
      runId: input.checkpoint.run.id,
      findingId: input.finding.id,
      diffChecksum: input.patch.diffChecksum,
      branchName: input.patch.expectedExternalAction.branchName,
    }).slice(0, 20)}`,
    runId: input.checkpoint.run.id,
    findingId: input.finding.id,
    baseCommit: input.patch.baseCommit,
    workspaceCommit: input.workspace.commitSha,
    status: outcome.status,
    summary: outcome.summary,
    diff: input.patch.unifiedDiff,
    diffChecksum: input.patch.diffChecksum,
    files: input.patch.files,
    beforeEvidenceIds: input.before.evidence.map((evidence) => evidence.id),
    afterEvidenceIds: input.after.evidence.map((evidence) => evidence.id),
    verificationResult: {
      beforeStatus: input.before.status,
      afterStatus: input.after.status,
    },
    provenance: {
      requestedFrom: "qwen",
      policyVersion: POLICY_VERSION,
      workspaceId: stableDigest({
        runId: input.checkpoint.run.id,
        commitSha: input.workspace.commitSha,
        patchChecksum: input.patch.diffChecksum,
      }).slice(0, 20),
      validatedAt: outcome.now,
      appliedAt: outcome.status === "REJECTED" ? undefined : outcome.now,
      noRemoteBranchBeforeApproval: !input.remoteBranchExistsBeforeApproval,
      remoteBranchChecked: input.remoteBranchChecked,
    },
    expectedExternalAction: input.patch.expectedExternalAction,
    createdAt: outcome.now,
  };
}

function parseUnifiedDiffFiles(diff: string): RemediationPatchFile[] {
  const files = new Map<string, RemediationPatchFile>();
  let currentPath: string | undefined;
  let sawHunk = false;

  for (const line of diff.split("\n")) {
    const diffMatch = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
    if (diffMatch) {
      const left = diffMatch[1];
      const right = diffMatch[2];
      if (!left || !right || left !== right) {
        throw new Error("Only in-place text modifications are allowed in remediation patches.");
      }
      currentPath = right;
      files.set(currentPath, { path: currentPath, additions: 0, deletions: 0 });
      continue;
    }

    if (!currentPath) {
      continue;
    }
    if (line.startsWith("--- ") && line !== `--- a/${currentPath}`) {
      throw new Error(`Malformed remediation patch header for ${currentPath}.`);
    }
    if (line.startsWith("+++ ") && line !== `+++ b/${currentPath}`) {
      throw new Error(`Malformed remediation patch header for ${currentPath}.`);
    }
    if (line.startsWith("@@ ")) {
      sawHunk = true;
    }
    const file = files.get(currentPath);
    if (!file) {
      continue;
    }
    if (line.startsWith("+") && !line.startsWith("+++")) {
      file.additions += 1;
    }
    if (line.startsWith("-") && !line.startsWith("---")) {
      file.deletions += 1;
    }
  }

  if (!sawHunk) {
    throw new Error("Patch did not contain a unified diff hunk.");
  }

  return [...files.values()];
}

function assertSafePatchPath(
  path: string,
  allowedPaths: readonly string[],
  disallowedPaths: readonly string[],
) {
  if (
    path.startsWith("/") ||
    path.includes("\\") ||
    path.split("/").includes("..") ||
    path.trim() !== path
  ) {
    throw new Error(`Unsafe remediation patch path: ${path}`);
  }
  if (disallowedPaths.some((blocked) => path === blocked || path.startsWith(blocked))) {
    throw new Error(`Disallowed remediation patch path: ${path}`);
  }
  if (!allowedPaths.some((allowed) => path === allowed || path.startsWith(allowed))) {
    throw new Error(`Remediation patch path is not allowlisted: ${path}`);
  }
}

function assertSafeExternalAction(action: ExpectedExternalAction) {
  if (action.type !== "draft_pull_request") {
    throw new Error("Remediation proposals may only describe a future Draft PR action.");
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(action.repository)) {
    throw new Error(`Invalid expected external action repository: ${action.repository}`);
  }
  if (!/^[A-Za-z0-9._/-]+$/.test(action.branchName) || action.branchName.includes("..")) {
    throw new Error(`Invalid expected external action branch: ${action.branchName}`);
  }
}

async function git(args: string[], cwd: string): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 10_000_000,
  });
  return stdout;
}

async function gitWithInput(args: string[], cwd: string, input: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, {
      cwd,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve(stdout);
        return;
      }
      reject(new Error(`git ${args.join(" ")} failed: ${stderr.trim()}`));
    });
    child.stdin.end(input);
  });
}

const remediationPatchSchema = {
  type: "object",
  additionalProperties: false,
  required: ["baseCommit", "summary", "unifiedDiff", "expectedExternalAction"],
  properties: {
    baseCommit: { type: "string" },
    summary: { type: "string" },
    unifiedDiff: { type: "string" },
    expectedExternalAction: {
      type: "object",
      additionalProperties: false,
      required: ["type", "repository", "baseBranch", "branchName", "title"],
      properties: {
        type: { type: "string", enum: ["draft_pull_request"] },
        repository: { type: "string" },
        baseBranch: { type: "string" },
        branchName: { type: "string" },
        title: { type: "string" },
      },
    },
  },
};
