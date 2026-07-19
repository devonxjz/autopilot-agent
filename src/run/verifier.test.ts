import assert from "node:assert/strict";
import test from "node:test";

import type { AssuranceRun, Evidence, EvidenceProvenance, Task } from "./contracts.js";
import { withChecksum } from "./state-machine.js";
import {
  applyReleaseRecommendation,
  applyReleaseRecommendationCheckpoint,
  verifyReleaseRecommendation,
} from "./verifier.js";

const runId = "run_issue22";
const headSha = "73e82795c6e5ff7521b66c9e86653bbf546f5873";
const now = "2026-07-19T12:00:00.000Z";
const capturedAt = "2026-07-19T11:55:00.000Z";

test("returns READY only when all criteria have complete current evidence", () => {
  const recommendation = verifyReleaseRecommendation(makeRun(), { now });

  assert.equal(recommendation.decision, "READY");
  assert.deepEqual(
    recommendation.criterionEvaluations.map((evaluation) => evaluation.status),
    ["PASS", "PASS", "PASS"],
  );
  assert.equal(recommendation.unresolvedRisks.length, 0);
  assert.equal(recommendation.confidence.evidenceCompleteness, 1);
  assert.equal(recommendation.metadata.evidenceCompleteness, 1);
  assert.match(recommendation.report.summary, /READY/);
});

test("returns NOT_READY for known assertion regression and links finding evidence", () => {
  const regression = makeRun({
    taskOverrides: {
      "task_checkout": { status: "FAILED", failureClass: "assertion_failure" },
    },
  });
  const verified = applyReleaseRecommendation(regression, { now });

  assert.equal(verified.releaseRecommendation?.decision, "NOT_READY");
  const finding = verified.findings.find((item) => item.title.includes("known regression"));
  assert.equal(finding?.severity, "blocking");
  assert.equal(finding?.scope, "criterion:criterion-3 task:task_checkout");
  assert.match(finding?.rationale ?? "", /assertion failure/);
  assert.deepEqual(finding?.evidenceLinks.map((link) => link.uri), [
    "oss://runs/run_issue22/task_checkout/test-log.json",
  ]);
  assert.match(verified.releaseRecommendation?.report.findings.join("\n") ?? "", /oss:\/\/runs/);
});

test("returns INCONCLUSIVE instead of READY when required evidence is deleted", () => {
  const missingEvidence = makeRun({
    omitEvidenceIds: new Set(["ev_checkout_log"]),
  });
  const recommendation = verifyReleaseRecommendation(missingEvidence, { now });

  assert.equal(recommendation.decision, "INCONCLUSIVE");
  assert.equal(
    recommendation.criterionEvaluations.find((evaluation) => evaluation.criterionId === "criterion-3")
      ?.status,
    "INCONCLUSIVE",
  );
  assert.match(recommendation.unresolvedRisks.join("\n"), /missing required test_log evidence/);
});

test("returns INCONCLUSIVE when evidence is stale or captured for another commit", () => {
  const stale = verifyReleaseRecommendation(
    makeRun({
      capturedAt: "2026-07-17T11:55:00.000Z",
    }),
    { now },
  );
  const wrongCommit = verifyReleaseRecommendation(
    makeRun({
      commitSha: "1111111111111111111111111111111111111111",
    }),
    { now },
  );

  assert.equal(stale.decision, "INCONCLUSIVE");
  assert.match(stale.unresolvedRisks.join("\n"), /older than the freshness policy/);
  assert.equal(wrongCommit.decision, "INCONCLUSIVE");
  assert.match(wrongCommit.unresolvedRisks.join("\n"), /not 73e82795/);
});

test("does not return NOT_READY for an assertion failure backed by stale evidence", () => {
  const recommendation = verifyReleaseRecommendation(
    makeRun({
      capturedAt: "2026-07-17T11:55:00.000Z",
      taskOverrides: {
        "task_checkout": { status: "FAILED", failureClass: "assertion_failure" },
      },
    }),
    { now },
  );

  assert.equal(recommendation.decision, "INCONCLUSIVE");
  assert.equal(recommendation.confidence.evidenceCompleteness < 1, true);
  assert.match(recommendation.unresolvedRisks.join("\n"), /known regression/);
});

test("applies recommendation to a versioned checkpoint for persistence", () => {
  const run = makeRun();
  const checkpoint = withChecksum({
    schemaVersion: 1,
    version: 7,
    run,
    events: [],
    checksum: "",
  });
  const verified = applyReleaseRecommendationCheckpoint(checkpoint, { now });

  assert.equal(verified.version, 8);
  assert.equal(verified.run.releaseRecommendation?.decision, "READY");
  assert.notEqual(verified.checksum, checkpoint.checksum);
  assert.equal(verified.events.at(-1)?.type, "RUN_CHECKPOINTED");
});

test("persists sanitized verifier and Qwen metadata without letting model score drive readiness", () => {
  const recommendation = verifyReleaseRecommendation(makeRun(), {
    now,
    qwen: {
      provider: "qwen",
      model: "qwen3-coder-plus",
      latencyMs: 321,
      usage: { inputTokens: 10, outputTokens: 4 },
      decisionSummary: "Evidence looks complete.\nAuthorization: bearer-secret https://example.test/raw",
    },
  });

  assert.equal(recommendation.decision, "READY");
  assert.equal(recommendation.metadata.mode, "qwen_assisted");
  assert.equal(recommendation.metadata.qwen?.model, "qwen3-coder-plus");
  assert.equal(recommendation.metadata.qwen?.usage?.inputTokens, 10);
  assert.equal(recommendation.metadata.qwen?.decisionSummary?.includes("bearer-secret"), false);
  assert.equal(recommendation.metadata.qwen?.decisionSummary?.includes("https://"), false);
  assert.equal(recommendation.confidence.rationale.includes("required evidence completeness"), true);
});

function makeRun(options: {
  capturedAt?: string;
  commitSha?: string;
  omitEvidenceIds?: Set<string>;
  taskOverrides?: Record<string, Partial<Task>>;
} = {}): AssuranceRun {
  const actualCapturedAt = options.capturedAt ?? capturedAt;
  const actualCommitSha = options.commitSha ?? headSha;
  const tasks: Task[] = [
    makeTask("task_normalize", "Normalize objective criteria", "criterion-1", "policy_result"),
    makeTask("task_diff", "Inspect pull request diff", "criterion-2", "artifact"),
    makeTask("task_checkout", "Run checkout regression", "criterion-3", "test_log"),
  ].map((task) => ({ ...task, ...(options.taskOverrides?.[task.id] ?? {}) }));
  const evidence = tasks
    .map((task) => makeEvidence(task, actualCapturedAt))
    .filter((item) => !options.omitEvidenceIds?.has(item.id));
  const provenance = evidence.map((item) => makeProvenance(item, actualCapturedAt, actualCommitSha));

  return {
    id: runId,
    state: "VERIFYING",
    objective: {
      id: "issue-22",
      summary: "Verify Evidence and issue a Release Recommendation",
      repository: "devonxjz/autopilot-agent",
      issueNumber: 22,
    },
    change: {
      id: "change_issue22",
      title: "Reference Shop checkout release",
      source: "github_pull_request",
      reference: "https://github.com/devonxjz/autopilot-agent/pull/47",
      baseSha: "base",
      headSha,
    },
    plan: {
      id: "plan_issue22",
      summary: "Verify release readiness.",
      criteria: [
        { id: "criterion-1", description: "Criteria are normalized." },
        { id: "criterion-2", description: "Diff is inspected." },
        { id: "criterion-3", description: "Checkout regression passes." },
      ],
      limits: {
        maxTasks: 3,
        maxModelCalls: 1,
        maxWallTimeMs: 90_000,
        maxEstimatedCostUsd: 0.05,
        maxTokens: 4_000,
      },
      tasks,
    },
    tasks: tasks.map((task) => ({
      ...task,
      evidenceIds: evidence.filter((item) => item.taskId === task.id).map((item) => item.id),
      evidenceProvenance: provenance.filter((item) =>
        evidence.some((evidenceItem) => evidenceItem.id === item.evidenceId && evidenceItem.taskId === task.id),
      ),
    })),
    invocations: [],
    evidence,
    findings: [],
    createdAt: "2026-07-19T11:00:00.000Z",
    updatedAt: now,
  };
}

function makeTask(id: Task["id"], title: string, criterionId: string, evidenceKind: Evidence["kind"]): Task {
  return {
    id,
    title,
    status: "PASSED",
    dependsOn: [],
    criteriaIds: [criterionId],
    allowedTools: evidenceKind === "test_log" ? ["playwright.test"] : ["git.diff"],
    expectedEvidence: [{ kind: evidenceKind, description: `${evidenceKind} evidence` }],
    timeoutMs: 30_000,
    retryClass: "none",
    riskTier: "low",
  };
}

function makeEvidence(task: Task, createdAt: string): Evidence {
  const slug = task.id.replace("task_", "");
  return {
    id: `ev_${slug}_log`,
    taskId: task.id,
    kind: task.expectedEvidence[0].kind,
    uri: `oss://runs/${runId}/${task.id}/test-log.json`,
    checksum: `${slug.padEnd(64, "0").slice(0, 64)}`,
    createdAt,
  };
}

function makeProvenance(
  evidence: Evidence,
  actualCapturedAt: string,
  commitSha: string,
): EvidenceProvenance {
  return {
    evidenceId: evidence.id,
    uri: evidence.uri,
    checksum: evidence.checksum,
    capturedAt: actualCapturedAt,
    source: evidence.kind === "test_log" ? "playwright.test" : "git.diff",
    byteLength: 120,
    contentType: "application/json",
    originalChecksum: "a".repeat(64),
    metadata: {
      relativePath: "autopilot-summary.json",
      commitSha,
    },
  };
}
