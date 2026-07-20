import type {
  AssuranceRun,
  Change,
  CriterionEvaluation,
  Evidence,
  EvidenceId,
  EvidenceLink,
  EvidenceProvenance,
  Finding,
  PlanCriterion,
  ReleaseRecommendation,
  RunCheckpoint,
  Task,
  VerifierMetadata,
} from "./contracts.js";
import { stableDigest } from "./ids.js";
import { withCheckpointEvent, withChecksum } from "./state-machine.js";

export interface SanitizedQwenMetadata {
  provider?: string;
  model?: string;
  latencyMs?: number;
  usage?: Record<string, number>;
  decisionSummary?: string;
}

export interface ReleaseVerificationOptions {
  now?: string;
  maxEvidenceAgeMs?: number;
  qwen?: SanitizedQwenMetadata;
}

interface EvidenceIssue {
  type: "missing" | "invalid" | "stale" | "wrong_commit";
  message: string;
  evidenceIds: EvidenceId[];
  criterionId?: string;
  taskId?: Task["id"];
}

const POLICY_VERSION = "release-verifier.v1";
const DEFAULT_MAX_EVIDENCE_AGE_MS = 24 * 60 * 60 * 1000;

export function verifyReleaseRecommendation(
  run: AssuranceRun,
  options: ReleaseVerificationOptions = {},
): ReleaseRecommendation {
  return buildReleaseVerification(run, options).recommendation;
}

export function applyReleaseRecommendation(
  run: AssuranceRun,
  options: ReleaseVerificationOptions = {},
): AssuranceRun {
  const { recommendation, findings } = buildReleaseVerification(run, options);
  return {
    ...run,
    findings,
    releaseRecommendation: recommendation,
    updatedAt: recommendation.createdAt,
  };
}

export function applyReleaseRecommendationCheckpoint(
  checkpoint: RunCheckpoint,
  options: ReleaseVerificationOptions = {},
): RunCheckpoint {
  const { recommendation, findings } = buildReleaseVerification(checkpoint.run, options);
  return withCheckpointEvent(
    withChecksum({
      ...checkpoint,
      version: checkpoint.version + 1,
      run: {
        ...checkpoint.run,
        findings,
        releaseRecommendation: recommendation,
        updatedAt: recommendation.createdAt,
      },
      checksum: "",
    }),
  );
}

function buildReleaseVerification(run: AssuranceRun, options: ReleaseVerificationOptions = {}) {
  const now = options.now ?? new Date().toISOString();
  const maxEvidenceAgeMs = options.maxEvidenceAgeMs ?? DEFAULT_MAX_EVIDENCE_AGE_MS;
  const criteria = run.plan?.criteria ?? [];
  const findings: Finding[] = [...run.findings];
  const allEvidenceIssues: EvidenceIssue[] = [];
  const criterionEvaluations = criteria.map((criterion) => {
    const result = evaluateCriterion({
      criterion,
      run,
      now,
      maxEvidenceAgeMs,
    });
    allEvidenceIssues.push(...result.evidenceIssues);
    findings.push(...result.findings);
    return result.evaluation;
  });

  if (criteria.length === 0) {
    const issue: EvidenceIssue = {
      type: "missing",
      message: "No normalized criteria are available for verification.",
      evidenceIds: [],
    };
    allEvidenceIssues.push(issue);
    findings.push(makeFinding({
      run,
      title: issue.message,
      severity: "blocking",
      scope: "plan",
      rationale: "A release recommendation requires normalized criteria before evidence can be evaluated.",
      evidenceIds: [],
    }));
  }

  const decision = decide(criterionEvaluations, allEvidenceIssues);
  const unresolvedRisks = buildUnresolvedRisks(decision, criterionEvaluations, allEvidenceIssues, findings);
  const completeness = evidenceCompleteness(run, allEvidenceIssues);
  const freshness = evidenceFreshness(run, now, maxEvidenceAgeMs, allEvidenceIssues);
  const metadata = sanitizeVerifierMetadata({
    policyVersion: POLICY_VERSION,
    mode: options.qwen ? "qwen_assisted" : "deterministic",
    evaluatedAt: now,
    evidenceCompleteness: completeness,
    evidenceFreshness: freshness,
    ...(options.qwen ? { qwen: sanitizeQwenMetadata(options.qwen) } : {}),
  });

  const recommendation: ReleaseRecommendation = {
    decision,
    rationale: rationaleFor(decision, criterionEvaluations, unresolvedRisks),
    findingIds: findings.map((finding) => finding.id),
    criterionEvaluations,
    unresolvedRisks,
    confidence: {
      evidenceCompleteness: completeness,
      evidenceFreshness: freshness,
      rationale:
        "Confidence is derived from required evidence completeness, provenance freshness, and commit match.",
    },
    report: buildTechnicalReport(decision, criterionEvaluations, findings, unresolvedRisks),
    metadata,
    createdAt: now,
  };

  return { recommendation, findings };
}

function evaluateCriterion(input: {
  criterion: PlanCriterion;
  run: AssuranceRun;
  now: string;
  maxEvidenceAgeMs: number;
}) {
  const tasks = input.run.tasks.filter((task) => task.criteriaIds.includes(input.criterion.id));
  const evidenceIds = uniqueEvidenceIds(tasks);
  const evidenceIssues: EvidenceIssue[] = [];
  const findings: Finding[] = [];

  if (tasks.length === 0) {
    evidenceIssues.push({
      type: "missing",
      message: `Criterion ${input.criterion.id} has no verification task.`,
      evidenceIds: [],
      criterionId: input.criterion.id,
    });
  }

  for (const task of tasks) {
    const taskIssues = evaluateTaskEvidence({
      run: input.run,
      task,
      now: input.now,
      maxEvidenceAgeMs: input.maxEvidenceAgeMs,
    });
    evidenceIssues.push(...taskIssues);
  }

  const assertionFailures = tasks.filter(
    (task) => task.status === "FAILED" && task.failureClass === "assertion_failure",
  );
  for (const task of assertionFailures) {
    findings.push(makeFinding({
      run: input.run,
      title: `${task.title} failed with a known regression signal.`,
      severity: "blocking",
      scope: `criterion:${input.criterion.id} task:${task.id}`,
      rationale:
        "The task failed due to an assertion failure, which is treated as a product regression rather than an environment uncertainty.",
      evidenceIds: task.evidenceIds ?? [],
    }));
  }

  const nonAssertionFailures = tasks.filter(
    (task) => task.status === "FAILED" && task.failureClass !== "assertion_failure",
  );
  for (const task of nonAssertionFailures) {
    evidenceIssues.push({
      type: "invalid",
      message: `${task.title} ended with ${task.failureClass ?? "an unknown failure class"}.`,
      evidenceIds: task.evidenceIds ?? [],
      criterionId: input.criterion.id,
      taskId: task.id,
    });
  }

  const incompleteTasks = tasks.filter((task) => !["PASSED", "FAILED"].includes(task.status));
  for (const task of incompleteTasks) {
    evidenceIssues.push({
      type: "missing",
      message: `${task.title} has not completed verification.`,
      evidenceIds: task.evidenceIds ?? [],
      criterionId: input.criterion.id,
      taskId: task.id,
    });
  }

  let status: CriterionEvaluation["status"] = "PASS";
  let rationale = "All required current evidence is present and associated verification tasks passed.";
  if (assertionFailures.length > 0) {
    status = "FAIL";
    rationale = "At least one associated verification task failed with an assertion failure.";
  } else if (evidenceIssues.length > 0) {
    status = "INCONCLUSIVE";
    rationale = evidenceIssues.map((issue) => issue.message).join(" ");
  }

  const evaluation: CriterionEvaluation = {
    criterionId: input.criterion.id,
    status,
    rationale,
    evidenceIds,
    taskIds: tasks.map((task) => task.id),
  };

  return { evaluation, findings, evidenceIssues };
}

function evaluateTaskEvidence(input: {
  run: AssuranceRun;
  task: Task;
  now: string;
  maxEvidenceAgeMs: number;
}): EvidenceIssue[] {
  const issues: EvidenceIssue[] = [];
  const evidence = evidenceForTask(input.run, input.task);
  const provenanceByEvidenceId = new Map(
    (input.task.evidenceProvenance ?? []).map((provenance) => [provenance.evidenceId, provenance]),
  );

  for (const expected of input.task.expectedEvidence) {
    if (!evidence.some((item) => item.kind === expected.kind)) {
      issues.push({
        type: "missing",
        message: `${input.task.title} is missing required ${expected.kind} evidence.`,
        evidenceIds: [],
        taskId: input.task.id,
      });
    }
  }

  for (const item of evidence) {
    const provenance = provenanceByEvidenceId.get(item.id);
    if (!provenance) {
      issues.push({
        type: "missing",
        message: `${item.id} is missing immutable provenance.`,
        evidenceIds: [item.id],
        taskId: input.task.id,
      });
      continue;
    }

    issues.push(
      ...validateEvidenceProvenance({
        evidence: item,
        provenance,
        change: input.run.change,
        now: input.now,
        maxEvidenceAgeMs: input.maxEvidenceAgeMs,
        taskId: input.task.id,
      }),
    );
  }

  return issues;
}

function validateEvidenceProvenance(input: {
  evidence: Evidence;
  provenance: EvidenceProvenance;
  change?: Change;
  now: string;
  maxEvidenceAgeMs: number;
  taskId: Task["id"];
}): EvidenceIssue[] {
  const issues: EvidenceIssue[] = [];
  if (input.evidence.uri !== input.provenance.uri) {
    issues.push({
      type: "invalid",
      message: `${input.evidence.id} URI does not match its provenance URI.`,
      evidenceIds: [input.evidence.id],
      taskId: input.taskId,
    });
  }
  if (input.evidence.checksum !== input.provenance.checksum) {
    issues.push({
      type: "invalid",
      message: `${input.evidence.id} checksum does not match its provenance checksum.`,
      evidenceIds: [input.evidence.id],
      taskId: input.taskId,
    });
  }
  if (input.evidence.createdAt !== input.provenance.capturedAt) {
    issues.push({
      type: "invalid",
      message: `${input.evidence.id} createdAt does not match provenance capturedAt.`,
      evidenceIds: [input.evidence.id],
      taskId: input.taskId,
    });
  }

  const capturedAt = Date.parse(input.provenance.capturedAt);
  const evaluatedAt = Date.parse(input.now);
  if (!Number.isFinite(capturedAt)) {
    issues.push({
      type: "invalid",
      message: `${input.evidence.id} has an invalid capturedAt timestamp.`,
      evidenceIds: [input.evidence.id],
      taskId: input.taskId,
    });
  } else if (Number.isFinite(evaluatedAt) && capturedAt > evaluatedAt) {
    issues.push({
      type: "stale",
      message: `${input.evidence.id} was captured in the future relative to verifier time.`,
      evidenceIds: [input.evidence.id],
      taskId: input.taskId,
    });
  } else if (Number.isFinite(evaluatedAt) && evaluatedAt - capturedAt > input.maxEvidenceAgeMs) {
    issues.push({
      type: "stale",
      message: `${input.evidence.id} is older than the freshness policy.`,
      evidenceIds: [input.evidence.id],
      taskId: input.taskId,
    });
  }

  const expectedSha = input.change?.headSha;
  const actualSha = stringMetadata(input.provenance.metadata.commitSha);
  if (!expectedSha) {
    issues.push({
      type: "wrong_commit",
      message: `${input.evidence.id} cannot be tied to a target head commit because Change.headSha is absent.`,
      evidenceIds: [input.evidence.id],
      taskId: input.taskId,
    });
  } else if (!actualSha || actualSha !== expectedSha) {
    issues.push({
      type: "wrong_commit",
      message: `${input.evidence.id} was captured for ${actualSha ?? "an unknown commit"}, not ${expectedSha}.`,
      evidenceIds: [input.evidence.id],
      taskId: input.taskId,
    });
  }

  return issues;
}

function decide(
  evaluations: CriterionEvaluation[],
  evidenceIssues: EvidenceIssue[],
): ReleaseRecommendation["decision"] {
  if (
    evaluations.length === 0 ||
    evaluations.some((evaluation) => evaluation.status === "INCONCLUSIVE") ||
    evidenceIssues.length > 0
  ) {
    return "INCONCLUSIVE";
  }
  if (evaluations.some((evaluation) => evaluation.status === "FAIL")) {
    return "NOT_READY";
  }
  return "READY";
}

function evidenceForTask(run: AssuranceRun, task: Task): Evidence[] {
  const ids = new Set(task.evidenceIds ?? []);
  return run.evidence.filter((evidence) => evidence.taskId === task.id || ids.has(evidence.id));
}

function uniqueEvidenceIds(tasks: Task[]): EvidenceId[] {
  return [...new Set(tasks.flatMap((task) => task.evidenceIds ?? []))];
}

function evidenceLinks(run: AssuranceRun, evidenceIds: EvidenceId[]): EvidenceLink[] {
  const byId = new Map(run.evidence.map((evidence) => [evidence.id, evidence]));
  return evidenceIds.flatMap((evidenceId) => {
    const evidence = byId.get(evidenceId);
    return evidence ? [{ evidenceId, uri: evidence.uri }] : [];
  });
}

function makeFinding(input: {
  run: AssuranceRun;
  title: string;
  severity: Finding["severity"];
  scope: string;
  rationale: string;
  evidenceIds: EvidenceId[];
}): Finding {
  return {
    id: `finding_${stableDigest({
      runId: input.run.id,
      title: input.title,
      scope: input.scope,
      evidenceIds: input.evidenceIds,
    }).slice(0, 20)}`,
    severity: input.severity,
    title: input.title,
    scope: input.scope,
    rationale: input.rationale,
    evidenceIds: input.evidenceIds,
    evidenceLinks: evidenceLinks(input.run, input.evidenceIds),
  };
}

function buildUnresolvedRisks(
  decision: ReleaseRecommendation["decision"],
  evaluations: CriterionEvaluation[],
  evidenceIssues: EvidenceIssue[],
  findings: Finding[],
) {
  if (decision === "READY") {
    return [];
  }
  return [
    ...evaluations
      .filter((evaluation) => evaluation.status !== "PASS")
      .map((evaluation) => `${evaluation.criterionId}: ${evaluation.rationale}`),
    ...evidenceIssues.map((issue) => issue.message),
    ...findings
      .filter((finding) => finding.severity === "blocking")
      .map((finding) => finding.title),
  ].filter((risk, index, risks) => risks.indexOf(risk) === index);
}

function evidenceCompleteness(run: AssuranceRun, evidenceIssues: EvidenceIssue[]) {
  const expectedCount =
    run.tasks.reduce((count, task) => count + task.expectedEvidence.length, 0) || 1;
  const issueCount = evidenceIssues.length;
  return clampRatio((expectedCount - issueCount) / expectedCount);
}

function evidenceFreshness(
  run: AssuranceRun,
  now: string,
  maxEvidenceAgeMs: number,
  evidenceIssues: EvidenceIssue[],
) {
  if (evidenceIssues.some((issue) => issue.type === "stale")) {
    return 0;
  }
  const evaluatedAt = Date.parse(now);
  const provenance = run.tasks.flatMap((task) => task.evidenceProvenance ?? []);
  if (!Number.isFinite(evaluatedAt) || provenance.length === 0) {
    return 0;
  }
  const scores = provenance.map((item) => {
    const capturedAt = Date.parse(item.capturedAt);
    if (!Number.isFinite(capturedAt)) {
      return 0;
    }
    return clampRatio(1 - Math.max(0, evaluatedAt - capturedAt) / maxEvidenceAgeMs);
  });
  return clampRatio(scores.reduce((sum, score) => sum + score, 0) / scores.length);
}

function clampRatio(value: number) {
  return Math.max(0, Math.min(1, Number(value.toFixed(4))));
}

function sanitizeVerifierMetadata(metadata: VerifierMetadata): VerifierMetadata {
  return {
    ...metadata,
    ...(metadata.qwen ? { qwen: sanitizeQwenMetadata(metadata.qwen) } : {}),
  };
}

function sanitizeQwenMetadata(metadata: SanitizedQwenMetadata): NonNullable<VerifierMetadata["qwen"]> {
  const usage = metadata.usage
    ? Object.fromEntries(
        Object.entries(metadata.usage).filter(
          ([key, value]) => /^[a-zA-Z0-9_.-]+$/.test(key) && Number.isFinite(value),
        ),
      )
    : undefined;
  return {
    ...(metadata.provider ? { provider: sanitizeText(metadata.provider, 80) } : {}),
    ...(metadata.model ? { model: sanitizeText(metadata.model, 120) } : {}),
    ...(Number.isFinite(metadata.latencyMs) ? { latencyMs: metadata.latencyMs } : {}),
    ...(usage ? { usage } : {}),
    ...(metadata.decisionSummary ? { decisionSummary: sanitizeText(metadata.decisionSummary, 500) } : {}),
  };
}

function sanitizeText(value: string, maxLength: number) {
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\b(?:token|secret|password|authorization|access[_-]?key)\s*[:=]\s*\S+/gi, "[redacted]")
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function buildTechnicalReport(
  decision: ReleaseRecommendation["decision"],
  evaluations: CriterionEvaluation[],
  findings: Finding[],
  unresolvedRisks: string[],
) {
  return {
    summary: `Release recommendation: ${decision}.`,
    criteria: evaluations.map(
      (evaluation) => `${evaluation.criterionId}: ${evaluation.status} - ${evaluation.rationale}`,
    ),
    findings: findings.map(
      (finding) =>
        `${finding.severity.toUpperCase()} ${finding.scope}: ${finding.title} (${finding.evidenceLinks
          .map((link) => link.uri)
          .join(", ")})`,
    ),
    unresolvedRisks,
  };
}

function rationaleFor(
  decision: ReleaseRecommendation["decision"],
  evaluations: CriterionEvaluation[],
  unresolvedRisks: string[],
) {
  if (decision === "READY") {
    return "All normalized criteria passed with complete, fresh evidence captured for the current head commit.";
  }
  if (decision === "NOT_READY") {
    return "At least one normalized criterion failed with current evidence; release should be held.";
  }
  return `Release readiness is inconclusive: ${
    unresolvedRisks[0] ?? evaluations.find((evaluation) => evaluation.status === "INCONCLUSIVE")?.rationale ?? "evidence is incomplete."
  }`;
}

function stringMetadata(value: string | number | boolean | null | undefined) {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}
