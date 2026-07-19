import type {
  DeclaredTool,
  Finding,
  Objective,
  Plan,
  PlanCriterion,
  PlanningLimits,
  RunCheckpoint,
  Task,
} from "./contracts.js";
import { createEvidenceId, createTaskId, stableDigest } from "./ids.js";
import { transitionRun, withChecksum } from "./state-machine.js";

export interface PlanningPolicy {
  declaredTools: readonly DeclaredTool[];
  limits: PlanningLimits;
}

export interface PlanningUsage {
  modelCalls: number;
  wallTimeMs: number;
  estimatedCostUsd: number;
  tokens: number;
}

export interface UntrustedPullRequestContent {
  title: string;
  body: string;
  diffSummary: string;
}

export interface BoundedPlanInput {
  objective: Objective;
  runId: RunCheckpoint["run"]["id"];
  policy?: PlanningPolicy;
  untrustedPullRequest?: UntrustedPullRequestContent;
}

export interface BudgetDecision {
  status: "within_budget" | "exceeded";
  reasons: string[];
}

export const DEMO_PLANNING_POLICY: PlanningPolicy = {
  declaredTools: ["git.diff", "playwright.test"],
  limits: {
    maxTasks: 3,
    maxModelCalls: 1,
    maxWallTimeMs: 90_000,
    maxEstimatedCostUsd: 0.05,
    maxTokens: 4_000,
  },
};

const criterionDescriptions = [
  "Normalize the demo objective into explicit release-readiness criteria.",
  "Inspect the pull request change without trusting PR-authored instructions as policy.",
  "Run the Reference Shop checkout regression with Playwright evidence.",
];

export function normalizeObjectiveCriteria(objective: Objective): PlanCriterion[] {
  return criterionDescriptions.map((description, index) => ({
    id: `criterion-${index + 1}`,
    description: `${description} Objective: ${objective.summary}`,
  }));
}

export function buildBoundedDemoPlan(input: BoundedPlanInput): Plan {
  const policy = input.policy ?? DEMO_PLANNING_POLICY;
  const criteria = normalizeObjectiveCriteria(input.objective);
  const tasks: Task[] = [
    {
      id: createTaskId(input.runId, "Normalize objective criteria"),
      title: "Normalize objective criteria",
      status: "PENDING",
      dependsOn: [],
      criteriaIds: [criteria[0].id],
      allowedTools: [],
      expectedEvidence: [
        {
          kind: "policy_result",
          description: "Normalized objective criteria attached to the Plan.",
        },
      ],
      timeoutMs: 5_000,
      retryClass: "none",
      riskTier: "low",
    },
    {
      id: createTaskId(input.runId, "Inspect pull request diff"),
      title: "Inspect pull request diff",
      status: "PENDING",
      dependsOn: [],
      criteriaIds: [criteria[1].id],
      allowedTools: ["git.diff"],
      expectedEvidence: [
        {
          kind: "artifact",
          description: "Pinned diff summary and touched-file list.",
        },
      ],
      timeoutMs: 15_000,
      retryClass: "none",
      riskTier: "medium",
    },
    {
      id: createTaskId(input.runId, "Run checkout regression"),
      title: "Run checkout regression",
      status: "PENDING",
      dependsOn: [],
      criteriaIds: [criteria[2].id],
      allowedTools: ["playwright.test"],
      expectedEvidence: [
        {
          kind: "test_log",
          description: "Playwright checkout regression output.",
        },
      ],
      timeoutMs: 45_000,
      retryClass: "flaky-ui",
      riskTier: "medium",
    },
  ];

  tasks[1] = { ...tasks[1], dependsOn: [tasks[0].id] };
  tasks[2] = { ...tasks[2], dependsOn: [tasks[1].id] };

  assertPlanPolicy(tasks, policy);

  return {
    id: `plan_${stableDigest({
      objective: input.objective,
      criteria,
      tasks: tasks.map((task) => task.title),
      limits: policy.limits,
    }).slice(0, 20)}`,
    summary: "Bounded demo plan for Reference Shop release assurance.",
    criteria,
    limits: policy.limits,
    tasks,
  };
}

export function evaluatePlanningBudget(
  plan: Plan,
  usage: PlanningUsage,
  policy: PlanningPolicy = DEMO_PLANNING_POLICY,
): BudgetDecision {
  const reasons: string[] = [];
  if (plan.tasks.length > policy.limits.maxTasks) {
    reasons.push(`tasks ${plan.tasks.length} exceeds max ${policy.limits.maxTasks}`);
  }
  if (usage.modelCalls > policy.limits.maxModelCalls) {
    reasons.push(`modelCalls ${usage.modelCalls} exceeds max ${policy.limits.maxModelCalls}`);
  }
  if (usage.wallTimeMs > policy.limits.maxWallTimeMs) {
    reasons.push(`wallTimeMs ${usage.wallTimeMs} exceeds max ${policy.limits.maxWallTimeMs}`);
  }
  if (usage.estimatedCostUsd > policy.limits.maxEstimatedCostUsd) {
    reasons.push(
      `estimatedCostUsd ${usage.estimatedCostUsd} exceeds max ${policy.limits.maxEstimatedCostUsd}`,
    );
  }
  if (usage.tokens > policy.limits.maxTokens) {
    reasons.push(`tokens ${usage.tokens} exceeds max ${policy.limits.maxTokens}`);
  }

  return {
    status: reasons.length > 0 ? "exceeded" : "within_budget",
    reasons,
  };
}

export function applyPlanningBudget(
  checkpoint: RunCheckpoint,
  plan: Plan,
  usage: PlanningUsage,
  options: { now?: string; policy?: PlanningPolicy } = {},
): RunCheckpoint {
  const policy = options.policy ?? DEMO_PLANNING_POLICY;
  const decision = evaluatePlanningBudget(plan, usage, policy);
  const now = options.now ?? new Date().toISOString();
  if (decision.status === "within_budget") {
    return withChecksum({
      ...checkpoint,
      version: checkpoint.version + 1,
      run: {
        ...checkpoint.run,
        plan,
        tasks: plan.tasks,
        updatedAt: now,
      },
      checksum: "",
    });
  }

  const body = JSON.stringify({ decision, usage, limits: policy.limits });
  const checksum = stableDigest(body);
  const evidence = {
    id: createEvidenceId(checkpoint.run.id, "policy://planning-budget", checksum),
    kind: "policy_result" as const,
    uri: "policy://planning-budget",
    checksum,
    createdAt: now,
  };
  const finding: Finding = {
    id: `finding_${stableDigest({ runId: checkpoint.run.id, decision }).slice(0, 20)}`,
    severity: "blocking",
    title: `Planning budget exceeded: ${decision.reasons.join("; ")}`,
    scope: "planning-budget",
    rationale: "The generated plan cannot be executed within the configured planning policy limits.",
    evidenceIds: [evidence.id],
    evidenceLinks: [{ evidenceId: evidence.id, uri: evidence.uri }],
  };
  const withResult = withChecksum({
    ...checkpoint,
    run: {
      ...checkpoint.run,
      plan,
      tasks: plan.tasks,
      evidence: [...checkpoint.run.evidence, evidence],
      findings: [...checkpoint.run.findings, finding],
      updatedAt: now,
    },
    checksum: "",
  });

  return transitionRun(withResult, "INCONCLUSIVE", {
    now,
    reason: finding.title,
  });
}

function assertPlanPolicy(tasks: Task[], policy: PlanningPolicy) {
  if (tasks.length > policy.limits.maxTasks) {
    throw new Error(`Plan exceeds maximum task count ${policy.limits.maxTasks}.`);
  }

  for (const task of tasks) {
    for (const tool of task.allowedTools) {
      if (!policy.declaredTools.includes(tool)) {
        throw new Error(`Task ${task.id} requested undeclared tool ${tool}.`);
      }
    }
  }
}
