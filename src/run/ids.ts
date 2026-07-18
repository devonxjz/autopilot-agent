import { createHash } from "node:crypto";

import type { EvidenceId, InvocationId, Objective, RunId, TaskId } from "./contracts.js";

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map(canonical).join(",")}]`;
  }

  const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) =>
    left.localeCompare(right),
  );
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(",")}}`;
}

export function stableDigest(value: unknown): string {
  return createHash("sha256").update(canonical(value)).digest("hex");
}

function stableId<T extends string>(prefix: T, value: unknown): `${T}_${string}` {
  return `${prefix}_${stableDigest(value).slice(0, 20)}`;
}

export function createRunId(objective: Objective, instanceKey: string): RunId {
  return stableId("run", { objective, instanceKey });
}

export function createTaskId(runId: RunId, title: string): TaskId {
  return stableId("task", { runId, title });
}

export function createInvocationId(runId: RunId, tool: string, input: unknown): InvocationId {
  return stableId("inv", { runId, tool, input });
}

export function createEvidenceId(runId: RunId, uri: string, checksum: string): EvidenceId {
  return stableId("ev", { runId, uri, checksum });
}
