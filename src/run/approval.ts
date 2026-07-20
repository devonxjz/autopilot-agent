import type {
  ApprovalDecision,
  ApprovalRequest,
  ApprovalRequestBinding,
  RemediationProposal,
  RunCheckpoint,
} from "./contracts.js";
import { stableDigest } from "./ids.js";
import { withCheckpointEvent, withChecksum } from "./state-machine.js";

export interface ApprovalSnapshotInput {
  proposal: RemediationProposal;
  actor: string;
  tool: string;
  toolVersion: string;
  draftPrBody: string;
  expiresAt: string;
  nonce: string;
  now?: string;
}

export type ApprovalOutcome =
  | { status: "authorized"; request: ApprovalRequest }
  | { status: "terminal"; request: ApprovalRequest; reason: string }
  | { status: "replan"; request: ApprovalRequest; reason: string };

const DEMO_ACTOR = "demo-user";
const POLICY_VERSION = "exact-action-approval.v1";

export function buildApprovalRequest(input: ApprovalSnapshotInput): ApprovalRequest {
  const binding: ApprovalRequestBinding = {
    runId: input.proposal.runId,
    actor: input.actor,
    tool: input.tool,
    toolVersion: input.toolVersion,
    repository: input.proposal.expectedExternalAction.repository,
    baseCommit: input.proposal.baseCommit,
    proposedBranch: input.proposal.expectedExternalAction.branchName,
    diffChecksum: input.proposal.diffChecksum,
    draftPullRequest: {
      title: input.proposal.expectedExternalAction.title,
      baseBranch: input.proposal.expectedExternalAction.baseBranch,
      bodyChecksum: stableDigest(input.draftPrBody),
    },
    expiresAt: input.expiresAt,
    nonce: input.nonce,
  };
  const bindingDigest = digestApprovalBinding(binding);
  return {
    id: `approval_${bindingDigest.slice(0, 20)}`,
    binding,
    bindingDigest,
    status: "PENDING",
    createdAt: input.now ?? new Date().toISOString(),
  };
}

export function approveApprovalRequest(input: {
  request: ApprovalRequest;
  actor: string;
  reason?: string;
  now?: string;
}) {
  return decideApproval({
    request: input.request,
    actor: input.actor,
    decision: "APPROVED",
    reason: input.reason ?? "Approved exact draft PR publication action.",
    now: input.now,
  });
}

export function rejectApprovalRequest(input: {
  request: ApprovalRequest;
  actor: string;
  reason: string;
  now?: string;
}) {
  return decideApproval({
    request: input.request,
    actor: input.actor,
    decision: "REJECTED",
    reason: input.reason,
    now: input.now,
  });
}

export function authorizeApprovalForAction(input: {
  request: ApprovalRequest;
  binding: ApprovalRequestBinding;
  now?: string;
  consume?: boolean;
}): ApprovalOutcome {
  const now = input.now ?? new Date().toISOString();
  if (input.request.status !== "APPROVED") {
    return {
      status: input.request.status === "REJECTED" ? "terminal" : "replan",
      request: input.request,
      reason: `Approval request is ${input.request.status}.`,
    };
  }
  if (Date.parse(now) > Date.parse(input.request.binding.expiresAt)) {
    const expired = markApproval(input.request, {
      requestId: input.request.id,
      actor: input.request.binding.actor,
      decision: "EXPIRED",
      reason: "Approval expired before publication.",
      decidedAt: now,
      policyResult: {
        status: "denied",
        rationale: "Exact-action approvals expire and cannot authorize later writes.",
      },
    });
    return { status: "replan", request: expired, reason: "Approval expired before publication." };
  }
  if (digestApprovalBinding(input.binding) !== input.request.bindingDigest) {
    const invalidated = markApproval(input.request, {
      requestId: input.request.id,
      actor: input.request.binding.actor,
      decision: "INVALIDATED",
      reason: "Approval binding no longer matches proposed action.",
      decidedAt: now,
      policyResult: {
        status: "denied",
        rationale: "The approval is bound to one exact run, target, diff, PR metadata, expiry, and nonce.",
      },
    });
    return { status: "replan", request: invalidated, reason: "Approval binding changed." };
  }
  if (input.consume) {
    return {
      status: "authorized",
      request: {
        ...input.request,
        status: "CONSUMED",
        consumedAt: now,
      },
    };
  }
  return { status: "authorized", request: input.request };
}

export function applyApprovalRequestCheckpoint(
  checkpoint: RunCheckpoint,
  request: ApprovalRequest,
): RunCheckpoint {
  const requests = upsertApproval(checkpoint.run.approvalRequests ?? [], request);
  return withCheckpointEvent(
    withChecksum({
      ...checkpoint,
      version: checkpoint.version + 1,
      run: {
        ...checkpoint.run,
        approvalRequests: requests,
        updatedAt: request.decision?.decidedAt ?? request.consumedAt ?? request.createdAt,
      },
      checksum: "",
    }),
  );
}

export function digestApprovalBinding(binding: ApprovalRequestBinding) {
  return stableDigest({
    ...binding,
    policyVersion: POLICY_VERSION,
  });
}

function decideApproval(input: {
  request: ApprovalRequest;
  actor: string;
  decision: "APPROVED" | "REJECTED";
  reason: string;
  now?: string;
}) {
  const now = input.now ?? new Date().toISOString();
  if (input.actor !== DEMO_ACTOR || input.actor !== input.request.binding.actor) {
    throw new Error("Approval commands require authenticated demo-user identity bound to the request.");
  }
  if (input.request.status !== "PENDING") {
    throw new Error(`Approval request ${input.request.id} is ${input.request.status}, not PENDING.`);
  }
  if (Date.parse(now) > Date.parse(input.request.binding.expiresAt)) {
    return markApproval(input.request, {
      requestId: input.request.id,
      actor: input.actor,
      decision: "EXPIRED",
      reason: "Approval request expired before decision.",
      decidedAt: now,
      policyResult: {
        status: "denied",
        rationale: "Expired approval requests cannot authorize writes.",
      },
    });
  }

  return markApproval(input.request, {
    requestId: input.request.id,
    actor: input.actor,
    decision: input.decision,
    reason: input.reason,
    decidedAt: now,
    policyResult:
      input.decision === "APPROVED"
        ? {
            status: "authorized",
            rationale: "Human approved this exact one-time action snapshot.",
          }
        : {
            status: "denied",
            rationale: "Human rejected this proposed publication action.",
          },
  });
}

function markApproval(request: ApprovalRequest, decision: ApprovalDecision): ApprovalRequest {
  return {
    ...request,
    status: decision.decision,
    decision,
  };
}

function upsertApproval(existing: ApprovalRequest[], request: ApprovalRequest) {
  const byId = new Map(existing.map((entry) => [entry.id, entry]));
  byId.set(request.id, request);
  return [...byId.values()];
}
