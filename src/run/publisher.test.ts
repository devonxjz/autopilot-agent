import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import { approveApprovalRequest, buildApprovalRequest, rejectApprovalRequest } from "./approval.js";
import type { RemediationProposal, RunCheckpoint } from "./contracts.js";
import { checksumSha256 } from "./evidence-keys.js";
import {
  buildDraftPullRequestBody,
  publishApprovedRemediation,
  type DraftPullRequestClient,
  type DraftPullRequestInput,
  type PublishedDraftPullRequest,
} from "./publisher.js";
import { withChecksum } from "./state-machine.js";

const execFileAsync = promisify(execFile);

test("publishes the verified patch as one deterministic draft PR after approval", async () => {
  const fixture = await makeGitFixture();
  try {
    const prClient = new MemoryDraftPrClient();
    const proposal = fixture.proposal;
    const checkpoint = makeCheckpoint(proposal);
    const approval = approveApprovalRequest({
      request: buildApprovalRequest({
        proposal,
        actor: "demo-user",
        tool: "autopilot.publisher",
        toolVersion: "1.0.0",
        draftPrBody: buildDraftPullRequestBody(checkpoint, proposal),
        expiresAt: "2026-07-20T13:00:00.000Z",
        nonce: "publish-once",
      }),
      actor: "demo-user",
    });

    const published = await publishApprovedRemediation({
      checkpoint,
      proposal,
      approval,
      workspaceDir: fixture.repo,
      prClient,
      tool: "autopilot.publisher",
      toolVersion: "1.0.0",
      now: "2026-07-19T12:30:00.000Z",
    });

    assert.equal(published.result?.status, "PUBLISHED");
    assert.equal(published.result?.draft, true);
    assert.equal(published.result?.branchName, proposal.expectedExternalAction.branchName);
    assert.equal(published.checkpoint.run.publicationResults?.[0]?.pullRequestUrl, published.result?.pullRequestUrl);
    assert.match(prClient.created[0]?.body ?? "", /Finding:/);
    assert.match(prClient.created[0]?.body ?? "", /Verification after: passed/);
    assert.equal(await git(["rev-parse", "--abbrev-ref", "HEAD"], fixture.repo), `${proposal.expectedExternalAction.branchName}\n`);
    assert.equal(await readFile(join(fixture.repo, "app", "page.tsx"), "utf8"), "setConfirmationTotal(total);\n");
  } finally {
    await rm(fixture.repo, { recursive: true, force: true });
  }
});

test("publication retries reconcile by idempotency key instead of creating a second PR", async () => {
  const fixture = await makeGitFixture();
  try {
    const prClient = new MemoryDraftPrClient();
    const proposal = fixture.proposal;
    const checkpoint = makeCheckpoint(proposal);
    const approval = approveApprovalRequest({
      request: buildApprovalRequest({
        proposal,
        actor: "demo-user",
        tool: "autopilot.publisher",
        toolVersion: "1.0.0",
        draftPrBody: buildDraftPullRequestBody(checkpoint, proposal),
        expiresAt: "2026-07-20T13:00:00.000Z",
        nonce: "reconcile",
      }),
      actor: "demo-user",
    });

    const first = await publishApprovedRemediation({
      checkpoint,
      proposal,
      approval,
      workspaceDir: fixture.repo,
      prClient,
      tool: "autopilot.publisher",
      toolVersion: "1.0.0",
    });
    const second = await publishApprovedRemediation({
      checkpoint: first.checkpoint,
      proposal,
      approval: first.outcome.request,
      workspaceDir: fixture.repo,
      prClient,
      tool: "autopilot.publisher",
      toolVersion: "1.0.0",
    });

    assert.equal(first.result?.pullRequestUrl, second.result?.pullRequestUrl);
    assert.equal(second.result?.status, "RECONCILED");
    assert.equal(prClient.created.length, 1);
  } finally {
    await rm(fixture.repo, { recursive: true, force: true });
  }
});

test("re-authorizes immediately and performs no write on rejection", async () => {
  const fixture = await makeGitFixture();
  try {
    const prClient = new MemoryDraftPrClient();
    const proposal = fixture.proposal;
    const rejected = rejectApprovalRequest({
      request: buildApprovalRequest({
        proposal,
        actor: "demo-user",
        tool: "autopilot.publisher",
        toolVersion: "1.0.0",
        draftPrBody: buildDraftPullRequestBody(makeCheckpoint(proposal), proposal),
        expiresAt: "2026-07-20T13:00:00.000Z",
        nonce: "reject",
      }),
      actor: "demo-user",
      reason: "Do not publish.",
    });

    const result = await publishApprovedRemediation({
      checkpoint: makeCheckpoint(proposal),
      proposal,
      approval: rejected,
      workspaceDir: fixture.repo,
      prClient,
      tool: "autopilot.publisher",
      toolVersion: "1.0.0",
    });

    assert.equal(result.result, undefined);
    assert.equal(result.outcome.status, "terminal");
    assert.equal(prClient.created.length, 0);
    assert.equal(await git(["rev-parse", "--abbrev-ref", "HEAD"], fixture.repo), "dev\n");
  } finally {
    await rm(fixture.repo, { recursive: true, force: true });
  }
});

async function makeGitFixture() {
  const repo = await mkdtemp(join(tmpdir(), "autopilot-publish-"));
  await git(["init"], repo);
  await git(["config", "user.name", "Test User"], repo);
  await git(["config", "user.email", "test@example.com"], repo);
  await mkdir(join(repo, "app"));
  await writeFile(join(repo, "app", "page.tsx"), "setConfirmationTotal(subtotal);\n", "utf8");
  await git(["add", "app/page.tsx"], repo);
  await git(["commit", "-m", "base"], repo);
  await git(["branch", "-M", "dev"], repo);
  const baseCommit = (await git(["rev-parse", "HEAD"], repo)).trim();
  await writeFile(join(repo, "app", "page.tsx"), "setConfirmationTotal(total);\n", "utf8");
  const diff = await git(["diff", "--binary"], repo);
  await writeFile(join(repo, "app", "page.tsx"), "setConfirmationTotal(subtotal);\n", "utf8");

  return {
    repo,
    proposal: makeProposal(baseCommit, diff),
  };
}

function makeProposal(baseCommit: string, diff: string): RemediationProposal {
  return {
    id: "remediation_issue26",
    runId: "run_issue26",
    findingId: "finding_issue26",
    baseCommit,
    workspaceCommit: baseCommit,
    status: "VERIFIED",
    summary: "Fix checkout total.",
    diff,
    diffChecksum: checksumSha256(diff),
    files: [{ path: "app/page.tsx", additions: 1, deletions: 1 }],
    beforeEvidenceIds: ["ev_before"],
    afterEvidenceIds: ["ev_after"],
    verificationResult: { beforeStatus: "assertion_failure", afterStatus: "passed" },
    provenance: {
      requestedFrom: "qwen",
      policyVersion: "remediation-proposal.v1",
      workspaceId: "workspace",
      validatedAt: "2026-07-19T12:00:00.000Z",
      appliedAt: "2026-07-19T12:00:00.000Z",
      noRemoteBranchBeforeApproval: true,
      remoteBranchChecked: "remediation/issue-26-demo",
    },
    expectedExternalAction: {
      type: "draft_pull_request",
      repository: "devonxjz/autopilot-agent",
      baseBranch: "dev",
      branchName: "remediation/issue-26-demo",
      title: "Fix checkout total",
    },
    createdAt: "2026-07-19T12:00:00.000Z",
  };
}

function makeCheckpoint(proposal: RemediationProposal): RunCheckpoint {
  return withChecksum({
    schemaVersion: 1,
    version: 1,
    run: {
      id: proposal.runId,
      state: "VERIFYING",
      objective: {
        id: "issue-26",
        summary: "Publish approved remediation",
        repository: "devonxjz/autopilot-agent",
      },
      tasks: [],
      invocations: [],
      evidence: [],
      findings: [
        {
          id: proposal.findingId,
          severity: "blocking",
          title: "Checkout total regression",
          scope: "checkout",
          rationale: "Confirmation total ignored coupon.",
          evidenceIds: ["ev_before"],
          evidenceLinks: [{ evidenceId: "ev_before", uri: "oss://before" }],
        },
      ],
      remediationProposal: proposal,
      createdAt: "2026-07-19T12:00:00.000Z",
      updatedAt: "2026-07-19T12:00:00.000Z",
    },
    events: [],
    checksum: "",
  });
}

class MemoryDraftPrClient implements DraftPullRequestClient {
  readonly created: DraftPullRequestInput[] = [];
  private readonly prs = new Map<string, PublishedDraftPullRequest>();

  async findByIdempotencyKey(input: { repository: string; branchName: string; idempotencyKey: string }) {
    void input.repository;
    void input.branchName;
    return this.prs.get(input.idempotencyKey);
  }

  async createDraftPullRequest(input: DraftPullRequestInput) {
    this.created.push(input);
    const published = {
      url: `https://github.com/${input.repository}/pull/draft-${input.idempotencyKey.slice(-6)}`,
      branchName: input.branchName,
      commitSha: input.headCommitSha,
      draft: true,
    } satisfies PublishedDraftPullRequest;
    this.prs.set(input.idempotencyKey, published);
    return published;
  }
}

async function git(args: string[], cwd: string) {
  const { stdout } = await execFileAsync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 10_000_000,
  });
  return stdout;
}
