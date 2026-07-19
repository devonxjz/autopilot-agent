export type DashboardRunState =
  | "SUCCEEDED"
  | "FAILED"
  | "INCONCLUSIVE"
  | "STALE"
  | "CLEANUP_REQUIRED";

export interface DashboardTask {
  id: string;
  title: string;
  status: "PASSED" | "FAILED" | "PENDING";
  criterion: string;
  evidenceIds: string[];
}

export interface DashboardEvidence {
  id: string;
  kind: "test_log" | "screenshot" | "artifact" | "policy_result";
  label: string;
  uri: string;
  checksum: string;
  createdAt: string;
  thumbnail?: string;
}

export interface DashboardApproval {
  id: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED" | "INVALIDATED";
  actor: string;
  expiresAt: string;
  risk: "medium";
  expectedEffect: string;
  rejectReason?: string;
}

export interface DashboardRun {
  version: number;
  runId: string;
  state: DashboardRunState;
  startedAt: string;
  updatedAt: string;
  durationMs: number;
  objective: string;
  change: {
    repository: string;
    pullRequestUrl: string;
    baseBranch: string;
    baseSha: string;
    headSha: string;
    title: string;
  };
  criteria: Array<{ id: string; status: "PASS" | "FAIL" | "INCONCLUSIVE"; description: string }>;
  tasks: DashboardTask[];
  evidence: DashboardEvidence[];
  finding: {
    severity: "blocking";
    title: string;
    scope: string;
    rationale: string;
  };
  recommendation: {
    decision: "NOT_READY";
    unresolvedRisks: string[];
    confidence: string;
  };
  modelMetadata: {
    provider: string;
    model: string;
    latencyMs: number;
    decisionSummary: string;
  };
  toolMetadata: Array<{ tool: string; status: string; durationMs: number; evidence: number }>;
  remediationProposal: {
    id: string;
    status: "VERIFIED";
    repository: string;
    branch: string;
    baseCommit: string;
    diffSummary: string;
    diffChecksum: string;
    verificationEvidenceIds: string[];
    expectedDraftPrTitle: string;
    expectedDraftPrUrl: string;
  };
  approval: DashboardApproval;
  publication: {
    status: "IDLE" | "PUBLISHING" | "PUBLISHED" | "REJECTED" | "INVALIDATED";
    draftPrUrl?: string;
    canonical: boolean;
  };
  gateComment: {
    body: string;
    runUrl: string;
    evidenceUrls: string[];
    slsUrl: string;
    draftPrUrl: string;
  };
  states: Array<{ state: DashboardRunState; label: string; description: string }>;
}

type DemoAction =
  | { type: "reset" }
  | { type: "start"; prUrl: string; objective: string }
  | { type: "reject" }
  | { type: "approve" }
  | { type: "invalidate" }
  | { type: "expire" }
  | { type: "state"; state: DashboardRunState };

const initialInteraction = {
  started: false,
  prUrl: "https://github.com/devonxjz/autopilot-agent/pull/36",
  objective: "Decide whether the checkout coupon change is ready for release.",
  approvalStatus: "PENDING" as DashboardApproval["status"],
  publicationStatus: "IDLE" as DashboardRun["publication"]["status"],
  publicationUrl: undefined as string | undefined,
  state: "SUCCEEDED" as DashboardRunState,
  versionOffset: 0,
};

let interaction = { ...initialInteraction };

export function getDemoDashboardRun(): DashboardRun {
  const evidence: DashboardEvidence[] = [
    {
      id: "ev_before_log",
      kind: "test_log",
      label: "Before Playwright log",
      uri: "oss://autopilot-agent/runs/run_demo/evidence/before-summary.json",
      checksum: "91e11015bc8817ddf37ddb62a313029b47bce69ded8e2c02870366e96beb1529",
      createdAt: "2026-07-19T12:24:00.000Z",
    },
    {
      id: "ev_before_screenshot",
      kind: "screenshot",
      label: "Failing checkout screenshot",
      uri: "oss://autopilot-agent/runs/run_demo/evidence/checkout-failure.png",
      checksum: "5b11ef1f9d7335b9c38f8d40b88f5c5f553596f13122166f6d5dece4f24c0c3a",
      createdAt: "2026-07-19T12:24:03.000Z",
      thumbnail: "PNG",
    },
    {
      id: "ev_after_log",
      kind: "test_log",
      label: "After Playwright log",
      uri: "oss://autopilot-agent/runs/run_demo/evidence/after-summary.json",
      checksum: "47d38b5c0c63f16819d97098a3f26d6628cd3a9e1fead2626886e26a8a5ab4d2",
      createdAt: "2026-07-19T12:30:00.000Z",
    },
    {
      id: "ev_trace",
      kind: "artifact",
      label: "Checkout trace",
      uri: "oss://autopilot-agent/runs/run_demo/evidence/trace.zip",
      checksum: "a26b67fc5c7c086f47aa60d0bd753d24d4ee1f5323adf471f15891ad385c6e7b",
      createdAt: "2026-07-19T12:30:02.000Z",
    },
    {
      id: "ev_sls_audit",
      kind: "artifact",
      label: "SLS audit timeline",
      uri: "sls://ap-southeast-1/autopilot-agent/run_demo_checkout_assurance",
      checksum: "2f2e410e25d06c869f50e9b34a2a1281fe6a228daf13f6207b1f88bdc6f1d512",
      createdAt: "2026-07-19T12:31:00.000Z",
    },
  ];
  const gateComment = buildGateComment(evidence);

  return {
    version: 7 + interaction.versionOffset,
    runId: "run_demo_checkout_assurance",
    state: interaction.state,
    startedAt: "2026-07-19T12:21:00.000Z",
    updatedAt: "2026-07-19T12:31:00.000Z",
    durationMs: 600_000,
    objective: interaction.objective,
    change: {
      repository: "devonxjz/autopilot-agent",
      pullRequestUrl: interaction.prUrl,
      baseBranch: "dev",
      baseSha: "a4dc3b6408dc34853961d397cde69c246f621a11",
      headSha: "cf57741fd73515059c8b7aa2cf85c4753210f2a0",
      title: "Known checkout regression path",
    },
    criteria: [
      { id: "criterion-1", status: "PASS", description: "Criteria normalized from objective." },
      { id: "criterion-2", status: "PASS", description: "Pinned PR diff inspected as untrusted input." },
      { id: "criterion-3", status: "FAIL", description: "Checkout regression reproduced." },
    ],
    tasks: [
      {
        id: "task_plan",
        title: "Normalize objective criteria",
        status: "PASSED",
        criterion: "criterion-1",
        evidenceIds: [],
      },
      {
        id: "task_diff",
        title: "Inspect pinned PR diff",
        status: "PASSED",
        criterion: "criterion-2",
        evidenceIds: ["ev_trace"],
      },
      {
        id: "task_checkout",
        title: "Run checkout regression",
        status: "FAILED",
        criterion: "criterion-3",
        evidenceIds: ["ev_before_log", "ev_before_screenshot"],
      },
      {
        id: "task_remediation",
        title: "Verify remediation proposal privately",
        status: "PASSED",
        criterion: "criterion-3",
        evidenceIds: ["ev_after_log", "ev_trace"],
      },
    ],
    evidence,
    finding: {
      severity: "blocking",
      title: "Checkout confirmation loses the SAVE10 coupon discount.",
      scope: "criterion:checkout-total task:checkout-regression",
      rationale:
        "The failing commit shows subtotal in the order confirmation instead of the coupon-adjusted total.",
    },
    recommendation: {
      decision: "NOT_READY",
      unresolvedRisks: ["Known checkout regression remains in the proposed release commit."],
      confidence: "Evidence completeness and freshness are current for the failing commit.",
    },
    modelMetadata: {
      provider: "qwen",
      model: "qwen-plus",
      latencyMs: 842,
      decisionSummary: "Structured remediation patch requested with allowlisted paths only.",
    },
    toolMetadata: [
      { tool: "git.diff", status: "SUCCEEDED", durationMs: 410, evidence: 1 },
      { tool: "playwright.test", status: "FAILED", durationMs: 46_000, evidence: 2 },
      { tool: "playwright.test", status: "SUCCEEDED", durationMs: 44_000, evidence: 2 },
    ],
    remediationProposal: {
      id: "remediation_checkout_total",
      status: "VERIFIED",
      repository: "devonxjz/autopilot-agent",
      branch: "remediation/issue-24-private-demo",
      baseCommit: "cf57741fd73515059c8b7aa2cf85c4753210f2a0",
      diffSummary: "Use the coupon-adjusted total when confirming checkout.",
      diffChecksum: "91e11015bc8817ddf37ddb62a313029b47bce69ded8e2c02870366e96beb1529",
      verificationEvidenceIds: ["ev_before_log", "ev_after_log"],
      expectedDraftPrTitle: "Fix Reference Shop checkout coupon total",
      expectedDraftPrUrl: "https://github.com/devonxjz/autopilot-agent/pull/demo-draft",
    },
    approval: {
      id: "approval_checkout_total",
      status: interaction.approvalStatus,
      actor: "demo-user",
      expiresAt: "2026-07-19T13:30:00.000Z",
      risk: "medium",
      expectedEffect:
        "Create one branch and open one Draft PR containing only the verified checkout-total patch.",
    },
    publication: {
      status: interaction.publicationStatus,
      draftPrUrl: interaction.publicationUrl,
      canonical: true,
    },
    gateComment,
    states: [
      {
        state: "FAILED",
        label: "Failed",
        description: "A required task failed or a proposed release is not shippable.",
      },
      {
        state: "INCONCLUSIVE",
        label: "Inconclusive",
        description: "Required evidence is missing, stale, or tied to another commit.",
      },
      {
        state: "STALE",
        label: "Stale input",
        description: "The proposal or approval snapshot changed after verification.",
      },
      {
        state: "CLEANUP_REQUIRED",
        label: "Cleanup required",
        description: "Temporary workspace cleanup did not finish and must be inspected.",
      },
    ],
  };
}

export function applyDemoDashboardAction(action: unknown): DashboardRun {
  if (!isDemoAction(action)) {
    throw new Error("Invalid dashboard action.");
  }

  if (action.type === "reset") {
    interaction = { ...initialInteraction };
    return getDemoDashboardRun();
  }

  if (action.type === "start") {
    if (!isValidPullRequestUrl(action.prUrl) || action.objective.trim().length < 20) {
      throw new Error("Start Run requires a valid GitHub PR URL and specific Objective.");
    }
    interaction = {
      ...interaction,
      started: true,
      prUrl: action.prUrl.trim(),
      objective: action.objective.trim(),
      versionOffset: interaction.versionOffset + 1,
    };
    return getDemoDashboardRun();
  }

  if (action.type === "reject") {
    if (interaction.approvalStatus !== "PENDING") {
      return getDemoDashboardRun();
    }
    interaction = {
      ...interaction,
      approvalStatus: "REJECTED",
      publicationStatus: "REJECTED",
      publicationUrl: undefined,
      versionOffset: interaction.versionOffset + 1,
    };
    return getDemoDashboardRun();
  }

  if (action.type === "approve") {
    if (interaction.approvalStatus !== "PENDING" || interaction.state === "STALE") {
      return getDemoDashboardRun();
    }
    interaction = {
      ...interaction,
      approvalStatus: "APPROVED",
      publicationStatus: "PUBLISHED",
      publicationUrl: "https://github.com/devonxjz/autopilot-agent/pull/demo-draft",
      versionOffset: interaction.versionOffset + 1,
    };
    return getDemoDashboardRun();
  }

  if (action.type === "invalidate") {
    interaction = {
      ...interaction,
      approvalStatus: "INVALIDATED",
      publicationStatus: "INVALIDATED",
      state: "STALE",
      versionOffset: interaction.versionOffset + 1,
    };
    return getDemoDashboardRun();
  }

  if (action.type === "expire") {
    interaction = {
      ...interaction,
      approvalStatus: "EXPIRED",
      publicationStatus: "REJECTED",
      versionOffset: interaction.versionOffset + 1,
    };
    return getDemoDashboardRun();
  }

  interaction = {
    ...interaction,
    state: action.state,
    versionOffset: interaction.versionOffset + 1,
  };
  return getDemoDashboardRun();
}

function buildGateComment(evidence: DashboardEvidence[]): DashboardRun["gateComment"] {
  const runUrl = "http://localhost:3000/assurance#run_demo_checkout_assurance";
  const evidenceUrls = evidence
    .filter((entry) => entry.uri.startsWith("oss://"))
    .map((entry) => entry.uri);
  const slsUrl = evidence.find((entry) => entry.uri.startsWith("sls://"))?.uri ?? "";
  const draftPrUrl = "https://github.com/devonxjz/autopilot-agent/pull/demo-draft";
  const body = [
    "Phase 3 Level-B gate passed for `run_demo_checkout_assurance`.",
    "",
    `Run: ${runUrl}`,
    `Evidence: ${evidenceUrls.join(", ")}`,
    `SLS: ${slsUrl}`,
    `Draft PR: ${draftPrUrl}`,
  ].join("\n");

  return {
    body,
    runUrl,
    evidenceUrls,
    slsUrl,
    draftPrUrl,
  };
}

export function isValidPullRequestUrl(value: string) {
  return /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/\d+$/.test(value.trim());
}

function isDemoAction(action: unknown): action is DemoAction {
  if (!action || typeof action !== "object" || !("type" in action)) {
    return false;
  }

  const candidate = action as Partial<DemoAction>;
  if (
    candidate.type === "reset" ||
    candidate.type === "reject" ||
    candidate.type === "approve" ||
    candidate.type === "invalidate" ||
    candidate.type === "expire"
  ) {
    return true;
  }

  if (candidate.type === "start") {
    return (
      "prUrl" in candidate &&
      "objective" in candidate &&
      typeof candidate.prUrl === "string" &&
      typeof candidate.objective === "string"
    );
  }

  if (candidate.type === "state") {
    return (
      "state" in candidate &&
      typeof candidate.state === "string" &&
      ["FAILED", "INCONCLUSIVE", "STALE", "CLEANUP_REQUIRED", "SUCCEEDED"].includes(candidate.state)
    );
  }

  return false;
}
