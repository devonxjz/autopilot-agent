export const RUN_STATES = [
  "RECEIVED",
  "PLANNING",
  "EXECUTING",
  "VERIFYING",
  "FINALIZING",
  "SUCCEEDED",
  "FAILED",
  "INCONCLUSIVE",
] as const;

export type RunState = (typeof RUN_STATES)[number];

export type RunId = `run_${string}`;
export type TaskId = `task_${string}`;
export type InvocationId = `inv_${string}`;
export type EvidenceId = `ev_${string}`;
export type FindingId = `finding_${string}`;

export interface Objective {
  id: string;
  summary: string;
  repository: string;
  issueNumber?: number;
}

export interface Change {
  id: string;
  title: string;
  source: "github_pull_request" | "github_issue" | "local_patch";
  reference: string;
  baseSha?: string;
  headSha?: string;
}

export interface Plan {
  id: string;
  summary: string;
  criteria: PlanCriterion[];
  limits: PlanningLimits;
  tasks: Task[];
}

export interface PlanCriterion {
  id: string;
  description: string;
}

export type CriterionEvaluationStatus = "PASS" | "FAIL" | "INCONCLUSIVE";

export interface CriterionEvaluation {
  criterionId: string;
  status: CriterionEvaluationStatus;
  rationale: string;
  evidenceIds: EvidenceId[];
  taskIds: TaskId[];
}

export interface PlanningLimits {
  maxTasks: number;
  maxModelCalls: number;
  maxWallTimeMs: number;
  maxEstimatedCostUsd: number;
  maxTokens: number;
}

export type DeclaredTool = "git.diff" | "playwright.test";
export type RetryClass = "none" | "idempotent" | "flaky-ui";
export type RiskTier = "low" | "medium" | "high";
export type ToolFailureClass =
  | "timeout"
  | "environment_failure"
  | "assertion_failure"
  | "transient_error";

export interface ExpectedEvidence {
  kind: Evidence["kind"];
  description: string;
}

export interface Task {
  id: TaskId;
  title: string;
  status: "PENDING" | "RUNNING" | "PASSED" | "FAILED" | "SKIPPED";
  dependsOn: TaskId[];
  criteriaIds: string[];
  allowedTools: DeclaredTool[];
  expectedEvidence: ExpectedEvidence[];
  timeoutMs: number;
  retryClass: RetryClass;
  riskTier: RiskTier;
  evidenceIds?: EvidenceId[];
  evidenceProvenance?: EvidenceProvenance[];
  failureClass?: ToolFailureClass;
}

export interface ToolInvocation {
  id: InvocationId;
  taskId?: TaskId;
  tool: string;
  inputDigest: string;
  status: "PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED";
  startedAt: string;
  completedAt?: string;
}

export interface Evidence {
  id: EvidenceId;
  taskId?: TaskId;
  kind: "test_log" | "screenshot" | "artifact" | "human_note" | "policy_result";
  uri: string;
  checksum: string;
  createdAt: string;
}

export interface EvidenceProvenance {
  evidenceId: EvidenceId;
  uri: string;
  checksum: string;
  capturedAt: string;
  source: DeclaredTool;
  localPath?: string;
  ossKey?: string;
  byteLength: number;
  contentType: string;
  originalChecksum?: string;
  metadata: Record<string, string | number | boolean | null>;
}

export interface EvidenceLink {
  evidenceId: EvidenceId;
  uri: string;
}

export interface Finding {
  id: FindingId;
  severity: "info" | "warning" | "blocking";
  title: string;
  scope: string;
  rationale: string;
  evidenceIds: EvidenceId[];
  evidenceLinks: EvidenceLink[];
}

export interface TechnicalReport {
  summary: string;
  criteria: string[];
  findings: string[];
  unresolvedRisks: string[];
}

export interface VerifierMetadata {
  policyVersion: string;
  mode: "deterministic" | "qwen_assisted";
  evaluatedAt: string;
  evidenceCompleteness: number;
  evidenceFreshness: number;
  qwen?: {
    provider?: string;
    model?: string;
    latencyMs?: number;
    usage?: Record<string, number>;
    decisionSummary?: string;
  };
}

export interface ReleaseRecommendation {
  decision: "READY" | "NOT_READY" | "INCONCLUSIVE";
  rationale: string;
  findingIds: FindingId[];
  criterionEvaluations: CriterionEvaluation[];
  unresolvedRisks: string[];
  confidence: {
    evidenceCompleteness: number;
    evidenceFreshness: number;
    rationale: string;
  };
  report: TechnicalReport;
  metadata: VerifierMetadata;
  createdAt: string;
}

export interface RemediationPatchFile {
  path: string;
  additions: number;
  deletions: number;
}

export interface ExpectedExternalAction {
  type: "draft_pull_request";
  repository: string;
  baseBranch: string;
  branchName: string;
  title: string;
}

export interface RemediationProposal {
  id: string;
  runId: RunId;
  findingId: FindingId;
  baseCommit: string;
  workspaceCommit: string;
  status: "VERIFIED" | "REJECTED" | "FAILED_VERIFICATION";
  summary: string;
  diff: string;
  diffChecksum: string;
  files: RemediationPatchFile[];
  beforeEvidenceIds: EvidenceId[];
  afterEvidenceIds: EvidenceId[];
  verificationResult: {
    beforeStatus: "passed" | ToolFailureClass;
    afterStatus: "passed" | ToolFailureClass;
  };
  provenance: {
    requestedFrom: "qwen";
    policyVersion: string;
    workspaceId: string;
    validatedAt: string;
    appliedAt?: string;
    noRemoteBranchBeforeApproval: boolean;
    remoteBranchChecked: string;
  };
  expectedExternalAction: ExpectedExternalAction;
  createdAt: string;
}

export interface ApprovalRequestBinding {
  runId: RunId;
  actor: string;
  tool: string;
  toolVersion: string;
  repository: string;
  baseCommit: string;
  proposedBranch: string;
  diffChecksum: string;
  draftPullRequest: {
    title: string;
    baseBranch: string;
    bodyChecksum: string;
  };
  expiresAt: string;
  nonce: string;
}

export interface ApprovalDecision {
  requestId: string;
  actor: string;
  decision: "APPROVED" | "REJECTED" | "EXPIRED" | "INVALIDATED";
  reason: string;
  decidedAt: string;
  policyResult: {
    status: "authorized" | "denied";
    rationale: string;
  };
}

export interface ApprovalRequest {
  id: string;
  binding: ApprovalRequestBinding;
  bindingDigest: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED" | "INVALIDATED" | "CONSUMED";
  createdAt: string;
  decision?: ApprovalDecision;
  consumedAt?: string;
}

export interface PublicationResult {
  idempotencyKey: string;
  approvalRequestId: string;
  status: "PUBLISHED" | "RECONCILED" | "REJECTED";
  repository: string;
  branchName: string;
  baseCommit: string;
  commitSha?: string;
  pullRequestUrl?: string;
  draft: boolean;
  metadata: {
    runId: RunId;
    findingId: FindingId;
    evidenceIds: EvidenceId[];
    diffChecksum: string;
    reconciledFromRemote: boolean;
    createdAt: string;
  };
}

export interface AssuranceRun {
  id: RunId;
  state: RunState;
  objective: Objective;
  change?: Change;
  plan?: Plan;
  tasks: Task[];
  invocations: ToolInvocation[];
  evidence: Evidence[];
  findings: Finding[];
  releaseRecommendation?: ReleaseRecommendation;
  remediationProposal?: RemediationProposal;
  approvalRequests?: ApprovalRequest[];
  publicationResults?: PublicationResult[];
  createdAt: string;
  updatedAt: string;
}

export interface RunEvent {
  id: string;
  runId: RunId;
  type: "RUN_CREATED" | "RUN_TRANSITIONED" | "RUN_CHECKPOINTED";
  sequence: number;
  checkpointVersion?: number;
  occurredAt: string;
  from?: RunState;
  to: RunState;
  reason?: string;
}

export interface RunCheckpoint {
  schemaVersion: 1;
  version: number;
  run: AssuranceRun;
  events: RunEvent[];
  checksum: string;
}

export interface RunReadModel {
  runId: RunId;
  state: RunState;
  objective: Objective;
  version: number;
  updatedAt: string;
  taskSummary: Record<Task["status"], number>;
  latestEvidence: Evidence[];
  blockingFindings: Finding[];
  releaseRecommendation?: ReleaseRecommendation;
}
