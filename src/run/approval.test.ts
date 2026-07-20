import assert from "node:assert/strict";
import test from "node:test";

import {
  applyApprovalRequestCheckpoint,
  approveApprovalRequest,
  authorizeApprovalForAction,
  buildApprovalRequest,
  digestApprovalBinding,
  rejectApprovalRequest,
} from "./approval.js";
import type { RemediationProposal, RunCheckpoint } from "./contracts.js";
import { withChecksum } from "./state-machine.js";

test("binds approval to exact action snapshot and consumes it once", () => {
  const request = buildApprovalRequest({
    proposal: makeProposal(),
    actor: "demo-user",
    tool: "autopilot.publisher",
    toolVersion: "1.0.0",
    draftPrBody: "Draft body",
    expiresAt: "2026-07-20T13:00:00.000Z",
    nonce: "nonce-1",
    now: "2026-07-19T12:00:00.000Z",
  });
  const approved = approveApprovalRequest({
    request,
    actor: "demo-user",
    now: "2026-07-19T12:01:00.000Z",
  });
  const authorized = authorizeApprovalForAction({
    request: approved,
    binding: request.binding,
    now: "2026-07-19T12:02:00.000Z",
    consume: true,
  });

  assert.equal(request.bindingDigest, digestApprovalBinding(request.binding));
  assert.equal(approved.decision?.policyResult.status, "authorized");
  assert.equal(authorized.status, "authorized");
  assert.equal(authorized.request.status, "CONSUMED");

  const replay = authorizeApprovalForAction({
    request: authorized.request,
    binding: request.binding,
    now: "2026-07-19T12:03:00.000Z",
    consume: true,
  });
  assert.equal(replay.status, "replan");
  assert.match(replay.reason, /CONSUMED/);
});

test("invalidates approval if any bound action field changes", () => {
  const request = buildApprovalRequest({
    proposal: makeProposal(),
    actor: "demo-user",
    tool: "autopilot.publisher",
    toolVersion: "1.0.0",
    draftPrBody: "Draft body",
    expiresAt: "2026-07-20T13:00:00.000Z",
    nonce: "nonce-2",
  });
  const approved = approveApprovalRequest({ request, actor: "demo-user" });
  const result = authorizeApprovalForAction({
    request: approved,
    binding: {
      ...request.binding,
      diffChecksum: "b".repeat(64),
    },
    now: "2026-07-19T12:05:00.000Z",
  });

  assert.equal(result.status, "replan");
  assert.equal(result.request.status, "INVALIDATED");
  assert.equal(result.request.decision?.policyResult.status, "denied");
});

test("rejects and expires approval requests with clear terminal or replanning outcomes", () => {
  const rejected = rejectApprovalRequest({
    request: buildApprovalRequest({
      proposal: makeProposal(),
      actor: "demo-user",
      tool: "autopilot.publisher",
      toolVersion: "1.0.0",
      draftPrBody: "Draft body",
      expiresAt: "2026-07-20T13:00:00.000Z",
      nonce: "nonce-3",
    }),
    actor: "demo-user",
    reason: "Human does not want this branch.",
    now: "2026-07-19T12:10:00.000Z",
  });
  const rejectedOutcome = authorizeApprovalForAction({
    request: rejected,
    binding: rejected.binding,
    now: "2026-07-19T12:11:00.000Z",
  });
  assert.equal(rejectedOutcome.status, "terminal");

  const expired = approveApprovalRequest({
    request: buildApprovalRequest({
      proposal: makeProposal(),
      actor: "demo-user",
      tool: "autopilot.publisher",
      toolVersion: "1.0.0",
      draftPrBody: "Draft body",
      expiresAt: "2026-07-19T12:00:00.000Z",
      nonce: "nonce-4",
    }),
    actor: "demo-user",
    now: "2026-07-19T11:59:00.000Z",
  });
  const expiredOutcome = authorizeApprovalForAction({
    request: expired,
    binding: expired.binding,
    now: "2026-07-19T12:01:00.000Z",
  });
  assert.equal(expiredOutcome.status, "replan");
  assert.equal(expiredOutcome.request.status, "EXPIRED");
});

test("persists approval decision and policy result on the run checkpoint", () => {
  const request = approveApprovalRequest({
    request: buildApprovalRequest({
      proposal: makeProposal(),
      actor: "demo-user",
      tool: "autopilot.publisher",
      toolVersion: "1.0.0",
      draftPrBody: "Draft body",
      expiresAt: "2026-07-20T13:00:00.000Z",
      nonce: "nonce-5",
    }),
    actor: "demo-user",
    reason: "Looks right.",
    now: "2026-07-19T12:15:00.000Z",
  });
  const checkpoint = applyApprovalRequestCheckpoint(makeCheckpoint(), request);

  assert.equal(checkpoint.run.approvalRequests?.[0]?.decision?.reason, "Looks right.");
  assert.equal(checkpoint.run.approvalRequests?.[0]?.decision?.policyResult.status, "authorized");
});

function makeProposal(): RemediationProposal {
  return {
    id: "remediation_issue25",
    runId: "run_issue25",
    findingId: "finding_issue25",
    baseCommit: "a".repeat(40),
    workspaceCommit: "a".repeat(40),
    status: "VERIFIED",
    summary: "Fix checkout total.",
    diff: "diff",
    diffChecksum: "a".repeat(64),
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
      remoteBranchChecked: "remediation/issue-25",
    },
    expectedExternalAction: {
      type: "draft_pull_request",
      repository: "devonxjz/autopilot-agent",
      baseBranch: "dev",
      branchName: "remediation/issue-25",
      title: "Fix checkout total",
    },
    createdAt: "2026-07-19T12:00:00.000Z",
  };
}

function makeCheckpoint(): RunCheckpoint {
  return withChecksum({
    schemaVersion: 1,
    version: 1,
    run: {
      id: "run_issue25",
      state: "VERIFYING",
      objective: {
        id: "issue-25",
        summary: "Implement exact-action approvals",
        repository: "devonxjz/autopilot-agent",
      },
      tasks: [],
      invocations: [],
      evidence: [],
      findings: [],
      remediationProposal: makeProposal(),
      createdAt: "2026-07-19T12:00:00.000Z",
      updatedAt: "2026-07-19T12:00:00.000Z",
    },
    events: [],
    checksum: "",
  });
}

