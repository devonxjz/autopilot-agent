import { execFile } from "node:child_process";
import { promisify } from "node:util";

import type {
  ApprovalRequest,
  PublicationResult,
  RemediationProposal,
  RunCheckpoint,
} from "./contracts.js";
import {
  applyApprovalRequestCheckpoint,
  authorizeApprovalForAction,
  buildApprovalRequest,
} from "./approval.js";
import { checksumSha256 } from "./evidence-keys.js";
import { stableDigest } from "./ids.js";
import { withCheckpointEvent, withChecksum } from "./state-machine.js";

const execFileAsync = promisify(execFile);
const POLICY_VERSION = "idempotent-draft-pr-publisher.v1";

export interface DraftPullRequestClient {
  findByIdempotencyKey(input: {
    repository: string;
    branchName: string;
    idempotencyKey: string;
  }): Promise<PublishedDraftPullRequest | undefined>;
  createDraftPullRequest(input: DraftPullRequestInput): Promise<PublishedDraftPullRequest>;
}

export interface PublishedDraftPullRequest {
  url: string;
  branchName: string;
  commitSha: string;
  draft: true;
}

export interface DraftPullRequestInput {
  repository: string;
  baseBranch: string;
  branchName: string;
  title: string;
  body: string;
  headCommitSha: string;
  idempotencyKey: string;
}

export interface PublishRemediationInput {
  checkpoint: RunCheckpoint;
  proposal: RemediationProposal;
  approval: ApprovalRequest;
  workspaceDir: string;
  prClient: DraftPullRequestClient;
  tool: string;
  toolVersion: string;
  actor?: string;
  now?: string;
}

export async function publishApprovedRemediation(input: PublishRemediationInput) {
  const now = input.now ?? new Date().toISOString();
  const actor = input.actor ?? input.approval.binding.actor;
  const body = buildDraftPullRequestBody(input.checkpoint, input.proposal);
  const idempotencyKey = buildPublicationIdempotencyKey(input.proposal);
  const existing = await input.prClient.findByIdempotencyKey({
    repository: input.proposal.expectedExternalAction.repository,
    branchName: input.proposal.expectedExternalAction.branchName,
    idempotencyKey,
  });
  if (existing) {
    const result = buildPublicationResult({
      proposal: input.proposal,
      approval: input.approval,
      idempotencyKey,
      status: "RECONCILED",
      published: existing,
      now,
      reconciledFromRemote: true,
    });
    return {
      checkpoint: applyPublicationCheckpoint(input.checkpoint, result),
      result,
      outcome: { status: "authorized" as const, request: input.approval },
    };
  }

  const approvalSnapshot = buildApprovalRequest({
    proposal: input.proposal,
    actor,
    tool: input.tool,
    toolVersion: input.toolVersion,
    draftPrBody: body,
    expiresAt: input.approval.binding.expiresAt,
    nonce: input.approval.binding.nonce,
    now: input.approval.createdAt,
  });
  const authorization = authorizeApprovalForAction({
    request: input.approval,
    binding: approvalSnapshot.binding,
    now,
    consume: true,
  });
  if (authorization.status !== "authorized") {
    return {
      checkpoint: applyApprovalRequestCheckpoint(input.checkpoint, authorization.request),
      result: undefined,
      outcome: authorization,
    };
  }

  const commitSha = await createRemediationBranchCommit({
    workspaceDir: input.workspaceDir,
    proposal: input.proposal,
  });
  const published = await input.prClient.createDraftPullRequest({
    repository: input.proposal.expectedExternalAction.repository,
    baseBranch: input.proposal.expectedExternalAction.baseBranch,
    branchName: input.proposal.expectedExternalAction.branchName,
    title: input.proposal.expectedExternalAction.title,
    body,
    headCommitSha: commitSha,
    idempotencyKey,
  });
  const result = buildPublicationResult({
    proposal: input.proposal,
    approval: authorization.request,
    idempotencyKey,
    status: "PUBLISHED",
    published,
    now,
    reconciledFromRemote: false,
  });

  return {
    checkpoint: applyPublicationCheckpoint(
      applyApprovalRequestCheckpoint(input.checkpoint, authorization.request),
      result,
    ),
    result,
    outcome: authorization,
  };
}

export function buildDraftPullRequestBody(
  checkpoint: RunCheckpoint,
  proposal: RemediationProposal,
) {
  const finding = checkpoint.run.findings.find((entry) => entry.id === proposal.findingId);
  const evidence = [...proposal.beforeEvidenceIds, ...proposal.afterEvidenceIds];
  return [
    `Autopilot remediation proposal ${proposal.id}`,
    "",
    `Run: ${proposal.runId}`,
    `Finding: ${finding?.title ?? proposal.findingId}`,
    `Finding ID: ${proposal.findingId}`,
    `Evidence: ${evidence.join(", ")}`,
    `Verification before: ${proposal.verificationResult.beforeStatus}`,
    `Verification after: ${proposal.verificationResult.afterStatus}`,
    `Diff checksum: ${proposal.diffChecksum}`,
    "",
    `Idempotency-Key: ${buildPublicationIdempotencyKey(proposal)}`,
  ].join("\n");
}

export function buildPublicationIdempotencyKey(proposal: RemediationProposal) {
  return `pub_${stableDigest({
    policyVersion: POLICY_VERSION,
    proposalId: proposal.id,
    runId: proposal.runId,
    branchName: proposal.expectedExternalAction.branchName,
    diffChecksum: proposal.diffChecksum,
  }).slice(0, 24)}`;
}

export class GhDraftPullRequestClient implements DraftPullRequestClient {
  constructor(private readonly options: { cwd: string; remote?: string }) {}

  async findByIdempotencyKey(input: {
    repository: string;
    branchName: string;
    idempotencyKey: string;
  }) {
    const stdout = await gh([
      "pr",
      "list",
      "--repo",
      input.repository,
      "--head",
      input.branchName,
      "--state",
      "open",
      "--json",
      "number,url,headRefName,headRefOid,isDraft",
      "--limit",
      "20",
    ], this.options.cwd);
    const prs = JSON.parse(stdout) as Array<{
      number: number;
      url: string;
      headRefName: string;
      headRefOid: string;
      isDraft: boolean;
    }>;
    let match: (typeof prs)[number] | undefined;
    for (const pr of prs) {
      if (!pr.isDraft) {
        continue;
      }
      const detail = await gh([
        "pr",
        "view",
        String(pr.number),
        "--repo",
        input.repository,
        "--json",
        "body",
      ], this.options.cwd);
      const body = (JSON.parse(detail) as { body?: string }).body ?? "";
      if (body.includes(`Idempotency-Key: ${input.idempotencyKey}`)) {
        match = pr;
        break;
      }
    }
    return match
      ? {
          url: match.url,
          branchName: match.headRefName,
          commitSha: match.headRefOid,
          draft: true as const,
        }
      : undefined;
  }

  async createDraftPullRequest(input: DraftPullRequestInput) {
    await git([
      "push",
      this.options.remote ?? "origin",
      `HEAD:refs/heads/${input.branchName}`,
    ], this.options.cwd);
    const url = (await gh([
      "pr",
      "create",
      "--repo",
      input.repository,
      "--base",
      input.baseBranch,
      "--head",
      input.branchName,
      "--title",
      input.title,
      "--body",
      input.body,
      "--draft",
    ], this.options.cwd)).trim();
    return {
      url,
      branchName: input.branchName,
      commitSha: input.headCommitSha,
      draft: true as const,
    };
  }
}

export async function createRemediationBranchCommit(input: {
  workspaceDir: string;
  proposal: RemediationProposal;
}) {
  const branchName = input.proposal.expectedExternalAction.branchName;
  await git(["checkout", "-B", branchName, input.proposal.baseCommit], input.workspaceDir);
  await gitWithInput(["apply", "--check", "--whitespace=nowarn", "-"], input.workspaceDir, input.proposal.diff);
  await gitWithInput(["apply", "--whitespace=nowarn", "-"], input.workspaceDir, input.proposal.diff);
  const actualDiff = await git(["diff", "--binary"], input.workspaceDir);
  if (stableDigest(actualDiff) === stableDigest("")) {
    throw new Error("Publication patch produced an empty working tree diff.");
  }
  if (checksumSha256(actualDiff) !== input.proposal.diffChecksum) {
    throw new Error("Publication diff checksum does not match the verified proposal.");
  }
  await git(["add", "--", ...input.proposal.files.map((file) => file.path)], input.workspaceDir);
  await git(["-c", "user.name=Autopilot Agent", "-c", "user.email=autopilot@example.invalid", "commit", "-m", input.proposal.summary], input.workspaceDir);
  return (await git(["rev-parse", "HEAD"], input.workspaceDir)).trim();
}

export function applyPublicationCheckpoint(
  checkpoint: RunCheckpoint,
  result: PublicationResult,
) {
  const existing = checkpoint.run.publicationResults ?? [];
  const byKey = new Map(existing.map((entry) => [entry.idempotencyKey, entry]));
  byKey.set(result.idempotencyKey, result);
  return withCheckpointEvent(
    withChecksum({
      ...checkpoint,
      version: checkpoint.version + 1,
      run: {
        ...checkpoint.run,
        publicationResults: [...byKey.values()],
        updatedAt: result.metadata.createdAt,
      },
      checksum: "",
    }),
  );
}

function buildPublicationResult(input: {
  proposal: RemediationProposal;
  approval: ApprovalRequest;
  idempotencyKey: string;
  status: PublicationResult["status"];
  published: PublishedDraftPullRequest;
  now: string;
  reconciledFromRemote: boolean;
}): PublicationResult {
  return {
    idempotencyKey: input.idempotencyKey,
    approvalRequestId: input.approval.id,
    status: input.status,
    repository: input.proposal.expectedExternalAction.repository,
    branchName: input.published.branchName,
    baseCommit: input.proposal.baseCommit,
    commitSha: input.published.commitSha,
    pullRequestUrl: input.published.url,
    draft: input.published.draft,
    metadata: {
      runId: input.proposal.runId,
      findingId: input.proposal.findingId,
      evidenceIds: [...input.proposal.beforeEvidenceIds, ...input.proposal.afterEvidenceIds],
      diffChecksum: input.proposal.diffChecksum,
      reconciledFromRemote: input.reconciledFromRemote,
      createdAt: input.now,
    },
  };
}

async function git(args: string[], cwd: string): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 10_000_000,
  });
  return stdout;
}

function gitWithInput(args: string[], cwd: string, input: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 10_000_000,
    }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(`git ${args.join(" ")} failed: ${stderr}`));
        return;
      }
      resolve(stdout);
    });
    child.stdin?.end(input);
  });
}

async function gh(args: string[], cwd: string): Promise<string> {
  const { stdout } = await execFileAsync("gh", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 10_000_000,
  });
  return stdout;
}
