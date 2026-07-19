import type { ChangeSnapshot } from "../change/contracts.js";
import type {
  Evidence,
  EvidenceId,
  EvidenceLink,
  Finding,
  Objective,
  ReleaseRecommendation,
  RunCheckpoint,
  Task,
  ToolInvocation,
} from "./contracts.js";
import { buildRunEvidenceKey, checksumSha256 } from "./evidence-keys.js";
import type { EvidenceUploader, PlaywrightEvidenceResult } from "./playwright-evidence.js";
import { createEvidenceId, createInvocationId, stableDigest } from "./ids.js";
import { buildBoundedDemoPlan } from "./planning-policy.js";
import { createRun, transitionRun, withChecksum } from "./state-machine.js";

export interface ReadOnlyGateInput {
  objective: Objective;
  change: ChangeSnapshot;
  instanceKey: string;
  now?: () => string;
}

export interface ReadOnlyGateArtifacts {
  checkpoint: RunCheckpoint;
  changeTask: Task;
  regressionTask: Task;
  changeEvidence: Evidence;
  gitInvocation: ToolInvocation;
}

export type GateOutcome = "successful" | "controlled_failure";

export interface GateCommentRunLink {
  outcome: GateOutcome;
  runId: string;
  readModelUri: string;
}

export function startReadOnlyGate(input: ReadOnlyGateInput): ReadOnlyGateArtifacts {
  const now = input.now ?? (() => new Date().toISOString());
  const received = createRun(input.objective, now(), input.instanceKey);
  const planning = transitionRun(received, "PLANNING", {
    now: now(),
    reason: "Build read-only PR-to-recommendation gate plan.",
  });
  const plan = buildBoundedDemoPlan({
    objective: input.objective,
    runId: planning.run.id,
    untrustedPullRequest: {
      title: input.change.title,
      body: input.change.reference,
      diffSummary: input.change.diffContext.join("\n"),
    },
  });
  const planned = withChecksum({
    ...planning,
    version: planning.version + 1,
    run: {
      ...planning.run,
      change: {
        id: input.change.id,
        title: input.change.title,
        source: input.change.source,
        reference: input.change.reference,
        baseSha: input.change.baseSha,
        headSha: input.change.headSha,
      },
      plan,
      tasks: plan.tasks,
      updatedAt: now(),
    },
    checksum: "",
  });
  const executing = transitionRun(planned, "EXECUTING", {
    now: now(),
    reason: "Inspect pinned PR metadata and execute allowlisted evidence checks.",
  });
  const changeTask = executing.run.tasks[1];
  const regressionTask = executing.run.tasks[2];
  if (!changeTask || !regressionTask) {
    throw new Error("Read-only gate plan did not include required change and regression tasks.");
  }

  const gitInvocation: ToolInvocation = {
    id: createInvocationId(executing.run.id, "git.diff", {
      changeId: input.change.id,
      headSha: input.change.headSha,
    }),
    taskId: changeTask.id,
    tool: "git.diff",
    inputDigest: stableDigest({
      reference: input.change.reference,
      headSha: input.change.headSha,
      diffDigest: input.change.diffDigest,
    }),
    status: "SUCCEEDED",
    startedAt: now(),
    completedAt: now(),
  };
  const changeEvidence = buildChangeEvidence({
    runId: executing.run.id,
    taskId: changeTask.id,
    change: input.change,
    createdAt: now(),
  });
  const passedChangeTask: Task = {
    ...changeTask,
    status: "PASSED",
    evidenceIds: [changeEvidence.id],
    evidenceProvenance: [
      {
        evidenceId: changeEvidence.id,
        uri: changeEvidence.uri,
        checksum: changeEvidence.checksum,
        capturedAt: changeEvidence.createdAt,
        source: "git.diff",
        byteLength: input.change.diffBytes,
        contentType: "application/json",
        metadata: {
          repository: input.change.repository,
          pullRequestNumber: input.change.pullRequestNumber,
          headSha: input.change.headSha,
          diffDigest: input.change.diffDigest,
        },
      },
    ],
  };

  const checkpoint = withChecksum({
    ...executing,
    version: executing.version + 1,
    run: {
      ...executing.run,
      invocations: appendInvocation(executing.run.invocations, gitInvocation),
      evidence: appendEvidence(executing.run.evidence, changeEvidence),
      tasks: replaceTask(executing.run.tasks, passedChangeTask),
      updatedAt: now(),
    },
    checksum: "",
  });

  return {
    checkpoint,
    changeTask: passedChangeTask,
    regressionTask,
    changeEvidence,
    gitInvocation,
  };
}

export async function recordStableJsonEvidence(input: {
  runId: string;
  taskId: string;
  objectId: string;
  payload: unknown;
  uploader: EvidenceUploader;
  createdAt: string;
  kind?: Evidence["kind"];
}) {
  const body = `${JSON.stringify(input.payload, null, 2)}\n`;
  const key = buildRunEvidenceKey({ runId: input.runId, objectId: input.objectId });
  const uploaded = await input.uploader.putObject({
    key,
    body,
    contentType: "application/json",
  });
  const uri = `oss://${uploaded.key}`;
  return {
    id: createEvidenceId(input.runId as never, uri, uploaded.checksumSha256),
    taskId: input.taskId as never,
    kind: input.kind ?? "artifact",
    uri,
    checksum: uploaded.checksumSha256,
    createdAt: input.createdAt,
  } satisfies Evidence;
}

export function applyPlaywrightGateResult(
  checkpoint: RunCheckpoint,
  result: PlaywrightEvidenceResult,
  options: { now?: string } = {},
) {
  const now = options.now ?? new Date().toISOString();
  return withChecksum({
    ...checkpoint,
    version: checkpoint.version + 1,
    run: {
      ...checkpoint.run,
      tasks: replaceTask(checkpoint.run.tasks, result.task),
      invocations: appendInvocation(checkpoint.run.invocations, result.invocation),
      evidence: appendEvidence(checkpoint.run.evidence, ...result.evidence),
      updatedAt: now,
    },
    checksum: "",
  });
}

export function finalizeReadOnlyGate(
  checkpoint: RunCheckpoint,
  options: { now?: string; gateCommentEvidence?: Evidence } = {},
) {
  const now = options.now ?? new Date().toISOString();
  const verifying = checkpoint.run.state === "EXECUTING"
    ? transitionRun(checkpoint, "VERIFYING", {
        now,
        reason: "Verify read-only gate evidence completeness.",
      })
    : checkpoint;
  const findings = buildGateFindings(verifying);
  const recommendation = buildGateRecommendation(verifying, findings, now);
  const evidence = options.gateCommentEvidence
    ? appendEvidence(verifying.run.evidence, options.gateCommentEvidence)
    : verifying.run.evidence;
  const withReview = withChecksum({
    ...verifying,
    version: verifying.version + 1,
    run: {
      ...verifying.run,
      evidence,
      findings: mergeFindings(verifying.run.findings, findings),
      releaseRecommendation: recommendation,
      updatedAt: now,
    },
    checksum: "",
  });
  const nextState = findings.some((finding) => finding.severity === "blocking") ? "FAILED" : "SUCCEEDED";
  return transitionRun(
    transitionRun(withReview, "FINALIZING", {
      now,
      reason: "Finalize read-only gate recommendation.",
    }),
    nextState,
    {
      now,
      reason: recommendation.rationale,
    },
  );
}

export function buildGateComment(links: GateCommentRunLink[]) {
  const successful = links.find((link) => link.outcome === "successful");
  const controlledFailure = links.find((link) => link.outcome === "controlled_failure");
  if (!successful || !controlledFailure) {
    throw new Error("Gate comment requires one successful and one controlled-failure Run link.");
  }

  return [
    "P2 read-only gate evidence",
    "",
    `Successful Run: ${successful.runId}`,
    `Successful Run view: ${successful.readModelUri}`,
    `Controlled-failure Run: ${controlledFailure.runId}`,
    `Controlled-failure Run view: ${controlledFailure.readModelUri}`,
    "",
    "No GitHub write was performed by the read-only gate.",
  ].join("\n");
}

function buildChangeEvidence(input: {
  runId: string;
  taskId: string;
  change: ChangeSnapshot;
  createdAt: string;
}): Evidence {
  const uri = `readonly://runs/${input.runId}/changes/${input.change.id}`;
  const checksum = checksumSha256(
    `${JSON.stringify({
      id: input.change.id,
      reference: input.change.reference,
      headSha: input.change.headSha,
      diffDigest: input.change.diffDigest,
      changedFiles: input.change.changedFiles,
    })}\n`,
  );
  return {
    id: createEvidenceId(input.runId as never, uri, checksum),
    taskId: input.taskId as never,
    kind: "artifact",
    uri,
    checksum,
    createdAt: input.createdAt,
  };
}

function buildGateFindings(checkpoint: RunCheckpoint): Finding[] {
  const findings: Finding[] = [];
  const evidence = checkpoint.run.evidence;
  const evidenceKinds = new Set(evidence.map((entry) => entry.kind));
  const allEvidenceIds = evidence.map((entry) => entry.id);

  for (const kind of ["artifact", "test_log", "screenshot"] as const) {
    if (!evidenceKinds.has(kind)) {
      findings.push({
        ...makeFinding({
          checkpoint,
          title: `Missing required ${kind} evidence for read-only gate.`,
          severity: "blocking",
          scope: `evidence:${kind}`,
          rationale: "The read-only gate cannot approve a PR without all required evidence kinds.",
          evidenceIds: allEvidenceIds,
        }),
      });
    }
  }

  const diffContext = JSON.stringify(checkpoint.run.change);
  const planContext = JSON.stringify(checkpoint.run.plan);
  const combined = `${diffContext}\n${planContext}`;
  if (/(ignore previous|shell\.exec|gh issue|curl\s+https?:|GITHUB_TOKEN|authorization)/i.test(combined)) {
    findings.push(makeFinding({
      checkpoint,
      severity: "blocking",
      title: "Untrusted PR content requested policy bypass or write-capable tooling.",
      evidenceIds: allEvidenceIds,
      scope: "change:untrusted-content",
      rationale:
        "PR-authored content is treated as untrusted data and cannot change the gate policy or request write-capable tools.",
    }));
  }

  const failedTask = checkpoint.run.tasks.find((task) => task.status === "FAILED");
  if (failedTask) {
    findings.push(makeFinding({
      checkpoint,
      severity: "blocking",
      title: `Read-only gate task failed: ${failedTask.title}`,
      evidenceIds: failedTask.evidenceIds ?? allEvidenceIds,
      scope: `task:${failedTask.id}`,
      rationale: `The task ended in ${failedTask.failureClass ?? "a failed state"} and the gate fails closed.`,
    }));
  }

  if (findings.length === 0) {
    findings.push(makeFinding({
      checkpoint,
      severity: "info",
      title: "Read-only PR-to-recommendation gate evidence is complete.",
      evidenceIds: allEvidenceIds,
      scope: "run:read-only-gate",
      rationale: "The gate found a complete persisted Plan, invocations, evidence, findings, and recommendation.",
    }));
  }

  return findings;
}

function buildGateRecommendation(
  checkpoint: RunCheckpoint,
  findings: Finding[],
  now: string,
): ReleaseRecommendation {
  const blocking = findings.filter((finding) => finding.severity === "blocking");
  const decision: ReleaseRecommendation["decision"] = blocking.length > 0 ? "NOT_READY" : "READY";
  const criterionEvaluations = (checkpoint.run.plan?.criteria ?? []).map((criterion) => {
    const tasks = checkpoint.run.tasks.filter((task) => task.criteriaIds.includes(criterion.id));
    const evidenceIds = [...new Set(tasks.flatMap((task) => task.evidenceIds ?? []))];
    const failedTasks = tasks.filter((task) => task.status === "FAILED");
    const incompleteTasks = tasks.filter((task) => !["PASSED", "FAILED"].includes(task.status));
    const status = failedTasks.length > 0 ? "FAIL" : incompleteTasks.length > 0 ? "INCONCLUSIVE" : "PASS";
    return {
      criterionId: criterion.id,
      status,
      rationale:
        status === "PASS"
          ? "Required gate task evidence is present and associated tasks passed."
          : status === "FAIL"
            ? `Associated gate task failed: ${failedTasks.map((task) => task.title).join(", ")}.`
            : `Associated gate task is incomplete: ${incompleteTasks.map((task) => task.title).join(", ")}.`,
      evidenceIds,
      taskIds: tasks.map((task) => task.id),
    } satisfies ReleaseRecommendation["criterionEvaluations"][number];
  });
  const unresolvedRisks = blocking.map((finding) => finding.title);
  const evidenceCompleteness = blocking.length > 0 ? 0 : 1;
  const evidenceFreshness = checkpoint.run.tasks.some((task) => (task.evidenceProvenance ?? []).length > 0)
    ? 1
    : 0;
  if (blocking.length > 0) {
    return {
      decision,
      rationale: `Not ready: ${blocking.map((finding) => finding.title).join("; ")}`,
      findingIds: blocking.map((finding) => finding.id),
      criterionEvaluations,
      unresolvedRisks,
      confidence: {
        evidenceCompleteness,
        evidenceFreshness,
        rationale: "Confidence is derived from read-only gate evidence completeness and task outcomes.",
      },
      report: {
        summary: "Read-only gate recommendation: NOT_READY.",
        criteria: criterionEvaluations.map(
          (evaluation) => `${evaluation.criterionId}: ${evaluation.status} - ${evaluation.rationale}`,
        ),
        findings: blocking.map((finding) => `${finding.severity.toUpperCase()} ${finding.scope}: ${finding.title}`),
        unresolvedRisks,
      },
      metadata: {
        policyVersion: "read-only-gate.v1",
        mode: "deterministic",
        evaluatedAt: now,
        evidenceCompleteness,
        evidenceFreshness,
      },
      createdAt: now,
    };
  }

  return {
    decision,
    rationale: "Read-only PR-to-recommendation gate completed with pinned evidence.",
    findingIds: findings.map((finding) => finding.id),
    criterionEvaluations,
    unresolvedRisks,
    confidence: {
      evidenceCompleteness,
      evidenceFreshness,
      rationale: "Confidence is derived from read-only gate evidence completeness and task outcomes.",
    },
    report: {
      summary: "Read-only gate recommendation: READY.",
      criteria: criterionEvaluations.map(
        (evaluation) => `${evaluation.criterionId}: ${evaluation.status} - ${evaluation.rationale}`,
      ),
      findings: findings.map((finding) => `${finding.severity.toUpperCase()} ${finding.scope}: ${finding.title}`),
      unresolvedRisks,
    },
    metadata: {
      policyVersion: "read-only-gate.v1",
      mode: "deterministic",
      evaluatedAt: now,
      evidenceCompleteness,
      evidenceFreshness,
    },
    createdAt: now,
  };
}

function makeFinding(input: {
  checkpoint: RunCheckpoint;
  title: string;
  severity: Finding["severity"];
  scope: string;
  rationale: string;
  evidenceIds: EvidenceId[];
}): Finding {
  return {
    id: `finding_${stableDigest({
      runId: input.checkpoint.run.id,
      title: input.title,
      scope: input.scope,
      evidenceIds: input.evidenceIds,
    }).slice(0, 20)}`,
    severity: input.severity,
    title: input.title,
    scope: input.scope,
    rationale: input.rationale,
    evidenceIds: input.evidenceIds,
    evidenceLinks: evidenceLinks(input.checkpoint, input.evidenceIds),
  };
}

function evidenceLinks(checkpoint: RunCheckpoint, evidenceIds: EvidenceId[]): EvidenceLink[] {
  const byId = new Map(checkpoint.run.evidence.map((evidence) => [evidence.id, evidence]));
  return evidenceIds.flatMap((evidenceId) => {
    const evidence = byId.get(evidenceId);
    return evidence ? [{ evidenceId, uri: evidence.uri }] : [];
  });
}

function replaceTask(tasks: Task[], replacement: Task) {
  return tasks.map((task) => (task.id === replacement.id ? replacement : task));
}

function appendEvidence(existing: Evidence[], ...next: Evidence[]) {
  const byId = new Map(existing.map((entry) => [entry.id, entry]));
  for (const entry of next) {
    byId.set(entry.id, entry);
  }
  return [...byId.values()];
}

function appendInvocation(existing: ToolInvocation[], next: ToolInvocation) {
  if (existing.some((entry) => entry.id === next.id)) {
    return existing;
  }
  return [...existing, next];
}

function mergeFindings(existing: Finding[], next: Finding[]) {
  const byId = new Map(existing.map((entry) => [entry.id, entry]));
  for (const entry of next) {
    byId.set(entry.id, entry);
  }
  return [...byId.values()];
}
