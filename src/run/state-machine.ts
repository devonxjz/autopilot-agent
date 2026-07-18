import type {
  AssuranceRun,
  Objective,
  RunCheckpoint,
  RunEvent,
  RunReadModel,
  RunState,
  Task,
} from "./contracts.js";
import { createRunId, stableDigest } from "./ids.js";

const TRANSITIONS: Readonly<Record<RunState, readonly RunState[]>> = {
  RECEIVED: ["PLANNING", "FAILED", "INCONCLUSIVE"],
  PLANNING: ["EXECUTING", "FAILED", "INCONCLUSIVE"],
  EXECUTING: ["VERIFYING", "FAILED", "INCONCLUSIVE"],
  VERIFYING: ["FINALIZING", "FAILED", "INCONCLUSIVE"],
  FINALIZING: ["SUCCEEDED", "FAILED", "INCONCLUSIVE"],
  SUCCEEDED: [],
  FAILED: [],
  INCONCLUSIVE: [],
};

export class InvalidRunTransitionError extends Error {
  constructor(from: RunState, to: RunState) {
    super(`Invalid Assurance Run transition: ${from} -> ${to}`);
    this.name = "InvalidRunTransitionError";
  }
}

export function createRun(
  objective: Objective,
  now = new Date().toISOString(),
  instanceKey = now,
): RunCheckpoint {
  const run: AssuranceRun = {
    id: createRunId(objective, instanceKey),
    state: "RECEIVED",
    objective,
    tasks: [],
    invocations: [],
    evidence: [],
    findings: [],
    createdAt: now,
    updatedAt: now,
  };

  const event = makeEvent(run.id, 1, "RUN_CREATED", "RECEIVED", now);
  return withChecksum({
    schemaVersion: 1,
    version: 1,
    run,
    events: [event],
    checksum: "",
  });
}

export function transitionRun(
  checkpoint: RunCheckpoint,
  to: RunState,
  options: { now?: string; reason?: string; eventId?: string } = {},
): RunCheckpoint {
  const from = checkpoint.run.state;
  if (!TRANSITIONS[from].includes(to)) {
    throw new InvalidRunTransitionError(from, to);
  }

  const now = options.now ?? new Date().toISOString();
  const sequence = checkpoint.events.length + 1;
  const event: RunEvent = {
    id:
      options.eventId ??
      stableDigest({ runId: checkpoint.run.id, sequence, from, to, reason: options.reason }).slice(0, 32),
    runId: checkpoint.run.id,
    type: "RUN_TRANSITIONED",
    sequence,
    occurredAt: now,
    from,
    to,
  };
  if (options.reason !== undefined) {
    event.reason = options.reason;
  }

  return withChecksum({
    schemaVersion: 1,
    version: checkpoint.version + 1,
    run: {
      ...checkpoint.run,
      state: to,
      updatedAt: now,
    },
    events: [...checkpoint.events, event],
    checksum: "",
  });
}

export function buildRunReadModel(checkpoint: RunCheckpoint): RunReadModel {
  const taskSummary: Record<Task["status"], number> = {
    PENDING: 0,
    RUNNING: 0,
    PASSED: 0,
    FAILED: 0,
    SKIPPED: 0,
  };

  for (const task of checkpoint.run.tasks) {
    taskSummary[task.status] += 1;
  }

  return {
    runId: checkpoint.run.id,
    state: checkpoint.run.state,
    objective: checkpoint.run.objective,
    version: checkpoint.version,
    updatedAt: checkpoint.run.updatedAt,
    taskSummary,
    latestEvidence: checkpoint.run.evidence.slice(-10),
    blockingFindings: checkpoint.run.findings.filter((finding) => finding.severity === "blocking"),
    releaseRecommendation: checkpoint.run.releaseRecommendation,
  };
}

export function checkpointDigest(checkpoint: Omit<RunCheckpoint, "checksum">): string {
  return stableDigest(checkpoint);
}

export function withChecksum(checkpoint: RunCheckpoint): RunCheckpoint {
  const { checksum, ...withoutChecksum } = checkpoint;
  void checksum;
  return {
    ...checkpoint,
    checksum: checkpointDigest(withoutChecksum),
  };
}

export function withCheckpointEvent(checkpoint: RunCheckpoint): RunCheckpoint {
  const { checksum, ...withoutChecksum } = checkpoint;
  void checksum;
  const stateChecksum = checkpointDigest(withoutChecksum);
  const checkpointEventId = stableDigest({
    runId: checkpoint.run.id,
    type: "RUN_CHECKPOINTED",
    version: checkpoint.version,
    stateChecksum,
  }).slice(0, 32);

  if (
    checkpoint.events.some(
      (event) => event.type === "RUN_CHECKPOINTED" && event.checkpointVersion === checkpoint.version,
    )
  ) {
    return checkpoint;
  }

  const event: RunEvent = {
    id: checkpointEventId,
    runId: checkpoint.run.id,
    type: "RUN_CHECKPOINTED",
    sequence: checkpoint.events.length + 1,
    checkpointVersion: checkpoint.version,
    occurredAt: checkpoint.run.updatedAt,
    to: checkpoint.run.state,
  };

  return withChecksum({
    ...checkpoint,
    events: [...checkpoint.events, event],
    checksum: "",
  });
}

function makeEvent(
  runId: AssuranceRun["id"],
  sequence: number,
  type: RunEvent["type"],
  to: RunState,
  occurredAt: string,
): RunEvent {
  return {
    id: stableDigest({ runId, sequence, type, to }).slice(0, 32),
    runId,
    type,
    sequence,
    occurredAt,
    to,
  };
}
